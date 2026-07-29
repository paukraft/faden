/**
 * Number display for artifacts, grouped the way the learner's browser groups.
 *
 * `35786000` is a number you have to count; `35,786,000` — or `35.786.000` on a
 * German browser — is one you read. Artifacts here routinely span orders of
 * magnitude in one slider, so legible magnitude is part of the explanation
 * rather than a nicety, and the separator is the reader's convention, not ours.
 */

/** Formatters are costly to construct and this runs on every drag frame. */
const formatters = new Map<number, Intl.NumberFormat>()

function formatter(decimals: number): Intl.NumberFormat {
  let found = formatters.get(decimals)
  if (!found) {
    // `undefined` locale means the browser's own, which is the whole point.
    found = new Intl.NumberFormat(undefined, {
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals,
    })
    formatters.set(decimals, found)
  }
  return found
}

/**
 * Decimals scaled to size: two of them matter at 7.66 and are noise at 35,786.
 */
function decimalsFor(value: number): number {
  const size = Math.abs(value)
  if (size >= 1000) return 0
  if (size >= 100) return 1
  return 2
}

/**
 * Formats a number for display; pass `decimals` when the quantity has a fixed
 * precision (a slider's step, say) rather than one implied by its magnitude.
 */
export function formatNumber(value: number, decimals?: number): string {
  return formatter(decimals ?? decimalsFor(value)).format(value)
}

/**
 * A whole cut into parts that add back up to it.
 *
 * Rounding each share on its own is the obvious way and it is wrong often
 * enough to matter: a hundred split 62.5 / 37.5 rounds to 63 and 38, and a
 * figure whose entire subject is that the parts account for the whole opens
 * showing 101. It is the one number a learner is most likely to check by hand,
 * and there is no reading of it other than "this is broken".
 *
 * So the shares are apportioned rather than rounded — every part gets its floor,
 * and the units left over go to whoever was robbed most, which is how seats are
 * handed out in a parliament and for the same reason. The result sums to
 * `total` exactly, always.
 *
 * `shares` are relative, so `[0.625, 0.375]` and `[5, 3]` mean the same thing.
 * Draw with the exact fractions and label with these.
 */
export function split(total: number, shares: number[]): number[] {
  const weights = shares.map((share) => Math.max(0, share))
  const sum = weights.reduce((running, share) => running + share, 0)
  if (sum <= 0) return weights.map(() => 0)

  const exact = weights.map((share) => (share / sum) * total)
  const parts = exact.map(Math.floor)
  let left = Math.round(total) - parts.reduce((running, part) => running + part, 0)

  const owed = exact
    .map((value, index) => ({ index, remainder: value - Math.floor(value) }))
    .sort((a, b) => b.remainder - a.remainder)

  for (let at = 0; left > 0; at++, left--) {
    parts[owed[at % owed.length]!.index] += 1
  }
  return parts
}
