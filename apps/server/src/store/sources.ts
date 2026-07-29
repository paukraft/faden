import type { Source } from "@workspace/contracts"
import { type Db, transact } from "../db/index.ts"
import { nowIso } from "../ids.ts"

interface SourceRow {
  turn_id: string
  url: string
  title: string
  host: string
  created_at: string
}

const toSource = (row: SourceRow): Source => ({
  turnId: row.turn_id,
  url: row.url,
  title: row.title,
  host: row.host,
  createdAt: row.created_at,
})

/**
 * A url reduced to the form both sides of a comparison can agree on.
 *
 * The tutor cites a url it copied out of a tool result, and the same page can
 * come back with a fragment, a trailing slash or a capitalised host. Without
 * one spelling, checking a citation against what was actually fetched would
 * fail on punctuation, and the same page could be cited twice in one turn.
 *
 * `key` goes further and drops `www.` as well, because a search result and a
 * fetch of the same page routinely disagree about it. It is only ever compared,
 * never followed: a handful of hosts answer at `www.` and nowhere else, so the
 * link the learner clicks keeps the hostname it was given.
 *
 * Returns null for anything that is not a web page — a `file:` path or a
 * `mailto:` is not something a learner can go and read.
 */
export function normalizeUrl(
  raw: string
): { url: string; host: string; key: string } | null {
  let parsed: URL
  try {
    parsed = new URL(raw.trim())
  } catch {
    return null
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null

  parsed.hash = ""
  parsed.hostname = parsed.hostname.toLowerCase()

  const url = parsed.toString().replace(/\/$/, "")
  // `www.` is noise on a pill three words wide, and nobody reads it as part of
  // the name of a publication.
  const host = parsed.hostname.replace(/^www\./, "")

  return { url, host, key: url.replace(`://${parsed.hostname}`, `://${host}`) }
}

/**
 * Records the pages a turn taught from.
 *
 * Replace rather than reject on a repeat: a turn that cites the same page again
 * with a better title has corrected itself, and the second word should win.
 */
export function citeSources(
  db: Db,
  input: {
    threadId: string
    turnId: string
    entries: readonly { url: string; title: string; host: string }[]
  }
): Source[] {
  const at = nowIso()

  return transact(db, () =>
    input.entries.map((entry) => {
      db.prepare(
        `INSERT OR REPLACE INTO source
           (thread_id, turn_id, url, title, host, created_at)
         VALUES (?, ?, ?, ?, ?, ?)`
      ).run(
        input.threadId,
        input.turnId,
        entry.url,
        entry.title,
        entry.host,
        at
      )

      return {
        turnId: input.turnId,
        url: entry.url,
        title: entry.title,
        host: entry.host,
        createdAt: at,
      }
    })
  )
}

/** Every citation in a thread, in the order the turns made them. */
export function listSources(db: Db, threadId: string): Source[] {
  const rows = db
    .prepare(
      `SELECT turn_id, url, title, host, created_at
         FROM source
        WHERE thread_id = ?
        -- Citations made inside one second are ordered by when they were
        -- written, which is the only answer their timestamps cannot give.
        ORDER BY created_at, rowid`
    )
    .all(threadId) as unknown as SourceRow[]

  return rows.map(toSource)
}

/** Drops the citations of turns a rewind removed. */
export function dropSources(db: Db, turnIds: readonly string[]): void {
  if (turnIds.length === 0) return
  const holes = turnIds.map(() => "?").join(", ")
  db.prepare(`DELETE FROM source WHERE turn_id IN (${holes})`).run(...turnIds)
}
