import type { Db } from "../db/index.ts"
import { finalizeMessage } from "../store/messages.ts"
import type { ThreadHub } from "./hub.ts"

import type { MessageKind } from "@workspace/contracts"

interface OrphanRow {
  id: string
  thread_id: string
  kind: string | null
  label: string | null
  content: string
  thinking: string | null
}

/**
 * Closes turns that were still streaming when the process died.
 *
 * A hard kill leaves the in-flight message at `status = 'streaming'` with no
 * turn behind it, which would render as a message that types forever. The
 * partial content is deliberately kept — it is real, the learner saw it — but the
 * turn is marked interrupted and the event log is closed out so that replay
 * describes a finished thread.
 *
 * Runs once at startup, before anything can subscribe.
 */
export function reconcileInterruptedTurns(db: Db, hub: ThreadHub): number {
  const orphans = db
    .prepare(
      `SELECT id, thread_id, kind, label, content, thinking
         FROM message
        WHERE role = 'assistant' AND status = 'streaming'
        ORDER BY thread_id, ordinal`
    )
    .all() as unknown as OrphanRow[]

  for (const orphan of orphans) {
    finalizeMessage(db, orphan.id, { status: "interrupted" })
    hub.emit(orphan.thread_id, {
      type: "message.end",
      messageId: orphan.id,
      status: "interrupted",
      kind: (orphan.kind as MessageKind | null) ?? null,
      label: orphan.label,
      content: orphan.content,
      thinking: orphan.thinking,
    })
  }

  for (const threadId of new Set(orphans.map((o) => o.thread_id))) {
    closeDanglingTurn(db, hub, threadId)
  }

  return orphans.length
}

/**
 * Whether the tutor owes a reply that never arrived.
 *
 * Read off the transcript rather than tracked, because everything that can
 * strand a turn leaves the same shape behind: a hard kill between recording the
 * learner's question and producing the first token, a provider that refused, a
 * session that could not start. All of them end with the learner having spoken
 * last. An empty thread counts too — that is a topic whose opening turn never
 * landed, and it is the one case with nothing on screen to explain itself.
 *
 * Assistant messages with no content are not replies: Pi emits one per tool-call
 * round, none of them reach the screen, and a turn that failed before its prose
 * is exactly one of those.
 *
 * Says nothing about whether a turn is running right now — the driver owns that,
 * and callers must check it too.
 */
export function isStalled(db: Db, threadId: string): boolean {
  const last = db
    .prepare(
      `SELECT role FROM message
        WHERE thread_id = ? AND (role = 'user' OR TRIM(content) <> '')
        ORDER BY ordinal DESC LIMIT 1`
    )
    .get(threadId) as { role: string } | undefined

  return !last || last.role === "user"
}

/**
 * The instruction to re-run, or null when this thread never got a turn away.
 *
 * Prefers what the tutor was actually told over what the learner wrote, which
 * are not the same thing for a stalled Next: the transcript holds the button
 * they pressed, and re-sending "next" as a sentence loses the queue instruction
 * it stood for. Threads whose `turn.start` predates that being recorded fall
 * back to the learner's own last message, which is right for everything else.
 */
export function lastTurnPrompt(db: Db, threadId: string): string | null {
  const start = db
    .prepare(
      `SELECT payload FROM event
        WHERE thread_id = ? AND type = 'turn.start'
        ORDER BY seq DESC LIMIT 1`
    )
    .get(threadId) as { payload: string } | undefined

  const recorded = start
    ? (JSON.parse(start.payload) as { prompt?: string }).prompt
    : undefined
  if (recorded) return recorded

  const message = db
    .prepare(
      `SELECT content FROM message
        WHERE thread_id = ? AND role = 'user'
        ORDER BY ordinal DESC LIMIT 1`
    )
    .get(threadId) as { content: string } | undefined

  return message?.content ?? null
}

/** Emits `turn.end` for a `turn.start` that never got one. */
function closeDanglingTurn(db: Db, hub: ThreadHub, threadId: string): void {
  const lastStart = db
    .prepare(
      `SELECT seq, payload FROM event
        WHERE thread_id = ? AND type = 'turn.start'
        ORDER BY seq DESC LIMIT 1`
    )
    .get(threadId) as { seq: number; payload: string } | undefined
  if (!lastStart) return

  const lastEnd = db
    .prepare(
      `SELECT seq FROM event
        WHERE thread_id = ? AND type = 'turn.end'
        ORDER BY seq DESC LIMIT 1`
    )
    .get(threadId) as { seq: number } | undefined

  if (lastEnd && lastEnd.seq > lastStart.seq) return

  const { turnId } = JSON.parse(lastStart.payload) as { turnId: string }
  hub.emit(threadId, { type: "turn.end", turnId, reason: "error" })
}
