import assert from "node:assert/strict"
import { describe, it } from "node:test"
import type { ThreadEvent } from "@workspace/contracts"

import { describeActivity } from "./activity.ts"

/**
 * The phrases beside the orb.
 *
 * Worth testing because every input here is opaque by design — the tool's
 * arguments arrive as a string the contract makes no promises about, and the
 * set of tool names is open. Both failure modes are silent: a phrase that
 * throws takes the turn's commentary down with it, and a tool whose arguments
 * moved should quietly lose its detail rather than start announcing
 * "undefined".
 */

const started = (name: string, args: unknown): ThreadEvent => ({
  type: "tool.start",
  callId: "call_1",
  messageId: "msg_1",
  name,
  argsJson: JSON.stringify(args),
})

/** What a caller actually renders: the words, and the icon they wear. */
const describe_ = (name: string, args: unknown) =>
  describeActivity(started(name, args))

const text = (name: string, args: unknown) =>
  describe_(name, args)?.text ?? null

describe("describeActivity", () => {
  it("names what the turn is doing, in the learner's terms", () => {
    assert.equal(text("advance", { kind: "check" }), "Checking you got it")
    assert.equal(text("artifact_path", {}), "Building a figure")
    assert.equal(
      text("finish_lesson", { recordMarkdown: "…" }),
      "Writing up the lesson"
    )
  })

  it("sorts the tools into the kinds the icons are drawn from", () => {
    assert.equal(describe_("advance", { kind: "point" })?.kind, "teach")
    assert.equal(describe_("advance", { kind: "verdict" })?.kind, "mark")
    assert.equal(describe_("record_check", { score: 1 })?.kind, "mark")
    assert.equal(describe_("web_search", { query: "x" })?.kind, "search")
    assert.equal(describe_("show_artifact", { slug: "orbit" })?.kind, "figure")
  })

  it("quotes what was searched for, and hosts what was read", () => {
    assert.equal(
      text("web_search", { query: "orbital period" }),
      "Searching for “orbital period”"
    )
    assert.equal(
      text("fetch_content", { url: "https://www.wikipedia.org/wiki/Orbit" }),
      "Reading wikipedia.org"
    )
  })

  it("tells a new figure from a revision", () => {
    assert.equal(
      text("register_artifact", { slug: "orbit", version: 1 }),
      "Publishing the figure"
    )
    assert.equal(
      text("register_artifact", { slug: "orbit", version: 3 }),
      "Revising the figure"
    )
  })

  it("clips a long quote to one line", () => {
    const phrase = text("web_search", { query: "a".repeat(200) })
    assert.ok(phrase && phrase.length < 60, phrase ?? "nothing")
    assert.ok(phrase.endsWith("…”"))
  })

  it("says nothing about the machinery under the work", () => {
    // Nobody learning physics needs to hear that a file was written. The line
    // that covers this stretch is the one artifact_path put up, which stands
    // until something replaces it.
    assert.equal(describe_("write_file", { path: "/tmp/x" }), null)
    assert.equal(describe_("bash", { command: "ls" }), null)
    assert.equal(describe_("artifact_path", {})?.lasting, true)
    assert.equal(describe_("web_search", { query: "x" })?.lasting, undefined)
  })

  it("survives arguments that are missing, malformed or the wrong shape", () => {
    const broken: ThreadEvent = {
      type: "tool.start",
      callId: "call_1",
      messageId: null,
      name: "web_search",
      argsJson: "not json",
    }
    assert.equal(describeActivity(broken)?.text, "Searching the web")
    assert.equal(text("fetch_content", { url: 42 }), "Opening a page")
    assert.equal(text("name_topic", {}), "Naming the topic")
    assert.equal(describe_("advance", { kind: "unknown" }), null)
  })

  it("says nothing about events that are not a tool starting", () => {
    assert.equal(
      describeActivity({ type: "turn.start", turnId: "trn_1" }),
      null
    )
    assert.equal(
      describeActivity({
        type: "pointer.moved",
        lessonId: "lsn_1",
        pointerIndex: 2,
        pointId: "p2",
        kind: "point",
      }),
      null
    )
  })
})
