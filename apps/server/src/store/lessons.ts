import type {
  LessonCheck,
  LessonPlan,
  LessonPoint,
  LessonStatus,
} from "@workspace/contracts"
import type { Db } from "../db/index.ts"
import { newId, nowIso } from "../ids.ts"

interface LessonRow {
  id: string
  workspace_id: string
  slug: string
  title: string
  stage: string | null
  status: string
  points: string
  checks: string
  created_at: string
}

const toLesson = (row: LessonRow): LessonPlan => ({
  id: row.id,
  workspaceId: row.workspace_id,
  slug: row.slug,
  title: row.title,
  stage: row.stage,
  status: row.status as LessonStatus,
  points: JSON.parse(row.points) as LessonPoint[],
  checks: JSON.parse(row.checks) as LessonCheck[],
  createdAt: row.created_at,
})

const SELECT = `
  SELECT id, workspace_id, slug, title, stage, status, points, checks, created_at
    FROM lesson_plan`

export function createLessonPlan(
  db: Db,
  input: {
    workspaceId: string
    slug: string
    title: string
    stage?: string | null
    points: LessonPoint[]
    checks: LessonCheck[]
  }
): LessonPlan {
  const lesson: LessonPlan = {
    id: newId("lesson"),
    workspaceId: input.workspaceId,
    slug: input.slug,
    title: input.title,
    stage: input.stage ?? null,
    status: "planned",
    points: input.points,
    checks: input.checks,
    createdAt: nowIso(),
  }

  db.prepare(
    `INSERT INTO lesson_plan
       (id, workspace_id, slug, title, stage, status, points, checks, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT (workspace_id, slug) DO UPDATE SET
       title = excluded.title,
       stage = excluded.stage,
       points = excluded.points,
       checks = excluded.checks`
  ).run(
    lesson.id,
    lesson.workspaceId,
    lesson.slug,
    lesson.title,
    lesson.stage,
    lesson.status,
    JSON.stringify(lesson.points),
    JSON.stringify(lesson.checks),
    lesson.createdAt
  )

  // The upsert may have targeted an existing row, so read back the truth.
  return getLessonBySlug(db, input.workspaceId, input.slug) ?? lesson
}

export function getLesson(db: Db, id: string): LessonPlan | null {
  const row = db.prepare(`${SELECT} WHERE id = ?`).get(id) as
    LessonRow | undefined
  return row ? toLesson(row) : null
}

export function getLessonBySlug(
  db: Db,
  workspaceId: string,
  slug: string
): LessonPlan | null {
  const row = db
    .prepare(`${SELECT} WHERE workspace_id = ? AND slug = ?`)
    .get(workspaceId, slug) as LessonRow | undefined
  return row ? toLesson(row) : null
}

export function listLessons(db: Db, workspaceId: string): LessonPlan[] {
  const rows = db
    .prepare(`${SELECT} WHERE workspace_id = ? ORDER BY slug`)
    .all(workspaceId) as unknown as LessonRow[]
  return rows.map(toLesson)
}

export function setLessonStatus(
  db: Db,
  lessonId: string,
  status: LessonStatus
): void {
  db.prepare(`UPDATE lesson_plan SET status = ? WHERE id = ?`).run(
    status,
    lessonId
  )
}
