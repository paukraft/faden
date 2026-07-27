import assert from "node:assert/strict"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { after, describe, it } from "node:test"
import { openDb } from "../db/index.ts"
import { getMessage } from "../store/messages.ts"
import { createThread } from "../store/threads.ts"
import { createWorkspace } from "../store/workspaces.ts"
import { ThreadHub } from "./hub.ts"
import {
  isStalled,
  lastTurnPrompt,
  reconcileInterruptedTurns,
} from "./recovery.ts"
import { AssistantTurn, appendUserMessage } from "./turn.ts"

const tmp = mkdtempSync(join(tmpdir(), "hekastos-recovery-"))
after(() => rmSync(tmp, { recursive: true, force: true }))

let counter = 0

function fixture() {
  const db = openDb(":memory:")
  const hub = new ThreadHub(db)
  const workspace = createWorkspace(db, { dir: join(tmp, `ws-${++counter}`) })
  const thread = createThread(db, {
    workspaceId: workspace.id,
    title: "Physics",
  })
  return { db, hub, threadId: thread.id }
}

describe("crash recovery", () => {
  it("closes a turn that was still streaming, keeping partial content", () => {
    const { db, hub, threadId } = fixture()

    appendUserMessage(db, hub, { threadId, text: "alpha beta gamma" })
    hub.emit(threadId, { type: "turn.start", turnId: "trn_dead" })
    const turn = new AssistantTurn(db, hub, { threadId })
    turn.delta("text", "You said: alpha beta")
    turn.flush()
    // Simulates the process dying here: no finish(), no turn.end.

    assert.equal(getMessage(db, turn.id)?.status, "streaming")

    const recovered = reconcileInterruptedTurns(db, hub)
    assert.equal(recovered, 1)

    const message = getMessage(db, turn.id)
    assert.equal(message?.status, "interrupted")
    assert.equal(
      message?.content,
      "You said: alpha beta",
      "partial content is kept — the learner already saw it"
    )

    // The event log must now describe a finished thread.
    const types = hub.replay(threadId, 0).map((f) => f.event.type)
    assert.equal(types.at(-1), "turn.end")
    assert.ok(types.includes("message.end"))

    const end = hub.replay(threadId, 0).find((f) => f.event.type === "turn.end")
    assert.ok(end && end.event.type === "turn.end")
    assert.equal(end.event.turnId, "trn_dead", "closes the turn that was open")
  })

  it("is a no-op on a cleanly finished thread", () => {
    const { db, hub, threadId } = fixture()

    hub.emit(threadId, { type: "turn.start", turnId: "trn_ok" })
    const turn = new AssistantTurn(db, hub, { threadId })
    turn.delta("text", "complete answer")
    turn.finish()
    hub.emit(threadId, {
      type: "turn.end",
      turnId: "trn_ok",
      reason: "complete",
    })

    const before = hub.replay(threadId, 0).length
    assert.equal(reconcileInterruptedTurns(db, hub), 0)
    assert.equal(hub.replay(threadId, 0).length, before, "no events appended")
  })

  it("is idempotent across repeated restarts", () => {
    const { db, hub, threadId } = fixture()

    hub.emit(threadId, { type: "turn.start", turnId: "trn_dead" })
    const turn = new AssistantTurn(db, hub, { threadId })
    turn.delta("text", "partial")
    turn.flush()

    assert.equal(reconcileInterruptedTurns(db, hub), 1)
    const afterFirst = hub.replay(threadId, 0).length

    assert.equal(reconcileInterruptedTurns(db, hub), 0)
    assert.equal(hub.replay(threadId, 0).length, afterFirst)
  })

  it("leaves a thread stalled when the crash beat the first token", () => {
    const { db, hub, threadId } = fixture()

    // The gap reconcileInterruptedTurns cannot see: the question is recorded
    // and the turn is open, but no assistant message exists to be orphaned.
    appendUserMessage(db, hub, { threadId, text: "what is a manifold?" })
    hub.emit(threadId, {
      type: "turn.start",
      turnId: "trn_dead",
      prompt: "what is a manifold?",
    })

    assert.equal(reconcileInterruptedTurns(db, hub), 0)
    assert.equal(isStalled(db, threadId), true)
    assert.equal(lastTurnPrompt(db, threadId), "what is a manifold?")
  })

  it("re-runs what the tutor was told, not what the learner clicked", () => {
    const { db, hub, threadId } = fixture()

    // `advance` records the button but prompts with the queue instruction.
    appendUserMessage(db, hub, { threadId, text: "next" })
    hub.emit(threadId, {
      type: "turn.start",
      turnId: "trn_dead",
      prompt: "[the learner pressed Next] Deliver the next point in the queue.",
    })

    assert.equal(
      lastTurnPrompt(db, threadId),
      "[the learner pressed Next] Deliver the next point in the queue."
    )
  })

  it("falls back to the learner's message when no prompt was recorded", () => {
    const { db, hub, threadId } = fixture()

    appendUserMessage(db, hub, { threadId, text: "why does that hold?" })
    hub.emit(threadId, { type: "turn.start", turnId: "trn_old" })

    assert.equal(lastTurnPrompt(db, threadId), "why does that hold?")
  })

  it("treats a topic whose opening turn never landed as stalled", () => {
    const { db, threadId } = fixture()

    assert.equal(isStalled(db, threadId), true)
    assert.equal(
      lastTurnPrompt(db, threadId),
      null,
      "nothing to re-run — the caller opens the conversation instead"
    )
  })

  it("does not count an empty assistant message as a reply", () => {
    const { db, hub, threadId } = fixture()

    appendUserMessage(db, hub, { threadId, text: "go on" })
    // A provider error before the first token: a real message row, no prose.
    new AssistantTurn(db, hub, { threadId }).finish("error")

    assert.equal(isStalled(db, threadId), true)
  })

  it("is not stalled once the tutor has said something", () => {
    const { db, hub, threadId } = fixture()

    appendUserMessage(db, hub, { threadId, text: "go on" })
    const turn = new AssistantTurn(db, hub, { threadId })
    turn.delta("text", "A manifold is")
    // Interrupted mid-sentence still counts: the learner has an answer on
    // screen, and re-running would hand them the same paragraph twice.
    turn.finish("interrupted")

    assert.equal(isStalled(db, threadId), false)
  })

  it("recovers orphans across several threads", () => {
    const { db, hub, threadId } = fixture()
    const second = createThread(db, {
      workspaceId: createWorkspace(db, { dir: join(tmp, `ws-x${++counter}`) })
        .id,
      title: "Other",
    })

    for (const id of [threadId, second.id]) {
      hub.emit(id, { type: "turn.start", turnId: `trn_${id}` })
      const turn = new AssistantTurn(db, hub, { threadId: id })
      turn.delta("text", "partial")
      turn.flush()
    }

    assert.equal(reconcileInterruptedTurns(db, hub), 2)
    for (const id of [threadId, second.id]) {
      assert.equal(
        hub
          .replay(id, 0)
          .map((f) => f.event.type)
          .at(-1),
        "turn.end"
      )
    }
  })
})
