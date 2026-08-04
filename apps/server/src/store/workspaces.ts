import type {
  RoadmapEntry,
  TopicCategory,
  Workspace,
} from "@workspace/contracts"
import { isTopicCategory } from "@workspace/contracts"
import { mkdirSync } from "node:fs"
import { basename, resolve } from "node:path"
import type { Db } from "../db/index.ts"
import { newId, nowIso } from "../ids.ts"

interface WorkspaceRow {
  id: string
  dir: string
  title: string
  description: string
  category: string
  roadmap: string
  archived_at: string | null
  created_at: string
}

const toWorkspace = (row: WorkspaceRow): Workspace => ({
  id: row.id,
  dir: row.dir,
  title: row.title,
  description: row.description,
  category: isTopicCategory(row.category) ? row.category : null,
  roadmap: parseRoadmap(row.roadmap),
  archivedAt: row.archived_at,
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

const SELECT = `SELECT id, dir, title, description, category, roadmap, archived_at, created_at FROM workspace`

/**
 * A workspace is a directory of markdown — MISSION.md, NOTES.md,
 * learning-records/, lessons/ — exactly the layout that made irregular
 * multi-week sessions self-contained in the predecessor course. The directory
 * stays the source of truth for prose; this table only indexes it.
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
    // Both the tutor's to write, in the same call that replaces the stand-in
    // title — a course cannot be filed before anyone has said what it is.
    description: "",
    category: null,
    roadmap: [],
    // A topic is started out, not filed.
    archivedAt: null,
    createdAt: nowIso(),
  }

  db.prepare(
    `INSERT INTO workspace (id, dir, title, roadmap, created_at)
     VALUES (?, ?, ?, '[]', ?)`
  ).run(workspace.id, workspace.dir, workspace.title, workspace.createdAt)

  return workspace
}

/**
 * Renames the topic. The directory does not move: it is where a live Pi
 * session is working and what every artifact path was resolved against, and a
 * name is a label rather than an address.
 *
 * Title, description and category together, because they are read together and
 * are written by the one tool call — a topic that gained a name and kept the
 * previous course's line under it would be worse than one with no line, and the
 * same goes for the shelf it was filed on.
 */
export function setWorkspaceName(
  db: Db,
  workspaceId: string,
  name: { title: string; description: string; category: TopicCategory }
): void {
  db.prepare(
    `UPDATE workspace SET title = ?, description = ?, category = ? WHERE id = ?`
  ).run(name.title, name.description, name.category, workspaceId)
}

/**
 * Puts the topic away, or takes it back out.
 *
 * Writes a date rather than incrementing anything: filing a course twice is not
 * a thing that happens, and re-filing one should say when it was last put away
 * rather than when it first was.
 */
export function setWorkspaceArchived(
  db: Db,
  workspaceId: string,
  archived: boolean
): void {
  db.prepare(`UPDATE workspace SET archived_at = ? WHERE id = ?`).run(
    archived ? nowIso() : null,
    workspaceId
  )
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
