import type { TopicSummary, UsageReportResponse } from "@workspace/contracts"
import { Link } from "@tanstack/react-router"
import { useEffect, useMemo, useState } from "react"
import { Bar, BarChart, XAxis, YAxis } from "recharts"

import { ProviderAvatar } from "@/components/provider-logos"
import { useTopics } from "@/hooks/use-topics"
import { categoryIcon } from "@/lib/categories"
import type { DayPoint, Spend } from "@/lib/cost"
import {
  amountLabel,
  builderShare,
  CACHE_STRAIN,
  cacheShare,
  daySeries,
  isSpent,
  percentLabel,
  perLabel,
  spendOf,
  sumAmounts,
  tokenLabel,
  trend,
  trendLabel,
} from "@/lib/cost"
import { fetchProviders, fetchUsage } from "@/lib/server"
import { Card } from "@workspace/ui/components/card"
import type { ChartConfig } from "@workspace/ui/components/chart"
import { ChartContainer, ChartTooltip } from "@workspace/ui/components/chart"
import { Skeleton } from "@workspace/ui/components/skeleton"
import { cn } from "@workspace/ui/lib/utils"

/**
 * How far back the chart runs, and the two stretches compared under it.
 *
 * A month of columns is as much as fits at this width without becoming hair,
 * and a fortnight is two weeks because the useful reading is this week against
 * last — not against an average, which smooths away the only thing worth
 * noticing.
 */
const CHART_DAYS = 30
const WEEK = 7

/** What "a month" means where a month is being projected rather than named. */
const MONTH = 30

/**
 * What the teaching has cost, on the one page that adds it up.
 *
 * A total answers nothing anyone can act on. A course that cost more than
 * another is usually just a longer course, and a bill with no span attached is
 * not a rate — so every figure here is divided by something: a lesson, a day, a
 * week, the week before it. The three cuts underneath are the three ways spend
 * actually varies — over time, by who was paid for it, and by what was being
 * learned.
 */
export function UsageSettings() {
  const { topics, loaded } = useTopics()
  const [report, setReport] = useState<UsageReportResponse | null>(null)
  const [failed, setFailed] = useState<string | null>(null)
  /** Provider id to the name Pi calls it, for the section that names them. */
  const [names, setNames] = useState<Map<string, string>>(new Map())

  useEffect(() => {
    let live = true
    fetchUsage()
      .then((next) => live && setReport(next))
      .catch((cause: Error) => live && setFailed(cause.message))

    // Every provider Pi knows, not the model catalogue: a provider switched
    // off is missing from the catalogue and still on last month's bill, and
    // "anthropic" where the rest of the app says "Anthropic" reads as a
    // different thing entirely. A failure here costs the page nothing — the
    // ids are what was recorded, and they stand on their own.
    fetchProviders()
      .then((next) => {
        if (!live) return
        setNames(
          new Map(
            next.providers.map((provider) => [provider.id, provider.name])
          )
        )
      })
      .catch(() => {})
    return () => {
      live = false
    }
  }, [])

  const spend = report ? spendOf(report.total) : null

  const subjects = useMemo(
    () =>
      // Every course, including finished and archived ones: what was spent was
      // spent, and a list that quietly dropped the courses you put away would
      // not add up to the total above it.
      [...topics]
        .map((topic) => ({ topic, spend: spendOf(topic.usage) }))
        .filter((row) => isSpent(row.spend))
        .sort((a, b) => b.spend.amount - a.spend.amount),
    [topics]
  )

  const lessons = topics.reduce((total, topic) => total + topic.lessonsDone, 0)

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col gap-1">
        <h1 className="text-lg font-semibold tracking-tight">Usage</h1>
        <p className="text-sm text-pretty text-muted-foreground">
          What the tutor has spent teaching you, counted turn by turn by the
          providers themselves.
        </p>
      </header>

      {failed ? (
        <p className="rounded-xl bg-destructive/10 p-3 text-sm text-pretty text-destructive">
          {failed}
        </p>
      ) : !report || !spend || !loaded ? (
        <Waiting />
      ) : !isSpent(spend) ? (
        <Card
          size="sm"
          render={<p />}
          className="text-sm text-pretty text-muted-foreground"
        >
          Nothing spent yet. The first lesson you are taught is the first thing
          that appears here.
        </Card>
      ) : (
        <>
          <Headline
            spend={spend}
            subjects={topics.length}
            lessons={lessons}
            days={report.days.length}
          />

          <Rates
            spend={spend}
            lessons={lessons}
            activeDays={report.days.length}
          />

          <OverTime spend={spend} report={report} />

          <Providers spend={spend} report={report} names={names} />

          <Section label="Per subject" count={subjects.length}>
            {subjects.map((row) => (
              <SubjectRow
                key={row.topic.id}
                topic={row.topic}
                spend={row.spend}
                of={spend.amount}
              />
            ))}
          </Section>

          <Footnote spend={spend} />
        </>
      )}
    </div>
  )
}

/**
 * The whole bill, and the two things it is made of.
 *
 * The split is teaching against figure-building, from the stretch where figures
 * were built by a second agent whose spend was logged separately. The tutor
 * builds its own again, so nothing adds to the figures side today and the split
 * hides itself once there is none to draw — but a course taught back then is
 * still owed an honest account of where its money went.
 */
function Headline({
  spend,
  subjects,
  lessons,
  days,
}: {
  spend: Spend
  subjects: number
  lessons: number
  /** Days anything was spent — the span the total is "so far" over. */
  days: number
}) {
  const figures = builderShare(spend)

  return (
    <Card render={<section />} className="flex flex-col">
      <span className="text-xs font-medium text-muted-foreground/70">
        Spent so far
      </span>
      <span className="mt-0.5 text-2xl font-semibold tracking-tight tabular-nums">
        {amountLabel(spend)}
      </span>
      <span className="mt-0.5 text-xs text-muted-foreground/70 tabular-nums">
        {plural(subjects, "subject")} · {plural(lessons, "lesson")} taught ·{" "}
        {/* Days you were taught on, not days since you started: an app you
            opened twice in a fortnight has spent over two days, and saying
            fourteen would halve every rate on the page. */}
        {plural(days, "day")}
        {/* The tokens are the headline already where nothing was priced. */}
        {spend.priced ? ` · ${tokenLabel(spend.tokens)}` : null}
      </span>

      {/* Only where there is a division to draw. A bar of one colour is a bar
          saying nothing, and on a subscription there are no dollars to divide
          in the first place. */}
      {figures === null ? null : (
        <>
          <div className="mt-3.5 flex h-1.5 gap-0.5 overflow-hidden">
            <span
              className="rounded-full bg-foreground/55"
              style={{ width: `${(1 - figures) * 100}%` }}
            />
            <span
              className="rounded-full bg-foreground/25"
              style={{ width: `${figures * 100}%` }}
            />
          </div>
          <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1">
            <Key
              ink="bg-foreground/55"
              label="Teaching"
              value={amountLabel(spend, spend.amount - spend.builder)}
            />
            <Key
              ink="bg-foreground/25"
              label="Figures"
              value={amountLabel(spend, spend.builder)}
            />
          </div>
        </>
      )}
    </Card>
  )
}

function Key({
  ink,
  label,
  value,
}: {
  ink: string
  label: string
  value: string
}) {
  return (
    <span className="flex items-center gap-1.5 text-xs text-muted-foreground/70">
      <span className={cn("size-1.5 shrink-0 rounded-full", ink)} />
      {label}
      <span className="font-medium text-foreground/80 tabular-nums">
        {value}
      </span>
    </span>
  )
}

/**
 * The three figures that can be compared with something.
 *
 * A lesson first, because it is the only one denominated in what the app is
 * for: turns and tokens are how the bill was arrived at, a lesson is what was
 * bought. A day next, over the days you were actually taught — the rate you
 * would notice on a statement. Cache last and treated as a reading rather than
 * a rate: it is the one that says why the other two moved.
 */
function Rates({
  spend,
  lessons,
  activeDays,
}: {
  spend: Spend
  lessons: number
  activeDays: number
}) {
  const cached = cacheShare(spend)
  const strained = cached !== null && cached < CACHE_STRAIN

  return (
    <div className="grid gap-2 sm:grid-cols-3">
      <Rate
        value={perLabel(spend, lessons)}
        unit="a lesson"
        note={`${plural(lessons, "lesson")} taught · ${plural(spend.turns, "turn")}`}
      />
      <Rate
        value={perLabel(spend, activeDays)}
        unit="a day"
        note={`On the ${plural(activeDays, "day")} you were taught`}
      />
      <Rate
        value={cached === null ? null : percentLabel(cached)}
        unit="cached"
        note={
          strained
            ? "Low — the prompt is being re-read at full rate"
            : "Prompt tokens served from the provider's cache"
        }
        warn={strained}
      />
    </div>
  )
}

function Rate({
  value,
  unit,
  note,
  warn = false,
}: {
  /** Null where the figure would be a division by nothing. */
  value: string | null
  unit: string
  note: string
  warn?: boolean
}) {
  return (
    <Card size="sm" className="flex flex-col">
      <span className="flex items-baseline gap-1.5">
        <span
          className={cn(
            "text-base font-semibold tracking-tight tabular-nums",
            // The one reading here that can be bad news says so in the colour
            // the rest of the app keeps for something being wrong.
            warn && "text-destructive",
            value === null && "text-muted-foreground/50"
          )}
        >
          {value ?? "—"}
        </span>
        <span className="text-xs text-muted-foreground/70">{unit}</span>
      </span>
      <span className="mt-0.5 text-xs text-pretty text-muted-foreground/70">
        {note}
      </span>
    </Card>
  )
}

/**
 * The last month, day by day, and this week against the one before it.
 *
 * The cut a total cannot make. Everything above this is cumulative — true
 * forever, and therefore never news — where a month of columns says whether the
 * thing is speeding up, and the week-on-week line says it in one number.
 *
 * A calendar window rather than the last thirty days that had spend: the empty
 * columns are the reading. A week off looks like a week off, and a course
 * running every night looks like one.
 */
function OverTime({
  spend,
  report,
}: {
  spend: Spend
  report: UsageReportResponse
}) {
  const month = daySeries(report.days, {
    count: CHART_DAYS,
    priced: spend.priced,
  })
  const fortnight = month.slice(-WEEK * 2)
  const week = sumAmounts(fortnight.slice(WEEK))
  const before = sumAmounts(fortnight.slice(0, WEEK))
  const change = trend(week, before)

  return (
    <section className="flex flex-col gap-2">
      <h2 className="text-xs font-medium text-muted-foreground/70">
        Over time
      </h2>

      <Card className="flex flex-col">
        <div className="flex items-baseline justify-between gap-3">
          <span className="text-xs font-medium text-muted-foreground/70">
            Last {CHART_DAYS} days
          </span>
          <span className="text-sm font-medium tabular-nums">
            {amountLabel(spend, sumAmounts(month))}
          </span>
        </div>

        <DailyChart days={month} spend={spend} />
      </Card>

      <div className="grid gap-2 sm:grid-cols-2">
        <Rate
          value={week > 0 ? amountLabel(spend, week) : null}
          unit="this week"
          note={
            change === null
              ? `Nothing spent the ${WEEK} days before`
              : `${trendLabel(change)} on the week before — ${amountLabel(spend, before)}`
          }
        />
        <Rate
          value={
            // The week's rate carried out to a month rather than the last
            // month's total, which is the number above. Said as "at this rate"
            // because that is exactly what it is: an answer to "if I carry on
            // like this", not a bill anyone has been sent.
            week > 0 ? amountLabel(spend, (week / WEEK) * MONTH) : null
          }
          unit="a month"
          note="At this week's rate"
        />
      </div>
    </section>
  )
}

/**
 * A month of days as columns.
 *
 * Recharts, and the same `ChartContainer` the course figures are drawn in —
 * there is one charting library in this repo and no reason for the app's own
 * chrome to be the exception. Its defaults are turned down the way the figures
 * turn them down: no ruled axes, no grid, no entrance animation, and a tooltip
 * on the card's own surface rather than a third one of its own.
 *
 * A category axis rather than dates as numbers: the series is already one point
 * per day with the gaps filled, so every column is a day whether or not
 * anything was spent on it, and the spacing is the calendar's.
 */
const DAILY = {
  // The app's own ink rather than `--chart-1`. A series colour is for telling
  // two series apart, and there is one here — on a page whose every other bar
  // is drawn in foreground, a blue strip would be the only colour in the
  // window and would read as the thing to look at first.
  amount: { label: "Spent", color: "var(--foreground)" },
} satisfies ChartConfig

function DailyChart({ days, spend }: { days: Array<DayPoint>; spend: Spend }) {
  return (
    <>
      <ChartContainer
        config={DAILY}
        // Its own height rather than the container's 16:9: this is a strip
        // under a heading, not a figure someone came to read.
        className="mt-3 aspect-auto h-14 w-full"
      >
        <BarChart data={days} margin={{ top: 2 }} barCategoryGap={1}>
          <XAxis dataKey="date" hide />
          <YAxis hide />
          <ChartTooltip
            cursor={{ fill: "var(--foreground)", fillOpacity: 0.06 }}
            // Tight to the column rather than the default 10px, which on a
            // strip this short puts the reading outside the card it belongs to.
            offset={8}
            content={<DayTip spend={spend} />}
          />
          <Bar
            dataKey="amount"
            fill="var(--color-amount)"
            fillOpacity={0.4}
            radius={1}
            isAnimationActive={false}
            // Every day keeps a mark on the baseline. Without it a fortnight
            // off is blank paper, which reads as a chart that failed to load
            // rather than as a fortnight off — and a day that cost a little is
            // rounded away beside one that cost twenty times more.
            minPointSize={(value) => (Number(value) > 0 ? 3 : 1)}
          />
        </BarChart>
      </ChartContainer>

      <div className="mt-1.5 flex items-baseline justify-between text-xs text-muted-foreground/70 tabular-nums">
        <span>{dayLabel(days[0].date)}</span>
        <span>today</span>
      </div>
    </>
  )
}

/**
 * The day under the pointer, said the way this page says everything else.
 *
 * Not the design system's `ChartTooltipContent`: that is a bordered card with a
 * shadow, and it arrives on top of a card that is already a card — a third
 * surface, lifted off the page, for four words. Nothing else here casts a
 * shadow or draws an edge.
 *
 * So it is one line at the size the page's own readouts are: the date muted,
 * the number held beside it in tabular figures, told apart from the card under
 * it by fill alone — the app's hover grey, which is the one tone that is a step
 * off a card in both themes. The same shape the course figures use for the same
 * reason — see `ChartTip` in the artifacts kit, which cannot be imported across
 * apps and is worth lifting into the UI package the next time either changes.
 */
function DayTip({
  active,
  payload,
  spend,
}: {
  /** Injected by Recharts. */
  active?: boolean
  /** Injected by Recharts — one entry, since there is one series. */
  payload?: Array<{ payload?: DayPoint }>
  spend: Spend
}) {
  const day = payload?.[0]?.payload
  if (!active || !day) return null

  return (
    <div className="flex items-baseline gap-2 rounded-md bg-secondary px-2 py-1 text-[11px] leading-none">
      <span className="text-muted-foreground">{dayLabel(day.date)}</span>
      {/* A day that cost nothing says so in words. "$0.00" is the one reading
          here that would be read as a rounding rather than as a day off. */}
      <span className="font-medium tabular-nums">
        {day.amount > 0 ? amountLabel(spend, day.amount) : "nothing"}
      </span>
    </div>
  )
}

/** "12 Jul" — a day named the way a date is spoken, not the way it is stored. */
function dayLabel(date: string): string {
  const [year, month, day] = date.split("-").map(Number)
  return new Date(year, month - 1, day).toLocaleDateString(undefined, {
    day: "numeric",
    month: "short",
  })
}

/**
 * Who was actually paid, and what for.
 *
 * The strongest lever on this whole page: what a course costs depends far more
 * on which model taught it than on what it was about, and this app puts a model
 * picker in the composer. Two courses of the same length at wildly different
 * prices are usually two providers, and this is the only place that shows it.
 *
 * Grouped by provider with its models under it, because the account is what
 * gets billed and the model is what explains the number.
 */
function Providers({
  spend,
  report,
  names,
}: {
  spend: Spend
  report: UsageReportResponse
  /** Provider id to the name Pi calls it. Empty until that list arrives. */
  names: Map<string, string>
}) {
  const groups = useMemo(() => {
    const byProvider = new Map<
      string | null,
      { provider: string | null; amount: number; models: Array<string> }
    >()

    for (const row of report.models) {
      const amount = spend.priced
        ? row.cost
        : row.input + row.cacheRead + row.output
      const group = byProvider.get(row.provider) ?? {
        provider: row.provider,
        amount: 0,
        models: [],
      }
      group.amount += amount
      // The id without its provider on the front: the row is already under the
      // provider's own name, and repeating it in every model is a column of
      // "anthropic/" nobody reads twice.
      if (row.model) group.models.push(row.model.split("/").slice(1).join("/"))
      byProvider.set(row.provider, group)
    }

    return [...byProvider.values()].sort((a, b) => b.amount - a.amount)
  }, [report.models, spend.priced])

  // Nothing to compare: one provider with no name to give is what an install
  // that imported its history from Pi's transcripts starts as, and a section
  // reading "not recorded, 100%" is a section saying nothing.
  if (groups.length === 1 && groups[0]?.provider === null) return null

  return (
    <Section label="Per provider" count={groups.length}>
      {groups.map((group) => (
        <ProviderRow
          key={group.provider ?? "unknown"}
          providerId={group.provider}
          name={
            group.provider
              ? (names.get(group.provider) ?? group.provider)
              : "Not recorded"
          }
          models={group.models}
          amount={group.amount}
          spend={spend}
          of={spend.amount}
        />
      ))}
    </Section>
  )
}

function ProviderRow({
  providerId,
  name,
  models,
  amount,
  spend,
  of,
}: {
  /** Null for spend recorded before the model was kept against it. */
  providerId: string | null
  name: string
  models: Array<string>
  amount: number
  spend: Spend
  of: number
}) {
  const share = of > 0 ? amount / of : 0

  return (
    <Card size="sm" className="flex items-center gap-3">
      {providerId ? (
        <ProviderAvatar providerId={providerId} name={name} />
      ) : (
        // The avatar's tile with a question mark in it rather than a monogram:
        // there is no initial to draw, and the mark says the row is a gap in
        // the record rather than a provider called something odd.
        <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-background text-xs text-muted-foreground/50">
          ?
        </span>
      )}

      <div className="flex min-w-0 flex-1 flex-col">
        <span className="flex min-w-0 items-baseline gap-2">
          <span className="truncate text-sm font-medium">{name}</span>
          <span className="ml-auto shrink-0 text-sm font-medium tabular-nums">
            {amountLabel(spend, amount)}
          </span>
        </span>

        <span className="mt-1.5 flex h-1 overflow-hidden rounded-full bg-foreground/10">
          <span
            className="rounded-full bg-foreground/40"
            style={{ width: `${share * 100}%` }}
          />
        </span>

        <span className="mt-1.5 truncate text-xs text-muted-foreground/70 tabular-nums">
          {percentLabel(share)}
          {models.length > 0 ? ` · ${models.join(", ")}` : null}
        </span>
      </div>
    </Card>
  )
}

/** The same quiet heading the providers list groups its rows under. */
function Section({
  label,
  count,
  children,
}: {
  label: string
  count: number
  children: React.ReactNode
}) {
  return (
    <section className="flex flex-col gap-2">
      <h2 className="flex items-baseline gap-2 text-xs font-medium text-muted-foreground/70">
        {label}
        <span className="tabular-nums">{count}</span>
      </h2>
      <div className="flex flex-col gap-2">{children}</div>
    </section>
  )
}

/**
 * One course, at what it cost and what that bought.
 *
 * A link to the course rather than a row of figures: the answer to "why is this
 * one so expensive" is the conversation itself, and this is the only screen
 * that will ever have told you which one to open.
 */
function SubjectRow({
  topic,
  spend,
  of,
}: {
  topic: TopicSummary
  spend: Spend
  /** Everything spent, which is what the bar is a share of. */
  of: number
}) {
  const Mark = categoryIcon(topic.category)
  // Lessons where there are lessons: a course still on its first one has none
  // taught yet, and a rate per zero is not a rate.
  const rate =
    topic.lessonsDone > 0
      ? { label: perLabel(spend, topic.lessonsDone), unit: "a lesson" }
      : { label: perLabel(spend, spend.turns), unit: "a turn" }
  const share = of > 0 ? spend.amount / of : 0

  return (
    <Card
      size="sm"
      interactive
      render={<Link to="/t/$threadId" params={{ threadId: topic.id }} />}
      className="flex flex-col"
    >
      <span className="flex min-w-0 items-baseline gap-2">
        {Mark ? (
          <Mark
            aria-hidden
            className="size-3.5 shrink-0 translate-y-0.5 text-muted-foreground/70"
          />
        ) : null}
        <span className="truncate text-sm font-medium">{topic.title}</span>
        <span className="ml-auto shrink-0 text-sm font-medium tabular-nums">
          {amountLabel(spend)}
        </span>
      </span>

      {/* A share of everything spent rather than of the biggest course. Drawn
          against the total, no bar can fill its row — and a full-width rule
          inside a card reads as an edge of the card rather than as a reading.
          The same scale of ink the course threads on the home page use. */}
      <span className="mt-2 flex h-1 overflow-hidden rounded-full bg-foreground/10">
        <span
          className="rounded-full bg-foreground/40"
          style={{ width: `${share * 100}%` }}
        />
      </span>

      <span className="mt-1.5 truncate text-xs text-muted-foreground/70 tabular-nums">
        {percentLabel(share)}
        {rate.label ? ` · ${rate.label} ${rate.unit}` : null} ·{" "}
        {plural(topic.lessonsDone, "lesson")} taught
        {topic.archivedAt ? " · put away" : null}
      </span>
    </Card>
  )
}

/**
 * Where the numbers come from, said once at the foot of the page.
 *
 * Worth the two sentences: a page of money that does not say who counted it
 * invites the reader to assume it was estimated here, and the second sentence
 * is the only warning anyone gets that a subscription's zero is not a free
 * course.
 */
function Footnote({ spend }: { spend: Spend }) {
  return (
    <p className="text-xs text-pretty text-muted-foreground/70">
      Every figure is the provider's own count, recorded as each turn finished —
      nothing here is estimated.{" "}
      {spend.priced
        ? "A provider on a subscription reports tokens and no price, so a course taught on one adds tokens here and nothing to the total."
        : "Nothing you are connected to reports a price, so this is counted in tokens — the plan was billed, not the turn."}
    </p>
  )
}

/** The page's own shape, held while the topic list is still on its way. */
function Waiting() {
  return (
    <div className="flex flex-col gap-6">
      <Skeleton className="h-[6.75rem] rounded-2xl" />
      <div className="grid gap-2 sm:grid-cols-3">
        {[0, 1, 2].map((slot) => (
          <Skeleton key={slot} className="h-16 rounded-xl" />
        ))}
      </div>
    </div>
  )
}

const plural = (count: number, noun: string) =>
  `${count} ${noun}${count === 1 ? "" : "s"}`
