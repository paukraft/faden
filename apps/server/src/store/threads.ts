import type { ReasoningLevel, Thread } from "@workspace/contracts"
import type { Db } from "../db/index.ts"
import { newId, nowIso } from "../ids.ts"

interface ThreadRow {
  id: string
  workspace_id: string
  title: string
  current_lesson_id: string | null
  pointer_index: number
  pi_session_path: string | null
  model: string | null
  reasoning: string | null
  last_seq: number
  created_at: string
  updated_at: string
}

const toThread = (row: ThreadRow): Thread => ({
  id: row.id,
  workspaceId: row.workspace_id,
  title: row.title,
  currentLessonId: row.current_lesson_id,
  pointerIndex: row.pointer_index,
  piSessionPath: row.pi_session_path,
  model: row.model,
  reasoning: row.reasoning as ReasoningLevel | null,
  lastSeq: row.last_seq,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
})

const SELECT = `
  SELECT id, workspace_id, title, current_lesson_id, pointer_index,
         pi_session_path, model, reasoning, last_seq, created_at, updated_at
    FROM thread`

export function createThread(
  db: Db,
  input: { workspaceId: string; title?: string }
): Thread {
  const at = nowIso()
  const thread: Thread = {
    id: newId("thread"),
    workspaceId: input.workspaceId,
    title: input.title?.trim() || "Untitled",
    currentLessonId: null,
    pointerIndex: 0,
    piSessionPath: null,
    model: null,
    reasoning: null,
    lastSeq: 0,
    createdAt: at,
    updatedAt: at,
  }

  db.prepare(
    `INSERT INTO thread
       (id, workspace_id, title, current_lesson_id, pointer_index,
        pi_session_path, last_seq, created_at, updated_at)
     VALUES (?, ?, ?, NULL, 0, NULL, 0, ?, ?)`
  ).run(thread.id, thread.workspaceId, thread.title, at, at)

  return thread
}

export function getThread(db: Db, id: string): Thread | null {
  const row = db.prepare(`${SELECT} WHERE id = ?`).get(id) as
    ThreadRow | undefined
  return row ? toThread(row) : null
}

export function listThreads(db: Db, workspaceId: string): Thread[] {
  const rows = db
    .prepare(`${SELECT} WHERE workspace_id = ? ORDER BY created_at`)
    .all(workspaceId) as unknown as ThreadRow[]
  return rows.map(toThread)
}

/**
 * The server-authoritative queue position. Keeping this out of the model's head
 * is what stops a multi-turn tangent from losing the learner's place — the
 * failure that made "one point at a time" unreliable when it was only a prose
 * convention.
 */
export function setPointer(
  db: Db,
  threadId: string,
  input: { lessonId?: string | null; pointerIndex: number }
): void {
  if (input.lessonId === undefined) {
    db.prepare(
      `UPDATE thread SET pointer_index = ?, updated_at = ? WHERE id = ?`
    ).run(input.pointerIndex, nowIso(), threadId)
    return
  }
  db.prepare(
    `UPDATE thread
        SET current_lesson_id = ?, pointer_index = ?, updated_at = ?
      WHERE id = ?`
  ).run(input.lessonId, input.pointerIndex, nowIso(), threadId)
}

export function setPiSessionPath(
  db: Db,
  threadId: string,
  path: string | null
): void {
  db.prepare(
    `UPDATE thread SET pi_session_path = ?, updated_at = ? WHERE id = ?`
  ).run(path, nowIso(), threadId)
}

/**
 * Remembers the model the last turn ran on.
 *
 * The picker lives in the composer, so a choice made mid-conversation has to
 * outlive the page that made it — otherwise every reload silently reverts to
 * the default and the learner's next question runs on a model they didn't pick.
 */
export function setThreadModel(
  db: Db,
  threadId: string,
  input: { model?: string | undefined; reasoning?: ReasoningLevel | undefined }
): void {
  const fields: string[] = []
  const values: (string | null)[] = []
  if (input.model !== undefined) {
    fields.push("model = ?")
    values.push(input.model)
  }
  if (input.reasoning !== undefined) {
    fields.push("reasoning = ?")
    values.push(input.reasoning)
  }
  if (fields.length === 0) return

  db.prepare(
    `UPDATE thread SET ${fields.join(", ")}, updated_at = ? WHERE id = ?`
  ).run(...values, nowIso(), threadId)
}

export function setThreadTitle(db: Db, threadId: string, title: string): void {
  db.prepare(`UPDATE thread SET title = ?, updated_at = ? WHERE id = ?`).run(
    title,
    nowIso(),
    threadId
  )
}
