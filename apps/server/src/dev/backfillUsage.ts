import { readFileSync, readdirSync } from "node:fs"
import { resolve } from "node:path"
import { loadConfig, paths } from "../config.ts"
import { openDb, type Db } from "../db/index.ts"
import { recordUsage, type UsageDelta } from "../store/usage.ts"
import { getThread } from "../store/threads.ts"

/**
 * Imports what every turn cost, from before anything was counting.
 *
 * The usage table starts empty, so a course taught for six weeks reads as
 * costing nothing until its next turn — which is the least useful moment for a
 * cost display to appear. But none of that history was lost: Pi writes every
 * assistant message, with the provider's own token counts and price, to a JSONL
 * file per session, and those files are still there. This reads them.
 *
 * Run once. It refuses a thread that already has rows rather than trying to
 * work out which ones it wrote, because "run it twice and the bill doubles" is
 * the only really damaging way for this to be wrong.
 */

/** Pi's own session record, as much of it as matters here. */
interface Entry {
  /** When the line was written, ISO — the only real date these turns have. */
  timestamp?: string
  message?: {
    role?: string
    content?: unknown
    provider?: string
    model?: string
    usage?: {
      input?: number
      output?: number
      cacheRead?: number
      cacheWrite?: number
      cost?: { total?: number }
    }
  }
}

/**
 * A turn as this importer can know it: what it cost, when, and on what.
 *
 * The date matters as much as the money. Stamping six weeks of transcripts with
 * the moment of the import would say the whole course was taught in one
 * afternoon, which is precisely the reading the per-day figures are made of.
 */
interface ImportedTurn {
  usage: UsageDelta
  /** First assistant message of the turn — when the learner was answered. */
  at: string | null
  /** `provider/id`, from Pi's own record of which model replied. */
  model: string | null
}

const zero = (): ImportedTurn => ({
  usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, cost: 0 },
  at: null,
  model: null,
})

/** A learner's message opens a turn; every assistant call after it is its cost. */
function isTurnStart(message: NonNullable<Entry["message"]>): boolean {
  if (message.role !== "user") return false
  const content = message.content
  if (!Array.isArray(content)) return false
  // A tool result is also a "user" message in Pi's transcript. Only a block of
  // real text is the learner (or the driver) opening a turn.
  return content.some(
    (part) =>
      typeof part === "object" &&
      part !== null &&
      (part as { type?: string }).type === "text"
  )
}

/** Every turn in one session file, with what it cost. */
function readSession(file: string): ImportedTurn[] {
  const turns: ImportedTurn[] = []
  for (const line of readFileSync(file, "utf8").split("\n")) {
    if (!line.trim()) continue
    let entry: Entry
    try {
      entry = JSON.parse(line) as Entry
    } catch {
      continue
    }

    const message = entry.message
    if (!message) continue

    if (isTurnStart(message)) turns.push(zero())

    if (message.role !== "assistant" || !message.usage) continue
    // Usage before any user message belongs to whatever opened the session.
    if (turns.length === 0) turns.push(zero())

    const into = turns[turns.length - 1]!
    const usage = message.usage
    into.usage.input += usage.input ?? 0
    into.usage.output += usage.output ?? 0
    into.usage.cacheRead += usage.cacheRead ?? 0
    into.usage.cacheWrite += usage.cacheWrite ?? 0
    into.usage.cost += usage.cost?.total ?? 0
    // The first reply of a turn is when it happened; the last model to answer
    // is what it ran on, which for a turn that switched mid-way is the one the
    // learner ended up with.
    into.at ??= entry.timestamp ?? null
    if (message.provider && message.model) {
      into.model = `${message.provider}/${message.model}`
    }
  }
  return turns
}

export interface BackfillResult {
  threads: number
  turns: number
  cost: number
  /** Rows a re-import cleared out first. Zero on an ordinary run. */
  replaced: number
  skipped: string[]
}

export interface BackfillOptions {
  /**
   * Import again over what this script wrote last time.
   *
   * The first version of this recorded neither the date nor the model, so an
   * install that ran it has a whole history stamped with the afternoon of the
   * import and taught by nobody — which reads as one enormous day and no
   * providers at all. The transcripts still have both, so the honest fix is to
   * throw away what was imported and read them again.
   *
   * Only rows this script wrote are cleared, and they are told apart by the
   * `imported_` turn id it gives them. Spend the server observed as it happened
   * is never touched, so this cannot lose anything that is not on disk.
   */
  reimport?: boolean
}

export function backfillUsage(
  db: Db,
  sessionsDir: string,
  options: BackfillOptions = {}
): BackfillResult {
  const result: BackfillResult = {
    threads: 0,
    turns: 0,
    cost: 0,
    replaced: 0,
    skipped: [],
  }

  let threadDirs: string[]
  try {
    threadDirs = readdirSync(sessionsDir, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)
  } catch {
    return result
  }

  for (const threadId of threadDirs) {
    // A session directory outlives the topic it belonged to; importing spend
    // for a thread that no longer exists would violate the foreign key and is
    // not a bill anyone can see anyway.
    if (!getThread(db, threadId)) {
      result.skipped.push(`${threadId} (no such thread)`)
      continue
    }

    if (options.reimport) {
      const cleared = db
        .prepare(
          `DELETE FROM usage
            WHERE thread_id = ? AND turn_id LIKE 'imported_%'`
        )
        .run(threadId)
      result.replaced += Number(cleared.changes ?? 0)
    }

    const existing = db
      .prepare(`SELECT COUNT(*) AS n FROM usage WHERE thread_id = ?`)
      .get(threadId) as { n: number }
    if (existing.n > 0) {
      result.skipped.push(`${threadId} (already has ${existing.n} rows)`)
      continue
    }

    const dir = resolve(sessionsDir, threadId)
    const files = readdirSync(dir)
      .filter((name) => name.endsWith(".jsonl"))
      .sort()

    let index = 0
    let wrote = 0
    for (const file of files) {
      for (const turn of readSession(resolve(dir, file))) {
        // A synthetic id, because Pi's transcript has no notion of our turns:
        // it is only ever counted, and counting needs the turns told apart.
        // The prefix is what marks a figure as imported rather than observed.
        recordUsage(db, {
          threadId,
          turnId: `imported_${++index}`,
          agent: "tutor",
          model: turn.model,
          usage: turn.usage,
          ...(turn.at ? { at: turn.at } : {}),
        })
        wrote += 1
        result.turns += 1
        result.cost += turn.usage.cost
      }
    }

    if (wrote > 0) result.threads += 1
  }

  return result
}

if (import.meta.filename === process.argv[1]) {
  const config = loadConfig()
  const db = openDb(paths.db(config.dataDir))
  const reimport = process.argv.includes("--reimport")
  const result = backfillUsage(db, paths.piSessions(config.dataDir), {
    reimport,
  })

  if (result.replaced > 0) {
    console.log(`replaced ${result.replaced} previously imported row(s)`)
  }
  console.log(
    `imported ${result.turns} turn(s) across ${result.threads} topic(s), ` +
      `$${result.cost.toFixed(2)}`
  )
  for (const skipped of result.skipped) console.log(`  skipped ${skipped}`)
  db.close()
}
