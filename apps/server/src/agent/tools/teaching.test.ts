import assert from "node:assert/strict"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { after, describe, it } from "node:test"
import type { ToolDefinition } from "@earendil-works/pi-coding-agent"
import { openDb } from "../../db/index.ts"
import { createLessonPlan } from "../../store/lessons.ts"
import { listCheckResults, listWatchItems } from "../../store/teaching.ts"
import { createThread, getThread, setPointer } from "../../store/threads.ts"
import { createWorkspace } from "../../store/workspaces.ts"
import { ThreadHub } from "../../threads/hub.ts"
import { AssistantTurn, appendUserMessage } from "../../threads/turn.ts"
import { teachingTools } from "./teaching.ts"

const tmp = mkdtempSync(join(tmpdir(), "hekastos-tools-"))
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
  const workspace = createWorkspace(db, { dir: join(tmp, `ws-${++counter}`) })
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
    { db, hub },
    {
      threadId: thread.id,
      getTurn: () => turn,
      tagTurn: (tag) => {
        kinds.push({ kind: tag.kind, pointId: tag.pointId ?? null })
        turn.tag(tag)
      },
      getTurnId: () => turn.message.turnId,
    }
  )
  const byName = (name: string) => tools.find((t) => t.name === name)

  return {
    db,
    hub,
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
      "record_check",
      "flag_watch_item",
      "clear_watch_item",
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
