import type {
  ArtifactWithVersions,
  LessonPlan,
  RoadmapEntry,
  TopicDetailResponse,
  TopicSummary,
  TopicUsage,
} from "@workspace/contracts"
import { NO_TOPIC_USAGE } from "@workspace/contracts"
import {
  existsSync,
  readFileSync,
  rmSync,
  rmdirSync,
  writeFileSync,
} from "node:fs"
import { resolve } from "node:path"
import { transact, type Db } from "../db/index.ts"
import { WORKSPACE_FILES, extractSection } from "../workspace/files.ts"
import {
  listArtifactShowings,
  listArtifactVersions,
  listArtifacts,
  slugify,
} from "./artifacts.ts"
import { listLessons } from "./lessons.ts"
import { listSources } from "./sources.ts"
import { listWatchItems } from "./teaching.ts"
import { createThread, getThread, listThreads } from "./threads.ts"
import { topicUsage, usageByThread } from "./usage.ts"
import {
  createWorkspace,
  getWorkspace,
  listWorkspaces,
  setWorkspaceArchived,
} from "./workspaces.ts"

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

/**
 * `usage` is passed in only by the list, which fetches every topic's totals in
 * one query. On its own a summary looks up its own — a single row's worth.
 */
function summarize(
  db: Db,
  threadId: string,
  usage?: TopicUsage
): TopicSummary | null {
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
    description: workspace.description || null,
    category: workspace.category,
    goal: readGoal(workspace.dir),
    // Falls back to counting finished lessons when the current one is not on
    // the roadmap — an improvised lesson should still say where you are.
    lessonNumber: current ? (index >= 0 ? index + 1 : done.length + 1) : null,
    lessonCount: Math.max(workspace.roadmap.length, lessons.length),
    lessonsDone: done.length,
    pointsDone,
    archivedAt: workspace.archivedAt,
    usage: usage ?? topicUsage(db, thread.id),
    updatedAt: thread.updatedAt,
  }
}

/**
 * Puts a topic away, or takes it back out, and says how the row reads now.
 *
 * Takes the thread id because that is what a topic is called everywhere a
 * client can see, and files the workspace behind it — the subject is what gets
 * put away, not the conversation about it.
 */
export function setTopicArchived(
  db: Db,
  threadId: string,
  archived: boolean
): TopicSummary | null {
  const thread = getThread(db, threadId)
  if (!thread) return null
  setWorkspaceArchived(db, thread.workspaceId, archived)
  return summarize(db, threadId)
}

/** Newest activity first, which is the order they are picked back up in. */
export function listTopics(db: Db): TopicSummary[] {
  const usage = usageByThread(db)
  return listWorkspaces(db)
    .flatMap((workspace) => listThreads(db, workspace.id).slice(0, 1))
    .flatMap(
      (thread) =>
        summarize(db, thread.id, usage.get(thread.id) ?? NO_TOPIC_USAGE) ?? []
    )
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
    sources: listSources(db, threadId),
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
  return slugify(title) || "topic"
}

/**
 * A name to go on with until the tutor picks a real one.
 *
 * What the learner types to start a topic is a description — "i want to
 * understand how satellites stay up" — and the tutor replaces it with a name
 * in its opening turn. But the directory has to be created now and the sidebar
 * has to show a row now, so the opening of what they wrote stands in until
 * `name_topic` arrives, which is a good deal more recognisable than "Untitled".
 */
function provisionalTitle(intro: string): string {
  const line = intro
    .split("\n")
    .map((text) => text.trim())
    .find((text) => text.length > 0)
  if (!line) return "New topic"
  if (line.length <= 48) return line
  // Cut at a word rather than mid-syllable; the ellipsis says it is a stand-in.
  return `${line.slice(0, 48).replace(/\s+\S*$/, "")}…`
}

/**
 * A directory of this topic's own, even when the title is one it shares.
 *
 * Two topics called "Physics" slug the same, and `createWorkspace` hands back
 * the row that already owns a directory rather than making a second — so
 * without this the newer topic quietly moves into the older one's notes,
 * lessons and artifact namespace, and disappears from the list, which shows
 * one thread per workspace. A directory left behind counts as taken too: it
 * still holds the markdown of whoever wrote it.
 */
function freeDir(db: Db, workspacesDir: string, title: string): string {
  const base = dirSlug(title)
  for (let n = 1; n <= 999; n++) {
    const dir = resolve(workspacesDir, n === 1 ? base : `${base}-${n}`)
    const claimed = db.prepare(`SELECT 1 FROM workspace WHERE dir = ?`).get(dir)
    if (!claimed && !existsSync(dir)) return dir
  }
  throw new Error(`No free directory for "${title}" under ${workspacesDir}`)
}

/**
 * Headings and nothing else.
 *
 * The blanks are the tutor's to fill in from what the learner typed to open the
 * topic, and the notes to it are HTML comments so an unfilled section reads as
 * empty rather than as a sentence the learner never said.
 */
const MISSION_TEMPLATE = (title: string) =>
  [
    `# ${title}`,
    "",
    "## Why",
    "",
    "<!-- Their opening message, in their words. Ask only what it left open. -->",
    "",
    "## Ground rules",
    "",
    "<!-- Pacing and style preferences, as they emerge. The ones that would " +
      "hold in any subject belong in the Passport instead. -->",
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
 * `intro` is what the learner typed to begin — what they want to learn, in
 * their words. It is not a title and is not treated as one: it opens the
 * conversation as their first message, and the tutor names the topic from it.
 *
 * The mission file is a stub rather than a finished document — the tutor's
 * first job is the intake conversation, and a mission written by a form is
 * exactly the generic starting point the whole system exists to avoid.
 */
export function createTopic(
  db: Db,
  input: { intro: string; workspacesDir: string }
): TopicSummary {
  const title = provisionalTitle(input.intro)
  const dir = freeDir(db, input.workspacesDir, title)

  const workspace = createWorkspace(db, { dir, title })
  const thread = createThread(db, { workspaceId: workspace.id, title })

  const mission = resolve(dir, WORKSPACE_FILES.mission)
  if (!existsSync(mission)) {
    writeFileSync(mission, MISSION_TEMPLATE(title), "utf8")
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
  // afterwards, and an artifact's own is namespaced by a topic and slug the
  // artifact rows are the only record of.
  const threads = listThreads(db, workspace.id)
  const owned = (
    db
      .prepare(
        `SELECT topic, slug FROM artifact
          WHERE thread_id IN (SELECT id FROM thread WHERE workspace_id = ?)`
      )
      .all(workspace.id) as unknown as { topic: string; slug: string }[]
  ).filter((row) => row.topic.length > 0 && row.slug.length > 0)

  transact(db, () => {
    db.prepare(`DELETE FROM workspace WHERE id = ?`).run(workspace.id)
  })

  // The topic namespace is the tutor's word for a subject, not this topic's
  // name, so two learners studying physics write into the same directory.
  // Removing it wholesale takes figures that another topic still lists — so
  // only artifact directories go, and only those nothing left alive claims.
  const claimed = new Set(
    (
      db.prepare(`SELECT topic, slug FROM artifact`).all() as unknown as {
        topic: string
        slug: string
      }[]
    ).map((row) => `${row.topic}/${row.slug}`)
  )

  for (const dir of [
    workspace.dir,
    ...threads.flatMap((one) => one.piSessionPath ?? []),
    ...owned
      .filter((row) => !claimed.has(`${row.topic}/${row.slug}`))
      .map((row) => resolve(options.artifactsSrcDir, row.topic, row.slug)),
  ]) {
    // The learner's own directory: they may well have tidied it themselves, and
    // a missing one is the outcome asked for.
    rmSync(dir, { recursive: true, force: true })
  }

  // Whatever namespace that emptied is litter of ours, not the learner's.
  // `rmdir` refuses a directory with anything left in it, which is exactly the
  // test that has to be made here.
  for (const topic of new Set(owned.map((row) => row.topic))) {
    try {
      rmdirSync(resolve(options.artifactsSrcDir, topic))
    } catch {
      // Another topic still has figures here.
    }
  }

  return true
}
