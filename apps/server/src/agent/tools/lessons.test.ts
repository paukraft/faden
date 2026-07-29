import assert from "node:assert/strict"
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { after, describe, it } from "node:test"
import type { ToolDefinition } from "@earendil-works/pi-coding-agent"
import { openDb } from "../../db/index.ts"
import { getLessonBySlug } from "../../store/lessons.ts"
import { recordCheck } from "../../store/teaching.ts"
import { createThread, getThread } from "../../store/threads.ts"
import { createWorkspace } from "../../store/workspaces.ts"
import { ThreadHub } from "../../threads/hub.ts"
import { readLearningRecords } from "../../workspace/files.ts"
import type { RollReason } from "../driver.ts"
import { lessonTools } from "./lessons.ts"

const tmp = mkdtempSync(join(tmpdir(), "faden-lessons-"))
after(() => rmSync(tmp, { recursive: true, force: true }))

let counter = 0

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

function fixture() {
  const db = openDb(":memory:")
  const hub = new ThreadHub(db)
  const dir = join(tmp, `ws-${++counter}`)
  mkdirSync(dir, { recursive: true })
  const workspace = createWorkspace(db, { dir, title: "Physics" })
  const thread = createThread(db, {
    workspaceId: workspace.id,
    title: "Physics",
  })

  const rolls: { threadId: string; reason: RollReason }[] = []
  const tools = lessonTools(
    {
      db,
      hub,
      scheduleRoll: (threadId, reason) => rolls.push({ threadId, reason }),
    },
    {
      threadId: thread.id,
      getTurn: () => null,
      tagTurn: () => {},
      getTurnId: () => "trn_1",
      fetchedUrls: () => new Set<string>(),
    }
  )

  return {
    db,
    hub,
    dir,
    workspaceId: workspace.id,
    threadId: thread.id,
    rolls,
    byName: (name: string) => tools.find((t) => t.name === name),
  }
}

const PLAN = {
  slug: "05-waves",
  title: "Waves, sound & light",
  stage: "4",
  points: [
    { id: "basics", title: "What a wave is", brief: "Travelling disturbance." },
    {
      id: "anatomy",
      title: "v = λ·f",
      brief: "Wavelength and frequency.",
      callbacks: ["lesson 1: v = d/t"],
    },
  ],
  checks: [
    {
      id: "q1",
      question: "Crests 12 m apart, one every 3 s?",
      expects: "4 m/s",
    },
  ],
}

describe("create_lesson_plan", () => {
  it("stores the queue, callbacks and checks", async () => {
    const f = fixture()
    const reply = await call(f.byName("create_lesson_plan"), PLAN)
    assert.match(reply, /2 point\(s\), 1 check\(s\)/)

    const lesson = getLessonBySlug(f.db, f.workspaceId, "05-waves")
    assert.equal(lesson?.status, "planned")
    assert.deepEqual(lesson?.points[1]?.callbacks, ["lesson 1: v = d/t"])
    assert.equal(lesson?.checks[0]?.expects, "4 m/s")
  })

  it("lets a plan be revised before it starts", async () => {
    const f = fixture()
    await call(f.byName("create_lesson_plan"), PLAN)
    await call(f.byName("create_lesson_plan"), {
      ...PLAN,
      title: "Waves (revised)",
      points: [...PLAN.points, { id: "sound", title: "Sound", brief: "…" }],
    })

    const lesson = getLessonBySlug(f.db, f.workspaceId, "05-waves")
    assert.equal(lesson?.title, "Waves (revised)")
    assert.equal(lesson?.points.length, 3)
  })
})

describe("start_lesson", () => {
  it("activates the lesson and resets the pointer", async () => {
    const f = fixture()
    const started: string[] = []
    f.hub.subscribe(f.threadId, (frame) => {
      if (frame.event.type === "lesson.started") started.push(frame.event.slug)
    })

    await call(f.byName("create_lesson_plan"), PLAN)
    const reply = await call(f.byName("start_lesson"), { slug: "05-waves" })

    assert.match(reply, /2 point\(s\) queued/)
    const thread = getThread(f.db, f.threadId)
    assert.ok(thread?.currentLessonId)
    assert.equal(thread?.pointerIndex, 0)
    assert.equal(
      getLessonBySlug(f.db, f.workspaceId, "05-waves")?.status,
      "active"
    )
    assert.deepEqual(started, ["05-waves"])
  })

  it("refuses a lesson that was never planned", async () => {
    const f = fixture()
    await assert.rejects(
      call(f.byName("start_lesson"), { slug: "99-nope" }),
      /No lesson "99-nope"/
    )
  })
})

describe("finish_lesson", () => {
  it("writes a record with the score table appended", async () => {
    const f = fixture()
    await call(f.byName("create_lesson_plan"), PLAN)
    await call(f.byName("start_lesson"), { slug: "05-waves" })

    recordCheck(f.db, {
      threadId: f.threadId,
      lessonId: getLessonBySlug(f.db, f.workspaceId, "05-waves")!.id,
      checkRef: "q1",
      verdict: "partial",
      score: 0.5,
      notes: "Right method, miscounted zeros.",
    })

    const reply = await call(f.byName("finish_lesson"), {
      recordMarkdown:
        "## Covered\nWave basics and v = λ·f.\n\n## Weak spots\nZero-counting again.",
    })
    assert.match(reply, /mean score 0\.50/)

    const records = readLearningRecords(f.dir)
    assert.equal(records.length, 1)
    const body = readFileSync(
      join(f.dir, "learning-records", records[0]!.file),
      "utf8"
    )

    assert.match(body, /Wave basics/)
    // Scores the tutor already recorded are assembled, not retyped — that was
    // the whole reason for making them data.
    assert.match(body, /\| q1 \| partial \| 0\.5 \| Right method/)
    assert.match(body, /Overall: 0\.5 \/ 1/)
  })

  it("clears the lesson and rolls the context window at the boundary", async () => {
    const f = fixture()
    const finished: (number | null)[] = []
    f.hub.subscribe(f.threadId, (frame) => {
      if (frame.event.type === "lesson.finished")
        finished.push(frame.event.score)
    })

    await call(f.byName("create_lesson_plan"), PLAN)
    await call(f.byName("start_lesson"), { slug: "05-waves" })
    await call(f.byName("finish_lesson"), { recordMarkdown: "Done." })

    const thread = getThread(f.db, f.threadId)
    assert.equal(thread?.currentLessonId, null)
    assert.equal(
      getLessonBySlug(f.db, f.workspaceId, "05-waves")?.status,
      "done"
    )
    assert.deepEqual(finished, [null], "no checks recorded means no score")

    // A lesson boundary is the clean seam to replace the context window on.
    assert.deepEqual(f.rolls, [
      { threadId: f.threadId, reason: "lesson-boundary" },
    ])
  })

  it("does not add a second heading when the agent wrote one", async () => {
    const f = fixture()
    await call(f.byName("create_lesson_plan"), PLAN)
    await call(f.byName("start_lesson"), { slug: "05-waves" })
    await call(f.byName("finish_lesson"), {
      recordMarkdown: "# Lesson 5 — Part 1\n\nStopped early.",
    })

    const records = readLearningRecords(f.dir)
    const body = readFileSync(
      join(f.dir, "learning-records", records[0]!.file),
      "utf8"
    )
    assert.equal(
      body.match(/^#\s/gm)?.length,
      1,
      "a record with two titles reads as a formatting bug in the workspace"
    )
    assert.match(body, /Lesson 5 — Part 1/)
  })

  it("supplies a heading when the agent omitted one", async () => {
    const f = fixture()
    await call(f.byName("create_lesson_plan"), PLAN)
    await call(f.byName("start_lesson"), { slug: "05-waves" })
    await call(f.byName("finish_lesson"), {
      recordMarkdown: "Covered the basics.",
    })

    const records = readLearningRecords(f.dir)
    const body = readFileSync(
      join(f.dir, "learning-records", records[0]!.file),
      "utf8"
    )
    assert.match(body, /^# Waves, sound & light/)
  })

  it("refuses when no lesson is active", async () => {
    const f = fixture()
    await assert.rejects(
      call(f.byName("finish_lesson"), { recordMarkdown: "x" }),
      /No lesson is active/
    )
  })
})
