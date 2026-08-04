import assert from "node:assert/strict"
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { after, describe, it } from "node:test"
import type { ToolDefinition } from "@earendil-works/pi-coding-agent"
import { openDb } from "../../db/index.ts"
import { createLessonPlan } from "../../store/lessons.ts"
import { getMessage } from "../../store/messages.ts"
import { listCheckResults, listWatchItems } from "../../store/teaching.ts"
import { createThread, getThread, setPointer } from "../../store/threads.ts"
import { createWorkspace, getWorkspace } from "../../store/workspaces.ts"
import { ThreadHub } from "../../threads/hub.ts"
import { AssistantTurn, appendUserMessage } from "../../threads/turn.ts"
import { readPassport } from "../../workspace/passport.ts"
import { teachingTools } from "./teaching.ts"

const tmp = mkdtempSync(join(tmpdir(), "faden-tools-"))
after(() => rmSync(tmp, { recursive: true, force: true }))

let counter = 0

/** Invokes a tool the way Pi would, without needing a model in the loop. */
async function call(
  tool: ToolDefinition | undefined,
  params: unknown
): Promise<string> {
  assert.ok(tool, "tool not registered")
  const result = await tool.execute(
    `call_${++counter}`,
    params as never,
    undefined,
    undefined,
    {} as never
  )
  return result.content
    .map((part) => (part.type === "text" ? part.text : ""))
    .join("")
}

function fixture(options: { withLesson?: boolean } = {}) {
  const db = openDb(":memory:")
  const hub = new ThreadHub(db)
  // A whole install per fixture: the Passport is a singleton beside the topic
  // directories, so sharing one root would leak it between tests.
  const workspacesDir = join(tmp, `install-${++counter}`)
  const workspace = createWorkspace(db, {
    dir: join(workspacesDir, "physics"),
    title: "Physics",
  })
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
          id: "wave-basics",
          title: "What a wave is",
          brief: "",
          callbacks: [],
        },
        { id: "anatomy", title: "v = λ·f", brief: "", callbacks: [] },
        { id: "sound", title: "Sound", brief: "", callbacks: [] },
      ],
      checks: [],
    })
    setPointer(db, thread.id, { lessonId: lesson.id, pointerIndex: 0 })
  }

  const turn = new AssistantTurn(db, hub, { threadId: thread.id })
  // Mirrors the driver: a kind declared during a tool call must also apply to
  // assistant messages produced later in the same turn.
  const kinds: { kind: string; pointId: string | null }[] = []
  const tools = teachingTools(
    { db, hub, workspacesDir },
    {
      threadId: thread.id,
      getTurn: () => turn,
      tagTurn: (tag) => {
        kinds.push({ kind: tag.kind, pointId: tag.pointId ?? null })
        turn.tag(tag)
      },
      getTurnId: () => turn.message.turnId,
      fetchedUrls: () => new Set<string>(),
    }
  )
  const byName = (name: string) => tools.find((t) => t.name === name)

  return {
    db,
    hub,
    workspacesDir,
    workspaceId: workspace.id,
    threadId: thread.id,
    turn,
    kinds,
    byName,
  }
}

describe("advance", () => {
  it("moves the pointer for a point and tags the turn", async () => {
    const f = fixture({ withLesson: true })
    const moved: number[] = []
    f.hub.subscribe(f.threadId, (frame) => {
      if (frame.event.type === "pointer.moved")
        moved.push(frame.event.pointerIndex)
    })

    const reply = await call(f.byName("advance"), {
      kind: "point",
      pointId: "wave-basics",
    })

    assert.match(reply, /Pointer at 1 of 3/)
    assert.equal(getThread(f.db, f.threadId)?.pointerIndex, 1)
    assert.deepEqual(moved, [1])
    assert.equal(f.turn.message.kind, "point")
    assert.equal(f.turn.message.pointId, "wave-basics")
  })

  it("leaves the pointer alone for a tangent", async () => {
    const f = fixture({ withLesson: true })
    await call(f.byName("advance"), { kind: "point", pointId: "wave-basics" })

    let pointerEvents = 0
    f.hub.subscribe(f.threadId, (frame) => {
      if (frame.event.type === "pointer.moved") pointerEvents++
    })

    // This is the case that used to lose the learner's place: several turns of
    // off-queue questions in the middle of a lesson.
    for (const kind of ["tangent", "tangent", "verdict", "drill"]) {
      const reply = await call(f.byName("advance"), { kind })
      assert.match(reply, /pointer stays/i)
    }

    assert.equal(
      getThread(f.db, f.threadId)?.pointerIndex,
      1,
      "four non-queue turns must not advance the lesson"
    )
    assert.equal(pointerEvents, 0)
  })

  it("still tags the turn kind on a tangent", async () => {
    const f = fixture()
    await call(f.byName("advance"), { kind: "tangent" })
    assert.equal(f.turn.message.kind, "tangent")
  })

  it("clamps at the end of the queue", async () => {
    const f = fixture({ withLesson: true })
    for (let i = 0; i < 6; i++) {
      await call(f.byName("advance"), { kind: "point" })
    }
    assert.equal(
      getThread(f.db, f.threadId)?.pointerIndex,
      3,
      "a miscounting model must not run past the last point"
    )
  })

  it("advances for a check as well as a point", async () => {
    const f = fixture({ withLesson: true })
    await call(f.byName("advance"), { kind: "check", pointId: "q1" })
    assert.equal(getThread(f.db, f.threadId)?.pointerIndex, 1)
  })

  it("works with no lesson active", async () => {
    const f = fixture()
    const reply = await call(f.byName("advance"), { kind: "point" })
    assert.match(reply, /Pointer at 1/)
  })

  it("tags a message that has already closed", async () => {
    // What a turn that writes its prose before building a figure looks like:
    // the learner has read the message by the time the tools around it run, so
    // the tag has to reach it after the fact or the outline loses the turn.
    const f = fixture()
    f.turn.delta("text", "A wave is a travelling disturbance.")
    f.turn.finish()

    const tagged: (string | null)[] = []
    f.hub.subscribe(f.threadId, (frame) => {
      if (frame.event.type === "message.kind") tagged.push(frame.event.label)
    })

    await call(f.byName("advance"), { kind: "point", label: "what a wave is" })

    const message = getMessage(f.db, f.turn.id)
    assert.equal(message?.kind, "point")
    assert.equal(message?.label, "what a wave is")
    assert.deepEqual(tagged, ["what a wave is"])
  })
})

describe("name_topic", () => {
  it("names, files and retitles the topic in the row, thread and mission", async () => {
    const f = fixture()
    const named: string[] = []
    f.hub.subscribe(f.threadId, (frame) => {
      if (frame.event.type === "topic.named") {
        named.push(
          `${frame.event.title} — ${frame.event.description} [${frame.event.category}]`
        )
      }
    })

    const dir = getWorkspace(f.db, f.workspaceId)!.dir
    writeFileSync(
      join(dir, "MISSION.md"),
      "# i want to know how satellites stay up\n\n## Why\n\nBecause.\n",
      "utf8"
    )

    const reply = await call(f.byName("name_topic"), {
      title: "Orbital mechanics",
      description: "Why satellites stay up, without the maths first.",
      category: "science",
    })

    assert.match(reply, /Orbital mechanics/)
    const workspace = getWorkspace(f.db, f.workspaceId)
    assert.equal(workspace?.title, "Orbital mechanics")
    assert.equal(
      workspace?.description,
      "Why satellites stay up, without the maths first."
    )
    assert.equal(workspace?.category, "science")
    assert.equal(getThread(f.db, f.threadId)?.title, "Orbital mechanics")
    assert.deepEqual(named, [
      "Orbital mechanics — Why satellites stay up, without the maths first. [science]",
    ])

    // The workspace is a directory of markdown that outlives this app and is
    // read by hand; a heading left saying the old thing is a file disagreeing
    // with the screen. The line under the name is not written there: ## Why is
    // the file's own, longer statement of the same thing.
    const mission = readFileSync(join(dir, "MISSION.md"), "utf8")
    assert.match(mission, /^# Orbital mechanics\n/)
    assert.match(mission, /## Why/)
  })

  it("rewrites the card when called again mid-course", async () => {
    const f = fixture()
    const dir = getWorkspace(f.db, f.workspaceId)!.dir
    writeFileSync(join(dir, "MISSION.md"), "# Orbits\n\n## Why\n\nBecause.\n")

    await call(f.byName("name_topic"), {
      title: "Orbits",
      description: "Why satellites stay up.",
      category: "science",
    })
    // Four lessons in, the course turned out to be the maths after all. The
    // card was written from one sentence and this is it being corrected, not a
    // new topic — so it replaces rather than accumulating a second name.
    await call(f.byName("name_topic"), {
      title: "Orbital mechanics",
      description: "The maths of staying up, for the exam in March.",
      category: "mathematics",
    })

    const workspace = getWorkspace(f.db, f.workspaceId)
    assert.equal(workspace?.title, "Orbital mechanics")
    assert.equal(
      workspace?.description,
      "The maths of staying up, for the exam in March."
    )
    assert.equal(workspace?.category, "mathematics")
    assert.equal(getThread(f.db, f.threadId)?.title, "Orbital mechanics")

    const mission = readFileSync(join(dir, "MISSION.md"), "utf8")
    assert.match(mission, /^# Orbital mechanics\n/)
    assert.doesNotMatch(mission, /# Orbits\n/)
  })

  it("refuses a name with nothing in it", async () => {
    const f = fixture()
    await assert.rejects(
      call(f.byName("name_topic"), {
        title: "   ",
        description: "Anything.",
        category: "science",
      })
    )
    assert.equal(getWorkspace(f.db, f.workspaceId)?.title, "Physics")
  })
})

describe("record_check", () => {
  it("stores the verdict and emits it", async () => {
    const f = fixture({ withLesson: true })
    const recorded: string[] = []
    f.hub.subscribe(f.threadId, (frame) => {
      if (frame.event.type === "check.recorded")
        recorded.push(frame.event.checkRef)
    })

    await call(f.byName("record_check"), {
      checkRef: "q1-exponent-rules",
      verdict: "partial",
      score: 0.5,
      notes: "Rules right, miscounted zeros twice.",
    })

    const results = listCheckResults(f.db, f.threadId)
    assert.equal(results.length, 1)
    assert.equal(results[0]?.verdict, "partial")
    assert.equal(results[0]?.score, 0.5)
    // Attributed to the active lesson without the model having to say so.
    assert.ok(results[0]?.lessonId)
    assert.deepEqual(recorded, ["q1-exponent-rules"])
  })
})

describe("flag_watch_item", () => {
  it("escalates its wording as a slip recurs", async () => {
    const f = fixture()

    const first = await call(f.byName("flag_watch_item"), {
      skill: "zero-counting-powers-of-ten",
      note: "Unfolds 10^n and miscounts zeros.",
    })
    assert.match(first, /Flagged/)

    const second = await call(f.byName("flag_watch_item"), {
      skill: "zero-counting-powers-of-ten",
      note: "Again on 10^-11.",
    })
    // The real course hit this slip three times before anyone noticed; the tool
    // should say so rather than leave it to the tutor's memory.
    assert.match(second, /slipped 2 times/)

    const items = listWatchItems(f.db, f.workspaceId)
    assert.equal(items.length, 1)
    assert.equal(items[0]?.hits, 2)
  })

  it("clears a watched skill", async () => {
    const f = fixture()
    await call(f.byName("flag_watch_item"), { skill: "trig-basics", note: "n" })
    await call(f.byName("clear_watch_item"), { skill: "trig-basics" })
    assert.equal(
      listWatchItems(f.db, f.workspaceId, { openOnly: true }).length,
      0
    )
  })
})

describe("update_passport", () => {
  it("writes a section beside the topics rather than inside one", async () => {
    const f = fixture()

    await call(f.byName("update_passport"), {
      section: "learning",
      markdown: "- One point at a time. — physics 2026-07-03 (provisional)",
    })

    const passport = readPassport(f.workspacesDir)
    assert.match(passport ?? "", /## How they learn/)
    assert.match(passport ?? "", /One point at a time/)
    // Not in the physics workspace: the next topic has to be able to read it.
    assert.equal(readPassport(join(f.workspacesDir, "physics")), null)
  })

  it("replaces a section rather than appending to it", async () => {
    const f = fixture()
    const write = (markdown: string) =>
      call(f.byName("update_passport"), { section: "learning", markdown })

    await write("- Proofs only on demand. — physics (provisional)")
    // Promotion is the same operation as writing: the tutor hands back the line
    // without the mark, having seen it hold up in a second subject.
    await write("- Proofs only on demand. — physics, chemistry")

    const passport = readPassport(f.workspacesDir) ?? ""
    assert.equal(passport.match(/Proofs only on demand/g)?.length, 1)
    assert.doesNotMatch(passport, /provisional/)
  })

  it("leaves the other sections alone", async () => {
    const f = fixture()

    await call(f.byName("update_passport"), {
      section: "skills",
      markdown: "- Exponents and scientific notation. — 2026-07-06",
    })
    await call(f.byName("update_passport"), {
      section: "slips",
      markdown: "- Miscounts zeros when unfolding powers of ten.",
    })

    const passport = readPassport(f.workspacesDir) ?? ""
    assert.match(passport, /Exponents and scientific notation/)
    assert.match(passport, /Miscounts zeros/)
  })
})

describe("search_history", () => {
  it("retrieves an older turn by term", async () => {
    const f = fixture()
    appendUserMessage(f.db, f.hub, {
      threadId: f.threadId,
      text: "how would you draw 5m/s northeast on a 2d coordinate system",
    })

    const reply = await call(f.byName("search_history"), { query: "northeast" })
    assert.match(reply, /1 earlier turn/)
    assert.match(reply, /northeast/)
    assert.match(reply, /#\d+ user/)
  })

  it("says so plainly when nothing matches", async () => {
    const f = fixture()
    const reply = await call(f.byName("search_history"), { query: "entropy" })
    assert.match(reply, /No earlier turns match/)
  })

  it("does not throw on prose that looks like FTS syntax", async () => {
    const f = fixture()
    appendUserMessage(f.db, f.hub, {
      threadId: f.threadId,
      text: "escape velocity",
    })
    await assert.doesNotReject(
      call(f.byName("search_history"), { query: 'velocity OR "' })
    )
  })
})

describe("tool registration", () => {
  it("exposes exactly the teaching tools, each documented for the model", () => {
    const f = fixture()
    const tools = [
      "advance",
      "name_topic",
      "record_check",
      "flag_watch_item",
      "clear_watch_item",
      "update_passport",
      "search_history",
    ]
    for (const name of tools) {
      const tool = f.byName(name)
      assert.ok(tool, `${name} missing`)
      assert.ok(
        tool.description.length > 40,
        `${name} needs a real description`
      )
      assert.ok(tool.parameters, `${name} needs a schema`)
    }
  })
})
