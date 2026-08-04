import type { TopicSummary, TopicUsage, UsageDay } from "@workspace/contracts"
import { NO_TOPIC_USAGE } from "@workspace/contracts"

/**
 * What was spent, in the one unit the providers agree on.
 *
 * Money where a provider priced it and tokens where it did not — a subscription
 * reports real tokens against no price, and a screen that turned that into
 * "$0.00" would be claiming a course was free when it spent the whole month's
 * allowance. So the unit is decided once, here, by whether anything was priced
 * at all, and everything downstream reads `amount` without asking which it got.
 */
export interface Spend {
  /** Whether a provider put a price on any of it. */
  priced: boolean
  /** The figure everything is measured and ranked in: dollars, or tokens. */
  amount: number
  /** Every token that went either way, priced or not. */
  tokens: number
  /** Prompt tokens, full rate and cached together. */
  prompt: number
  cacheRead: number
  /** The part of the bill that went on building figures, not on teaching. */
  builder: number
  /** Tutor turns — what a per-turn figure is divided by. */
  turns: number
}

export function spendOf(usage: TopicUsage): Spend {
  const prompt = usage.input + usage.cacheRead
  const tokens = prompt + usage.output
  const priced = usage.cost > 0

  return {
    priced,
    amount: priced ? usage.cost : tokens,
    tokens,
    prompt,
    cacheRead: usage.cacheRead,
    builder: usage.builderCost,
    turns: usage.turns,
  }
}

/** Every course at once, including the finished and the put-away ones. */
export function sumUsage(topics: Array<TopicSummary>): TopicUsage {
  return topics.reduce<TopicUsage>(
    (total, topic) => ({
      cost: total.cost + topic.usage.cost,
      input: total.input + topic.usage.input,
      output: total.output + topic.usage.output,
      cacheRead: total.cacheRead + topic.usage.cacheRead,
      builderCost: total.builderCost + topic.usage.builderCost,
      turns: total.turns + topic.usage.turns,
    }),
    NO_TOPIC_USAGE
  )
}

/** Whether there is anything to say at all. */
export const isSpent = (spend: Spend): boolean => spend.tokens > 0

const money = (value: number): string =>
  value >= 0.01 ? `$${value.toFixed(2)}` : "<$0.01"

const compact = (value: number): string =>
  value >= 1_000_000
    ? `${(value / 1_000_000).toFixed(1)}M`
    : value >= 1_000
      ? `${Math.round(value / 1_000)}k`
      : `${Math.round(value)}`

/** The headline, in whichever unit this spend turned out to be in. */
export const amountLabel = (spend: Spend, value = spend.amount): string =>
  spend.priced ? money(value) : tokenLabel(value)

/** Tokens as such — for the line that gives them beside a price. */
export const tokenLabel = (count: number): string => `${compact(count)} tokens`

/**
 * The same figure divided by something that was got for it.
 *
 * The comparable number, and the reason any of this is worth showing: a course
 * costing more than another is usually just a longer course, where a course
 * costing three times as much *per lesson* is a course something is wrong with.
 *
 * Null on a count of zero rather than a dash — a rate needs something to be a
 * rate of, and a course with spend but no finished turn is a real state, not a
 * missing number.
 */
export function perLabel(spend: Spend, count: number): string | null {
  if (count <= 0 || spend.amount <= 0) return null
  return amountLabel(spend, spend.amount / count)
}

/**
 * Share of prompt tokens served from the provider's cache.
 *
 * The one number here that says *why* a course got expensive without anyone
 * reading a log: prompt tokens are priced about ten to one against cache reads,
 * so a course whose share has collapsed is paying full rate to re-read a
 * conversation it used to get cheaply.
 */
export const cacheShare = (spend: Spend): number | null =>
  spend.prompt > 0 ? spend.cacheRead / spend.prompt : null

/** How much of the bill went on building figures rather than on teaching. */
export const builderShare = (spend: Spend): number | null =>
  spend.priced && spend.builder > 0 ? spend.builder / spend.amount : null

export const percentLabel = (share: number): string =>
  `${Math.round(share * 100)}%`

/**
 * Below this, the cache is worth mentioning where nobody asked about it.
 *
 * A healthy course sits well above 80% — the prompt is the same conversation
 * every turn — so a share this low is a broken prefix rather than a quiet
 * month, and it costs money for as long as it goes unnoticed. Above it the
 * number is only ever reassuring, which is not worth a line in a sidebar.
 */
export const CACHE_STRAIN = 0.6

/**
 * `YYYY-MM-DD` for a local date.
 *
 * The same day the server grouped by — it runs on this machine, so "the day
 * this was spent" means the same thing at both ends. Built by hand rather than
 * sliced off an ISO string, which would be UTC's day and off by one for half
 * the world every evening.
 */
export function dayKey(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, "0")
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

/** One day of the report, in whichever unit the page is counting in. */
export const dayAmount = (day: UsageDay, priced: boolean): number =>
  priced ? day.cost : day.input + day.cacheRead + day.output

/** A day on the chart: what was spent on a date, which may be nothing. */
export interface DayPoint {
  date: string
  amount: number
}

/**
 * The last `count` days ending today, oldest first.
 *
 * Days with no spend are filled in rather than left out, which is the whole
 * reason this exists: the server sends only the days something happened, and a
 * chart drawn from those alone would space a fortnight's break the same as a
 * night's sleep. A run of empty columns is the reading — it is what a week off
 * looks like.
 */
export function daySeries(
  days: Array<UsageDay>,
  options: { count: number; priced: boolean; today?: Date }
): Array<DayPoint> {
  const spent = new Map(
    days.map((day) => [day.date, dayAmount(day, options.priced)])
  )
  const end = options.today ?? new Date()

  return Array.from({ length: options.count }, (_, index) => {
    const date = new Date(end)
    date.setDate(end.getDate() - (options.count - 1 - index))
    const key = dayKey(date)
    return { date: key, amount: spent.get(key) ?? 0 }
  })
}

export const sumAmounts = (points: Array<DayPoint>): number =>
  points.reduce((total, point) => total + point.amount, 0)

/**
 * How one stretch compares with the one before it.
 *
 * The only figure on the page that says which way things are going, which is
 * the question a total can never answer. Null where there is nothing to compare
 * against: a first week has no week before it, and "+100%" on a week that
 * started from zero is arithmetic rather than news.
 */
export function trend(recent: number, previous: number): number | null {
  return previous > 0 ? (recent - previous) / previous : null
}

/** "+24%", "-8%", "level" — a change, said the way it would be spoken. */
export function trendLabel(change: number): string {
  const percent = Math.round(Math.abs(change) * 100)
  if (percent === 0) return "level"
  return `${change > 0 ? "+" : "-"}${percent}%`
}
