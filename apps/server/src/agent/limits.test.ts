import assert from "node:assert/strict"
import { describe, it } from "node:test"
import {
  ASSUMED_CONTEXT_WINDOW,
  describeRefusal,
  SESSION_TOKEN_TARGET,
  sessionBudget,
  sessionRollAt,
  tokenCeiling,
} from "./limits.ts"

describe("tokenCeiling", () => {
  it("reads a rate-limit refusal, which is where a plan's cap is stated", () => {
    // Verbatim from Groq's free tier, prefixed the way Pi surfaces it.
    const ceiling = tokenCeiling(
      '413: {"message":"Request too large for model `openai/gpt-oss-20b` in ' +
        "organization `org_01j` service tier `on_demand` on tokens per minute " +
        "(TPM): Limit 8000, Requested 107645, please reduce your message size " +
        'and try again.","type":"tokens","code":"rate_limit_exceeded"}'
    )

    assert.deepEqual(ceiling, { limit: 8000, requested: 107645 })
  })

  it("reads an OpenAI context-length refusal", () => {
    assert.deepEqual(
      tokenCeiling(
        "This model's maximum context length is 8192 tokens. However, your " +
          "messages resulted in 10500 tokens. Please reduce the length."
      ),
      { limit: 8192, requested: 10500 }
    )
  })

  it("reads an Anthropic refusal, whose numbers come the other way round", () => {
    assert.deepEqual(
      tokenCeiling("prompt is too long: 215000 tokens > 200000 maximum"),
      { limit: 200000, requested: 215000 }
    )
  })

  it("leaves anything else alone rather than inventing a ceiling", () => {
    // The danger is not missing one; it is fitting a number that means
    // something else and briefing every later turn against it.
    for (const message of [
      "socket hang up",
      "The model provider returned an error.",
      "429: rate limit exceeded, please retry in 3.5s",
      "500: upstream returned 8000 bytes of nonsense",
    ]) {
      assert.equal(tokenCeiling(message), null, message)
    }
  })

  it("ignores a limit of zero", () => {
    assert.equal(tokenCeiling("Limit 0, Requested 500"), null)
  })
})

describe("describeRefusal", () => {
  it("names both numbers and says retrying is worth it", () => {
    const text = describeRefusal({ limit: 8000, requested: 107645 })

    assert.match(text, /8,000/)
    assert.match(text, /107,645/)
    assert.match(text, /try(ing)? again/i)
    // The raw JSON is what this replaces, so none of it should survive.
    assert.doesNotMatch(text, /[{}]/)
  })

  it("works when the provider did not say what the request cost", () => {
    const text = describeRefusal({ limit: 8000, requested: null })

    assert.match(text, /8,000/)
    assert.doesNotMatch(text, /null|undefined|NaN/)
  })
})

describe("sessionBudget", () => {
  it("leaves headroom under the model's own window", () => {
    const budget = sessionBudget({ contextWindow: 131_072 })
    assert.ok(budget > 0 && budget < 131_072)
  })

  it("takes the plan's ceiling when it is meaner than the model", () => {
    // The case from the field: a 131k-window model on a tier that refuses
    // anything over 8k. The window says nothing useful here.
    const budget = sessionBudget({ contextWindow: 131_072, ceiling: 8_000 })
    assert.ok(budget < 8_000, `budget was ${budget}`)
  })

  it("ignores a ceiling looser than the window", () => {
    assert.equal(
      sessionBudget({ contextWindow: 8_192, ceiling: 200_000 }),
      sessionBudget({ contextWindow: 8_192 })
    )
  })

  it("assumes a modest window when the catalogue does not say", () => {
    const budget = sessionBudget({})
    assert.ok(budget > 0)
    assert.equal(
      budget,
      sessionBudget({ contextWindow: ASSUMED_CONTEXT_WINDOW })
    )
  })
})

describe("sessionRollAt", () => {
  it("replaces a session on cost long before a roomy model is full", () => {
    // The case this exists for: 272k of window, none of which is a reason to
    // let a conversation grow to 163k and re-send it on every call.
    const window = 272_000
    assert.equal(sessionRollAt({ contextWindow: window }), SESSION_TOKEN_TARGET)
    assert.ok(sessionRollAt({ contextWindow: window }) < sessionBudget({ contextWindow: window }))
  })

  it("obeys a plan meaner than the target", () => {
    // 8k a request: rolling at 45k would mean never rolling, and every turn
    // refused instead.
    const input = { contextWindow: 131_072, ceiling: 8_000 }
    assert.equal(sessionRollAt(input), sessionBudget(input))
    assert.ok(sessionRollAt(input) < SESSION_TOKEN_TARGET)
  })

  it("never exceeds what the model will take", () => {
    for (const contextWindow of [8_192, 32_000, 128_000, 272_000, 1_000_000]) {
      assert.ok(
        sessionRollAt({ contextWindow }) <= sessionBudget({ contextWindow }),
        `window ${contextWindow}`
      )
    }
  })

  it("leaves a briefing room to teach in", () => {
    // A target below what a briefing costs would roll the session on its own
    // weight, every turn, for ever. The driver floors this with a minimum turn
    // count, but the number itself should not need saving. 12k is what a
    // briefing measured at the wider verbatim window it used to carry, so this
    // is the conservative side of the real figure.
    assert.ok(SESSION_TOKEN_TARGET >= 3 * 12_000)
  })
})
