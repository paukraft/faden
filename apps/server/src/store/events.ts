import type { EventFrame, ThreadEvent } from "@workspace/contracts"
import { type Db, transact } from "../db/index.ts"
import { nowIso } from "../ids.ts"

interface EventRow {
  seq: number
  thread_id: string
  type: string
  payload: string
  created_at: string
}

const toFrame = (row: EventRow): EventFrame => ({
  type: "event",
  seq: row.seq,
  threadId: row.thread_id,
  at: row.created_at,
  event: JSON.parse(row.payload) as ThreadEvent,
})

/**
 * Persists an event and returns the frame to broadcast.
 *
 * Nothing reaches a client that is not in the database first — that is what
 * makes a mid-turn refresh or a server restart recoverable. `thread.last_seq`
 * is kept in step so a client can be told where "live" begins.
 */
export function appendEvent(
  db: Db,
  threadId: string,
  event: ThreadEvent,
  at: string = nowIso()
): EventFrame {
  return transact(db, () => {
    const info = db
      .prepare(
        `INSERT INTO event (thread_id, type, payload, created_at)
         VALUES (?, ?, ?, ?)`
      )
      .run(threadId, event.type, JSON.stringify(event), at)

    const seq = Number(info.lastInsertRowid)

    db.prepare(
      `UPDATE thread SET last_seq = ?, updated_at = ? WHERE id = ?`
    ).run(seq, at, threadId)

    return { type: "event", seq, threadId, at, event }
  })
}

/** Replay backlog for a reconnecting subscriber. `afterSeq` is exclusive. */
export function readEvents(
  db: Db,
  threadId: string,
  afterSeq: number,
  limit = 5000
): EventFrame[] {
  const rows = db
    .prepare(
      `SELECT seq, thread_id, type, payload, created_at
         FROM event
        WHERE thread_id = ? AND seq > ?
        ORDER BY seq
        LIMIT ?`
    )
    .all(threadId, afterSeq, limit) as unknown as EventRow[]
  return rows.map(toFrame)
}

export function lastSeq(db: Db, threadId: string): number {
  const row = db
    .prepare(`SELECT last_seq FROM thread WHERE id = ?`)
    .get(threadId) as { last_seq: number } | undefined
  return row?.last_seq ?? 0
}
