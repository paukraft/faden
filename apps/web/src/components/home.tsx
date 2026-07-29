import type { TopicSummary } from "@workspace/contracts"
import { ArrowRightIcon } from "@phosphor-icons/react"
import { Link } from "@tanstack/react-router"
import { Fragment, useCallback, useRef, useState } from "react"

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
import { onTheGoTopics, recentTopics, VISIBLE_TOPICS } from "@/lib/topic-list"
import { progressLabel, relativeTime } from "@/lib/topic-store"
import { cn } from "@workspace/ui/lib/utils"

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

  // "Carry on" means the ones on the go, so the page shows the same handful the
  // sidebar does rather than a card for every course ever started — at this
  // size, a year of them is a wall between the reader and the box below it.
  // A page at a time from there, same as the sidebar.
  const [limit, setLimit] = useState(VISIBLE_TOPICS)
  const onTheGo = onTheGoTopics(topics)
  const carry = recentTopics(onTheGo, { limit })
  // The last one touched, which is what most visits here are for. `at` rather
  // than an index, because an install with nothing on the go is the one case
  // this page exists to handle well.
  const latest = carry.at(0)
  const rest = carry.slice(1)
  const more = onTheGo.length > carry.length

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

          {latest ? (
            <Section label="Carry on">
              <TopicCard topic={latest} lead />
              {rest.length > 0 ? (
                <div className="mt-2 grid gap-2 sm:grid-cols-2">
                  {rest.map((topic, index) => (
                    <TopicCard
                      key={topic.id}
                      topic={topic}
                      // An odd one out takes the row rather than half of it.
                      // The gap beside a lone card is the page saying a
                      // course is missing from it, and this is the same card
                      // either way — only the lead is set differently.
                      wide={index === rest.length - 1 && rest.length % 2 === 1}
                    />
                  ))}
                </div>
              ) : null}

              {/* The rest are older, not gone. Same page-at-a-time as the
                  sidebar, so the two lists never disagree about how much of the
                  shelf they are showing. */}
              {more ? (
                <button
                  type="button"
                  onClick={() =>
                    setLimit((current) => current + VISIBLE_TOPICS)
                  }
                  className="mt-3 text-xs font-medium text-muted-foreground/70 transition-colors duration-150 hover:text-foreground"
                >
                  Show more
                </button>
              ) : null}
            </Section>
          ) : null}

          <Section label={latest ? "Start something new" : "Start a topic"}>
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

          {latest ? <PassportRow topics={topics} /> : null}
        </div>
      </div>
    </div>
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
    <Link
      to="/t/$threadId"
      params={{ threadId: topic.id }}
      // A column with the readout pushed to the foot of it, because two cards
      // side by side are one card if their lines agree and two if they nearly
      // do — and a course with no sentence under its name is a shorter card
      // than the one beside it.
      // A fill and nothing else: no edge drawn round it and nothing lifting off
      // the page. The card is a different surface from the page it is on, which
      // is the whole of what says it is a card, and pointing at one moves it a
      // shade further.
      className={cn(
        "group flex h-full flex-col rounded-2xl bg-card transition-[background-color,transform] duration-200 ease-out hover:bg-secondary active:scale-[0.995] motion-reduce:transition-none",
        lead ? "p-4 sm:p-5" : "p-4",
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
          className="mt-0.5 size-3.5 shrink-0 text-muted-foreground/50 transition-[transform,color] duration-200 ease-out group-hover:translate-x-0.5 group-hover:text-foreground motion-reduce:transition-none"
        />
      </div>

      <div className="mt-auto pt-5">
        <CourseThread topic={topic} className="mb-2.5" />
        <p className="truncate text-xs font-medium text-muted-foreground/70 tabular-nums">
          {progressLabel(topic)} · {relativeTime(topic.updatedAt)}
        </p>
      </div>
    </Link>
  )
}

/**
 * The course as a thread: one knot per lesson, taught ones behind, the one
 * being taught solid, and the rest of it still to be written on.
 *
 * The roadmap is the only part of a course committed in advance — the points
 * inside a lesson are written just before it is taught — so this is the whole
 * of what can honestly be drawn, and a course with no roadmap yet draws
 * nothing rather than an empty bar.
 *
 * Short fixed spans rather than a thread stretched across the card: a rule the
 * width of the thing it is on, with one knot somewhere along it, is a slider —
 * and this is a readout nobody can drag.
 *
 * Fills alone, one scale of ink from full to nearly gone. Nothing here is
 * outlined or hollow: an open knot is a stroke, and a stroke among a row of
 * filled dots is a different drawing tool showing up for one mark.
 */
function CourseThread({
  topic,
  className,
}: {
  topic: TopicSummary
  className?: string
}) {
  if (topic.lessonCount < 1) return null

  // Null while no lesson is in progress — which is the tutor still working out
  // what the course is, the gap between two lessons, or the course finished.
  // The records written say which: past the last knot, every one is behind.
  const current = topic.lessonNumber
    ? topic.lessonNumber - 1
    : topic.lessonsDone > 0
      ? topic.lessonsDone
      : -1

  return (
    <div aria-hidden className={cn("flex items-center", className)}>
      {Array.from({ length: topic.lessonCount }, (_, index) => (
        <Fragment key={index}>
          {index > 0 ? (
            <span
              className={cn(
                "h-0.5 w-4 rounded-full",
                index <= current ? "bg-foreground/25" : "bg-foreground/10"
              )}
            />
          ) : null}
          {/* The one being taught is marked by being the heaviest knot and a
              shade bigger, not by being the heaviest thing on the card. Full
              ink here would outrank the title above it, and a progress readout
              is not what anyone is meant to look at first. */}
          <span
            className={cn(
              "shrink-0 rounded-full",
              index === current
                ? "size-2 bg-foreground/55"
                : index < current
                  ? "size-1.5 bg-foreground/30"
                  : "size-1.5 bg-foreground/12"
            )}
          />
        </Fragment>
      ))}
    </div>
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
