import type { LessonStatus, RoadmapEntry } from "@workspace/contracts"
import { type Db, transact } from "../db/index.ts"
import { getLesson, setLessonStatus } from "../store/lessons.ts"
import { getMessage } from "../store/messages.ts"
import { dropSources } from "../store/sources.ts"
import { getThread, setPointer } from "../store/threads.ts"
import { setRoadmap } from "../store/workspaces.ts"
import type { ThreadHub } from "./hub.ts"

/**
 * Cutting a thread back to one of the learner's messages.
 *
 * The learner edited something they said, so everything the tutor did on the
 * strength of the original is no longer true: not just the replies, but the
 * queue position they moved, the figures they published and the answers they
 * scored. Deleting the messages and leaving the rest would give the tutor a
 * lesson state that no conversation explains — which is exactly the drift this
 * whole substrate exists to prevent.
 *
 * So a rewind is defined against the event log rather than against the tables:
 * rows the removed turns created are deleted, and everything derived — the
 * pointer, the roadmap, lesson statuses — is restored to what the log says it
 * was at the boundary. The log itself is untouched, because it is append-only;
 * `thread.rewound` is the entry that says the rows are gone, so a client
 * replaying from zero folds the removal exactly where a live one saw it.
 *
 * Two things deliberately survive: the workspace markdown (mission, notes,
 * glossary, learning records) and the watch-list. Those are the learner's own
 * durable state rather than transcript, they are hand-editable by design, and a
 * record of a lesson that really was taught does not stop being true because
 * the conversation was rewound past it. Attachment bytes and artifact sources
 * also stay on disk; nothing points at them, and the next version written to
 * that slug overwrites the file.
 */

export interface Rewind {
  /** The edited message. Deleted by the time this returns. */
  messageId: string
  /** First ordinal removed — everything from here on is gone. */
  fromOrdinal: number
  /** Ordinals removed, the edited message included. */
  removed: number
}

/**
 * Deletes `messageId` and everything after it, restoring the state the removed
 * turns changed. Throws if the message is not one of the learner's own on this
 * thread — a rewind is only offered where an edit makes sense.
 *
 * The caller must have checked that no turn is running, and must replace the
 * tutor's context window afterwards: this leaves the database consistent, not
 * the model's memory.
 */
export function rewindThread(
  db: Db,
  hub: ThreadHub,
  input: { threadId: string; messageId: string }
): Rewind {
  const { threadId, messageId } = input
  const thread = getThread(db, threadId)
  if (!thread) throw new Error(`Unknown thread: ${threadId}`)

  const target = getMessage(db, messageId)
  if (!target || target.threadId !== threadId) {
    throw new Error(`No message ${messageId} on this thread`)
  }
  if (target.role !== "user") {
    throw new Error("Only your own messages can be edited")
  }

  return transact(db, () => {
    const boundary = boundarySeq(db, threadId, target.id, target.turnId)
    const at = target.createdAt
    const turnIds = removedTurnIds(db, threadId, target.ordinal)

    // Uploads on the edited message go back to unclaimed, so the edit can send
    // the same files again rather than making the learner re-pick a photo they
    // are not changing. Ones on later messages go with their message.
    db.prepare(
      `UPDATE attachment SET message_id = NULL WHERE message_id = ?`
    ).run(target.id)

    const removed = db
      .prepare(`DELETE FROM message WHERE thread_id = ? AND ordinal >= ?`)
      .run(threadId, target.ordinal).changes

    dropArtifacts(db, threadId, turnIds)
    // Citations belong to the turn that made them, and that turn is gone.
    dropSources(db, turnIds)
    dropCheckResults(db, threadId, boundary)

    restoreLessons(db, thread.workspaceId, threadId, boundary, at)
    restoreRoadmap(db, thread.workspaceId, threadId, boundary)
    restorePointer(db, threadId, boundary)

    hub.emit(threadId, {
      type: "thread.rewound",
      messageId,
      fromOrdinal: target.ordinal,
    })

    return { messageId, fromOrdinal: target.ordinal, removed: Number(removed) }
  })
}

/**
 * The first event of the turn being rewound to — where "after" begins.
 *
 * The learner's message is recorded before the turn is announced, so its
 * `message.start` is the earlier of the two and the true edge. A message with
 * no events behind it cannot have produced any consequences either, so the
 * boundary sits past the end of the log and only the rows are removed.
 */
function boundarySeq(
  db: Db,
  threadId: string,
  messageId: string,
  turnId: string | null
): number {
  const row = db
    .prepare(
      `SELECT MIN(seq) AS seq FROM event
        WHERE thread_id = ?
          AND ((type = 'message.start'
                AND json_extract(payload, '$.messageId') = ?)
            OR (type = 'turn.start'
                AND json_extract(payload, '$.turnId') = ?))`
    )
    .get(threadId, messageId, turnId ?? "") as
    { seq: number | null } | undefined

  return row?.seq ?? Number.MAX_SAFE_INTEGER
}

/** Every turn with a message at or after the cut — the turns being removed. */
function removedTurnIds(
  db: Db,
  threadId: string,
  fromOrdinal: number
): string[] {
  const rows = db
    .prepare(
      `SELECT DISTINCT turn_id FROM message
        WHERE thread_id = ? AND ordinal >= ? AND turn_id IS NOT NULL`
    )
    .all(threadId, fromOrdinal) as unknown as { turn_id: string }[]
  return rows.map((row) => row.turn_id)
}

/**
 * Unpublishes what the removed turns built.
 *
 * Versions are append-only while a thread runs forwards, so dropping the ones a
 * removed turn wrote leaves the artifact exactly as the surviving conversation
 * left it — and an artifact whose every version has gone never existed at all.
 */
function dropArtifacts(db: Db, threadId: string, turnIds: string[]): void {
  if (turnIds.length === 0) return
  const holes = turnIds.map(() => "?").join(", ")

  db.prepare(`DELETE FROM artifact_version WHERE turn_id IN (${holes})`).run(
    ...turnIds
  )
  db.prepare(`DELETE FROM artifact_showing WHERE turn_id IN (${holes})`).run(
    ...turnIds
  )

  // A surviving turn can only show a version older than itself, so this is a
  // belt-and-braces sweep rather than the common case.
  db.prepare(
    `DELETE FROM artifact_showing
      WHERE NOT EXISTS (
        SELECT 1 FROM artifact_version v
         WHERE v.artifact_id = artifact_showing.artifact_id
           AND v.version = artifact_showing.version)`
  ).run()

  // Cascades to that artifact's remaining showings.
  db.prepare(
    `DELETE FROM artifact
      WHERE thread_id = ?
        AND NOT EXISTS (
          SELECT 1 FROM artifact_version v WHERE v.artifact_id = artifact.id)`
  ).run(threadId)

  db.prepare(
    `UPDATE artifact
        SET current_version = COALESCE(
              (SELECT MAX(version) FROM artifact_version v
                WHERE v.artifact_id = artifact.id), 0)
      WHERE thread_id = ?`
  ).run(threadId)
}

/**
 * Un-scores the answers the removed turns marked.
 *
 * By the event that announced each score rather than by when it was written: a
 * check recorded in the same millisecond as the message being edited belongs to
 * whichever turn the log puts it in, and only the log knows which.
 */
function dropCheckResults(db: Db, threadId: string, boundary: number): void {
  db.prepare(
    `DELETE FROM check_result
      WHERE thread_id = ?
        AND id IN (
          SELECT json_extract(payload, '$.checkResultId') FROM event
           WHERE thread_id = ? AND seq >= ? AND type = 'check.recorded')`
  ).run(threadId, threadId, boundary)
}

/**
 * Un-plans and un-starts the lessons the removed turns were responsible for.
 *
 * A lesson written by a removed turn goes with it. One that already existed but
 * was started or finished after the cut keeps its points — it was planned by a
 * conversation that still exists — and goes back to the status the log last
 * recorded for it.
 */
function restoreLessons(
  db: Db,
  workspaceId: string,
  threadId: string,
  boundary: number,
  at: string
): void {
  // A lesson the surviving conversation already taught from is kept whatever
  // its timestamp says: planning and teaching can land in the same millisecond,
  // and the log is the stronger evidence of the two.
  db.prepare(
    `DELETE FROM lesson_plan
      WHERE workspace_id = ? AND created_at >= ?
        AND id NOT IN (
          SELECT json_extract(payload, '$.lessonId') FROM event
           WHERE thread_id = ? AND seq < ? AND type = 'lesson.started')`
  ).run(workspaceId, at, threadId, boundary)

  const touched = db
    .prepare(
      `SELECT DISTINCT json_extract(payload, '$.lessonId') AS lesson_id
         FROM event
        WHERE thread_id = ? AND seq >= ?
          AND type IN ('lesson.started', 'lesson.finished')`
    )
    .all(threadId, boundary) as unknown as { lesson_id: string | null }[]

  for (const { lesson_id: lessonId } of touched) {
    if (!lessonId || !getLesson(db, lessonId)) continue
    setLessonStatus(
      db,
      lessonId,
      statusBefore(db, threadId, boundary, lessonId)
    )
  }
}

/** What the log last said about a lesson before the cut. */
function statusBefore(
  db: Db,
  threadId: string,
  boundary: number,
  lessonId: string
): LessonStatus {
  const row = db
    .prepare(
      `SELECT type FROM event
        WHERE thread_id = ? AND seq < ?
          AND type IN ('lesson.started', 'lesson.finished')
          AND json_extract(payload, '$.lessonId') = ?
        ORDER BY seq DESC LIMIT 1`
    )
    .get(threadId, boundary, lessonId) as { type: string } | undefined

  if (!row) return "planned"
  return row.type === "lesson.finished" ? "done" : "active"
}

/**
 * The horizon as it was.
 *
 * Only touched when a removed turn actually reset it: the roadmap belongs to
 * the workspace, and rewinding one thread must not blank a course nothing in
 * this cut ever set.
 */
function restoreRoadmap(
  db: Db,
  workspaceId: string,
  threadId: string,
  boundary: number
): void {
  const changed = db
    .prepare(
      `SELECT 1 FROM event
        WHERE thread_id = ? AND seq >= ? AND type = 'roadmap.set' LIMIT 1`
    )
    .get(threadId, boundary)
  if (!changed) return

  const previous = db
    .prepare(
      `SELECT payload FROM event
        WHERE thread_id = ? AND seq < ? AND type = 'roadmap.set'
        ORDER BY seq DESC LIMIT 1`
    )
    .get(threadId, boundary) as { payload: string } | undefined

  setRoadmap(
    db,
    workspaceId,
    previous
      ? (JSON.parse(previous.payload) as { entries: RoadmapEntry[] }).entries
      : []
  )
}

/**
 * The queue position as it was.
 *
 * Three events move it — a point delivered, a lesson started, a lesson closed —
 * so the last of those before the cut is the whole answer. None means the
 * thread had not started teaching yet, which is where it goes back to.
 */
function restorePointer(db: Db, threadId: string, boundary: number): void {
  const row = db
    .prepare(
      `SELECT type, payload FROM event
        WHERE thread_id = ? AND seq < ?
          AND type IN ('pointer.moved', 'lesson.started', 'lesson.finished')
        ORDER BY seq DESC LIMIT 1`
    )
    .get(threadId, boundary) as { type: string; payload: string } | undefined

  if (!row) {
    setPointer(db, threadId, { lessonId: null, pointerIndex: 0 })
    return
  }

  const payload = JSON.parse(row.payload) as {
    lessonId: string | null
    pointerIndex?: number
  }

  if (row.type === "lesson.finished") {
    setPointer(db, threadId, { lessonId: null, pointerIndex: 0 })
    return
  }

  setPointer(db, threadId, {
    lessonId: payload.lessonId,
    pointerIndex:
      row.type === "lesson.started" ? 0 : (payload.pointerIndex ?? 0),
  })
}
