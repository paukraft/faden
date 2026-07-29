import type { ReactNode } from "react"
import { cn } from "@workspace/ui/lib/utils"
import { formatNumber } from "./format.ts"

/**
 * The house defaults for a chart.
 *
 * Recharts out of the box looks like a dashboard: ruled axes, a dashed grid at
 * full contrast, an entrance animation, tooltips in their own card. Every chart
 * in the course would otherwise be a separate negotiation with those defaults,
 * and they would come out slightly different every time.
 *
 * These are prop bundles rather than wrapper components on purpose. Recharts
 * finds its axes and its grid by inspecting the *type* of each child, so an
 * `<HouseXAxis/>` that renders an `<XAxis/>` is invisible to it and the chart
 * silently loses its axis. Spread instead: `<XAxis dataKey="year"
 * {...chartAxis()} />`.
 */

/** Tick labels in the app's own type, at the weight everything quiet is drawn at. */
export const CHART_TICK = {
  fill: "var(--muted-foreground)",
  fontSize: 11,
} as const

/**
 * Both sets of gridlines, at ground weight.
 *
 * On by default, and this is the one Recharts default worth reversing hardest:
 * a teaching chart exists to be read off. Without gridlines a learner can see
 * that the curve is steep and cannot tell you what it is worth at year twenty,
 * so the figure makes an impression instead of a point. Solid rather than
 * Recharts' dashes — a dashed grid at this density reads as texture — and quiet
 * enough that the series is never competing with it.
 */
export const chartGrid = {
  stroke: "var(--muted-foreground)",
  strokeOpacity: 0.15,
  strokeWidth: 1,
  vertical: true,
  horizontal: true,
} as const

/**
 * An axis with no rule and no ticks of its own, labelled in the learner's own
 * number convention.
 *
 * The rules come off because the gridlines already say where the values are,
 * and a box drawn round a plot is furniture the reader has to see past.
 */
export function chartAxis(options?: {
  /** Decimals on the tick labels; left alone, each is sized for its own value. */
  decimals?: number
  /** Appended to every tick — "%", " kg". */
  unit?: string
}) {
  return {
    tickLine: false,
    axisLine: false,
    tickMargin: 8,
    tick: CHART_TICK,
    tickFormatter: (value: number) =>
      `${formatNumber(value, options?.decimals)}${options?.unit ?? ""}`,
  } as const
}

/**
 * A vertical axis that measures itself.
 *
 * The width is the one number on a chart that cannot be picked in advance,
 * because it is set by the longest tick label and the longest tick label is set
 * by the data — which a slider is free to move by three orders of magnitude. A
 * width chosen while looking at "8,000" clips the left digit off "280,000" the
 * moment the learner drags the rate up, and what they see is an axis reading
 * "80,000" where it means "280,000": not a cramped figure, a wrong one.
 *
 * `width: "auto"` hands the measuring to Recharts, which needs to be told the
 * type size to measure at — `tick` is applied when drawing and read too late.
 */
export function chartYAxis(options?: {
  /** Decimals on the tick labels; left alone, each is sized for its own value. */
  decimals?: number
  /** Appended to every tick — "%", " kg". */
  unit?: string
}) {
  return {
    ...chartAxis(options),
    width: "auto",
    fontSize: CHART_TICK.fontSize,
  } as const
}

/**
 * A series that does not animate.
 *
 * Recharts grows a curve on mount, which is charming once and wrong here: every
 * one of these charts is wired to a slider, and the curve would replay its
 * entrance on every frame of a drag.
 */
export const chartSeries = { isAnimationActive: false, dot: false } as const

/** The pointer's own line: a hairline, not the default grey slab. */
export const chartCursor = {
  stroke: "var(--muted-foreground)",
  strokeOpacity: 0.35,
  strokeWidth: 1,
} as const

/**
 * The house tooltip for a chart.
 *
 * Recharts ships one and the design system ships another, and neither is the
 * right shape here. Recharts' is a bordered card with a shadow — a third
 * surface arriving in a panel that already has two. The app's own
 * `TooltipContent` is an inverted pill, which is right for a word about a
 * symbol and wrong for a table of series: the swatches are the series' own
 * colours, and a muted-grey series on a near-black pill is a swatch you cannot
 * see.
 *
 * So it takes the language the figures already use for keys and readings — the
 * `Canvas` legend and status pill: the card's own surface, a hairline, eleven
 * pixels, muted labels with the value held to the right in tabular figures.
 * A canvas artifact and a chart artifact then report a number the same way,
 * which is the entire reason this is in the kit rather than in one file.
 */

/** One series at the hovered point, as Recharts hands it over. */
interface TipItem {
  dataKey?: string | number
  name?: string | number
  value?: number | string
  color?: string
  payload?: Record<string, unknown>
}

export interface ChartTipProps {
  /** Injected by Recharts. */
  active?: boolean
  /** Injected by Recharts. */
  payload?: TipItem[]
  /** Injected by Recharts — the x value under the pointer. */
  label?: string | number
  /**
   * What to call the point, from the row under the pointer: `(row) => \`Year
   * ${row.year}\``. Without one the raw x value is used, which is right for a
   * category axis and rarely right for anything else.
   */
  heading?: (row: Record<string, unknown>, label: string | number) => ReactNode
  /** What each series is called, keyed by `dataKey`. Falls back to the key. */
  labels?: Record<string, string>
  /** Decimals for the values. Left alone, each is formatted for its own size. */
  decimals?: number
  /** Appended to every value — "%", " kg". */
  unit?: string
  /**
   * Series to leave out — one that is drawn for context but has no number worth
   * reading, or one already named by the heading.
   */
  omit?: string[]
  className?: string
}

export function ChartTip({
  active,
  payload,
  label,
  heading,
  labels,
  decimals,
  unit,
  omit,
  className,
}: ChartTipProps) {
  if (!active || !payload?.length) return null

  const rows = payload.filter(
    (item) => !omit?.includes(String(item.dataKey ?? item.name ?? ""))
  )
  if (rows.length === 0) return null

  const row = (payload[0]?.payload ?? {}) as Record<string, unknown>

  return (
    <div
      className={cn(
        "rounded-md border bg-card/95 px-2 py-1.5 backdrop-blur-sm",
        "text-[11px] leading-none",
        className
      )}
    >
      <div className="mb-1.5 font-medium text-foreground">
        {heading ? heading(row, label ?? "") : String(label ?? "")}
      </div>
      <div className="grid gap-1">
        {rows.map((item) => {
          const key = String(item.dataKey ?? item.name ?? "")
          return (
            <div key={key} className="flex items-center gap-2">
              <span
                aria-hidden
                className="size-2 shrink-0 rounded-[2px]"
                style={{ background: item.color }}
              />
              <span className="text-muted-foreground">
                {labels?.[key] ?? key}
              </span>
              <span className="ml-auto pl-3 font-medium text-foreground tabular-nums">
                {typeof item.value === "number"
                  ? formatNumber(item.value, decimals)
                  : item.value}
                {unit ?? ""}
              </span>
            </div>
          )
        })}
      </div>
    </div>
  )
}
