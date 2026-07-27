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
