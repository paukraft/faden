import type { TopicSummary } from "@workspace/contracts"
import {
  ArchiveIcon,
  ArrowElbowDownRightIcon,
  GearSixIcon,
  MagnifyingGlassIcon,
  PlusIcon,
  XIcon,
} from "@phosphor-icons/react"
import type { ReactNode, Ref } from "react"
import { Link } from "@tanstack/react-router"
import { useEffect, useMemo, useRef, useState } from "react"

import type { OutlineEntry, OutlineLesson, PlannedLesson } from "@/lib/learning"
import { Logo } from "@/components/logo"
import { PassportDialog } from "@/components/passport"
import { PassportMark } from "@/components/passport-mark"
import { categoryIcon } from "@/lib/categories"
import { hitArea } from "@/lib/layout"
import { messageAnchorId } from "@/lib/learning"
import {
  matchTopics,
  onTheGoTopics,
  recentTopics,
  VISIBLE_TOPICS,
} from "@/lib/topic-list"
import { progressLabel, relativeTime } from "@/lib/topic-store"
import { Button } from "@workspace/ui/components/button"
import { Input } from "@workspace/ui/components/input"
import { Reveal } from "@workspace/ui/components/reveal"
import { ScrollFade } from "@workspace/ui/components/scroll-fade"
import { Skeleton } from "@workspace/ui/components/skeleton"
import {
  Sidebar,
  SidebarTrigger,
  useSidebar,
} from "@workspace/ui/components/sidebar"
import { cn } from "@workspace/ui/lib/utils"

/**
 * Interactive rows share one press + hover treatment — and, where the pointer
 * is a fingertip, a row tall enough to be one. The sheet these live in on a
 * phone is the only navigation there is, so it is worth the height.
 */
const row =
  "transition-[background-color,color,transform] duration-150 ease-out active:scale-[0.98] hover:bg-accent pointer-coarse:min-h-9"

/**
 * How a lesson row arrives.
 *
 * Every row of the lower half is written into a place that was already being
 * held for it — the placeholder below drew the row before the title existed —
 * so it has nowhere to travel from and nothing to do but resolve. Short, too:
 * a slow fade on a word landing on top of the bar it replaces reads as the
 * panel thinking about it.
 */
const settle =
  "animate-in duration-150 ease-out fade-in motion-reduce:animate-none"

/**
 * A titled run of rows.
 *
 * `label` is a node rather than a string because one of these groups trades its
 * title for a search field — the row is the same height either way, so the list
 * under it does not move when it does.
 */
function Group({
  label,
  action,
  children,
}: {
  label: ReactNode
  /** Held to the right of the title, where a group has something to press. */
  action?: ReactNode
  children: React.ReactNode
}) {
  return (
    <div className="flex shrink-0 flex-col gap-1">
      <div className="flex h-7 shrink-0 items-center gap-1 px-2">
        <div className="min-w-0 flex-1 text-sm font-medium text-muted-foreground/70">
          {label}
        </div>
        {action}
      </div>
      <div className="flex flex-col gap-0.5">{children}</div>
    </div>
  )
}

/**
 * The magnifier, and the way back out of it.
 *
 * One button rather than two: it is the same control throughout, and both marks
 * cross-fade in the one slot so the cross reads as the magnifier having opened
 * something rather than as a different button appearing where it was.
 */
function SearchToggle({
  searching,
  onToggle,
}: {
  searching: boolean
  onToggle: () => void
}) {
  return (
    <Button
      variant="ghost"
      size="icon-sm"
      aria-label={searching ? "Close search" : "Search topics"}
      onClick={onToggle}
      className={cn(
        hitArea,
        // The same small ghost button the panel's own header carries, on the
        // rows' radius. Not the shared row treatment: that grows to a
        // fingertip's height on touch, and this one lives inside a row already
        // the height of one — the widened target underneath it, which reaches
        // 8px past a 24px button in every direction, is what answers a
        // fingertip here without the row growing to do it.
        "rounded-lg text-muted-foreground/70"
      )}
    >
      <span className="t-icon-swap" data-state={searching ? "b" : "a"}>
        <span className="t-icon" data-icon="a">
          <MagnifyingGlassIcon className="size-3.5" />
        </span>
        <span className="t-icon" data-icon="b">
          <XIcon className="size-3.5" />
        </span>
      </span>
    </Button>
  )
}

/**
 * What the sidebar can say about the topic that is open, if one is.
 *
 * All of it is a reading position seen from the side, so none of it exists on a
 * page that is not a conversation — the home page passes nothing and the two
 * lower groups simply are not there.
 */
export interface Legend {
  outline: Array<OutlineLesson>
  ahead: Array<PlannedLesson>
  /** Lesson number the first unwritten lesson takes, so numbering runs on. */
  aheadFrom: number
  /** Lesson being read — the one that unfolds. */
  activeLessonId: string | undefined
  /** Entry reached inside it, if the reader is past the divider. */
  activeEntryId: string | undefined
  onNavigate: (anchorId: string) => void
}

function TopicRow({
  topic,
  isActive,
  onOpen,
  onArchive,
}: {
  topic: TopicSummary
  isActive: boolean
  onOpen: (threadId: string) => void
  onArchive: (topic: TopicSummary) => void
}) {
  const Mark = categoryIcon(topic.category)

  return (
    // The row and the way out of it are siblings, not nested buttons. Space for
    // the second control is held whether or not it is showing, so a title never
    // reflows under the pointer that is about to click it.
    <div className="group/topic relative">
      <button
        type="button"
        onClick={() => onOpen(topic.id)}
        className={cn(
          row,
          "flex w-full items-center gap-2 rounded-lg py-1.5 pr-9 pl-2 text-left",
          isActive && "bg-accent"
        )}
      >
        {/* What subject this is, before the name of it — a column of marks
            down the list is the one thing here that can be read without
            reading. Muted: it says which of your courses this is, and the
            title is what says which course. Space is not held for a topic
            still being named: an empty gutter beside one row of twelve is
            the list looking broken rather than the list waiting. */}
        {Mark ? (
          <Mark
            aria-hidden
            className="size-4 shrink-0 text-muted-foreground/70"
          />
        ) : null}

        <span className="flex min-w-0 flex-col gap-0.5">
          <span className="truncate text-sm font-medium text-foreground">
            {topic.title}
          </span>
          <span className="truncate text-xs font-medium text-muted-foreground/70 tabular-nums">
            {progressLabel(topic)} · {relativeTime(topic.updatedAt)}
          </span>
        </span>
      </button>

      {/* Out of the way until pointed at — and on a touch screen, where
          nothing is ever pointed at, simply there.

          Archive rather than delete: this is the control you reach for when a
          course is in your way, which is often, and it undoes itself. Ending a
          course for good is rare, unmakeable, and lives on the page that can
          hold both without the two targets overlapping. */}
      <button
        type="button"
        aria-label={`Archive ${topic.title}`}
        onClick={() => onArchive(topic)}
        className={cn(
          hitArea,
          "absolute top-1/2 right-1 -translate-y-1/2 rounded-md p-1.5 text-muted-foreground/70 opacity-0 transition-opacity duration-150 group-hover/topic:opacity-100 hover:bg-background hover:text-foreground focus-visible:opacity-100 focus-visible:outline-2 focus-visible:outline-ring pointer-coarse:opacity-100"
        )}
      >
        <ArchiveIcon className="size-3.5" />
      </button>
    </div>
  )
}

/**
 * The topics, and the two ways to the ones that are not showing.
 *
 * Everything about the shelf lives in the one row: the heading is the link to
 * all of it, the magnifier searches all of it, and the field the magnifier opens
 * takes the heading's place rather than adding a row above it. Nothing under it
 * moves when any of that happens.
 */
function TopicsGroup({
  topics,
  activeTopicId,
  onOpen,
  onArchive,
  onLeave,
}: {
  topics: Array<TopicSummary>
  activeTopicId: string | undefined
  onOpen: (threadId: string) => void
  onArchive: (topic: TopicSummary) => void
  /** Closes the sheet on a phone, where this list is over the conversation. */
  onLeave: () => void
}) {
  // One piece of state for both: null is closed, and a string — empty
  // included — is the field being open with that much typed into it.
  const [query, setQuery] = useState<string | null>(null)
  // Grows a page at a time and never shrinks. Asking for more of the list is
  // an answer to a question the list asked, and taking it back afterwards
  // would be the list asking it again.
  const [limit, setLimit] = useState(VISIBLE_TOPICS)
  const field = useRef<HTMLInputElement>(null)

  const searching = query !== null
  // What the list is about, before any question of how much of it fits. `more`
  // is measured against this rather than against every topic there is, so the
  // press only ever appears when there is another page of the same list.
  const onTheGo = useMemo(
    () => onTheGoTopics(topics, activeTopicId),
    [topics, activeTopicId]
  )
  const visible = useMemo(
    () =>
      query
        ? matchTopics(topics, query)
        : recentTopics(onTheGo, { activeTopicId, limit }),
    [topics, onTheGo, query, activeTopicId, limit]
  )
  const more = !searching && onTheGo.length > visible.length

  useEffect(() => {
    if (searching) field.current?.focus()
  }, [searching])

  return (
    <Group
      label={
        // Both halves stay in the one cell and cross-fade, so the field is the
        // title having become one rather than a second row arriving. Timing is
        // the text-swap tuning from transitions.dev — 150ms, 4px of travel,
        // 2px of blur — and the same ease-in-out the icon beside it swaps on,
        // because the two are halves of one gesture and a row cannot be in two
        // curves at once. The word leaves upwards and the field arrives from
        // below, which is the direction a replacement comes from.
        // Exactly one of the two is in the accessibility tree at a time: both
        // are always mounted so they can cross-fade, and a group announcing
        // both a title and a field — or, with the title always hidden, neither
        // — is the aggregate of that trick leaking out.
        <span className="grid">
          {/* The heading is the way to the whole shelf. The list under it is
              only ever part of what there is — leaving things out is the point
              of it — so the word that names the part is where the reader is
              already looking when they wonder about the rest.

              Still a heading, not a control: no box, no mark after it. The word
              goes darker under the pointer, which is the whole of what a link
              owes anyone. */}
          <Link
            to="/topics"
            onClick={onLeave}
            aria-hidden={searching}
            tabIndex={searching ? -1 : undefined}
            className={cn(
              "col-start-1 row-start-1 min-w-0 self-center truncate transition-[opacity,filter,translate,color] duration-150 ease-[ease-in-out] hover:text-foreground motion-reduce:transition-none",
              searching &&
                "pointer-events-none -translate-y-1 opacity-0 blur-[2px]"
            )}
            activeProps={{ className: "text-foreground" }}
          >
            Topics
          </Link>

          <Input
            ref={field}
            disabled={!searching}
            aria-hidden={!searching}
            value={query ?? ""}
            placeholder="Search topics"
            aria-label="Search topics"
            // A fill, and nothing else: same 8% wash a chosen row gets, on the
            // same radius the rows use. No border, and no focus ring either —
            // the panel draws no lines anywhere, and a boxed-and-ringed field
            // beside a bare heading is the one thing in here that would look
            // dropped in from another app. The field takes the caret the
            // instant it appears, so a focus treatment is a state it could
            // never be seen without in any case.
            //
            // Set in the heading's own type, and pulled left by the padding it
            // adds, so the placeholder starts on the pixel the word did and the
            // box lines up with the topic rows' own backgrounds under it. The
            // word becoming a placeholder is a change of words, not of layout.
            //
            // Held 4px shorter than the row it centres in — the height of the
            // button beside it. A fill this faint reads as a shape rather than a
            // frame, and a shape wants to sit close around its text; the row
            // keeps its own height either way, so nothing under it moves.
            //
            // `w-auto mr-1` holds the field clear of the toggle's widened hit
            // area, which reaches 8px past its own edge: the row's 4px gap
            // alone would leave the last pixels of the field closing the
            // search instead of taking the click. The width has to give way
            // with it — a full-width grid item spends the margin outside its
            // own cell and lands back under the toggle.
            className={cn(
              "col-start-1 row-start-1 mr-1 -ml-2 h-6 w-auto self-center rounded-lg border-0 bg-accent px-2 text-sm font-medium text-foreground shadow-none transition-[opacity,filter,translate] duration-150 ease-[ease-in-out] placeholder:text-muted-foreground/70 focus-visible:border-0 focus-visible:ring-0 disabled:cursor-default disabled:opacity-0 motion-reduce:transition-none md:text-sm dark:bg-accent",
              !searching && "translate-y-1 blur-[2px]"
            )}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Escape") setQuery(null)
            }}
          />
        </span>
      }
      action={
        <SearchToggle
          searching={searching}
          onToggle={() => setQuery(searching ? null : "")}
        />
      }
    >
      {visible.map((topic) => (
        <TopicRow
          key={topic.id}
          topic={topic}
          isActive={topic.id === activeTopicId}
          onOpen={onOpen}
          onArchive={onArchive}
        />
      ))}

      {/* Searching says so when it finds nothing; a course that was never
          there and a search that is broken look identical otherwise. */}
      {searching && query && visible.length === 0 ? (
        <p className="px-2 py-1.5 text-xs text-muted-foreground/70">
          No topic matches that.
        </p>
      ) : null}

      {/* A page at a time rather than the lot: the list is short on purpose,
          and someone who keeps pressing wants the whole thing anyway. */}
      {more ? (
        <button
          type="button"
          onClick={() => setLimit((current) => current + VISIBLE_TOPICS)}
          className={cn(
            row,
            "flex h-7 items-center rounded-lg px-2 text-left text-xs font-medium text-muted-foreground/70"
          )}
        >
          Show more
        </button>
      ) : null}
    </Group>
  )
}

function EntryRow({
  entry,
  lessonNumber,
  isActive,
  onNavigate,
  ref,
}: {
  entry: OutlineEntry
  /** The lesson this sits under, so a point can be numbered lesson.point */
  lessonNumber: number
  isActive: boolean
  onNavigate: (anchorId: string) => void
  ref?: Ref<HTMLButtonElement>
}) {
  return (
    <button
      ref={ref}
      type="button"
      onClick={() => onNavigate(messageAnchorId(entry.messageId))}
      className={cn(
        row,
        // Indented by margin, not padding, so the selected background steps in
        // with the text instead of running back out to the lesson's edge.
        // Never shorter than a row: past the list's height these scroll, and a
        // flex child left to itself would give up its height instead.
        "ml-3.5 flex h-6 shrink-0 items-center gap-2 rounded-md px-2 text-left text-xs",
        isActive
          ? "bg-accent font-medium text-foreground"
          : "text-muted-foreground"
      )}
    >
      {entry.kind === "side" ? (
        <ArrowElbowDownRightIcon className="size-3 shrink-0 text-muted-foreground/50" />
      ) : (
        // Its place in the course, said the way the lesson says it: the lesson's
        // own number, then the point's within it.
        <span
          className={cn(
            "shrink-0 text-[10px] tabular-nums",
            entry.status === "active"
              ? "font-medium text-foreground/80"
              : "text-muted-foreground/70"
          )}
        >
          {lessonNumber}.{entry.position}
        </span>
      )}
      <span className="truncate">{entry.title}</span>
    </button>
  )
}

function LessonRow({
  lesson,
  isCurrent,
  activeEntryId,
  onNavigate,
}: {
  lesson: OutlineLesson
  isCurrent: boolean
  activeEntryId: string | undefined
  onNavigate: (anchorId: string) => void
}) {
  // Held as state rather than a ref: the point being read is what the list
  // follows, so the list has to hear about it changing.
  const [reading, setReading] = useState<HTMLElement | null>(null)

  // Unfolds on the way in, not only on the way from one lesson to the next: on
  // a topic just opened this row and its points arrive in the same commit, and
  // a block of points at full height in the frame it appears is the panel
  // popping rather than opening. One painted frame closed is all the tween
  // needs to have somewhere to start from.
  const [unfolded, setUnfolded] = useState(false)
  useEffect(() => setUnfolded(isCurrent), [isCurrent])

  return (
    <div className={cn("flex flex-col", settle)}>
      <button
        type="button"
        onClick={() => onNavigate(lesson.anchorId)}
        className={cn(
          row,
          "flex h-7 items-center gap-2 rounded-lg px-2",
          isCurrent && "bg-accent"
        )}
      >
        <span className="w-3 shrink-0 text-xs font-medium text-muted-foreground/70 tabular-nums">
          {lesson.number}
        </span>
        <span
          className={cn(
            "flex-1 truncate text-left text-sm",
            isCurrent ? "font-medium text-foreground" : "text-muted-foreground"
          )}
        >
          {lesson.title}
        </span>
        <span className="shrink-0 text-xs font-medium text-muted-foreground/70 tabular-nums">
          {lesson.done}/{lesson.total}
        </span>
      </button>

      {/* only the lesson you're reading unfolds */}
      <Reveal open={unfolded} className="ease-[cubic-bezier(0.23,1,0.32,1)]">
        {/* A lesson that ran long — every aside, every question asked in the
            middle of it — would otherwise unfold to the height of the panel and
            push the lessons around it out of view, which is the one thing the
            list is for. Past its share the points scroll among themselves, and
            the lesson stays the size of a lesson. Clipped across because a
            vertical scroll leaves the other axis `auto`, and the rows' widened
            targets sit a few pixels past the edge on purpose. */}
        <ScrollFade
          keepInView={reading}
          className="mt-0.5 flex max-h-48 flex-col overflow-x-clip"
        >
          {lesson.entries.map((entry) => (
            <EntryRow
              key={entry.id}
              entry={entry}
              lessonNumber={lesson.number}
              isActive={entry.id === activeEntryId}
              ref={entry.id === activeEntryId ? setReading : undefined}
              onNavigate={onNavigate}
            />
          ))}
        </ScrollFade>
      </Reveal>
    </div>
  )
}

/**
 * A lesson the course has promised but not written.
 *
 * Inert on purpose: there is nothing to scroll to, and no points to count. It
 * exists so the course has a visible end, which is the one thing a lesson-by-
 * lesson planner cannot show on its own.
 */
function AheadRow({
  lesson,
  number,
}: {
  lesson: PlannedLesson
  number: number
}) {
  return (
    <div
      className={cn("flex h-7 items-center gap-2 rounded-lg px-2", settle)}
      title={lesson.summary ?? undefined}
    >
      <span className="w-3 shrink-0 text-xs font-medium text-muted-foreground/50 tabular-nums">
        {number}
      </span>
      <span className="flex-1 truncate text-left text-sm text-muted-foreground/60">
        {lesson.title}
      </span>
    </div>
  )
}

/**
 * Titles are words, and words are not all the same length. A single width down
 * the whole list reads as a chart of something; these are the lengths lesson
 * titles actually come in, cycled by lesson number so the run is the same every
 * time the same course opens.
 */
const WAITING_WIDTHS = ["w-2/3", "w-1/2", "w-4/5", "w-7/12", "w-3/5"]

/**
 * A lesson the sidebar knows the place of but not yet the name of.
 *
 * Numbered, because the number is the half that was never in doubt — it is the
 * row's position in a course whose length the list already knew. Only the title
 * is waiting, and what waits for a word is the room the word will take.
 */
function WaitingRow({ number }: { number: number }) {
  return (
    <div className={cn("flex h-7 items-center gap-2 px-2", settle)}>
      <span className="w-3 shrink-0 text-xs font-medium text-muted-foreground/50 tabular-nums">
        {number}
      </span>
      <Skeleton
        className={cn(
          "h-2 rounded-full",
          WAITING_WIDTHS[(number - 1) % WAITING_WIDTHS.length]
        )}
      />
    </div>
  )
}

/**
 * The shape of the open topic, as the sidebar's own list already has it.
 *
 * Switching topics used to empty the lower half and fill it again: the page is
 * remounted per thread, so the legend it publishes is gone for as long as the
 * fetch takes, and both groups left and came back — a hole, then a blink. But
 * the row that was just pressed says how long the course is and which lesson it
 * is on, which is the whole of what those groups' *shape* is. Only the titles
 * are actually being waited for, so only the titles wait.
 *
 * A guess, deliberately, and a cheap one to be wrong about: a lesson drafted but
 * not begun counts here and in neither group, so a course caught between the two
 * settles by a row when the real thing lands.
 */
function waitingLessons(summary: TopicSummary | undefined) {
  if (!summary) return null

  // The lesson in progress is covered too — it is the one being read.
  const covered = summary.lessonNumber ?? summary.lessonsDone
  const ahead = Math.max(0, summary.lessonCount - covered)

  return covered + ahead > 0 ? { covered, ahead } : null
}

/**
 * The open topic, seen from the side: what has been covered, and what is ahead.
 *
 * Both groups are the same two groups whether or not the topic has arrived —
 * that is the point of them being here together rather than inline — so nothing
 * in the panel moves on account of the fetch. Neither exists at all on a page
 * that is not a topic: `legend` and `summary` are both absent there.
 */
function LessonLegend({
  legend,
  summary,
  onNavigate,
}: {
  legend: Legend | undefined
  /** The list's own row for the open topic — what the shape is drawn from. */
  summary: TopicSummary | undefined
  onNavigate: (anchorId: string) => void
}) {
  const covered = legend?.outline ?? []
  const ahead = legend?.ahead ?? []
  // A topic with neither is one still loading — or one so new the tutor has not
  // drafted a roadmap for it, in which case there is nothing to hold room for
  // either and the guess below comes back empty.
  const waiting =
    covered.length === 0 && ahead.length === 0 ? waitingLessons(summary) : null

  return (
    <>
      {waiting?.covered ? (
        <Group label="Covered">
          {Array.from({ length: waiting.covered }, (_, index) => (
            <WaitingRow key={index} number={index + 1} />
          ))}
        </Group>
      ) : null}

      {legend && covered.length > 0 ? (
        <Group label="Covered">
          {covered.map((lesson) => (
            <LessonRow
              key={lesson.id}
              lesson={lesson}
              isCurrent={lesson.id === legend.activeLessonId}
              activeEntryId={legend.activeEntryId}
              onNavigate={onNavigate}
            />
          ))}
        </Group>
      ) : null}

      {waiting?.ahead ? (
        <Group label="Ahead">
          {Array.from({ length: waiting.ahead }, (_, index) => (
            <WaitingRow key={index} number={waiting.covered + index + 1} />
          ))}
        </Group>
      ) : null}

      {legend && ahead.length > 0 ? (
        <Group label="Ahead">
          {ahead.map((lesson, index) => (
            <AheadRow
              key={lesson.slug}
              lesson={lesson}
              number={legend.aheadFrom + index}
            />
          ))}
        </Group>
      ) : null}
    </>
  )
}

export function TopicSidebar({
  topics,
  activeTopicId,
  legend,
  onOpenTopic,
  onNewTopic,
  onArchiveTopic,
}: {
  topics: Array<TopicSummary>
  activeTopicId: string | undefined
  /** Where the reader is in the open topic, where a topic is open at all. */
  legend?: Legend
  onOpenTopic: (threadId: string) => void
  onNewTopic: () => void
  /** Puts a topic away. Undoable, so nothing here asks first. */
  onArchiveTopic: (threadId: string) => Promise<void>
}) {
  const { isMobile, setOpenMobile } = useSidebar()

  /**
   * On a phone this list is a sheet over the conversation, so every row in it
   * that means "take me there" has to get out of the way of the there. On a
   * desktop the same rows change nothing about where the list is, and closing
   * it would be the app tidying up after a choice nobody asked it to tidy.
   */
  const leaving = () => {
    if (isMobile) setOpenMobile(false)
  }

  return (
    <Sidebar collapsible="offcanvas" className="border-border">
      <div
        className="flex h-full flex-col gap-4 overflow-hidden p-3"
        style={{
          paddingTop: "max(0.75rem, env(safe-area-inset-top))",
          paddingBottom: "max(0.75rem, env(safe-area-inset-bottom))",
        }}
      >
        <div className="flex h-7 shrink-0 items-center justify-between gap-1">
          {/* The mark is the way home, which is the one thing in here that is
              about none of the courses under it. Aligned with the group labels
              rather than the panel edge, so the wordmark and "Topics" start on
              the same pixel. */}
          <Link
            to="/"
            onClick={leaving}
            className={cn(
              row,
              "flex h-7 min-w-0 items-center gap-2 rounded-lg px-2"
            )}
            activeProps={{ className: "bg-accent" }}
          >
            <Logo className="h-3.5 shrink-0" />
            <span className="truncate text-sm font-medium">Faden</span>
          </Link>

          <div className="flex shrink-0 items-center gap-1">
            <SidebarTrigger
              size="icon"
              className="rounded-lg pointer-coarse:size-9"
            />
            <Button
              variant="secondary"
              size="icon"
              className="rounded-lg pointer-coarse:size-9"
              aria-label="New topic"
              onClick={() => {
                leaving()
                onNewTopic()
              }}
            >
              <PlusIcon weight="bold" />
            </Button>
          </div>
        </div>

        {/* Clipped across, not scrolled: the widened targets on the rows spill
            a few pixels past the panel by design, and a sideways scrollbar for
            them would be the list reporting on its own hit areas. */}
        <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-x-clip overflow-y-auto">
          <TopicsGroup
            topics={topics}
            activeTopicId={activeTopicId}
            onOpen={(id) => {
              leaving()
              onOpenTopic(id)
            }}
            // Stays where it is: putting a course away is not going anywhere,
            // and on a phone the sheet closing under the press would look like
            // the app had navigated somewhere instead.
            onArchive={(topic) => void onArchiveTopic(topic.id)}
            onLeave={leaving}
          />

          <LessonLegend
            legend={legend}
            summary={topics.find((topic) => topic.id === activeTopicId)}
            onNavigate={(anchorId) => {
              leaving()
              legend?.onNavigate(anchorId)
            }}
          />
        </div>

        {/* Below the scroll, because these are the rows that are never about
            what you are learning. The passport sits above settings: it is the
            one of the two that is about the person reading it, and it belongs
            nearer the list of what they have been taught than to the machinery. */}
        <div className="flex shrink-0 flex-col gap-0.5">
          {/* The one row here that goes nowhere: it opens the document over
              whatever is behind it, so on a phone the list stays where it is
              and is still there when the passport is put away. */}
          <PassportDialog
            trigger={
              <button
                type="button"
                className={cn(
                  row,
                  "passport-row flex h-7 w-full items-center gap-2 rounded-lg px-2 text-sm text-muted-foreground"
                )}
              >
                <PassportMark className="size-3.5" />
                Knowledge Passport
              </button>
            }
          />

          <Link
            to="/settings"
            onClick={leaving}
            className={cn(
              row,
              "flex h-7 items-center gap-2 rounded-lg px-2 text-sm text-muted-foreground"
            )}
          >
            <GearSixIcon className="size-3.5" />
            Settings
          </Link>
        </div>
      </div>
    </Sidebar>
  )
}
