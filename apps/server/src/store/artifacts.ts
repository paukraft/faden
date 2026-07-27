import type {
  Artifact,
  ArtifactShowing,
  ArtifactVersion,
} from "@workspace/contracts"
import { existsSync, utimesSync } from "node:fs"
import { resolve } from "node:path"
import { type Db, transact } from "../db/index.ts"
import { newId, nowIso } from "../ids.ts"

interface ArtifactRow {
  id: string
  thread_id: string
  topic: string
  slug: string
  title: string
  hint: string | null
  current_version: number
  created_at: string
}

interface VersionRow {
  artifact_id: string
  version: number
  message_id: string | null
  turn_id: string | null
  change_note: string | null
  created_at: string
}

const toArtifact = (row: ArtifactRow): Artifact => ({
  id: row.id,
  threadId: row.thread_id,
  topic: row.topic,
  slug: row.slug,
  title: row.title,
  hint: row.hint,
  currentVersion: row.current_version,
  createdAt: row.created_at,
})

const toVersion = (
  artifact: Pick<Artifact, "topic" | "slug">,
  row: VersionRow
): ArtifactVersion => ({
  artifactId: row.artifact_id,
  version: row.version,
  path: versionPath(artifact.topic, artifact.slug, row.version),
  messageId: row.message_id,
  turnId: row.turn_id,
  changeNote: row.change_note,
  createdAt: row.created_at,
})

const SELECT = `
  SELECT id, thread_id, topic, slug, title, hint, current_version, created_at
    FROM artifact`

/** Only `[a-z0-9-]` reaches the filesystem, so a slug cannot escape its dir. */
export function normalizeSlug(slug: string): string {
  const clean = slug
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64)
  if (!clean) throw new Error(`Unusable artifact slug: ${JSON.stringify(slug)}`)
  return clean
}

/**
 * Where an artifact version's source lives.
 *
 * Namespaced by topic rather than thread id so the directory is readable and
 * artifacts for one subject sit together — which is also what makes reuse
 * between them the obvious thing to do.
 */
export function versionFile(
  artifactsSrcDir: string,
  topic: string,
  slug: string,
  version: number
): string {
  return resolve(
    artifactsSrcDir,
    normalizeSlug(topic),
    normalizeSlug(slug),
    `v${version}.tsx`
  )
}

/**
 * Route of a version in the artifacts app, without an origin.
 *
 * Kept origin-free because the chat has to append the current theme to it, and
 * because the same thread should still resolve its artifacts if that app moves
 * to another port.
 */
export function versionPath(
  topic: string,
  slug: string,
  version: number
): string {
  return `${normalizeSlug(topic)}/${normalizeSlug(slug)}/v${version}`
}

/**
 * Makes the artifacts app notice a file that did not exist a second ago.
 *
 * Vite only watches modules something already imports, so Tailwind rebuilds
 * from the tree it found at startup and generates none of a brand-new
 * artifact's utilities — `fill-chart-2` resolves to black and the figure
 * renders as a solid rectangle. Touching the stylesheet invalidates the CSS,
 * which rescans. It is a dev-server nudge rather than anything the domain
 * cares about, which is why it lives at the one point that knows an artifact
 * has just been written, and why it never throws.
 */
function rescanStyles(artifactsSrcDir: string): void {
  const stylesheet = resolve(artifactsSrcDir, "..", "styles.css")
  try {
    const now = new Date()
    utimesSync(stylesheet, now, now)
  } catch {
    // Production builds and tests have no dev server to notify.
  }
}

/** Public URL of a version, served by the artifacts app. */
export function versionUrl(
  baseUrl: string,
  topic: string,
  slug: string,
  version: number
): string {
  return `${baseUrl}/a/${versionPath(topic, slug, version)}`
}

/**
 * Records a version the agent has already written to disk.
 *
 * The server does not author the file: the agent writes real `.tsx` into the
 * artifacts app so it can import the shared kit, follow existing patterns and
 * typecheck its work. This only registers what exists, and refuses to register
 * what does not.
 */
export function recordArtifactVersion(
  db: Db,
  artifactsSrcDir: string,
  input: {
    threadId: string
    topic: string
    slug: string
    version: number
    title?: string
    hint?: string | null
    changeNote?: string | null
    messageId?: string | null
    turnId?: string | null
  }
): { artifact: Artifact; version: ArtifactVersion; created: boolean } {
  const slug = normalizeSlug(input.slug)
  const file = versionFile(artifactsSrcDir, input.topic, slug, input.version)

  if (!existsSync(file)) {
    throw new Error(
      `No source file at ${file}. Write the component there first, then ` +
        `register it.`
    )
  }

  rescanStyles(artifactsSrcDir)

  return transact(db, () => {
    const existing = db
      .prepare(`${SELECT} WHERE thread_id = ? AND slug = ?`)
      .get(input.threadId, slug) as ArtifactRow | undefined

    const expected = (existing?.current_version ?? 0) + 1
    if (input.version !== expected) {
      throw new Error(
        `Expected version ${expected} for "${slug}" but got ${input.version}. ` +
          `Versions are append-only — never overwrite an earlier one, because ` +
          `older messages still render it.`
      )
    }

    const at = nowIso()
    let artifactId: string
    let created = false

    if (existing) {
      artifactId = existing.id
      // A revision may retitle or re-explain; leaving either out keeps what
      // was there rather than blanking it.
      if (input.title) {
        db.prepare(`UPDATE artifact SET title = ? WHERE id = ?`).run(
          input.title,
          artifactId
        )
      }
      if (input.hint) {
        db.prepare(`UPDATE artifact SET hint = ? WHERE id = ?`).run(
          input.hint,
          artifactId
        )
      }
    } else {
      artifactId = newId("artifact")
      created = true
      db.prepare(
        `INSERT INTO artifact
           (id, thread_id, topic, slug, title, hint, current_version, created_at)
         VALUES (?, ?, ?, ?, ?, ?, 0, ?)`
      ).run(
        artifactId,
        input.threadId,
        normalizeSlug(input.topic),
        slug,
        input.title ?? slug,
        input.hint ?? null,
        at
      )
    }

    db.prepare(
      `INSERT INTO artifact_version
         (artifact_id, version, message_id, turn_id, change_note, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`
    ).run(
      artifactId,
      input.version,
      input.messageId ?? null,
      input.turnId ?? null,
      input.changeNote ?? null,
      at
    )

    db.prepare(`UPDATE artifact SET current_version = ? WHERE id = ?`).run(
      input.version,
      artifactId
    )

    // Publishing is also showing: the turn that wrote a figure is teaching
    // with it. A later turn says so for itself, via `showArtifact`.
    if (input.turnId) {
      putShowing(db, {
        turnId: input.turnId,
        artifactId,
        version: input.version,
        at,
      })
    }

    const row = db.prepare(`${SELECT} WHERE id = ?`).get(artifactId) as
      ArtifactRow | undefined
    if (!row) throw new Error("Artifact vanished mid-transaction")
    const artifact = toArtifact(row)

    return {
      artifact,
      version: toVersion(artifact, {
        artifact_id: artifactId,
        version: input.version,
        message_id: input.messageId ?? null,
        turn_id: input.turnId ?? null,
        change_note: input.changeNote ?? null,
        created_at: at,
      }),
      created,
    }
  })
}

function putShowing(
  db: Db,
  input: { turnId: string; artifactId: string; version: number; at: string }
): void {
  // Replace rather than reject: a turn that publishes a revision after showing
  // the old one is showing the revision, and the last word in a turn wins.
  db.prepare(
    `INSERT OR REPLACE INTO artifact_showing
       (turn_id, artifact_id, version, created_at)
     VALUES (?, ?, ?, ?)`
  ).run(input.turnId, input.artifactId, input.version, input.at)
}

/**
 * Put an already-published version in this turn's panel.
 *
 * The alternative — republishing an unchanged figure so it has a version bound
 * to this turn — would fill the history with revisions that changed nothing and
 * cost the learner whatever state they had set up in the panel.
 */
export function showArtifact(
  db: Db,
  input: { turnId: string; artifact: Artifact; version: number }
): ArtifactShowing {
  const exists = db
    .prepare(
      `SELECT 1 FROM artifact_version WHERE artifact_id = ? AND version = ?`
    )
    .get(input.artifact.id, input.version)
  if (!exists) {
    throw new Error(
      `"${input.artifact.slug}" has no version ${input.version}; the latest ` +
        `is v${input.artifact.currentVersion}.`
    )
  }

  const at = nowIso()
  putShowing(db, {
    turnId: input.turnId,
    artifactId: input.artifact.id,
    version: input.version,
    at,
  })

  return {
    turnId: input.turnId,
    artifactId: input.artifact.id,
    version: input.version,
    createdAt: at,
  }
}

/** Every turn-to-artifact binding in a thread — what the panel reads. */
export function listArtifactShowings(
  db: Db,
  threadId: string
): ArtifactShowing[] {
  const rows = db
    .prepare(
      `SELECT s.turn_id, s.artifact_id, s.version, s.created_at
         FROM artifact_showing s
         JOIN artifact a ON a.id = s.artifact_id
        WHERE a.thread_id = ?
        -- Two showings inside one second are ordered by when they were written,
        -- which is the only answer their timestamps cannot give.
        ORDER BY s.created_at, s.rowid`
    )
    .all(threadId) as unknown as {
    turn_id: string
    artifact_id: string
    version: number
    created_at: string
  }[]

  return rows.map((row) => ({
    turnId: row.turn_id,
    artifactId: row.artifact_id,
    version: row.version,
    createdAt: row.created_at,
  }))
}

export function getArtifactBySlug(
  db: Db,
  threadId: string,
  slug: string
): Artifact | null {
  const row = db
    .prepare(`${SELECT} WHERE thread_id = ? AND slug = ?`)
    .get(threadId, normalizeSlug(slug)) as ArtifactRow | undefined
  return row ? toArtifact(row) : null
}

export function getArtifact(db: Db, id: string): Artifact | null {
  const row = db.prepare(`${SELECT} WHERE id = ?`).get(id) as
    ArtifactRow | undefined
  return row ? toArtifact(row) : null
}

export function listArtifacts(db: Db, threadId: string): Artifact[] {
  const rows = db
    .prepare(`${SELECT} WHERE thread_id = ? ORDER BY created_at`)
    .all(threadId) as unknown as ArtifactRow[]
  return rows.map(toArtifact)
}

export function listArtifactVersions(
  db: Db,
  artifact: Pick<Artifact, "id" | "topic" | "slug">
): ArtifactVersion[] {
  const rows = db
    .prepare(
      `SELECT artifact_id, version, message_id, turn_id, change_note, created_at
         FROM artifact_version WHERE artifact_id = ? ORDER BY version`
    )
    .all(artifact.id) as unknown as VersionRow[]
  return rows.map((row) => toVersion(artifact, row))
}
