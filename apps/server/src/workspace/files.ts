import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs"
import { resolve } from "node:path"

/**
 * The workspace is a directory of markdown, in the layout that made irregular
 * multi-week sessions self-contained in the predecessor course:
 *
 *   MISSION.md          why they are learning this, the roadmap, current status
 *   NOTES.md            pacing and style preferences, running observations
 *   GLOSSARY.md         terms the learner owns, in their agreed wording
 *   RESOURCES.md        trusted sources
 *   learning-records/   what was learned, with evidence — decision-grade, not a log
 *
 * Prose stays in files rather than in the database: it is what the agent reads
 * and writes naturally, it survives this app entirely, and Pau can edit it by
 * hand. The database indexes the structured parts.
 */
export const WORKSPACE_FILES = {
  mission: "MISSION.md",
  notes: "NOTES.md",
  glossary: "GLOSSARY.md",
  resources: "RESOURCES.md",
} as const

export const LEARNING_RECORDS_DIR = "learning-records"

export interface LearningRecord {
  file: string
  /** First markdown heading, or the filename. */
  title: string
  body: string
}

export interface WorkspaceSnapshot {
  dir: string
  mission: string | null
  notes: string | null
  glossary: string | null
  resources: string | null
  records: LearningRecord[]
}

const readIfPresent = (file: string): string | null => {
  try {
    const text = readFileSync(file, "utf8").trim()
    return text || null
  } catch {
    return null
  }
}

/** Reads the workspace from disk. Missing files are simply absent. */
export function readWorkspace(
  dir: string,
  options: { recordLimit?: number } = {}
): WorkspaceSnapshot {
  return {
    dir,
    mission: readIfPresent(resolve(dir, WORKSPACE_FILES.mission)),
    notes: readIfPresent(resolve(dir, WORKSPACE_FILES.notes)),
    glossary: readIfPresent(resolve(dir, WORKSPACE_FILES.glossary)),
    resources: readIfPresent(resolve(dir, WORKSPACE_FILES.resources)),
    records: readLearningRecords(dir, options.recordLimit),
  }
}

/**
 * Learning records, newest last.
 *
 * Sorted by filename, which is why both the numeric (`0001-`) and dated
 * (`2026-07-06-`) conventions work — the physics workspace uses dates.
 */
export function readLearningRecords(
  dir: string,
  limit?: number
): LearningRecord[] {
  const recordsDir = resolve(dir, LEARNING_RECORDS_DIR)
  if (!existsSync(recordsDir)) return []

  let files: string[]
  try {
    files = readdirSync(recordsDir)
      .filter((name) => name.endsWith(".md"))
      .sort()
  } catch {
    return []
  }

  const selected = limit ? files.slice(-limit) : files
  return selected.flatMap((file) => {
    const body = readIfPresent(resolve(recordsDir, file))
    if (!body) return []
    const heading = /^#\s+(.+)$/m.exec(body)?.[1]?.trim()
    return [{ file, title: heading ?? file.replace(/\.md$/, ""), body }]
  })
}

/** Writes a learning record and returns its path. */
export function writeLearningRecord(
  dir: string,
  slug: string,
  body: string
): string {
  const recordsDir = resolve(dir, LEARNING_RECORDS_DIR)
  mkdirSync(recordsDir, { recursive: true })

  const safe = slug
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80)
  const file = resolve(recordsDir, `${safe || "record"}.md`)
  writeFileSync(file, body.trimEnd() + "\n", "utf8")
  return file
}

/**
 * Puts the topic's name at the top of MISSION.md.
 *
 * The file is written before the topic has a name — its heading is whatever
 * the learner typed to start it — and it is read by hand long after this app
 * has stopped running, so it has to end up saying the same thing the app does.
 */
export function retitleMission(dir: string, title: string): void {
  const file = resolve(dir, WORKSPACE_FILES.mission)
  const mission = readIfPresent(file)
  if (!mission) return

  const retitled = /^#\s/m.test(mission)
    ? mission.replace(/^#\s.*$/m, `# ${title}`)
    : `# ${title}\n\n${mission}`
  writeFileSync(file, retitled.trimEnd() + "\n", "utf8")
}

/**
 * The parts of NOTES.md and MISSION.md worth putting in front of the tutor every
 * single turn.
 *
 * Deliberately not the whole file: the point of the spine is that it is small
 * enough to always afford. Sections are matched loosely because these files are
 * written by hand and by the agent, not to a schema.
 */
export function extractSection(
  markdown: string | null,
  heading: RegExp
): string | null {
  if (!markdown) return null
  const lines = markdown.split("\n")
  const bounds = sectionBounds(lines, heading)
  if (!bounds) return null

  const text = lines
    .slice(bounds.start + 1, bounds.end)
    .join("\n")
    .trim()
  return text || null
}

/**
 * Rewrites one section's body, leaving its heading and the rest of the file
 * alone. Null when the heading is absent, so the caller can decide between
 * appending the section and refusing.
 */
export function replaceSection(
  markdown: string,
  heading: RegExp,
  body: string
): string | null {
  const lines = markdown.split("\n")
  const bounds = sectionBounds(lines, heading)
  if (!bounds) return null

  return [
    ...lines.slice(0, bounds.start + 1),
    "",
    body.trim(),
    "",
    ...lines.slice(bounds.end),
  ]
    .join("\n")
    .trimEnd()
}

/** Where a section's heading sits and where the next one of its level starts. */
function sectionBounds(
  lines: string[],
  heading: RegExp
): { start: number; end: number } | null {
  const start = lines.findIndex(
    (line) => /^#{1,6}\s/.test(line) && heading.test(line)
  )
  if (start === -1) return null

  const level = (lines[start]?.match(/^#+/)?.[0] ?? "#").length
  let end = lines.length
  for (let index = start + 1; index < lines.length; index++) {
    const match = lines[index]?.match(/^#+/)
    if (match && match[0].length <= level) {
      end = index
      break
    }
  }
  return { start, end }
}
