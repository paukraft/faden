import assert from "node:assert/strict"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { after, describe, it } from "node:test"
import { openDb, type Db } from "./db/index.ts"
import { migrations } from "./db/migrations.ts"
import { readEvents } from "./store/events.ts"
import { createLessonPlan, getLessonBySlug } from "./store/lessons.ts"
import {
  getMessage,
  listMessages,
  recentMessages,
  searchMessages,
} from "./store/messages.ts"
import {
  clearWatchItem,
  flagWatchItem,
  listCheckResults,
  listWatchItems,
  recordCheck,
} from "./store/teaching.ts"
import { createThread, getThread, setPointer } from "./store/threads.ts"
import { createWorkspace } from "./store/workspaces.ts"
import { ThreadHub } from "./threads/hub.ts"
import { AssistantTurn, appendUserMessage } from "./threads/turn.ts"

const tmp = mkdtempSync(join(tmpdir(), "hekastos-test-"))
after(() => rmSync(tmp, { recursive: true, force: true }))

interface Fixture {
  db: Db
  hub: ThreadHub
  workspaceId: string
  threadId: string
}

let fixtureCount = 0

function fixture(): Fixture {
  const db = openDb(":memory:")
  const hub = new ThreadHub(db)
  const workspace = createWorkspace(db, {
    dir: join(tmp, `ws-${++fixtureCount}`),
    title: "Physics",
  })
  const thread = createThread(db, {
    workspaceId: workspace.id,
    title: "Physics",
  })
  return { db, hub, workspaceId: workspace.id, threadId: thread.id }
}

describe("migrations", () => {
  it("applies every migration and is idempotent", () => {
    const file = join(tmp, "migrate.db")
    const first = openDb(file)
    const version = () =>
      (first.prepare("PRAGMA user_version").get() as { user_version: number })
        .user_version
    assert.equal(version(), migrations.length)
    first.close()

    // Reopening must not attempt to re-run anything.
    const second = openDb(file)
    assert.equal(
      (second.prepare("PRAGMA user_version").get() as { user_version: number })
        .user_version,
      migrations.length
    )
    second.close()
  })
})

describe("event log", () => {
  it("assigns monotonic seqs and tracks thread.lastSeq", () => {
    const { db, hub, threadId } = fixture()

    const a = hub.emit(threadId, { type: "turn.start", turnId: "trn_1" })
    const b = hub.emit(threadId, {
      type: "turn.end",
      turnId: "trn_1",
      reason: "complete",
    })

    assert.ok(a && b && b.seq > a.seq)
    assert.equal(getThread(db, threadId)?.lastSeq, b.seq)
  })

  it("scopes replay to one thread", () => {
    const { db, hub, workspaceId, threadId } = fixture()
    const other = createThread(db, { workspaceId, title: "Other" })

    hub.emit(threadId, { type: "turn.start", turnId: "a" })
    hub.emit(other.id, { type: "turn.start", turnId: "b" })

    const mine = hub.replay(threadId, 0)
    assert.equal(mine.length, 1)
    assert.equal(mine[0]?.threadId, threadId)
  })

  it("replays exactly the tail after afterSeq", () => {
    const { hub, threadId } = fixture()

    for (let i = 0; i < 5; i++) {
      hub.emit(threadId, { type: "turn.start", turnId: `t${i}` })
    }

    const all = hub.replay(threadId, 0)
    assert.equal(all.length, 5)

    const cutoff = all[1]!.seq
    const tail = hub.replay(threadId, cutoff)
    assert.deepEqual(
      tail.map((f) => f.seq),
      all.slice(2).map((f) => f.seq)
    )
  })

  it("persists before notifying, so listeners never see unreplayable events", () => {
    const { db, hub, threadId } = fixture()
    const seen: number[] = []

    hub.subscribe(threadId, (frame) => {
      // The row must already be readable from inside the listener.
      const persisted = readEvents(db, threadId, frame.seq - 1, 1)
      assert.equal(persisted[0]?.seq, frame.seq)
      seen.push(frame.seq)
    })

    hub.emit(threadId, { type: "turn.start", turnId: "x" })
    assert.equal(seen.length, 1)
  })

  it("keeps delivering after one listener throws", () => {
    const { hub, threadId } = fixture()
    let reached = false

    hub.subscribe(threadId, () => {
      throw new Error("broken subscriber")
    })
    hub.subscribe(threadId, () => {
      reached = true
    })

    hub.emit(threadId, { type: "turn.start", turnId: "x" })
    assert.ok(reached)
  })

  it("unsubscribes cleanly", () => {
    const { hub, threadId } = fixture()
    let count = 0
    const off = hub.subscribe(threadId, () => count++)

    hub.emit(threadId, { type: "turn.start", turnId: "a" })
    off()
    hub.emit(threadId, { type: "turn.start", turnId: "b" })

    assert.equal(count, 1)
    assert.equal(hub.subscriberCount(threadId), 0)
  })
})

describe("assistant turn", () => {
  it("coalesces deltas into one persisted message", () => {
    const { db, hub, threadId } = fixture()
    const turn = new AssistantTurn(db, hub, { threadId })

    turn.delta("text", "Velocity ")
    turn.delta("text", "is speed ")
    turn.delta("text", "plus direction.")
    turn.flush()

    assert.equal(
      getMessage(db, turn.id)?.content,
      "Velocity is speed plus direction."
    )

    const final = turn.finish()
    assert.equal(final.status, "complete")
    assert.equal(
      getMessage(db, turn.id)?.content,
      "Velocity is speed plus direction."
    )
  })

  it("emits a delta event per flush, not per token", () => {
    const { db, hub, threadId } = fixture()
    const deltas: string[] = []
    hub.subscribe(threadId, (frame) => {
      if (frame.event.type === "message.delta") deltas.push(frame.event.text)
    })

    const turn = new AssistantTurn(db, hub, { threadId })
    turn.delta("text", "a")
    turn.delta("text", "b")
    turn.flush()
    turn.delta("text", "c")
    turn.finish()

    assert.deepEqual(deltas, ["ab", "c"])
  })

  it("keeps thinking separate from content", () => {
    const { db, hub, threadId } = fixture()
    const turn = new AssistantTurn(db, hub, { threadId })

    turn.delta("thinking", "consider the medium")
    turn.delta("text", "Sound needs matter.")
    const final = turn.finish()

    assert.equal(final.content, "Sound needs matter.")
    assert.equal(final.thinking, "consider the medium")
  })

  it("records an interrupted turn as interrupted", () => {
    const { db, hub, threadId } = fixture()
    const turn = new AssistantTurn(db, hub, { threadId })
    turn.delta("text", "half a thought")
    turn.finish("interrupted")

    const stored = getMessage(db, turn.id)
    assert.equal(stored?.status, "interrupted")
    assert.equal(stored?.content, "half a thought")
  })

  it("tags kind mid-turn and emits message.kind", () => {
    const { db, hub, threadId } = fixture()
    const kinds: string[] = []
    hub.subscribe(threadId, (frame) => {
      if (frame.event.type === "message.kind") kinds.push(frame.event.kind)
    })

    const turn = new AssistantTurn(db, hub, { threadId })
    turn.tag({ kind: "point", pointId: "p3" })
    turn.finish()

    assert.deepEqual(kinds, ["point"])
    const stored = getMessage(db, turn.id)
    assert.equal(stored?.kind, "point")
    assert.equal(stored?.pointId, "p3")
  })

  it("ignores writes after finish", () => {
    const { db, hub, threadId } = fixture()
    const turn = new AssistantTurn(db, hub, { threadId })
    turn.delta("text", "done")
    turn.finish()

    turn.delta("text", " extra")
    turn.tag({ kind: "tangent" })

    assert.equal(getMessage(db, turn.id)?.content, "done")
  })
})

describe("message history", () => {
  it("assigns ordinals per thread and pages backwards", () => {
    const { db, hub, threadId } = fixture()
    for (let i = 0; i < 10; i++) {
      appendUserMessage(db, hub, { threadId, text: `message ${i}` })
    }

    const page = listMessages(db, threadId, { limit: 4 })
    assert.deepEqual(
      page.messages.map((m) => m.ordinal),
      [6, 7, 8, 9]
    )
    assert.equal(page.nextBefore, 6)

    const older = listMessages(db, threadId, {
      before: page.nextBefore,
      limit: 4,
    })
    assert.deepEqual(
      older.messages.map((m) => m.ordinal),
      [2, 3, 4, 5]
    )

    const oldest = listMessages(db, threadId, {
      before: older.nextBefore,
      limit: 4,
    })
    assert.deepEqual(
      oldest.messages.map((m) => m.ordinal),
      [0, 1]
    )
    assert.equal(oldest.nextBefore, null, "start of thread reached")
  })

  it("returns the most recent window oldest-first", () => {
    const { db, hub, threadId } = fixture()
    for (let i = 0; i < 5; i++) {
      appendUserMessage(db, hub, { threadId, text: `m${i}` })
    }

    assert.deepEqual(
      recentMessages(db, threadId, 3).map((m) => m.content),
      ["m2", "m3", "m4"]
    )
  })
})

describe("search_history retrieval", () => {
  it("finds older turns by term, including streamed content", () => {
    const { db, hub, threadId } = fixture()

    appendUserMessage(db, hub, {
      threadId,
      text: "how would you draw 5m/s northeast",
    })
    const turn = new AssistantTurn(db, hub, { threadId })
    turn.delta("text", "A vector carries magnitude and direction.")
    turn.finish()
    appendUserMessage(db, hub, { threadId, text: "unrelated chatter" })

    const hits = searchMessages(db, threadId, "vector")
    assert.equal(hits.length, 1)
    assert.match(hits[0]!.content, /magnitude/)

    // FTS index must track the post-stream update, not just the empty insert.
    assert.equal(hits[0]!.id, turn.id)
  })

  it("stays scoped to the thread", () => {
    const { db, hub, workspaceId, threadId } = fixture()
    const other = createThread(db, { workspaceId, title: "Other" })

    appendUserMessage(db, hub, { threadId, text: "orbits and gravity" })
    appendUserMessage(db, hub, { threadId: other.id, text: "orbits elsewhere" })

    assert.equal(searchMessages(db, threadId, "orbits").length, 1)
  })

  it("treats operator-looking prose as literal terms", () => {
    const { db, hub, threadId } = fixture()
    appendUserMessage(db, hub, { threadId, text: "escape velocity" })

    // Would be a syntax error if passed to FTS5 raw.
    assert.doesNotThrow(() => searchMessages(db, threadId, 'velocity OR "'))
    assert.deepEqual(searchMessages(db, threadId, "").length, 0)
  })
})

describe("teaching state", () => {
  it("accumulates hits for a recurring slip", () => {
    const { db, workspaceId } = fixture()

    const first = flagWatchItem(db, {
      workspaceId,
      skill: "zero-counting-powers-of-ten",
      note: "Unfolds 10^n and miscounts zeros.",
    })
    assert.equal(first.hits, 1)

    const second = flagWatchItem(db, {
      workspaceId,
      skill: "zero-counting-powers-of-ten",
      note: "Again on 10^-11.",
    })
    assert.equal(second.hits, 2, "same skill must accumulate, not duplicate")
    assert.equal(second.note, "Again on 10^-11.")
    assert.equal(listWatchItems(db, workspaceId).length, 1)

    clearWatchItem(db, workspaceId, "zero-counting-powers-of-ten")
    assert.equal(listWatchItems(db, workspaceId, { openOnly: true }).length, 0)
  })

  it("stores half credit and clamps out-of-range scores", () => {
    const { db, threadId } = fixture()

    recordCheck(db, {
      threadId,
      checkRef: "q1-exponent-rules",
      verdict: "partial",
      score: 0.5,
      notes: "Rules right, miscounted zeros twice.",
    })
    recordCheck(db, {
      threadId,
      checkRef: "q2-sci-notation",
      verdict: "correct",
      score: 4,
    })

    const results = listCheckResults(db, threadId)
    assert.equal(results.length, 2)
    assert.equal(results[0]?.score, 0.5)
    assert.equal(results[1]?.score, 1, "score clamped to 1")
  })

  it("moves the pointer only when told to", () => {
    const { db, threadId, workspaceId } = fixture()
    const lesson = createLessonPlan(db, {
      workspaceId,
      slug: "05-waves",
      title: "Waves, sound & light",
      points: [
        {
          id: "wave-basics",
          title: "What a wave is",
          brief: "...",
          callbacks: [],
        },
        { id: "anatomy", title: "λ, f, v = λ·f", brief: "...", callbacks: [] },
      ],
      checks: [],
    })

    setPointer(db, threadId, { lessonId: lesson.id, pointerIndex: 1 })
    const thread = getThread(db, threadId)
    assert.equal(thread?.currentLessonId, lesson.id)
    assert.equal(thread?.pointerIndex, 1)

    // Advancing the index alone must not disturb the active lesson.
    setPointer(db, threadId, { pointerIndex: 2 })
    assert.equal(getThread(db, threadId)?.currentLessonId, lesson.id)
    assert.equal(getThread(db, threadId)?.pointerIndex, 2)
  })

  it("upserts a lesson plan by slug", () => {
    const { db, workspaceId } = fixture()
    const point = { id: "p1", title: "One", brief: "b", callbacks: [] }

    createLessonPlan(db, {
      workspaceId,
      slug: "01-motion",
      title: "Motion",
      points: [point],
      checks: [],
    })
    createLessonPlan(db, {
      workspaceId,
      slug: "01-motion",
      title: "Motion (revised)",
      points: [point, { ...point, id: "p2", title: "Two" }],
      checks: [
        { id: "c1", question: "Speed?", expects: "15 km/h", skill: null },
      ],
    })

    const stored = getLessonBySlug(db, workspaceId, "01-motion")
    assert.equal(stored?.title, "Motion (revised)")
    assert.equal(stored?.points.length, 2)
    assert.equal(stored?.checks.length, 1)
    assert.equal(listWatchItems(db, workspaceId).length, 0)
  })
})
