import type {
  Attachment,
  Message,
  MessageKind,
  MessageRole,
  MessageStatus,
} from "@workspace/contracts"
import type { Db } from "../db/index.ts"
import { newId, nowIso } from "../ids.ts"
import { attachmentsByMessage } from "./attachments.ts"

interface MessageRow {
  id: string
  thread_id: string
  turn_id: string | null
  ordinal: number
  role: string
  kind: string | null
  label: string | null
  status: string
  lesson_id: string | null
  point_id: string | null
  content: string
  thinking: string | null
  created_at: string
}

const toMessage = (
  row: MessageRow,
  attachments: Attachment[] = []
): Message => ({
  id: row.id,
  threadId: row.thread_id,
  turnId: row.turn_id,
  ordinal: row.ordinal,
  role: row.role as MessageRole,
  kind: row.kind as MessageKind | null,
  label: row.label,
  status: row.status as MessageStatus,
  lessonId: row.lesson_id,
  pointId: row.point_id,
  content: row.content,
  thinking: row.thinking,
  attachments,
  createdAt: row.created_at,
})

/** Joins a batch of rows to their attachments in one query. */
function hydrate(db: Db, rows: MessageRow[]): Message[] {
  const byMessage = attachmentsByMessage(
    db,
    rows.map((row) => row.id)
  )
  return rows.map((row) => toMessage(row, byMessage.get(row.id) ?? []))
}

const SELECT = `
  SELECT id, thread_id, turn_id, ordinal, role, kind, label, status, lesson_id,
         point_id, content, thinking, created_at
    FROM message`

export function createMessage(
  db: Db,
  input: {
    threadId: string
    role: MessageRole
    status: MessageStatus
    turnId?: string | null
    kind?: MessageKind | null
    lessonId?: string | null
    pointId?: string | null
    content?: string
  }
): Message {
  const row = db
    .prepare(
      `SELECT COALESCE(MAX(ordinal), -1) AS max FROM message WHERE thread_id = ?`
    )
    .get(input.threadId) as { max: number } | undefined

  const message: Message = {
    id: newId("message"),
    threadId: input.threadId,
    turnId: input.turnId ?? null,
    ordinal: (row?.max ?? -1) + 1,
    role: input.role,
    kind: input.kind ?? null,
    label: null,
    status: input.status,
    lessonId: input.lessonId ?? null,
    pointId: input.pointId ?? null,
    content: input.content ?? "",
    thinking: null,
    // Claimed by the caller once the row exists — an attachment references the
    // message it belongs to, so it cannot be bound before there is one.
    attachments: [],
    createdAt: nowIso(),
  }

  db.prepare(
    `INSERT INTO message
       (id, thread_id, turn_id, ordinal, role, kind, label, status, lesson_id,
        point_id, content, thinking, created_at)
     VALUES (?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, ?, NULL, ?)`
  ).run(
    message.id,
    message.threadId,
    message.turnId,
    message.ordinal,
    message.role,
    message.kind,
    message.status,
    message.lessonId,
    message.pointId,
    message.content,
    message.createdAt
  )

  return message
}

/**
 * Appends a coalesced token batch. Deltas are flushed on a short interval
 * rather than per token, which keeps writes cheap while bounding how much of a
 * turn a crash can cost.
 */
export function appendContent(
  db: Db,
  messageId: string,
  channel: "text" | "thinking",
  text: string
): void {
  const column = channel === "text" ? "content" : "thinking"
  db.prepare(
    `UPDATE message
        SET ${column} = COALESCE(${column}, '') || ?
      WHERE id = ?`
  ).run(text, messageId)
}

export function finalizeMessage(
  db: Db,
  messageId: string,
  input: {
    status: MessageStatus
    content?: string
    thinking?: string | null
    kind?: MessageKind | null
  }
): void {
  const current = getMessage(db, messageId)
  if (!current) return
  db.prepare(
    `UPDATE message SET status = ?, content = ?, thinking = ?, kind = ?
      WHERE id = ?`
  ).run(
    input.status,
    input.content ?? current.content,
    input.thinking ?? current.thinking,
    input.kind ?? current.kind,
    messageId
  )
}

/** What `advance` declared about this turn. Omitted fields are left alone. */
export function tagMessage(
  db: Db,
  messageId: string,
  input: {
    kind: MessageKind
    pointId?: string | null
    label?: string | null
    lessonId?: string | null
  }
): void {
  const fields = ["kind = ?"]
  const values: (string | null)[] = [input.kind]
  if (input.pointId !== undefined) {
    fields.push("point_id = ?")
    values.push(input.pointId)
  }
  if (input.label !== undefined) {
    fields.push("label = ?")
    values.push(input.label)
  }
  if (input.lessonId !== undefined) {
    fields.push("lesson_id = ?")
    values.push(input.lessonId)
  }

  db.prepare(`UPDATE message SET ${fields.join(", ")} WHERE id = ?`).run(
    ...values,
    messageId
  )
}

export function getMessage(db: Db, id: string): Message | null {
  const row = db.prepare(`${SELECT} WHERE id = ?`).get(id) as
    MessageRow | undefined
  return row ? hydrate(db, [row])[0]! : null
}

/**
 * One page of history, oldest-first within the page. `before` pages backwards
 * through a thread that is expected to grow without bound.
 */
export function listMessages(
  db: Db,
  threadId: string,
  options: { before?: number | null; limit?: number } = {}
): { messages: Message[]; nextBefore: number | null } {
  const limit = Math.min(Math.max(options.limit ?? 50, 1), 500)
  const before = options.before ?? null

  const rows = (before === null
    ? db
        .prepare(`${SELECT} WHERE thread_id = ? ORDER BY ordinal DESC LIMIT ?`)
        .all(threadId, limit)
    : db
        .prepare(
          `${SELECT} WHERE thread_id = ? AND ordinal < ?
              ORDER BY ordinal DESC LIMIT ?`
        )
        .all(threadId, before, limit)) as unknown as MessageRow[]

  const messages = hydrate(db, rows).reverse()
  const oldest = messages[0]
  const nextBefore =
    messages.length === limit && oldest && oldest.ordinal > 0
      ? oldest.ordinal
      : null

  return { messages, nextBefore }
}

/**
 * Whether the tutor has ever spoken in this thread.
 *
 * The one thing that distinguishes an opening turn from every other, and it
 * cannot be read off the verbatim window: that window is the tail, and a thread
 * whose tail is all learner messages is not necessarily a new one.
 */
export function hasAssistantTurn(db: Db, threadId: string): boolean {
  const row = db
    .prepare(`SELECT 1 FROM message WHERE thread_id = ? AND role = 'assistant'`)
    .get(threadId)
  return row !== undefined
}

/** Most recent `limit` messages, oldest-first — the verbatim context window. */
export function recentMessages(
  db: Db,
  threadId: string,
  limit: number
): Message[] {
  return listMessages(db, threadId, { limit }).messages
}

/**
 * Full-text retrieval over older turns. This is what lets a forever-thread work
 * without stuffing everything into context: the agent pulls back the specific
 * exchange it needs instead of relying on a summary of everything.
 */
export function searchMessages(
  db: Db,
  threadId: string,
  query: string,
  limit = 10
): Message[] {
  const trimmed = query.trim()
  if (!trimmed) return []

  // Quote each term so user prose cannot be read as FTS5 operator syntax.
  const match = trimmed
    .split(/\s+/)
    .map((term) => `"${term.replaceAll('"', "")}"`)
    .join(" OR ")

  const rows = db
    .prepare(
      `SELECT m.id, m.thread_id, m.turn_id, m.ordinal, m.role, m.kind, m.label,
              m.status, m.lesson_id, m.point_id, m.content, m.thinking,
              m.created_at
         FROM message_fts f
         JOIN message m ON m.id = f.message_id
        WHERE f.thread_id = ? AND message_fts MATCH ?
        ORDER BY bm25(message_fts) LIMIT ?`
    )
    .all(
      threadId,
      match,
      Math.min(Math.max(limit, 1), 50)
    ) as unknown as MessageRow[]

  return hydrate(db, rows)
}
