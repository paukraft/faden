import type {
  TopicUsage,
  UsageAgent,
  UsageByModel,
  UsageDay,
  UsageReportResponse,
} from "@workspace/contracts"
import { NO_TOPIC_USAGE } from "@workspace/contracts"
import type { Db } from "../db/index.ts"
import { newId, nowIso } from "../ids.ts"

/**
 * What turns cost, kept so the question can be asked.
 *
 * Pi counts tokens and dollars per session and this app read neither, so until
 * now "what does a course cost" was answerable only by parsing Pi's session
 * JSONL by hand. Everything here exists to put that number where a person can
 * see it.
 */

export interface UsageDelta {
  input: number
  output: number
  cacheRead: number
  cacheWrite: number
  cost: number
}

export const NO_USAGE: UsageDelta = {
  input: 0,
  output: 0,
  cacheRead: 0,
  cacheWrite: 0,
  cost: 0,
}

/** Whether anything actually happened, so a no-op turn writes no row. */
export const isSpend = (usage: UsageDelta): boolean =>
  usage.input > 0 || usage.output > 0 || usage.cacheRead > 0

export function recordUsage(
  db: Db,
  input: {
    threadId: string
    turnId: string | null
    agent: UsageAgent
    /** `provider/id`, as the picker sets it. Null where it is not knowable. */
    model?: string | null
    usage: UsageDelta
    /**
     * When it was spent, if that is not now.
     *
     * Only the importer passes this: it is reading months of transcripts, and
     * stamping them all with the moment of the import would say the whole
     * course was taught in one afternoon — which is exactly the reading the
     * per-day figures are made of.
     */
    at?: string
  }
): void {
  if (!isSpend(input.usage)) return

  db.prepare(
    `INSERT INTO usage
       (id, thread_id, turn_id, agent, model, input, output, cache_read,
        cache_write, cost, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    newId("usage"),
    input.threadId,
    input.turnId,
    input.agent,
    input.model ?? null,
    input.usage.input,
    input.usage.output,
    input.usage.cacheRead,
    input.usage.cacheWrite,
    input.usage.cost,
    input.at ?? nowIso()
  )
}

/**
 * The difference between two readings of a running total.
 *
 * Pi reports a session's usage cumulatively, so what a turn cost is the change
 * across it. Clamped at zero because a session that rolls resets its counters,
 * and a negative "cost" would be read as a refund.
 */
export function usageSince(before: UsageDelta, after: UsageDelta): UsageDelta {
  const gain = (a: number, b: number) => Math.max(b - a, 0)
  return {
    input: gain(before.input, after.input),
    output: gain(before.output, after.output),
    cacheRead: gain(before.cacheRead, after.cacheRead),
    cacheWrite: gain(before.cacheWrite, after.cacheWrite),
    cost: gain(before.cost, after.cost),
  }
}

interface TotalsRow {
  agent: string
  input: number
  output: number
  cache_read: number
  cache_write: number
  cost: number
  turns: number
}

/** The columns every total here is summed from, said once. */
const TOTALS = /* sql */ `
  SUM(input)       AS input,
  SUM(output)      AS output,
  SUM(cache_read)  AS cache_read,
  SUM(cache_write) AS cache_write,
  SUM(cost)        AS cost,
  COUNT(DISTINCT turn_id) AS turns
`

/**
 * One agent's row added to a running total.
 *
 * `builderCost` is carved out of the total rather than added to it: the split
 * between teaching and figure-building is what the two-agent design was for,
 * and a course whose bill is mostly artifacts is a different problem from one
 * whose bill is mostly conversation.
 */
const addRow = (into: TopicUsage, row: TotalsRow): TopicUsage => ({
  cost: into.cost + row.cost,
  input: into.input + row.input,
  output: into.output + row.output,
  cacheRead: into.cacheRead + row.cache_read,
  builderCost: into.builderCost + (row.agent === "builder" ? row.cost : 0),
  // Turns are the tutor's; a build happens inside one and is not another.
  turns: into.turns + (row.agent === "tutor" ? row.turns : 0),
})

/** What one topic has cost, split the way the question is usually asked. */
export function topicUsage(db: Db, threadId: string): TopicUsage {
  const rows = db
    .prepare(
      `SELECT agent, ${TOTALS} FROM usage WHERE thread_id = ? GROUP BY agent`
    )
    .all(threadId) as unknown as TotalsRow[]

  return rows.reduce(addRow, NO_TOPIC_USAGE)
}

/**
 * The same for every topic at once.
 *
 * The topic list renders every course it has, and a per-row query would be one
 * table scan per course for a number that is a single GROUP BY.
 */
export function usageByThread(db: Db): Map<string, TopicUsage> {
  const rows = db
    .prepare(
      `SELECT thread_id, agent, ${TOTALS} FROM usage GROUP BY thread_id, agent`
    )
    .all() as unknown as (TotalsRow & { thread_id: string })[]

  const byThread = new Map<string, TopicUsage>()
  for (const row of rows) {
    byThread.set(
      row.thread_id,
      addRow(byThread.get(row.thread_id) ?? NO_TOPIC_USAGE, row)
    )
  }
  return byThread
}

/** Every course added up, put away or not. */
export function usageTotal(db: Db): TopicUsage {
  const rows = db
    .prepare(`SELECT agent, ${TOTALS} FROM usage GROUP BY agent`)
    .all() as unknown as TotalsRow[]

  return rows.reduce(addRow, NO_TOPIC_USAGE)
}

/**
 * What was spent each day, oldest first.
 *
 * Grouped in local time rather than UTC: this server runs on the learner's own
 * machine, and a lesson at eleven at night is a lesson that evening, not one
 * the next morning. Days with no spend are simply absent — a course is taught
 * in bursts, and the gaps belong to whoever is drawing them.
 */
export function usageDays(db: Db): UsageDay[] {
  return db
    .prepare(
      /* sql */ `
      SELECT date(created_at, 'localtime') AS date,
             SUM(cost)       AS cost,
             SUM(input)      AS input,
             SUM(output)     AS output,
             SUM(cache_read) AS cacheRead,
             COUNT(DISTINCT CASE WHEN agent = 'tutor' THEN turn_id END) AS turns
        FROM usage
       GROUP BY date
       ORDER BY date`
    )
    .all() as unknown as UsageDay[]
}

/**
 * What each model spent, heaviest first.
 *
 * `model` is null for everything recorded before the column existed — those
 * rows were spent by something, and which is no longer knowable. Kept in the
 * list rather than dropped: leaving them out would make the shares add up to a
 * total that is not the total.
 */
export function usageByModel(db: Db): UsageByModel[] {
  const rows = db
    .prepare(
      /* sql */ `
      SELECT model,
             SUM(cost)       AS cost,
             SUM(input)      AS input,
             SUM(output)     AS output,
             SUM(cache_read) AS cacheRead,
             COUNT(DISTINCT CASE WHEN agent = 'tutor' THEN turn_id END) AS turns
        FROM usage
       GROUP BY model
       ORDER BY cost DESC, (SUM(input) + SUM(cache_read) + SUM(output)) DESC`
    )
    .all() as unknown as Omit<UsageByModel, "provider">[]

  return rows.map((row) => ({
    ...row,
    // The spec is "provider/id" and the provider is the half worth grouping
    // by — a name a reader recognises, and the thing actually being paid.
    provider: row.model?.split("/")[0] ?? null,
  }))
}

/** The bill from every angle at once — see `UsageReportResponse`. */
export function usageReport(db: Db): UsageReportResponse {
  return {
    total: usageTotal(db),
    days: usageDays(db),
    models: usageByModel(db),
  }
}
