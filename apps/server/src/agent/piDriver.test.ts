import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { collectUrls, providerError, turnOutcome } from "./piDriver.ts"

/**
 * Pi does not reject `prompt()` on a provider failure — it records the failure on
 * the finished assistant message. Before this was handled, an Anthropic 400 came
 * through as a successful turn with an empty reply, which reads as "the model said
 * nothing" rather than "the request failed".
 */
describe("providerError", () => {
  it("detects the shape Pi records for a failed request", () => {
    // Verbatim from a real Anthropic 400 captured in a Pi session JSONL.
    const message = {
      role: "assistant",
      content: [],
      stopReason: "error",
      errorMessage:
        '400 {"type":"error","error":{"type":"invalid_request_error",' +
        '"message":"Third-party apps now draw from your extra usage, not your ' +
        'plan limits."}}',
    }

    const failure = providerError(message)
    assert.ok(failure)
    assert.match(failure, /Third-party apps/)
  })

  it("falls back to a generic message when only stopReason is set", () => {
    assert.equal(
      providerError({ role: "assistant", stopReason: "error" }),
      "The model provider returned an error."
    )
  })

  it("reports a failure carried by errorMessage alone", () => {
    assert.match(
      providerError({ role: "assistant", errorMessage: "socket hang up" }) ??
        "",
      /socket hang up/
    )
  })

  it("passes successful messages through", () => {
    assert.equal(
      providerError({
        role: "assistant",
        stopReason: "stop",
        content: [{ type: "text", text: "A wave is a traveling disturbance." }],
      }),
      null
    )
    assert.equal(providerError(null), null)
    assert.equal(providerError(undefined), null)
    assert.equal(providerError("not a message"), null)
  })
})

/**
 * Pressing stop is not a thing going wrong. Pi rejects the aborted prompt with
 * "Request was aborted", which for a while was shown to the learner as a failed
 * turn — the one message they already know about, in red, under the answer they
 * cut off themselves.
 */
describe("turnOutcome", () => {
  it("says nothing about a turn that was stopped on purpose", () => {
    assert.deepEqual(
      turnOutcome({
        failure: new Error("Request was aborted"),
        interrupted: true,
        failed: false,
      }),
      { status: "interrupted", reason: "aborted", error: null }
    )
  })

  it("reports a prompt that rejected on its own", () => {
    assert.deepEqual(
      turnOutcome({
        failure: new Error("socket hang up"),
        interrupted: false,
        failed: false,
      }),
      { status: "error", reason: "error", error: "socket hang up" }
    )
  })

  it("ends a turn in error when the failure was recorded on the message", () => {
    // Pi resolves these rather than rejecting, so there is nothing to report a
    // second time — `providerError` already emitted it.
    assert.deepEqual(
      turnOutcome({ failure: null, interrupted: false, failed: true }),
      { status: "interrupted", reason: "error", error: null }
    )
  })

  it("completes a turn that simply finished", () => {
    assert.deepEqual(
      turnOutcome({ failure: null, interrupted: false, failed: false }),
      { status: "interrupted", reason: "complete", error: null }
    )
  })
})

/**
 * What a citation is checked against. A page the tutor never retrieved must not
 * be citable, and a page it did retrieve must be — so this reads urls out of
 * whatever shape a tool happened to return them in.
 */
describe("collectUrls", () => {
  const from = (json: string) => {
    const found = new Set<string>()
    collectUrls(found, json)
    return [...found]
  }

  it("takes urls out of the prose a search tool returns", () => {
    // The shape pi-web-access actually emits: sources named in running text
    // inside one big JSON string, not in a structured field.
    const result = JSON.stringify({
      content: [
        {
          type: "text",
          text:
            "Astronomers using Webb found a filament.\n" +
            "Source: JWST captures a rare glimpse (https://phys.org/news/2026-07-jwst.html)\n\n" +
            "**Sources:**\n1. NASA — https://science.nasa.gov/missions/webb/.",
        },
      ],
    })

    assert.deepEqual(from(result), [
      // The closing bracket ends the url, and the full stop after the second
      // one is punctuation rather than part of the address.
      "https://phys.org/news/2026-07-jwst.html",
      "https://science.nasa.gov/missions/webb",
    ])
  })

  it("reads one page under the spelling both tools will use", () => {
    // A search result and a fetch of the same page routinely disagree about
    // `www.` and a trailing slash. One key, or citing what you fetched fails.
    assert.deepEqual(
      from(
        '"https://www.Phys.org/news/jwst/#top and https://phys.org/news/jwst"'
      ),
      ["https://phys.org/news/jwst"]
    )
  })

  it("ignores what is not a page a learner could open", () => {
    assert.deepEqual(
      from('"file:///Users/x/notes.md mailto:a@b.c ftp://old.server/pub"'),
      []
    )
  })
})
