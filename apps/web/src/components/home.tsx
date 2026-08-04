import type { TopicSummary } from "@workspace/contracts"
import { ArrowRightIcon, BooksIcon } from "@phosphor-icons/react"
import { Link } from "@tanstack/react-router"
import { useCallback, useId, useRef } from "react"

import { useShell } from "@/components/app-shell"
import { StartTopic } from "@/components/chat/start-topic"
import { Logo } from "@/components/logo"
import { PassportDialog } from "@/components/passport"
import { PassportMark } from "@/components/passport-mark"
import { useDocumentTitle } from "@/hooks/use-document-title"
import { categoryIcon } from "@/lib/categories"
import { topicLine } from "@/lib/learning"
import type { ModelListResponse } from "@/lib/models"
import { firstModel } from "@/lib/models"
import { onTheGoTopics, recentTopics } from "@/lib/topic-list"
import { progressLabel, relativeTime } from "@/lib/topic-store"
import { Card } from "@workspace/ui/components/card"
import { cn } from "@workspace/ui/lib/utils"

/**
 * How many courses "Carry on" is: the one being carried on, and two beside it.
 *
 * A number, not a page size — nothing here pages further. The cards are the
 * size they are because each says why the course was started and how far in it
 * is, and a screenful of that is a wall in front of the box below. Past the
 * third, the rest are the library's business.
 */
const CARRY_ON = 3

/**
 * Home: the courses on the go, and the sentence that starts another one.
 *
 * The sidebar already lists the topics, so a page that only listed them again
 * would be the app talking to itself. What it has that the list has not is
 * room: why each course was started, how far through it is, and — for someone
 * arriving with nothing on the go — a box big enough to say what they want in
 * their own words rather than a `+` to press first.
 *
 * Nothing here explains the app to the person running it. Every line is either
 * something they wrote or something the tutor counted.
 */
export function Home({
  topics,
  catalogue,
  onTopicCreated,
}: {
  topics: Array<TopicSummary>
  catalogue: ModelListResponse | null
  onTopicCreated: (topic: TopicSummary) => void
}) {
  const field = useRef<HTMLTextAreaElement>(null)

  // The box is already on the page — opening a dialog holding a second one over
  // it would be the app asking the same question twice.
  useShell({
    onNewTopic: useCallback(() => field.current?.focus(), []),
  })

  // "Carry on" means the ones on the go, and three of those: the cards here are
  // bigger than the sidebar's rows on purpose, and a page of them at this size
  // is a wall between the reader and the box below it. Nothing pages further
  // from here either — past the third card, "the rest" stops being a length
  // problem and becomes the library, which is one press away at the foot of the
  // block.
  const carry = recentTopics(onTheGoTopics(topics), { limit: CARRY_ON })
  // Three courses are a lead and two under it: the one across the top is the
  // last one touched, which is what most visits here are for. Two are a pair
  // and take half the page each — one of two stretched over the other is the
  // page inventing a difference between them. `at` rather than an index,
  // because an install with nothing on the go is the one case this page exists
  // to handle well.
  const pair = carry.length === 2
  const lead = pair ? undefined : carry.at(0)
  const rest = pair ? carry : carry.slice(1)

  // Coming back from a topic, the tab is still named after it.
  useDocumentTitle(null)

  return (
    <div
      className="flex-1 overflow-y-auto"
      style={{ paddingTop: "env(safe-area-inset-top)" }}
    >
      {/* Centred while there is little enough to centre — a first run is a
          mark and one question, and pinning that to the top of a tall window
          would leave it stranded up there. `auto` margins only ever spend
          room that is going spare, so the same page scrolls from the top once
          there are courses filling it. */}
      <div className="mx-auto flex min-h-full w-full max-w-3xl flex-col px-4 sm:px-6">
        {/* More room over the mark on a phone than under it: the floating menu
            and `+` sit in that corner there, and a logo starting just under
            them reads as part of the same bar. On a wider window the controls
            are tucked into the sidebar and the page can breathe evenly again. */}
        <div
          className="my-auto w-full pt-28 pb-16 sm:py-20"
          style={{
            paddingBottom: "calc(env(safe-area-inset-bottom) + 4rem)",
          }}
        >
          {/* Two lines, and between them the only two things worth saying: you
              pick the subject, and it fits itself to you rather than the other
              way round. Nothing about lessons, queues or months — those are how
              it works, and nobody arrives wanting to know how it works. */}
          <Logo className="h-5" />
          <h1 className="mt-4 max-w-md text-lg font-semibold tracking-tight text-pretty">
            Whatever you're curious about.
          </h1>
          <p className="mt-1 max-w-md text-sm text-pretty text-muted-foreground">
            It starts from what you already know and explains it the way you
            think.
          </p>

          {carry.length > 0 ? (
            <Section label="Carry on">
              {lead ? <TopicCard topic={lead} lead /> : null}
              {/* The grid is there for the link at the foot of it even where
                  there is only the lead card above. */}
              <div className={cn("grid gap-2 sm:grid-cols-2", lead && "mt-2")}>
                {rest.map((topic, index) => (
                  <TopicCard
                    key={topic.id}
                    topic={topic}
                    // An odd one out takes the row rather than half of it. The
                    // gap beside a lone card is the page saying a course is
                    // missing from it, and this is the same card either way —
                    // only the lead is set differently.
                    wide={index === rest.length - 1 && rest.length % 2 === 1}
                  />
                ))}

                {/* A row of its own under the courses: it is not one of them,
                    and half a row beside one would say it was. */}
                <AllTopicsRow count={topics.length} />
              </div>
            </Section>
          ) : null}

          <Section
            label={carry.length > 0 ? "Start something new" : "Start a topic"}
          >
            {/* The dialog's line, word for word — it is the one thing worth
                saying here, which is that the box takes a paragraph. */}
            <p className="mb-3 max-w-lg text-sm text-muted-foreground">
              Say as much or as little as you like — why you want it, what you
              already know, how far you want to go. The tutor asks for the rest.
            </p>

            <StartTopic
              catalogue={catalogue}
              fieldRef={field}
              // Nothing added: the composer over a conversation is raised
              // because there is a conversation running under it, and here
              // there is not. Its own surface is the same one the cards
              // above it have, which is all it needs to be a box.
              onCreated={onTopicCreated}
            />

            {/* The tutor cannot run on nothing, and this is where someone finds
                that out — before they have written a paragraph the server will
                only refuse. */}
            {catalogue && !firstModel(catalogue) ? (
              <p className="mt-2 text-xs text-muted-foreground">
                Nothing to teach with yet —{" "}
                <Link
                  to="/settings/providers"
                  className="font-medium underline underline-offset-2 hover:text-foreground"
                >
                  connect a provider
                </Link>{" "}
                and the tutor can start.
              </p>
            ) : null}
          </Section>

          {carry.length > 0 ? <PassportRow topics={topics} /> : null}
        </div>
      </div>
    </div>
  )
}

/**
 * The way to every topic there is, at the foot of the three that are showing.
 *
 * The list above leaves things out on purpose — courses finished, courses put
 * away, and now anything past the third — so the block ends with the place that
 * leaves nothing out. Where the reader stops reading the list is where they
 * find it.
 *
 * The courses' own fill and radius, taking a whole row and the height of one
 * line: a card the size of the ones above it would be a course-shaped hole with
 * no course in it — nothing to say about it, no thread to draw, and a count of
 * another page where their progress goes.
 */
function AllTopicsRow({ count }: { count: number }) {
  return (
    <Card
      interactive
      render={<Link to="/topics" />}
      className="flex items-center gap-3 sm:col-span-2"
    >
      <BooksIcon
        aria-hidden
        className="size-3.5 shrink-0 text-muted-foreground/70"
      />
      <p className="min-w-0 truncate text-sm font-semibold tracking-tight">
        All topics
      </p>
      {/* Every topic, not the three above: the number is the reason to press
          it, and it is the one thing this row can say that they cannot. */}
      <p className="ml-auto shrink-0 text-xs font-medium text-muted-foreground/70 tabular-nums">
        {count} {count === 1 ? "subject" : "subjects"}
      </p>
      <ArrowRightIcon
        weight="bold"
        className="size-3.5 shrink-0 text-muted-foreground/50 transition-[transform,color] duration-200 ease-out group-hover/card:translate-x-0.5 group-hover/card:text-foreground motion-reduce:transition-none"
      />
    </Card>
  )
}

/** Same quiet label the sidebar groups its rows under. */
function Section({
  label,
  children,
}: {
  label: string
  children: React.ReactNode
}) {
  return (
    <section className="mt-10">
      <h2 className="text-sm font-medium text-muted-foreground/70">{label}</h2>
      <div className="mt-2">{children}</div>
    </section>
  )
}

/**
 * A course, at the size it is worth.
 *
 * `lead` is the one being carried on — the last one touched, and the reason
 * most visits to this page happen — so it is set larger and given the width of
 * the page. The rest are the same card at half the width, and say the same
 * things: more than the sidebar row for the same topic, which is the only
 * thing that earns them a place here.
 *
 * `wide` is that same small card taking a whole row, which is what the last of
 * an odd number does rather than sit beside a hole.
 */
function TopicCard({
  topic,
  lead = false,
  wide = false,
}: {
  topic: TopicSummary
  lead?: boolean
  /** Last of an odd number, so it takes the whole row instead of half of it. */
  wide?: boolean
}) {
  const line = topicLine(topic)
  const Mark = categoryIcon(topic.category)

  return (
    <Card
      interactive
      render={<Link to="/t/$threadId" params={{ threadId: topic.id }} />}
      // A column with the readout pushed to the foot of it, because two cards
      // side by side are one card if their lines agree and two if they nearly
      // do — and a course with no sentence under its name is a shorter card
      // than the one beside it.
      className={cn(
        "flex h-full flex-col",
        lead && "sm:p-5",
        wide && "sm:col-span-2"
      )}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          {/* The subject's mark, on the line of the title rather than over it:
              a card carries a name, a sentence and a readout already, and a
              fourth thing stacked above them would be a heading for a heading.
              Sized with the title, so the lead card's mark grows with it. */}
          <p
            className={cn(
              "flex min-w-0 items-center gap-2 font-semibold tracking-tight",
              lead ? "text-base" : "text-sm"
            )}
          >
            {Mark ? (
              <Mark
                aria-hidden
                className={cn(
                  "shrink-0 text-muted-foreground/70",
                  lead ? "size-4" : "size-3.5"
                )}
              />
            ) : null}
            <span className="truncate">{topic.title}</span>
          </p>
          {/* What the course is for. Two lines on every card, lead or not: one
              line is a truncation dressed as a sentence, and the readouts stay
              level anyway because the foot of the card is pushed there rather
              than reached. A topic still being named has no line at all. */}
          {line ? (
            <p className="mt-1 line-clamp-2 text-sm text-pretty text-muted-foreground">
              {line}
            </p>
          ) : null}
        </div>

        <ArrowRightIcon
          weight="bold"
          className="mt-0.5 size-3.5 shrink-0 text-muted-foreground/50 transition-[transform,color] duration-200 ease-out group-hover/card:translate-x-0.5 group-hover/card:text-foreground motion-reduce:transition-none"
        />
      </div>

      <div className="mt-auto pt-5">
        <CourseThread topic={topic} className="mb-2.5" />
        <p className="truncate text-xs font-medium text-muted-foreground/70 tabular-nums">
          {progressLabel(topic)} · {relativeTime(topic.updatedAt)}
        </p>
      </div>
    </Card>
  )
}

/** Knot radius, knot centre to knot centre, and the width of the rule. */
const KNOT_R = 3
const KNOT_PITCH = 22
const THREAD_W = 2

/** Where along the thread a lesson's knot sits. */
const knotX = (index: number) => KNOT_R + index * KNOT_PITCH

/**
 * The course as a thread: one knot per lesson, taught ones behind, the one
 * being taught solid, and the rest of it still to be written on.
 *
 * The roadmap is the only part of a course committed in advance — the points
 * inside a lesson are written just before it is taught — so this is the whole
 * of what can honestly be drawn, and a course with no roadmap yet draws
 * nothing rather than an empty bar.
 *
 * A short fixed length rather than a thread stretched across the card: a rule
 * the width of the thing it is on, with one knot somewhere along it, is a
 * slider — and this is a readout nobody can drag. Every knot the same size for
 * the same reason: one drawn wider than its neighbours sits on the thread
 * rather than in it, which is a bead on a wire, and a bead reads as lifted off
 * the line and grabbable.
 *
 * Fills alone, one scale of ink from full to nearly gone. Nothing here is
 * outlined or hollow: an open knot is a stroke, and a stroke among a row of
 * filled dots is a different drawing tool showing up for one mark. The one
 * being taught is the heaviest of them, but not the heaviest thing on the
 * card — a readout is not what anyone is meant to look at first.
 *
 * One line with the knots on it, and the reason it is drawn rather than laid
 * out: a rule butted against a circle meets it where the circle has no
 * thickness left, so every join is a wedge of bare card and the thread reads as
 * a row of loose dashes. The rule has to run behind the knots — but two
 * translucent inks over each other are darker than either, so a rule simply
 * passing under them would print a bar across every knot. So the knots are
 * taken out of the rule with a mask, and each one laid into the gap it made:
 * one pass of ink everywhere, and nothing overlapping anything.
 */
function CourseThread({
  topic,
  className,
}: {
  topic: TopicSummary
  className?: string
}) {
  // Ahead of the early return: the mask needs a name of its own, because there
  // is more than one of these on the page and a shared one is one thread's
  // knots cut out of another's rule.
  const holes = useId()

  const count = topic.lessonCount
  if (count < 1) return null

  // Null while no lesson is in progress — which is the tutor still working out
  // what the course is, the gap between two lessons, or the course finished.
  // The records written say which: past the last knot, every one is behind.
  const current = topic.lessonNumber
    ? topic.lessonNumber - 1
    : topic.lessonsDone > 0
      ? topic.lessonsDone
      : -1

  // The rule is in two runs meeting under the knot being taught, so that the
  // thread behind it carries the same ink as the knots behind it. Where the
  // course is finished or not yet started, one run is the whole thread and the
  // other is nothing. They meet at a knot's centre, which the mask has taken
  // out, so they never touch and the seam is never drawn.
  const reached = Math.min(current, count - 1)
  const ahead = Math.max(reached, 0)
  const width = (count - 1) * KNOT_PITCH + KNOT_R * 2
  const knots = Array.from({ length: count }, (_, index) => index)

  return (
    <svg
      aria-hidden
      viewBox={`0 0 ${width} ${KNOT_R * 2}`}
      width={width}
      height={KNOT_R * 2}
      className={cn("block", className)}
    >
      <mask id={holes}>
        <rect width={width} height={KNOT_R * 2} fill="white" />
        {knots.map((index) => (
          <circle
            key={index}
            cx={knotX(index)}
            cy={KNOT_R}
            r={KNOT_R}
            fill="black"
          />
        ))}
      </mask>
      {/* Both runs end on a knot's centre rather than at the end of the row. A
          knot is round and the rule is square, so a rule carried out to the
          rim leaves its two corners standing outside the circle — a nub off the
          end of the thread. Stopped at the centre, every end of it is a good
          way inside a knot, and the mask takes it from there. */}
      <g mask={`url(#${holes})`}>
        {reached > 0 ? (
          <rect
            x={knotX(0)}
            y={KNOT_R - THREAD_W / 2}
            width={knotX(reached) - knotX(0)}
            height={THREAD_W}
            className="fill-foreground/30"
          />
        ) : null}
        {ahead < count - 1 ? (
          <rect
            x={knotX(ahead)}
            y={KNOT_R - THREAD_W / 2}
            width={knotX(count - 1) - knotX(ahead)}
            height={THREAD_W}
            className="fill-foreground/12"
          />
        ) : null}
      </g>
      {knots.map((index) => (
        <circle
          key={index}
          cx={knotX(index)}
          cy={KNOT_R}
          r={KNOT_R}
          className={
            index === current
              ? "fill-foreground/55"
              : index < current
                ? "fill-foreground/30"
                : "fill-foreground/12"
          }
        />
      ))}
    </svg>
  )
}

/**
 * The one thing here that is not about a subject.
 *
 * Both figures are counted off the courses on this install rather than read
 * from the file — the Passport itself is a fetch, and it opens over this list
 * rather than replacing it.
 */
function PassportRow({ topics }: { topics: Array<TopicSummary> }) {
  const points = topics.reduce((total, topic) => total + topic.pointsDone, 0)

  return (
    <PassportDialog
      trigger={
        <button
          type="button"
          className="passport-row group mt-10 flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left transition-colors duration-150 ease-out hover:bg-accent"
        >
          <PassportMark className="size-4 shrink-0" />
          <div className="min-w-0 flex-1">
            <p className="text-sm font-medium">Knowledge Passport</p>
            <p className="truncate text-xs text-muted-foreground/70 tabular-nums">
              {topics.length} {topics.length === 1 ? "subject" : "subjects"} ·{" "}
              {points} {points === 1 ? "point" : "points"} taught
            </p>
          </div>
          <ArrowRightIcon
            weight="bold"
            className="size-3.5 shrink-0 text-muted-foreground/50 transition-[transform,color] duration-200 ease-out group-hover:translate-x-0.5 group-hover:text-foreground motion-reduce:transition-none"
          />
        </button>
      }
    />
  )
}
