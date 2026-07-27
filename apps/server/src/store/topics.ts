import type {
  ArtifactWithVersions,
  LessonPlan,
  RoadmapEntry,
  TopicDetailResponse,
  TopicSummary,
} from "@workspace/contracts"
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { resolve } from "node:path"
import { transact, type Db } from "../db/index.ts"
import { WORKSPACE_FILES, extractSection } from "../workspace/files.ts"
import {
  listArtifactShowings,
  listArtifactVersions,
  listArtifacts,
} from "./artifacts.ts"
import { listLessons } from "./lessons.ts"
import { listWatchItems } from "./teaching.ts"
import { createThread, getThread, listThreads } from "./threads.ts"
import { createWorkspace, getWorkspace, listWorkspaces } from "./workspaces.ts"

/**
 * A topic is a workspace and the one forever-thread that runs on it.
 *
 * The split exists for good reasons on the server — a workspace is a directory
 * of markdown that outlives this app, a thread is a conversation — but a learner
 * never has two conversations about one subject, so every client would have to
 * rejoin the two on every load. This is that join, done once.
 */

/**
 * MISSION.md's opening statement of purpose, if it has one.
 *
 * Only that one file — the topic list calls this per row, and reading every
 * learning record to print a subtitle would be absurd.
 */
export function readGoal(dir: string): string | null {
  let mission: string | null
  try {
    mission = readFileSync(resolve(dir, WORKSPACE_FILES.mission), "utf8")
  } catch {
    return null
  }

  const section =
    extractSection(mission, /why|purpose|goal|mission/i) ??
    // Fall back to the prose under the title, which is where a hand-written
    // mission usually puts it.
    mission?.replace(/^#.*$/m, "").trim()

  // A stub mission is written for every new topic, so the first real line has
  // to be found past the prompts left in it for the tutor.
  const line = section
    ?.split("\n")
    .map((text) => text.trim())
    .find((text) => text.length > 0 && !text.startsWith("<!--"))

  return line?.replace(/^[-*>\s]+/, "").trim() || null
}

function summarize(db: Db, threadId: string): TopicSummary | null {
  const thread = getThread(db, threadId)
  if (!thread) return null
  const workspace = getWorkspace(db, thread.workspaceId)
  if (!workspace) return null

  const lessons = listLessons(db, workspace.id)
  const done = lessons.filter((lesson) => lesson.status === "done")

  // Points covered in finished lessons, plus however far into the current one
  // the pointer has reached. Deliberately not a fraction of the roadmap: only
  // the lesson being taught has points at all, so a denominator would be a
  // guess that changes every time a lesson is written.
  const pointsDone =
    done.reduce((total, lesson) => total + lesson.points.length, 0) +
    (thread.currentLessonId ? thread.pointerIndex : 0)

  const current = thread.currentLessonId
    ? lessons.find((lesson) => lesson.id === thread.currentLessonId)
    : undefined
  const index = current
    ? workspace.roadmap.findIndex((entry) => entry.slug === current.slug)
    : -1

  return {
    id: thread.id,
    workspaceId: workspace.id,
    title: workspace.title,
    goal: readGoal(workspace.dir),
    // Falls back to counting finished lessons when the current one is not on
    // the roadmap — an improvised lesson should still say where you are.
    lessonNumber: current ? (index >= 0 ? index + 1 : done.length + 1) : null,
    lessonCount: Math.max(workspace.roadmap.length, lessons.length),
    pointsDone,
    updatedAt: thread.updatedAt,
  }
}

/** Newest activity first, which is the order they are picked back up in. */
export function listTopics(db: Db): TopicSummary[] {
  return listWorkspaces(db)
    .flatMap((workspace) => listThreads(db, workspace.id).slice(0, 1))
    .flatMap((thread) => summarize(db, thread.id) ?? [])
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
}

export function getTopic(db: Db, threadId: string): TopicDetailResponse | null {
  const topic = summarize(db, threadId)
  const thread = getThread(db, threadId)
  if (!topic || !thread) return null
  const workspace = getWorkspace(db, thread.workspaceId)
  if (!workspace) return null

  const artifacts: ArtifactWithVersions[] = listArtifacts(db, threadId).map(
    (artifact) => ({
      ...artifact,
      versions: listArtifactVersions(db, artifact),
    })
  )

  return {
    topic,
    thread,
    workspace,
    roadmap: workspace.roadmap,
    lessons: inRoadmapOrder(listLessons(db, workspace.id), workspace.roadmap),
    artifacts,
    showings: listArtifactShowings(db, threadId),
    watchItems: listWatchItems(db, workspace.id),
  }
}

/**
 * Lesson order is the roadmap's, with anything improvised appended.
 *
 * Lessons are stored by slug, and slugs are only numbered because the tutor
 * chose to number them — a just-in-time detour on trigonometry has no number
 * and would sort wherever its name fell.
 */
function inRoadmapOrder(
  lessons: LessonPlan[],
  roadmap: RoadmapEntry[]
): LessonPlan[] {
  const position = new Map(roadmap.map((entry, index) => [entry.slug, index]))
  return [...lessons].sort((a, b) => {
    const left = position.get(a.slug) ?? Number.MAX_SAFE_INTEGER
    const right = position.get(b.slug) ?? Number.MAX_SAFE_INTEGER
    return left - right || a.slug.localeCompare(b.slug)
  })
}

/** Filesystem-safe directory name for a topic title. */
function dirSlug(title: string): string {
  return (
    title
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 60) || "topic"
  )
}

/**
 * Headings and nothing else.
 *
 * The blanks are the tutor's to fill in from the intake conversation, and the
 * notes to it are HTML comments so an unfilled section reads as empty rather
 * than as a sentence the learner never said.
 */
const MISSION_TEMPLATE = (title: string, goal: string | undefined) =>
  [
    `# ${title}`,
    "",
    "## Why",
    "",
    goal?.trim() ?? "<!-- Ask them, then write it here in their words. -->",
    "",
    "## Ground rules",
    "",
    "<!-- Pacing and style preferences, as they emerge. -->",
    "",
    "## Roadmap",
    "",
    "<!-- Mirror set_roadmap here once the course has a shape. -->",
    "",
    "## Status",
    "",
    "Not started.",
    "",
  ].join("\n")

/**
 * Starts a topic: directory, mission file, workspace row and thread.
 *
 * The mission file is a stub rather than a finished document — the tutor's
 * first job is the intake conversation, and a mission written by a form is
 * exactly the generic starting point the whole system exists to avoid.
 */
export function createTopic(
  db: Db,
  input: { title: string; goal?: string | undefined; workspacesDir: string }
): TopicSummary {
  const title = input.title.trim() || "Untitled"
  const dir = resolve(input.workspacesDir, dirSlug(title))

  const workspace = createWorkspace(db, { dir, title })
  const thread = createThread(db, { workspaceId: workspace.id, title })

  const mission = resolve(dir, WORKSPACE_FILES.mission)
  if (!existsSync(mission)) {
    writeFileSync(mission, MISSION_TEMPLATE(title, input.goal), "utf8")
  }

  const summary = summarize(db, thread.id)
  if (!summary) throw new Error("Topic vanished immediately after creation")
  return summary
}

/**
 * Ends a topic: rows, notes, sessions and artifact sources all go.
 *
 * A topic is the only thing a learner ever named, so abandoning one has to take
 * everything that was written for it — a workspace directory of markdown nobody
 * will open again, and `.tsx` under the artifacts app that would otherwise be
 * compiled forever for a subject that no longer exists. Half a deletion is worse
 * than none: it leaves the litter and loses the thread that explains it.
 *
 * The row goes first. Everything below it cascades in the same transaction, and
 * a file that survives a failed unlink is only orphaned, where a row pointing at
 * a directory that is already gone is a topic that cannot be opened or removed.
 *
 * Caller's job to stop the tutor on this thread first — a Pi session still
 * writing into a directory being removed puts it straight back.
 */
export function deleteTopic(
  db: Db,
  threadId: string,
  options: { artifactsSrcDir: string }
): boolean {
  const thread = getThread(db, threadId)
  if (!thread) return false
  const workspace = getWorkspace(db, thread.workspaceId)
  if (!workspace) return false

  // Read while the rows are still there: the directories are not derivable
  // afterwards, and the artifacts one is namespaced by a slug the artifact rows
  // are the only record of.
  const threads = listThreads(db, workspace.id)
  const artifactDirs = (
    db
      .prepare(
        `SELECT DISTINCT topic FROM artifact
          WHERE thread_id IN (SELECT id FROM thread WHERE workspace_id = ?)`
      )
      .all(workspace.id) as unknown as { topic: string }[]
  )
    .map((row) => row.topic)
    .filter((topic) => topic.length > 0)
    .map((topic) => resolve(options.artifactsSrcDir, topic))

  transact(db, () => {
    db.prepare(`DELETE FROM workspace WHERE id = ?`).run(workspace.id)
  })

  for (const dir of [
    workspace.dir,
    ...threads.flatMap((one) => one.piSessionPath ?? []),
    ...artifactDirs,
  ]) {
    // The learner's own directory: they may well have tidied it themselves, and
    // a missing one is the outcome asked for.
    rmSync(dir, { recursive: true, force: true })
  }

  return true
}
