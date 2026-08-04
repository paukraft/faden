import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { NO_TOPIC_USAGE  } from "@workspace/contracts"
import type {TopicSummary} from "@workspace/contracts";

import { matchTopics, onTheGoTopics, recentTopics } from "./topic-list.ts"

function topic(partial: Partial<TopicSummary> & { id: string }): TopicSummary {
  return {
    workspaceId: `w-${partial.id}`,
    title: partial.id,
    description: null,
    category: null,
    goal: null,
    lessonNumber: null,
    lessonCount: 0,
    lessonsDone: 0,
    pointsDone: 0,
    archivedAt: null,
    usage: NO_TOPIC_USAGE,
    updatedAt: "2026-01-01T00:00:00.000Z",
    ...partial,
  }
}

const ids = (topics: Array<TopicSummary>) => topics.map((t) => t.id)

/** A course with every lesson's record written and none in progress. */
const done = (id: string) =>
  topic({ id, lessonNumber: null, lessonCount: 4, lessonsDone: 4 })

describe("recentTopics", () => {
  const many = Array.from({ length: 12 }, (_, index) =>
    topic({ id: `t${index}` })
  )

  it("keeps the server's order and stops at the limit", () => {
    assert.deepEqual(ids(recentTopics(many, { limit: 3 })), ["t0", "t1", "t2"])
  })

  it("keeps the open topic even when it is old", () => {
    assert.deepEqual(
      ids(recentTopics(many, { activeTopicId: "t9", limit: 3 })),
      ["t0", "t1", "t2", "t9"]
    )
  })

  it("does not repeat the open topic when it is already showing", () => {
    assert.deepEqual(
      ids(recentTopics(many, { activeTopicId: "t1", limit: 3 })),
      ["t0", "t1", "t2"]
    )
  })

  it("survives an open topic that is not in the list", () => {
    assert.deepEqual(
      ids(recentTopics(many, { activeTopicId: "gone", limit: 2 })),
      ["t0", "t1"]
    )
  })

  it("pages through what it was given and nothing else", () => {
    // Whatever narrowing happened, happened before this: another page is more
    // of the same list, never a course that left it.
    const page = recentTopics(many, { limit: 4 })
    assert.deepEqual(ids(page), ["t0", "t1", "t2", "t3"])
    assert.deepEqual(ids(recentTopics(many, { limit: 8 })).slice(4), [
      "t4",
      "t5",
      "t6",
      "t7",
    ])
  })
})

describe("onTheGoTopics", () => {
  it("leaves finished courses out", () => {
    const mixed = [topic({ id: "a" }), done("b"), topic({ id: "c" })]
    assert.deepEqual(ids(onTheGoTopics(mixed)), ["a", "c"])
  })

  it("leaves the ones put away out", () => {
    const filed = topic({ id: "b", archivedAt: "2026-03-01T00:00:00.000Z" })
    assert.deepEqual(
      ids(onTheGoTopics([topic({ id: "a" }), filed, topic({ id: "c" })])),
      ["a", "c"]
    )
  })

  it("keeps the open topic when it is only finished", () => {
    assert.deepEqual(ids(onTheGoTopics([topic({ id: "a" }), done("b")], "b")), [
      "a",
      "b",
    ])
  })

  it("leaves the open topic out once it is put away", () => {
    const filed = topic({ id: "b", archivedAt: "2026-03-01T00:00:00.000Z" })
    assert.deepEqual(ids(onTheGoTopics([topic({ id: "a" }), filed], "b")), ["a"])
  })

  it("shows the finished shelf rather than nothing when none are on the go", () => {
    assert.deepEqual(ids(onTheGoTopics([done("a"), done("b")])), ["a", "b"])
  })

  it("stays empty when every course has been put away", () => {
    const filed = (id: string) =>
      topic({ id, archivedAt: "2026-03-01T00:00:00.000Z" })
    assert.deepEqual(ids(onTheGoTopics([filed("a"), filed("b")], "a")), [])
  })
})

describe("matchTopics", () => {
  const topics = [
    topic({ id: "orbit", title: "Orbital mechanics", description: "Kepler" }),
    topic({ id: "motor", title: "Electric motors", category: "engineering" }),
    topic({ id: "kepler", title: "Kepler's laws", goal: "Derive the ellipse" }),
  ]

  it("reaches every topic, whatever state it is in", () => {
    assert.deepEqual(ids(matchTopics(topics, "e")).sort(), [
      "kepler",
      "motor",
      "orbit",
    ])
  })

  it("puts matches on the name first", () => {
    assert.deepEqual(ids(matchTopics(topics, "kepler")), ["kepler", "orbit"])
  })

  it("lets each word land somewhere different", () => {
    assert.deepEqual(ids(matchTopics(topics, "orbital kepler")), ["orbit"])
  })

  it("searches the description, goal and shelf too", () => {
    assert.deepEqual(ids(matchTopics(topics, "engineering")), ["motor"])
    assert.deepEqual(ids(matchTopics(topics, "ellipse")), ["kepler"])
  })

  it("ignores case and stray spacing", () => {
    assert.deepEqual(ids(matchTopics(topics, "  ELECTRIC  ")), ["motor"])
  })

  it("returns everything for a query of nothing", () => {
    assert.equal(matchTopics(topics, "   ").length, 3)
  })
})
