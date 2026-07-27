import type {
  CheckResult,
  CheckVerdict,
  WatchItem,
  WatchItemStatus,
} from "@workspace/contracts"
import type { Db } from "../db/index.ts"
import { newId, nowIso } from "../ids.ts"

interface CheckRow {
  id: string
  thread_id: string
  lesson_id: string | null
  check_ref: string
  verdict: string
  score: number
  notes: string | null
  created_at: string
}

const toCheckResult = (row: CheckRow): CheckResult => ({
  id: row.id,
  threadId: row.thread_id,
  lessonId: row.lesson_id,
  checkRef: row.check_ref,
  verdict: row.verdict as CheckVerdict,
  score: row.score,
  notes: row.notes,
  createdAt: row.created_at,
})

/**
 * Scores are recorded as data rather than left in prose, so the learning
 * record's score table is assembled rather than re-parsed, and so
 * check/verdict pairs are available later as spaced-repetition items.
 */
export function recordCheck(
  db: Db,
  input: {
    threadId: string
    lessonId?: string | null
    checkRef: string
    verdict: CheckVerdict
    score: number
    notes?: string | null
  }
): CheckResult {
  const result: CheckResult = {
    id: newId("check"),
    threadId: input.threadId,
    lessonId: input.lessonId ?? null,
    checkRef: input.checkRef,
    verdict: input.verdict,
    score: Math.min(Math.max(input.score, 0), 1),
    notes: input.notes ?? null,
    createdAt: nowIso(),
  }

  db.prepare(
    `INSERT INTO check_result
       (id, thread_id, lesson_id, check_ref, verdict, score, notes, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    result.id,
    result.threadId,
    result.lessonId,
    result.checkRef,
    result.verdict,
    result.score,
    result.notes,
    result.createdAt
  )

  return result
}

export function listCheckResults(
  db: Db,
  threadId: string,
  lessonId?: string | null
): CheckResult[] {
  const rows = (lessonId
    ? db
        .prepare(
          `SELECT * FROM check_result WHERE thread_id = ? AND lesson_id = ?
              ORDER BY created_at`
        )
        .all(threadId, lessonId)
    : db
        .prepare(
          `SELECT * FROM check_result WHERE thread_id = ? ORDER BY created_at`
        )
        .all(threadId)) as unknown as CheckRow[]
  return rows.map(toCheckResult)
}

interface WatchRow {
  id: string
  workspace_id: string
  skill: string
  note: string
  status: string
  hits: number
  last_seen_at: string
  created_at: string
}

const toWatchItem = (row: WatchRow): WatchItem => ({
  id: row.id,
  workspaceId: row.workspace_id,
  skill: row.skill,
  note: row.note,
  status: row.status as WatchItemStatus,
  hits: row.hits,
  lastSeenAt: row.last_seen_at,
  createdAt: row.created_at,
})

/**
 * Flags a recurring slip, or increments an existing one.
 *
 * The zero-counting off-by-one in the physics course recurred three times
 * across two lessons and was only caught because the tutor happened to
 * remember. Counting it makes that structural: a slip that keeps coming back
 * announces itself.
 */
export function flagWatchItem(
  db: Db,
  input: { workspaceId: string; skill: string; note: string }
): WatchItem {
  const at = nowIso()
  db.prepare(
    `INSERT INTO watch_item
       (id, workspace_id, skill, note, status, hits, last_seen_at, created_at)
     VALUES (?, ?, ?, ?, 'open', 1, ?, ?)
     ON CONFLICT (workspace_id, skill) DO UPDATE SET
       hits = watch_item.hits + 1,
       note = excluded.note,
       status = 'open',
       last_seen_at = excluded.last_seen_at`
  ).run(newId("watch"), input.workspaceId, input.skill, input.note, at, at)

  const row = db
    .prepare(`SELECT * FROM watch_item WHERE workspace_id = ? AND skill = ?`)
    .get(input.workspaceId, input.skill) as unknown as WatchRow
  return toWatchItem(row)
}

export function clearWatchItem(
  db: Db,
  workspaceId: string,
  skill: string
): void {
  db.prepare(
    `UPDATE watch_item SET status = 'cleared', last_seen_at = ?
      WHERE workspace_id = ? AND skill = ?`
  ).run(nowIso(), workspaceId, skill)
}

export function listWatchItems(
  db: Db,
  workspaceId: string,
  options: { openOnly?: boolean } = {}
): WatchItem[] {
  const rows = (options.openOnly
    ? db
        .prepare(
          `SELECT * FROM watch_item WHERE workspace_id = ? AND status = 'open'
              ORDER BY hits DESC, last_seen_at DESC`
        )
        .all(workspaceId)
    : db
        .prepare(
          `SELECT * FROM watch_item WHERE workspace_id = ?
              ORDER BY hits DESC, last_seen_at DESC`
        )
        .all(workspaceId)) as unknown as WatchRow[]
  return rows.map(toWatchItem)
}
