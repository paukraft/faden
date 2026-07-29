/** Compound against simple interest, drawn in Recharts: the gap between them is interest earning interest. */
import { useState } from "react"
import {
  Area,
  AreaChart,
  CartesianGrid,
  Line,
  ReferenceDot,
  XAxis,
  YAxis,
} from "recharts"
import {
  ChartTip,
  Controls,
  Figure,
  Readout,
  Slider,
  chartAxis,
  chartCursor,
  chartGrid,
  chartSeries,
  chartYAxis,
  formatNumber,
  useEased,
} from "@kit"
import {
  type ChartConfig,
  ChartContainer,
  ChartTooltip,
} from "@workspace/ui/components/chart"

/** What goes in, once, and is then left alone. */
const PRINCIPAL = 1000

/**
 * The two series, named once. `ChartConfig` compiles these to `--color-<key>`
 * custom properties on the container, so the series colour, the legend swatch
 * and the axis all name the same thing rather than three hex strings that have
 * to be kept in step by hand.
 */
const SERIES = {
  compound: { label: "compound", color: "var(--chart-1)" },
  simple: { label: "simple", color: "var(--muted-foreground)" },
} satisfies ChartConfig

export default function CompoundGrowth() {
  const [rate, setRate] = useState(7)
  const [years, setYears] = useState(30)

  const growth = rate / 100
  const compound = PRINCIPAL * (1 + growth) ** years
  const simple = PRINCIPAL * (1 + growth * years)
  const onInterest = compound - simple
  const share = compound > 0 ? (onInterest / compound) * 100 : 0

  // What the drawing is currently showing, on its way to what the sliders say.
  // The panel stays on the exact values — those are the answer, and an answer
  // that counts up to itself is harder to read, not easier. The curve is where
  // the movement is the point.
  const shownGrowth = useEased(growth)
  const shownYears = useEased(years)
  const balance = (year: number) => PRINCIPAL * (1 + shownGrowth) ** year
  const straight = (year: number) => PRINCIPAL * (1 + shownGrowth * year)

  // One point per whole year, rather than a fixed number of samples across the
  // range. Sampled evenly, a 30-year run lands on half-years, and the tooltip
  // then reads "Year 14" over the balance for year 13.5 — the values are right
  // and the label is wrong, which is the worst of the two.
  //
  // Plus a partial point at the eased end, so the curve grows into a new span
  // continuously rather than a whole year at a time. It is gone the moment the
  // ease settles on an integer.
  const whole = Math.floor(shownYears)
  const data = Array.from({ length: whole + 1 }, (_, year) => ({
    year,
    compound: balance(year),
    simple: straight(year),
  }))
  if (shownYears > whole) {
    data.push({
      year: shownYears,
      compound: balance(shownYears),
      simple: straight(shownYears),
    })
  }

  const status =
    years <= 1
      ? "Over one year the two are the same: there is no earlier interest to earn on yet"
      : share < 10
        ? "The two curves have barely parted — over this stretch, compounding is a detail"
        : share < 30
          ? "The curves are separating: the gap is interest that earlier interest earned"
          : "Most of the final balance is now interest on interest, not on what was put in"

  return (
    <Figure
      title="Interest earning interest"
      caption={
        <>
          The straight line is what you would have if interest only ever accrued
          on the original {formatNumber(PRINCIPAL, 0)}. The curve is what you
          actually have. The gap between them is not extra generosity — it is
          the interest that earlier interest earned, and it is small enough to
          ignore for a few years and then it is most of the money. Drag the
          years out and watch which of the two quantities the balance is
          actually made of.
        </>
      }
    >
      <div className="rounded-lg border bg-card p-3">
        <ChartContainer config={SERIES} className="h-[240px] w-full">
          <AreaChart data={data} margin={{ left: 4, right: 12, top: 8 }}>
            <defs>
              {/* Ground, not subject: the fill says which curve owns the area
                  without competing with the line that bounds it. */}
              <linearGradient id="under-compound" x1="0" y1="0" x2="0" y2="1">
                <stop
                  offset="0%"
                  stopColor="var(--color-compound)"
                  stopOpacity={0.18}
                />
                <stop
                  offset="100%"
                  stopColor="var(--color-compound)"
                  stopOpacity={0.02}
                />
              </linearGradient>
            </defs>

            {/* Both directions, so any point on either curve can be read back
                to a year and to a balance without squinting along it. */}
            <CartesianGrid {...chartGrid} />
            <XAxis
              dataKey="year"
              type="number"
              domain={[0, shownYears]}
              {...chartAxis({ decimals: 0 })}
            />
            <YAxis
              // Always from zero, and `auto` rather than `dataMax` for the top:
              // pinned to the data the last tick is whatever the balance happens
              // to be, so the axis reads 0, 2,000, 4,000, 6,000, 7,612.
              domain={[0, "auto"]}
              {...chartYAxis({ decimals: 0 })}
            />

            <Area
              dataKey="compound"
              type="monotone"
              stroke="var(--color-compound)"
              strokeWidth={2}
              fill="url(#under-compound)"
              {...chartSeries}
            />
            <Line
              dataKey="simple"
              type="linear"
              stroke="var(--color-simple)"
              strokeWidth={1.5}
              {...chartSeries}
            />

            {/* Reading a value off a curve is most of what a chart is for, and
                the gap between the two series at a given year is this figure's
                whole argument — so the tooltip carries both, and the cursor is a
                hairline at ground weight rather than the default grey slab. */}
            <ChartTooltip
              cursor={chartCursor}
              content={
                <ChartTip
                  heading={(row) =>
                    `Year ${formatNumber(Number(row.year ?? 0), 0)}`
                  }
                  labels={{ compound: "compound", simple: "simple" }}
                  decimals={0}
                />
              }
            />

            {/* The two endpoints, because the gap between them at the right-hand
                edge is the entire argument and it deserves pointing at. */}
            <ReferenceDot
              x={shownYears}
              y={straight(shownYears)}
              r={3}
              fill="var(--color-simple)"
              stroke="var(--card)"
              strokeWidth={2}
            />
            <ReferenceDot
              x={shownYears}
              y={balance(shownYears)}
              r={4}
              fill="var(--color-compound)"
              stroke="var(--card)"
              strokeWidth={2}
            />
          </AreaChart>
        </ChartContainer>

        <p className="mt-2 text-[11px] leading-none text-muted-foreground">
          {status}
        </p>
      </div>

      <Controls>
        <Slider
          label="Annual rate"
          symbol="r"
          symbolName="r, the annual interest rate"
          tone="chart1"
          value={rate}
          min={0}
          max={15}
          step={0.5}
          unit="%"
          onChange={setRate}
        />
        <Slider
          label="Years left alone"
          symbol="t"
          symbolName="t, the number of years"
          value={years}
          min={1}
          max={40}
          step={1}
          unit="years"
          onChange={setYears}
        />
        <Readout
          label="Deposited once"
          symbol="P"
          symbolName="P, the principal — what was put in"
          value={formatNumber(PRINCIPAL, 0)}
        />
        <Readout
          label="Simple interest only"
          symbol="S"
          symbolName="S, the balance if interest never compounded"
          tone="muted"
          formula="= P(1+rt)"
          numbers={`= \\text{${formatNumber(PRINCIPAL, 0)}}(1+${formatNumber(growth, 3)}\\times${years})`}
          value={formatNumber(simple, 0)}
        />
        <Readout
          label="Compounded"
          symbol="A"
          symbolName="A, the balance when interest compounds"
          tone="chart1"
          formula="= P(1+r)^t"
          numbers={`= \\text{${formatNumber(PRINCIPAL, 0)}}(1+${formatNumber(growth, 3)})^{${years}}`}
          value={formatNumber(compound, 0)}
        />
        <Readout
          label="Of that, interest on interest"
          symbol="A-S"
          symbolName="A minus S, the part earned by earlier interest"
          formula="= A-S"
          numbers={`= \\text{${formatNumber(compound, 0)}}-\\text{${formatNumber(simple, 0)}}`}
          value={`${formatNumber(onInterest, 0)} (${formatNumber(share, 0)}%)`}
        />
      </Controls>
    </Figure>
  )
}
