import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { openDb } from "../db/index.ts"
import { createThread } from "./threads.ts"
import { createWorkspace } from "./workspaces.ts"
import {
  recordUsage,
  topicUsage,
  usageByModel,
  usageByThread,
  usageDays,
  usageSince,
  usageTotal,
} from "./usage.ts"

function fixture() {
  const db = openDb(":memory:")
  const workspace = createWorkspace(db, { dir: `/tmp/usage-${Math.random()}` })
  const thread = createThread(db, {
    workspaceId: workspace.id,
    title: "Physics",
  })
  return { db, threadId: thread.id }
}

const spend = (
  over: Partial<Parameters<typeof recordUsage>[1]["usage"]> = {}
) => ({
  input: 0,
  output: 0,
  cacheRead: 0,
  cacheWrite: 0,
  cost: 0,
  ...over,
})

describe("usageSince", () => {
  it("reports the change across a turn, not the running total", () => {
    // Pi counts a session cumulatively; what a turn cost is the difference.
    const before = spend({ input: 100, output: 10, cost: 0.5 })
    const after = spend({ input: 260, output: 40, cost: 1.25 })
    assert.deepEqual(
      usageSince(before, after),
      spend({ input: 160, output: 30, cost: 0.75 })
    )
  })

  it("reads a reset session as no spend rather than a refund", () => {
    // A roll starts the counters over, so the next reading is smaller than the
    // last. Without the clamp that would subtract from the course's bill.
    const before = spend({ input: 40_000, cost: 3 })
    const after = spend({ input: 12_000, cost: 0.4 })
    assert.deepEqual(usageSince(before, after), spend())
  })
})

describe("recordUsage", () => {
  it("writes nothing for a turn that spent nothing", () => {
    const f = fixture()
    recordUsage(f.db, {
      threadId: f.threadId,
      turnId: "trn_1",
      agent: "tutor",
      usage: spend(),
    })
    assert.equal(topicUsage(f.db, f.threadId).cost, 0)
    assert.equal(topicUsage(f.db, f.threadId).turns, 0)
  })

  it("totals a topic and keeps the builder's share separate", () => {
    const f = fixture()
    recordUsage(f.db, {
      threadId: f.threadId,
      turnId: "trn_1",
      agent: "tutor",
      usage: spend({ input: 1_000, cacheRead: 9_000, output: 500, cost: 0.1 }),
    })
    recordUsage(f.db, {
      threadId: f.threadId,
      turnId: "trn_1",
      agent: "builder",
      usage: spend({
        input: 5_000,
        cacheRead: 20_000,
        output: 2_000,
        cost: 0.3,
      }),
    })

    const total = topicUsage(f.db, f.threadId)
    assert.equal(Number(total.cost.toFixed(2)), 0.4)
    assert.equal(Number(total.builderCost.toFixed(2)), 0.3)
    assert.equal(total.input, 6_000)
    assert.equal(total.cacheRead, 29_000)
    // One learner turn, even though two agents spent inside it — a build is
    // not a turn, and a cost per turn that counted it would read low.
    assert.equal(total.turns, 1)
  })

  it("counts turns, not rows", () => {
    const f = fixture()
    for (const turnId of ["trn_1", "trn_1", "trn_2"]) {
      recordUsage(f.db, {
        threadId: f.threadId,
        turnId,
        agent: "tutor",
        usage: spend({ input: 100, cost: 0.01 }),
      })
    }
    assert.equal(topicUsage(f.db, f.threadId).turns, 2)
  })

  it("keeps topics apart in the list's one query", () => {
    const f = fixture()
    const other = createThread(f.db, {
      workspaceId: createWorkspace(f.db, { dir: "/tmp/usage-other" }).id,
      title: "Other",
    })
    recordUsage(f.db, {
      threadId: f.threadId,
      turnId: "trn_1",
      agent: "tutor",
      usage: spend({ input: 100, cost: 0.25 }),
    })
    recordUsage(f.db, {
      threadId: other.id,
      turnId: "trn_1",
      agent: "tutor",
      usage: spend({ input: 100, cost: 0.75 }),
    })

    const byThread = usageByThread(f.db)
    assert.equal(byThread.get(f.threadId)?.cost, 0.25)
    assert.equal(byThread.get(other.id)?.cost, 0.75)
    assert.deepEqual(topicUsage(f.db, f.threadId), byThread.get(f.threadId))
    // The whole bill is the sum of the courses in it, and the screen that shows
    // both would be caught out by any other answer.
    assert.equal(usageTotal(f.db).cost, 1)
  })
})

describe("usageDays", () => {
  it("groups by the day it was spent, oldest first", () => {
    const f = fixture()
    // Midday and three days apart, so the grouping this asserts is the same
    // wherever the test runs — the rule itself is local time, which is the
    // learner's day rather than UTC's, and that is not a thing a suite can
    // check without dictating the machine's timezone.
    for (const [at, cost] of [
      ["2026-03-01T12:00:00.000Z", 0.5],
      ["2026-03-01T12:30:00.000Z", 0.25],
      ["2026-03-04T12:00:00.000Z", 1],
    ] as const) {
      recordUsage(f.db, {
        threadId: f.threadId,
        turnId: at,
        agent: "tutor",
        at,
        usage: spend({ input: 100, cost }),
      })
    }

    const days = usageDays(f.db)
    assert.equal(days.length, 2, "a day nothing was spent on is not a row")
    assert.equal(days[0]!.turns, 2)
    assert.equal(days[0]!.cost, 0.75)
    assert.equal(days[1]!.cost, 1)
    assert.ok(days[0]!.date < days[1]!.date, "oldest first")
  })
})

describe("usageByModel", () => {
  it("splits the bill by model and names the provider from it", () => {
    const f = fixture()
    recordUsage(f.db, {
      threadId: f.threadId,
      turnId: "trn_1",
      agent: "tutor",
      model: "anthropic/claude-sonnet-5",
      usage: spend({ input: 100, cost: 0.2 }),
    })
    recordUsage(f.db, {
      threadId: f.threadId,
      turnId: "trn_2",
      agent: "tutor",
      model: "openai-codex/gpt-5.6-sol",
      usage: spend({ input: 100, cost: 1.5 }),
    })
    // Recorded before the column existed: still spent, still counted.
    recordUsage(f.db, {
      threadId: f.threadId,
      turnId: "trn_3",
      agent: "tutor",
      usage: spend({ input: 100, cost: 0.1 }),
    })

    const models = usageByModel(f.db)
    assert.equal(models.length, 3)
    assert.equal(models[0]!.model, "openai-codex/gpt-5.6-sol", "heaviest first")
    assert.equal(models[0]!.provider, "openai-codex")
    assert.equal(models.at(-1)!.model, null)
    assert.equal(models.at(-1)!.provider, null, "no spec, no provider to name")
    assert.equal(
      models.reduce((sum, row) => sum + row.cost, 0).toFixed(2),
      usageTotal(f.db).cost.toFixed(2),
      "the shares add up to the total"
    )
  })
})
