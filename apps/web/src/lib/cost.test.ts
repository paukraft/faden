import assert from "node:assert/strict"
import { describe, it } from "node:test"
import type { TopicSummary, TopicUsage, UsageDay } from "@workspace/contracts"
import { NO_TOPIC_USAGE } from "@workspace/contracts"

import {
  amountLabel,
  builderShare,
  cacheShare,
  dayKey,
  daySeries,
  perLabel,
  spendOf,
  sumAmounts,
  sumUsage,
  trend,
  trendLabel,
} from "./cost.ts"

const usage = (over: Partial<TopicUsage>): TopicUsage => ({
  ...NO_TOPIC_USAGE,
  ...over,
})

/** Only the field the cost layer reads — the rest of a row is not its business. */
const topic = (over: Partial<TopicUsage>): TopicSummary =>
  ({ usage: usage(over) }) as TopicSummary

describe("spendOf", () => {
  it("measures in dollars where there are dollars", () => {
    const spend = spendOf(usage({ cost: 1.5, input: 1_000, output: 500 }))
    assert.equal(spend.priced, true)
    assert.equal(spend.amount, 1.5)
    assert.equal(amountLabel(spend), "$1.50")
  })

  it("measures in tokens where there are none", () => {
    const spend = spendOf(
      usage({ input: 4_000, cacheRead: 8_000, output: 500 })
    )
    assert.equal(spend.priced, false)
    assert.equal(
      spend.amount,
      12_500,
      "the unit is every token that went either way"
    )
    assert.equal(amountLabel(spend), "13k tokens")
  })

  it("reads the cache against prompt tokens only", () => {
    // Output is never served from a cache, so folding it in would make a course
    // look worse the more the tutor said.
    const spend = spendOf(usage({ input: 250, cacheRead: 750, output: 10_000 }))
    assert.equal(cacheShare(spend), 0.75)
  })
})

describe("builderShare", () => {
  it("gives the part of the bill that went on figures", () => {
    assert.equal(
      builderShare(spendOf(usage({ cost: 4, builderCost: 1, input: 100 }))),
      0.25
    )
  })

  it("has no share to give of no money", () => {
    // A subscription prices nothing, and the builder's tokens are not counted
    // apart from the tutor's — so there is no honest split to draw.
    assert.equal(
      builderShare(spendOf(usage({ input: 1_000, output: 100 }))),
      null
    )
  })
})

describe("perLabel", () => {
  it("divides the measure by what was got for it", () => {
    assert.equal(
      perLabel(spendOf(usage({ cost: 12, input: 1_000 })), 20),
      "$0.60"
    )
  })

  it("has nothing to say per nothing", () => {
    assert.equal(perLabel(spendOf(usage({ cost: 12, input: 1_000 })), 0), null)
    assert.equal(perLabel(spendOf(NO_TOPIC_USAGE), 5), null)
  })
})

describe("sumUsage", () => {
  it("adds up every course, priced or not", () => {
    const total = sumUsage([
      topic({
        cost: 1,
        input: 10,
        cacheRead: 90,
        output: 5,
        builderCost: 0.4,
        turns: 3,
      }),
      topic({ cost: 0, input: 20, cacheRead: 80, output: 5, turns: 2 }),
    ])
    assert.deepEqual(total, {
      cost: 1,
      input: 30,
      output: 10,
      cacheRead: 170,
      builderCost: 0.4,
      turns: 5,
    })
  })

  it("is nothing for no courses", () => {
    assert.deepEqual(sumUsage([]), NO_TOPIC_USAGE)
  })
})

const day = (date: string, cost: number, tokens = 1_000): UsageDay => ({
  date,
  cost,
  input: tokens,
  output: 0,
  cacheRead: 0,
  turns: 1,
})

/** Noon, so nothing here depends on which side of midnight the runner is. */
const at = (date: string) => new Date(`${date}T12:00:00`)

describe("daySeries", () => {
  it("fills the days nothing was spent on", () => {
    // The server sends only the days something happened. A chart drawn from
    // those alone spaces a fortnight's break like a night's sleep.
    const series = daySeries([day("2026-03-08", 2), day("2026-03-10", 1)], {
      count: 4,
      priced: true,
      today: at("2026-03-10"),
    })
    assert.deepEqual(
      series.map((point) => point.amount),
      [0, 2, 0, 1]
    )
    assert.equal(series[0].date, "2026-03-07", "oldest first")
    assert.equal(series.at(-1)!.date, "2026-03-10", "ending today")
  })

  it("counts tokens where the provider priced nothing", () => {
    const series = daySeries([day("2026-03-10", 0, 4_000)], {
      count: 1,
      priced: false,
      today: at("2026-03-10"),
    })
    assert.equal(series[0].amount, 4_000)
  })

  it("ignores spend from outside the window", () => {
    const series = daySeries([day("2026-01-01", 9), day("2026-03-10", 1)], {
      count: 3,
      priced: true,
      today: at("2026-03-10"),
    })
    assert.equal(sumAmounts(series), 1)
  })

  it("keeps local days across a month's end", () => {
    const series = daySeries([], {
      count: 2,
      priced: true,
      today: at("2026-03-01"),
    })
    assert.deepEqual(
      series.map((point) => point.date),
      ["2026-02-28", "2026-03-01"]
    )
  })
})

describe("dayKey", () => {
  it("takes the local date, not UTC's", () => {
    // Late on the 10th anywhere east of Greenwich is still the 10th; slicing an
    // ISO string would call half the world's evenings the next day.
    assert.equal(dayKey(new Date(2026, 2, 10, 23, 30)), "2026-03-10")
  })
})

describe("trend", () => {
  it("reads a week against the one before it", () => {
    assert.equal(trend(12, 10), 0.2)
    assert.equal(trendLabel(0.2), "+20%")
    assert.equal(trendLabel(-0.08), "-8%")
    assert.equal(trendLabel(0.001), "level")
  })

  it("has nothing to compare a first week against", () => {
    assert.equal(trend(12, 0), null)
  })
})
