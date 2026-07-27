import type { TopicSummary } from "@workspace/contracts"
import {
  ArrowElbowDownRightIcon,
  GearSixIcon,
  PlusIcon,
  TrashIcon,
} from "@phosphor-icons/react"
import { Link } from "@tanstack/react-router"
import { useState } from "react"

import type { OutlineEntry, OutlineLesson, PlannedLesson } from "@/lib/learning"
import { messageAnchorId } from "@/lib/learning"
import { relativeTime } from "@/lib/topic-store"
import {
  AlertDialog,
  AlertDialogClose,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@workspace/ui/components/alert-dialog"
import { Button } from "@workspace/ui/components/button"
import { Sidebar, SidebarTrigger } from "@workspace/ui/components/sidebar"
import { cn } from "@workspace/ui/lib/utils"

/** Interactive rows share one press + hover treatment. */
const row =
  "transition-[background-color,color,transform] duration-150 ease-out active:scale-[0.98] hover:bg-accent"

function Group({
  label,
  children,
}: {
  label: string
  children: React.ReactNode
}) {
  return (
    <div className="flex shrink-0 flex-col gap-1">
      <div className="flex h-7 items-center px-2 text-sm font-medium text-muted-foreground/70">
        {label}
      </div>
      <div className="flex flex-col gap-0.5">{children}</div>
    </div>
  )
}

/**
 * Position, not a percentage.
 *
 * Only the lesson being taught has points at all — the rest of the course is
 * titles until the tutor writes it — so a fraction of the whole would be a
 * denominator that moves every time a lesson is planned.
 */
function progressLabel(topic: TopicSummary): string {
  if (topic.lessonNumber && topic.lessonCount) {
    return `Lesson ${topic.lessonNumber} of ${topic.lessonCount}`
  }
  if (topic.pointsDone > 0) return `${topic.pointsDone} points`
  return "Not started"
}

function TopicRow({
  topic,
  isActive,
  onOpen,
  onDelete,
}: {
  topic: TopicSummary
  isActive: boolean
  onOpen: (threadId: string) => void
  onDelete: (topic: TopicSummary) => void
}) {
  return (
    // The row and the way out of it are siblings, not nested buttons. Space for
    // the bin is held whether or not it is showing, so a title never reflows
    // under the pointer that is about to click it.
    <div className="group/topic relative">
      <button
        type="button"
        onClick={() => onOpen(topic.id)}
        className={cn(
          row,
          "flex w-full flex-col gap-0.5 rounded-lg py-1.5 pr-9 pl-2 text-left",
          isActive && "bg-accent"
        )}
      >
        <span className="truncate text-sm font-medium text-foreground">
          {topic.title}
        </span>
        <span className="truncate text-xs font-medium text-muted-foreground/70 tabular-nums">
          {progressLabel(topic)} · {relativeTime(topic.updatedAt)}
        </span>
      </button>

      {/* Out of the way until pointed at — and on a touch screen, where
          nothing is ever pointed at, simply there. */}
      <button
        type="button"
        aria-label={`Delete ${topic.title}`}
        onClick={() => onDelete(topic)}
        className="absolute top-1/2 right-1 -translate-y-1/2 rounded-md p-1.5 text-muted-foreground/70 opacity-0 transition-opacity duration-150 group-hover/topic:opacity-100 hover:bg-background hover:text-destructive focus-visible:opacity-100 focus-visible:outline-2 focus-visible:outline-ring pointer-coarse:opacity-100"
      >
        <TrashIcon className="size-3.5" />
      </button>
    </div>
  )
}

/**
 * The one destructive thing in the sidebar, so it asks first and says what it
 * takes — the notes and the artifacts go with the conversation, and the server
 * keeps no copy of any of it.
 */
function DeleteTopicDialog({
  topic,
  onClose,
  onConfirm,
}: {
  topic: TopicSummary | null
  onClose: () => void
  onConfirm: (topic: TopicSummary) => Promise<void>
}) {
  const [error, setError] = useState<string | null>(null)
  const [pending, setPending] = useState(false)

  const confirm = async () => {
    if (!topic || pending) return
    setPending(true)
    setError(null)
    try {
      await onConfirm(topic)
      onClose()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not delete it")
    } finally {
      setPending(false)
    }
  }

  return (
    <AlertDialog
      open={!!topic}
      onOpenChange={(open) => {
        if (open || pending) return
        setError(null)
        onClose()
      }}
    >
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Delete {topic?.title}?</AlertDialogTitle>
          <AlertDialogDescription>
            The conversation, everything the tutor wrote down about you on this
            subject, and the artifacts it built go with it. There is no undo.
          </AlertDialogDescription>
        </AlertDialogHeader>

        {error ? <p className="text-xs text-destructive">{error}</p> : null}

        <AlertDialogFooter>
          <AlertDialogClose
            render={<Button variant="ghost" size="sm" disabled={pending} />}
          >
            Cancel
          </AlertDialogClose>
          <Button
            variant="destructive"
            size="sm"
            disabled={pending}
            onClick={() => void confirm()}
          >
            {pending ? "Deleting…" : "Delete"}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}

function EntryRow({
  entry,
  isActive,
  onNavigate,
}: {
  entry: OutlineEntry
  isActive: boolean
  onNavigate: (anchorId: string) => void
}) {
  return (
    <button
      type="button"
      onClick={() => onNavigate(messageAnchorId(entry.messageId))}
      className={cn(
        row,
        // Indented by margin, not padding, so the selected background steps in
        // with the text instead of running back out to the lesson's edge.
        "ml-3.5 flex h-6 items-center gap-2 rounded-md px-2 text-left text-xs",
        isActive
          ? "bg-accent font-medium text-foreground"
          : "text-muted-foreground"
      )}
    >
      {entry.kind === "side" ? (
        <ArrowElbowDownRightIcon className="size-3 shrink-0 text-muted-foreground/50" />
      ) : (
        <span
          className={cn(
            "size-1.5 shrink-0 rounded-full",
            entry.status === "active"
              ? "ring-2 ring-foreground/70"
              : "bg-muted-foreground/70"
          )}
        />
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
  return (
    <div className="flex flex-col">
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

      {/* only the lesson you're reading unfolds — 0fr → 1fr tweens without measuring */}
      <div
        className={cn(
          "grid transition-[grid-template-rows,opacity] duration-200 ease-[cubic-bezier(0.23,1,0.32,1)]",
          isCurrent
            ? "grid-rows-[1fr] opacity-100"
            : "grid-rows-[0fr] opacity-0"
        )}
      >
        <div className="overflow-hidden">
          <div className="mt-0.5 flex flex-col">
            {lesson.entries.map((entry) => (
              <EntryRow
                key={entry.id}
                entry={entry}
                isActive={entry.id === activeEntryId}
                onNavigate={onNavigate}
              />
            ))}
          </div>
        </div>
      </div>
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
      className="flex h-7 items-center gap-2 rounded-lg px-2"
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

export function TopicSidebar({
  topics,
  activeTopicId,
  outline,
  ahead,
  aheadFrom,
  activeLessonId,
  activeEntryId,
  onNavigate,
  onOpenTopic,
  onNewTopic,
  onDeleteTopic,
}: {
  topics: Array<TopicSummary>
  activeTopicId: string | undefined
  outline: Array<OutlineLesson>
  ahead: Array<PlannedLesson>
  /** Lesson number the first unwritten lesson takes, so numbering runs on. */
  aheadFrom: number
  /** Lesson being read — the one that unfolds. */
  activeLessonId: string | undefined
  /** Entry reached inside it, if the reader is past the divider. */
  activeEntryId: string | undefined
  onNavigate: (anchorId: string) => void
  onOpenTopic: (threadId: string) => void
  onNewTopic: () => void
  /** Rejects with something worth reading if the server refuses. */
  onDeleteTopic: (threadId: string) => Promise<void>
}) {
  const [deleting, setDeleting] = useState<TopicSummary | null>(null)

  return (
    <Sidebar collapsible="offcanvas" className="border-border">
      <div className="flex h-full flex-col gap-4 overflow-hidden p-3">
        <div className="flex h-7 shrink-0 items-center justify-between">
          <div className="flex items-center gap-2 px-1">
            <span className="flex size-5 items-center justify-center rounded-md bg-primary text-xs font-semibold text-primary-foreground">
              L
            </span>
            <span className="text-sm font-medium">Hekastos</span>
          </div>
          <div className="flex items-center gap-1">
            <SidebarTrigger size="icon" className="rounded-lg" />
            <Button
              variant="secondary"
              size="icon"
              className="rounded-lg"
              aria-label="New topic"
              onClick={onNewTopic}
            >
              <PlusIcon weight="bold" />
            </Button>
          </div>
        </div>

        <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto">
          <Group label="Topics">
            {topics.map((topic) => (
              <TopicRow
                key={topic.id}
                topic={topic}
                isActive={topic.id === activeTopicId}
                onOpen={onOpenTopic}
                onDelete={setDeleting}
              />
            ))}
          </Group>

          {outline.length > 0 ? (
            <Group label="Covered">
              {outline.map((lesson) => (
                <LessonRow
                  key={lesson.id}
                  lesson={lesson}
                  isCurrent={lesson.id === activeLessonId}
                  activeEntryId={activeEntryId}
                  onNavigate={onNavigate}
                />
              ))}
            </Group>
          ) : null}

          {ahead.length > 0 ? (
            <Group label="Ahead">
              {ahead.map((lesson, index) => (
                <AheadRow
                  key={lesson.slug}
                  lesson={lesson}
                  number={aheadFrom + index}
                />
              ))}
            </Group>
          ) : null}
        </div>

        {/* Below the scroll, because it is the one row that is never about
            what you are learning. */}
        <Link
          to="/settings"
          className={cn(
            row,
            "flex h-7 shrink-0 items-center gap-2 rounded-lg px-2 text-sm text-muted-foreground"
          )}
        >
          <GearSixIcon className="size-3.5" />
          Settings
        </Link>
      </div>

      <DeleteTopicDialog
        topic={deleting}
        onClose={() => setDeleting(null)}
        onConfirm={(topic) => onDeleteTopic(topic.id)}
      />
    </Sidebar>
  )
}
