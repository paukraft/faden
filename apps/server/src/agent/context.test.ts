import assert from "node:assert/strict"
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { after, describe, it } from "node:test"
import { openDb } from "../db/index.ts"
import { createLessonPlan } from "../store/lessons.ts"
import { setLearnerName } from "../store/preferences.ts"
import {
  flagWatchItem,
  recordCheck,
  clearWatchItem,
} from "../store/teaching.ts"
import { createThread, setPointer } from "../store/threads.ts"
import { createWorkspace, setWorkspaceName } from "../store/workspaces.ts"
import { ThreadHub } from "../threads/hub.ts"
import { AssistantTurn, appendUserMessage } from "../threads/turn.ts"
import {
  briefingScale,
  buildBriefing,
  RECORD_WINDOW,
  VERBATIM_WINDOW,
} from "./context.ts"

const tmp = mkdtempSync(join(tmpdir(), "faden-context-"))
after(() => rmSync(tmp, { recursive: true, force: true }))

let counter = 0

function fixture(
  options: {
    withFiles?: boolean
    withLesson?: boolean
    withPassport?: boolean
  } = {}
) {
  const db = openDb(":memory:")
  const hub = new ThreadHub(db)
  // A whole install per fixture: the Passport is a singleton beside the topic
  // directories, so sharing one root would leak it between tests.
  const workspacesDir = join(tmp, `install-${++counter}`)
  const dir = join(workspacesDir, "physics")
  mkdirSync(dir, { recursive: true })

  if (options.withPassport) {
    writeFileSync(
      join(workspacesDir, "PASSPORT.md"),
      "# Knowledge Passport\n\n## How they learn\n\n" +
        "- Proofs only on demand; keep the maths load-bearing. — physics (provisional)\n" +
        "\n## What they can already do\n\n- Exponents. — 2026-07-06\n",
      "utf8"
    )
  }

  if (options.withFiles) {
    writeFileSync(
      join(dir, "MISSION.md"),
      "# Physics — Mission\n\n## Why\nWants to understand how the universe works.\n" +
        "\n## Roadmap\n1. Motion\n2. Energy\n",
      "utf8"
    )
    writeFileSync(
      join(dir, "NOTES.md"),
      "# Notes\n\n## Preferences\nStrictly one point at a time; replies ok or question.\n" +
        "Proofs only on demand — he runs on physics-curiosity, not maths-appreciation.\n" +
        "\n## Other\nSomething less important.\n",
      "utf8"
    )
    writeFileSync(
      join(dir, "GLOSSARY.md"),
      "# Glossary\n\n**Velocity**: speed plus direction.\n",
      "utf8"
    )
    mkdirSync(join(dir, "learning-records"), { recursive: true })
    for (const [name, body] of [
      [
        "2026-07-03-lesson-01-motion.md",
        "# Lesson 1: Motion\n\n5/5. Rearranging closed.",
      ],
      [
        "2026-07-06-lesson-04-gravity.md",
        "# Lesson 4: Gravity\n\n5.5/6. Zero-counting slipped.",
      ],
    ] as const) {
      writeFileSync(join(dir, "learning-records", name), body, "utf8")
    }
  }

  const workspace = createWorkspace(db, { dir, title: "Physics" })
  const thread = createThread(db, {
    workspaceId: workspace.id,
    title: "Physics",
  })

  if (options.withLesson) {
    const lesson = createLessonPlan(db, {
      workspaceId: workspace.id,
      slug: "05-waves",
      title: "Waves, sound & light",
      points: [
        {
          id: "basics",
          title: "What a wave is",
          brief: "Travelling disturbance.",
          callbacks: [],
        },
        {
          id: "anatomy",
          title: "v = λ·f",
          brief: "Wavelength and frequency.",
          callbacks: ["lesson 1: v = d/t"],
        },
        {
          id: "sound",
          title: "Sound",
          brief: "Longitudinal pressure wave.",
          callbacks: [],
        },
      ],
      checks: [
        {
          id: "q1",
          question: "Crests 12 m apart, one every 3 s. Speed?",
          expects: "4 m/s",
          skill: "wave-formula",
        },
      ],
    })
    setPointer(db, thread.id, { lessonId: lesson.id, pointerIndex: 1 })
  }

  return {
    db,
    hub,
    workspaceId: workspace.id,
    threadId: thread.id,
    dir,
    workspacesDir,
  }
}

describe("briefing", () => {
  it("carries the mission and the learner's stated preferences", () => {
    const f = fixture({ withFiles: true })
    const briefing = buildBriefing(f.db, f.threadId)

    assert.match(briefing, /understand how the universe works/)
    // Preferences are the highest-value thing to preserve: losing them means the
    // learner has to ask for one-point-at-a-time all over again.
    assert.match(briefing, /one point at a time/i)
    assert.match(briefing, /Proofs only on demand/)
  })

  it("tells the tutor to teach on the opening turn rather than interview", () => {
    const f = fixture()
    appendUserMessage(f.db, f.hub, {
      threadId: f.threadId,
      text: "what happens if you fall into a black hole, when do you die?",
    })
    const briefing = buildBriefing(f.db, f.threadId)

    assert.match(briefing, /you have not spoken yet/)
    assert.doesNotMatch(briefing, /You are mid-course/)
    // The failure this replaces: a turn of questions the opening message had
    // already answered, then a second turn asking permission to start.
    assert.match(briefing, /teach the first point in this same turn/)
    assert.match(briefing, /do not need agreeing first/)
  })

  it("drops the opening instruction once the tutor has spoken", () => {
    const f = fixture()
    const turn = new AssistantTurn(f.db, f.hub, { threadId: f.threadId })
    turn.tag({ kind: "point" })
    turn.finish()
    const briefing = buildBriefing(f.db, f.threadId)

    assert.match(briefing, /You are mid-course/)
    assert.doesNotMatch(briefing, /you have not spoken yet/)
  })

  it("quotes back the card the topic is filed under", () => {
    const f = fixture()
    setWorkspaceName(f.db, f.workspaceId, {
      title: "Orbital mechanics",
      description: "Why satellites stay up, without the maths first.",
      category: "science",
    })
    const turn = new AssistantTurn(f.db, f.hub, { threadId: f.threadId })
    turn.tag({ kind: "point" })
    turn.finish()
    const briefing = buildBriefing(f.db, f.threadId)

    // A card the tutor cannot see is a card it cannot notice has gone stale.
    assert.match(briefing, /How this topic is filed/)
    assert.match(briefing, /Why satellites stay up, without the maths first\./)
    assert.match(briefing, /science/)
    assert.match(briefing, /Call `name_topic` again/)
  })

  it("leaves the card out of the opening turn, where it is all stand-in", () => {
    const f = fixture()
    const briefing = buildBriefing(f.db, f.threadId)

    assert.doesNotMatch(briefing, /How this topic is filed/)
  })

  it("carries the Knowledge Passport, ahead of the mission", () => {
    const f = fixture({ withFiles: true, withPassport: true })
    const briefing = buildBriefing(f.db, f.threadId, {
      workspacesDir: f.workspacesDir,
    })

    assert.match(briefing, /keep the maths load-bearing/)
    // Who is in front of you outranks what you came to teach them: a tutor that
    // reads the roadmap first pitches the opening turn at the wrong person.
    assert.ok(
      briefing.indexOf("Knowledge Passport") < briefing.indexOf("## Mission"),
      "the Passport should come before the mission"
    )
  })

  it("carries the learner's name, ahead of the Passport", () => {
    const f = fixture({ withFiles: true, withPassport: true })
    setLearnerName(f.db, "Pau")
    const briefing = buildBriefing(f.db, f.threadId, {
      workspacesDir: f.workspacesDir,
    })

    assert.match(briefing, /They are called Pau/)
    // What they said about themselves outranks what the tutor concluded about
    // them, because only one of the two is a guess.
    assert.ok(
      briefing.indexOf("They are called Pau") <
        briefing.indexOf("Knowledge Passport"),
      "the name should come before the Passport"
    )
  })

  it("says nothing about a name when none has been given", () => {
    const f = fixture({ withFiles: true })
    assert.doesNotMatch(buildBriefing(f.db, f.threadId), /## Who you are/)
  })

  it("omits the Passport when nothing has been written to one", () => {
    const f = fixture({ withFiles: true })
    const briefing = buildBriefing(f.db, f.threadId, {
      workspacesDir: f.workspacesDir,
    })
    assert.doesNotMatch(briefing, /Knowledge Passport/)
  })

  it("prefers the preferences section over the whole notes file", () => {
    const f = fixture({ withFiles: true })
    const briefing = buildBriefing(f.db, f.threadId)
    assert.doesNotMatch(
      briefing,
      /Something less important/,
      "unrelated notes sections should not crowd out the spine"
    )
  })

  it("includes the glossary so agreed wording is not redefined", () => {
    const f = fixture({ withFiles: true })
    assert.match(buildBriefing(f.db, f.threadId), /speed plus direction/)
  })

  it("surfaces open watch items with their hit count", () => {
    const f = fixture()
    flagWatchItem(f.db, {
      workspaceId: f.workspaceId,
      skill: "zero-counting-powers-of-ten",
      note: "Unfolds 10^n and miscounts zeros.",
    })
    flagWatchItem(f.db, {
      workspaceId: f.workspaceId,
      skill: "zero-counting-powers-of-ten",
      note: "Again on 10^-11.",
    })

    const briefing = buildBriefing(f.db, f.threadId)
    assert.match(briefing, /zero-counting-powers-of-ten/)
    assert.match(briefing, /slipped 2×/)
  })

  it("drops watch items once cleared", () => {
    const f = fixture()
    flagWatchItem(f.db, {
      workspaceId: f.workspaceId,
      skill: "trig",
      note: "n",
    })
    clearWatchItem(f.db, f.workspaceId, "trig")
    assert.doesNotMatch(buildBriefing(f.db, f.threadId), /Open watch-list/)
  })

  it("states the exact queue position and marks the next point", () => {
    const f = fixture({ withLesson: true })
    const briefing = buildBriefing(f.db, f.threadId)

    assert.match(briefing, /pointer is server-authoritative and sits at 1 of 3/)
    assert.match(briefing, /\[done\] 1\. \*\*What a wave is\*\*/)
    assert.match(briefing, /\[next\] 2\. \*\*v = λ·f\*\*/)
    assert.match(briefing, /\[ {2}\] 3\. \*\*Sound\*\*/)
    // Callbacks are what make a course feel like a course.
    assert.match(briefing, /callbacks: lesson 1: v = d\/t/)
    assert.match(briefing, /Crests 12 m apart/)
  })

  it("says plainly when no lesson is active", () => {
    const f = fixture()
    assert.match(buildBriefing(f.db, f.threadId), /No lesson is active/)
  })

  it("includes recent scores", () => {
    const f = fixture({ withLesson: true })
    recordCheck(f.db, {
      threadId: f.threadId,
      checkRef: "q1-exponents",
      verdict: "partial",
      score: 0.5,
      notes: "Rules right, miscounted zeros.",
    })
    const briefing = buildBriefing(f.db, f.threadId)
    assert.match(briefing, /q1-exponents: partial \(0\.5\)/)
    assert.match(briefing, /miscounted zeros/)
  })

  it("summarises recent learning records", () => {
    const f = fixture({ withFiles: true })
    const briefing = buildBriefing(f.db, f.threadId)
    assert.match(briefing, /Lesson 4: Gravity/)
    assert.match(briefing, /Zero-counting slipped/)
  })

  it("replays only the recent window verbatim, not the whole thread", () => {
    const f = fixture()
    for (let i = 0; i < 40; i++) {
      appendUserMessage(f.db, f.hub, {
        threadId: f.threadId,
        text: `message ${i}`,
      })
    }

    const briefing = buildBriefing(f.db, f.threadId, { verbatimWindow: 5 })
    assert.match(briefing, /message 39/)
    assert.match(briefing, /message 35/)
    // The older 35 turns are deliberately absent — they are retrievable, not
    // summarised, which is what keeps the briefing affordable forever.
    assert.doesNotMatch(briefing, /message 12\b/)
    assert.match(briefing, /search_history/)
  })

  it("labels a tool-only assistant message rather than showing a blank", () => {
    const f = fixture()
    const turn = new AssistantTurn(f.db, f.hub, { threadId: f.threadId })
    turn.tag({ kind: "point" })
    turn.finish()

    assert.match(buildBriefing(f.db, f.threadId), /tool call only/)
  })

  it("works on a bare workspace with no files at all", () => {
    const f = fixture()
    const briefing = buildBriefing(f.db, f.threadId)
    assert.match(briefing, /Teaching context: Physics/)
    assert.ok(briefing.length > 100)
  })

  it("stays bounded as the thread grows", () => {
    const f = fixture({ withFiles: true, withLesson: true })
    for (let i = 0; i < 400; i++) {
      appendUserMessage(f.db, f.hub, {
        threadId: f.threadId,
        text: `a fairly wordy learner message number ${i} `.repeat(8),
      })
    }

    const briefing = buildBriefing(f.db, f.threadId)
    // The whole point: 400 turns in, the briefing is still a briefing.
    assert.ok(
      briefing.length < 60_000,
      `briefing grew to ${briefing.length} chars — it must not scale with thread length`
    )
  })
})

describe("briefingScale", () => {
  it("gives a roomy model the full window", () => {
    // 131k model at the driver's 60% budget.
    const scale = briefingScale(78_000)
    assert.equal(scale.verbatimWindow, VERBATIM_WINDOW)
    assert.equal(scale.recordWindow, RECORD_WINDOW)
  })

  it("tightens for a model that cannot hold much", () => {
    // What is left of a plan capped at 8k a request.
    const scale = briefingScale(4_800)
    assert.ok(scale.verbatimWindow! < VERBATIM_WINDOW)
    assert.ok(scale.recordWindow! < RECORD_WINDOW)
  })

  it("never briefs a model down to nothing", () => {
    // A tighter cap than anything real, to pin the floor: the tutor still has
    // to be able to see the exchange it is answering.
    const scale = briefingScale(0)
    assert.ok(scale.verbatimWindow! >= 4)
    assert.ok(scale.recordWindow! >= 2)
  })

  it("keeps the structured spine at every size", () => {
    const f = fixture({ withFiles: true, withLesson: true })
    for (let i = 0; i < 60; i++) {
      appendUserMessage(f.db, f.hub, {
        threadId: f.threadId,
        text: `learner message ${i} `.repeat(20),
      })
    }

    const roomy = buildBriefing(f.db, f.threadId, briefingScale(78_000))
    const tight = buildBriefing(f.db, f.threadId, briefingScale(4_800))

    // Smaller, and smaller in the right place: what gives is the replayed
    // tail, which `search_history` can fetch back, rather than the spine a
    // rolled session has no other way to recover. Counted rather than measured
    // against a ratio — the spine is a fixed cost, so its share of a briefing
    // rises as the tail shortens, and a ratio would fail for the wrong reason
    // the next time the window is tuned.
    const exchanges = (briefing: string) =>
      briefing.split("**Learner").length - 1
    assert.ok(
      exchanges(tight) < exchanges(roomy),
      `tight replayed ${exchanges(tight)} exchanges against ${exchanges(roomy)}`
    )
    assert.ok(
      tight.length < roomy.length,
      `tight briefing was ${tight.length} chars against ${roomy.length}`
    )
    for (const spine of [
      /Mission/,
      /How this learner wants to be taught/,
      /Glossary they already own/,
      /Roadmap/,
      /Lesson state/,
      /pointer is server-authoritative/,
      /search_history/,
    ]) {
      assert.match(tight, spine)
    }
  })
})
