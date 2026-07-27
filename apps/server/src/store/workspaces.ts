import type { RoadmapEntry, Workspace } from "@workspace/contracts"
import { mkdirSync } from "node:fs"
import { basename, resolve } from "node:path"
import type { Db } from "../db/index.ts"
import { newId, nowIso } from "../ids.ts"

interface WorkspaceRow {
  id: string
  dir: string
  title: string
  roadmap: string
  created_at: string
}

const toWorkspace = (row: WorkspaceRow): Workspace => ({
  id: row.id,
  dir: row.dir,
  title: row.title,
  roadmap: parseRoadmap(row.roadmap),
  createdAt: row.created_at,
})

/** Hand-editable state, so a malformed roadmap loses the horizon, not the topic. */
function parseRoadmap(json: string): RoadmapEntry[] {
  try {
    const parsed: unknown = JSON.parse(json)
    return Array.isArray(parsed) ? (parsed as RoadmapEntry[]) : []
  } catch {
    return []
  }
}

const SELECT = `SELECT id, dir, title, roadmap, created_at FROM workspace`

/**
 * A workspace is a directory of markdown — MISSION.md, NOTES.md,
 * learning-records/, lessons/ — exactly the layout that made irregular
 * multi-week sessions self-contained in `/dev/learn`. The directory stays the
 * source of truth for prose; this table only indexes it.
 */
export function createWorkspace(
  db: Db,
  input: { dir: string; title?: string }
): Workspace {
  const dir = resolve(input.dir)
  mkdirSync(dir, { recursive: true })

  const existing = db.prepare(`${SELECT} WHERE dir = ?`).get(dir) as
    WorkspaceRow | undefined
  if (existing) return toWorkspace(existing)

  const workspace: Workspace = {
    id: newId("workspace"),
    dir,
    title: input.title?.trim() || basename(dir),
    roadmap: [],
    createdAt: nowIso(),
  }

  db.prepare(
    `INSERT INTO workspace (id, dir, title, roadmap, created_at)
     VALUES (?, ?, ?, '[]', ?)`
  ).run(workspace.id, workspace.dir, workspace.title, workspace.createdAt)

  return workspace
}

/** Replaces the roadmap wholesale — revising a course means restating it. */
export function setRoadmap(
  db: Db,
  workspaceId: string,
  entries: RoadmapEntry[]
): void {
  db.prepare(`UPDATE workspace SET roadmap = ? WHERE id = ?`).run(
    JSON.stringify(entries),
    workspaceId
  )
}

export function listWorkspaces(db: Db): Workspace[] {
  const rows = db
    .prepare(`${SELECT} ORDER BY created_at`)
    .all() as unknown as WorkspaceRow[]
  return rows.map(toWorkspace)
}

export function getWorkspace(db: Db, id: string): Workspace | null {
  const row = db.prepare(`${SELECT} WHERE id = ?`).get(id) as
    WorkspaceRow | undefined
  return row ? toWorkspace(row) : null
}
