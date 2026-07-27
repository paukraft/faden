import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { providerError } from "./piDriver.ts"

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
