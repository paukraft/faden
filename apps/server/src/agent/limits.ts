/**
 * What a provider says when a request is too big.
 *
 * A model's context window is in the catalogue; the ceiling a *plan* imposes is
 * not. Groq's free tier will serve a model with a 131k window but refuse any
 * request over 8,000 tokens a minute, and nothing in the catalogue hints at it —
 * the only place that number exists is the refusal itself. So the refusal is
 * read rather than merely displayed: the number it names becomes the budget the
 * thread is briefed and rolled against from then on, and the raw JSON is turned
 * into a sentence on the way out.
 */

/**
 * How much of a model's allowance one session may fill before it is replaced.
 *
 * The rest is headroom for the turn that trips the threshold: the reply, its
 * thinking, and whatever tools it runs all land *after* the check that would
 * have caught it. Sixty per cent leaves room for a turn that writes an
 * artifact, which is the most expensive thing the tutor does.
 */
export const CONTEXT_BUDGET_FRACTION = 0.6

/**
 * Assumed window for a model whose catalogue entry does not say.
 *
 * Deliberately modest — being briefed too tightly costs a little recall, being
 * briefed too loosely costs the turn.
 */
export const ASSUMED_CONTEXT_WINDOW = 32_000

/**
 * What one session on a model may cost, in tokens.
 *
 * Two limits, and the smaller wins, because neither implies the other. The
 * context window is the model's own and comes from the catalogue. A ceiling
 * learned from a refusal is the *plan's*, and a plan can be far meaner than the
 * model it serves — the same 131k-window model is refused above 8k a minute on
 * one tier and not on another.
 */
export function sessionBudget(input: {
  contextWindow?: number
  /** Learned from a refusal; absent until one happens. */
  ceiling?: number
}): number {
  const window = input.contextWindow || ASSUMED_CONTEXT_WINDOW
  const allowance = Math.min(window, input.ceiling ?? Number.POSITIVE_INFINITY)
  return Math.round(allowance * CONTEXT_BUDGET_FRACTION)
}

/** A refusal for size, and the numbers the provider named. */
export interface TokenCeiling {
  /** Most tokens it will accept at once. */
  limit: number
  /** What this request would have cost, when it said. */
  requested: number | null
}

/**
 * Each provider phrases it differently and none of them do so in a field.
 *
 * Deliberately narrow: a pattern matches only when it names a limit, so an
 * unrecognised error stays an unrecognised error rather than being fitted to a
 * number that means something else.
 */
const PATTERNS: Array<{
  regex: RegExp
  read: (match: RegExpMatchArray) => TokenCeiling
}> = [
  {
    // Groq, and others on the same rate-limit wording:
    // "on tokens per minute (TPM): Limit 8000, Requested 107645"
    regex: /\blimit\s+(\d+),\s*requested\s+(\d+)/i,
    read: (match) => ({
      limit: Number(match[1]),
      requested: Number(match[2]),
    }),
  },
  {
    // OpenAI: "maximum context length is 8192 tokens. However, your messages
    // resulted in 10000 tokens"
    regex:
      /maximum context length is (\d+) tokens[\s\S]*?resulted in (\d+) tokens/i,
    read: (match) => ({
      limit: Number(match[1]),
      requested: Number(match[2]),
    }),
  },
  {
    // Anthropic: "prompt is too long: 123456 tokens > 100000 maximum"
    regex: /prompt is too long:\s*(\d+) tokens\s*>\s*(\d+)/i,
    read: (match) => ({
      limit: Number(match[2]),
      requested: Number(match[1]),
    }),
  },
]

export function tokenCeiling(message: string): TokenCeiling | null {
  for (const { regex, read } of PATTERNS) {
    const match = regex.exec(message)
    if (!match) continue
    const ceiling = read(match)
    // A zero or a garbled capture is worse than no ceiling: it would brief every
    // future turn against nothing.
    if (ceiling.limit > 0) return ceiling
  }
  return null
}

const count = (tokens: number) => tokens.toLocaleString("en-US")

/**
 * The refusal, in a sentence.
 *
 * What was on screen before was the provider's raw JSON, which says the useful
 * part three clauses in. The learner needs two things from it: that the
 * conversation outgrew what this model is allowed, and that trying again is
 * worth doing — which it now is, because the next attempt is rebuilt to fit.
 */
export function describeRefusal(ceiling: TokenCeiling): string {
  const over = ceiling.requested
    ? ` — this turn needed ${count(ceiling.requested)}`
    : ""

  return (
    `The provider caps this model at ${count(ceiling.limit)} tokens per ` +
    `request on your plan${over}. The conversation is kept; the next attempt ` +
    `starts from a briefing sized to fit, so it is worth trying again. A model ` +
    `with more headroom would stop this recurring.`
  )
}
