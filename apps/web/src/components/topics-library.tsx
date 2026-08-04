import type { TopicSummary } from "@workspace/contracts"
import {
  ArchiveIcon,
  ArrowCounterClockwiseIcon,
  MagnifyingGlassIcon,
  TrashIcon,
} from "@phosphor-icons/react"
import { Link } from "@tanstack/react-router"
import { useMemo, useState } from "react"

import { DeleteTopicDialog } from "@/components/delete-topic-dialog"
import { PageShell } from "@/components/page-shell"
import { useDocumentTitle } from "@/hooks/use-document-title"
import { categoryIcon } from "@/lib/categories"
import { topicLine } from "@/lib/learning"
import { matchTopics } from "@/lib/topic-list"
import { isComplete, progressLabel, relativeTime } from "@/lib/topic-store"
import { Card } from "@workspace/ui/components/card"
import { Input } from "@workspace/ui/components/input"
import { cn } from "@workspace/ui/lib/utils"

/**
 * Every topic there is, in the three states a topic can be in.
 *
 * The one page that hides nothing, which is what makes it possible for every
 * other list to hide something. The sidebar and the home page are about what you
 * are working on and say so by leaving things out; this is where the things they
 * left out are, under headings that name the reason they were left out.
 *
 * Three groups and no more: on the go, finished, put away. Anything a course
 * could be is one of those, and a reader who wants to know where a topic went
 * has three places to look rather than a filter to work out.
 */

type Shelf = "on-the-go" | "finished" | "archived"

const SHELVES: Array<{
  id: Shelf
  label: string
  /** Said once, under the heading, so no row has to explain the shelf. */
  note: string
}> = [
  {
    id: "on-the-go",
    label: "On the go",
    note: "In the sidebar and on the home page.",
  },
  {
    id: "finished",
    label: "Finished",
    note: "Every lesson has its record written. Still here, no longer offered.",
  },
  {
    id: "archived",
    label: "Archived",
    note: "Put away by you. Nothing was deleted — take one back out any time.",
  },
]

const shelfOf = (topic: TopicSummary): Shelf =>
  topic.archivedAt ? "archived" : isComplete(topic) ? "finished" : "on-the-go"

export function TopicsLibrary({
  topics,
  onArchive,
  onDelete,
}: {
  topics: Array<TopicSummary>
  /** Both directions — the row says which one it is asking for. */
  onArchive: (threadId: string, archived: boolean) => Promise<void>
  onDelete: (threadId: string) => Promise<void>
}) {
  const [query, setQuery] = useState("")
  const [deleting, setDeleting] = useState<TopicSummary | null>(null)

  useDocumentTitle("All topics")

  const shelves = useMemo(() => {
    const found = query ? matchTopics(topics, query) : topics
    return SHELVES.map((shelf) => ({
      ...shelf,
      // Archived last-filed first; the other two keep the server's order, which
      // is last-touched first.
      topics: found
        .filter((topic) => shelfOf(topic) === shelf.id)
        .sort((a, b) =>
          shelf.id === "archived"
            ? (b.archivedAt ?? "").localeCompare(a.archivedAt ?? "")
            : 0
        ),
    }))
  }, [topics, query])

  const found = shelves.reduce((total, shelf) => total + shelf.topics.length, 0)

  return (
    <PageShell>
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-lg font-semibold tracking-tight">All topics</h1>
          <p className="mt-1 max-w-md text-sm text-pretty text-muted-foreground">
            Everything you have started — including what you have finished and
            what you have put away.
          </p>
        </div>

        {/* A real field here, unlike the sidebar's: this page is a place you
            came to look something up, so the box says it takes typing rather
            than waiting to be found. */}
        <div className="relative w-full sm:w-56">
          <MagnifyingGlassIcon
            aria-hidden
            className="pointer-events-none absolute top-1/2 left-2 size-3.5 -translate-y-1/2 text-muted-foreground/70"
          />
          <Input
            value={query}
            placeholder="Search every topic"
            aria-label="Search every topic"
            onChange={(event) => setQuery(event.target.value)}
            className="h-8 pl-7"
          />
        </div>
      </header>

      {query && found === 0 ? (
        <p className="mt-8 text-sm text-muted-foreground">
          Nothing matches “{query}”.
        </p>
      ) : null}

      {shelves.map((shelf) =>
        // An empty shelf is worth naming on a page whose job is to account for
        // every topic — but not while a search is on, where it would only be
        // saying that this shelf has no match either.
        shelf.topics.length === 0 && query ? null : (
          <section key={shelf.id} className="mt-8">
            <h2 className="flex items-baseline gap-2 text-sm font-medium">
              {shelf.label}
              <span className="text-xs font-medium text-muted-foreground/70 tabular-nums">
                {shelf.topics.length}
              </span>
            </h2>
            <p className="mt-0.5 text-xs text-muted-foreground/70">
              {shelf.note}
            </p>

            {shelf.topics.length === 0 ? (
              <p className="mt-3 text-sm text-muted-foreground/70">
                {shelf.id === "archived"
                  ? "Nothing put away."
                  : shelf.id === "finished"
                    ? "Nothing finished yet."
                    : "Nothing on the go."}
              </p>
            ) : (
              <ul className="mt-3 flex flex-col gap-1">
                {shelf.topics.map((topic) => (
                  <LibraryRow
                    key={topic.id}
                    topic={topic}
                    onArchive={onArchive}
                    onDelete={setDeleting}
                  />
                ))}
              </ul>
            )}
          </section>
        )
      )}

      <DeleteTopicDialog
        topic={deleting}
        onClose={() => setDeleting(null)}
        onConfirm={(topic) => onDelete(topic.id)}
      />
    </PageShell>
  )
}

/**
 * One topic, with both of the things you can do to it.
 *
 * Wider than a sidebar row because this page has the room for the line under
 * the name, and because the two controls need somewhere to sit that is not on
 * top of each other — the sidebar holds one of them for that reason.
 */
function LibraryRow({
  topic,
  onArchive,
  onDelete,
}: {
  topic: TopicSummary
  onArchive: (threadId: string, archived: boolean) => Promise<void>
  onDelete: (topic: TopicSummary) => void
}) {
  const [pending, setPending] = useState(false)
  const Mark = categoryIcon(topic.category)
  const line = topicLine(topic)
  const filed = !!topic.archivedAt

  const toggle = async () => {
    if (pending) return
    setPending(true)
    try {
      await onArchive(topic.id, !filed)
    } finally {
      setPending(false)
    }
  }

  return (
    // The card's own padding moves onto the link inside it, so that pressing
    // anywhere on the row lands on the link rather than beside it.
    <Card
      size="sm"
      interactive
      render={<li />}
      className="group/row relative flex items-center gap-2 p-0 pr-2"
    >
      <Link
        to="/t/$threadId"
        params={{ threadId: topic.id }}
        className="flex min-w-0 flex-1 items-center gap-3 rounded-xl p-3"
      >
        {Mark ? (
          <Mark
            aria-hidden
            className="size-4 shrink-0 text-muted-foreground/70"
          />
        ) : null}

        <span className="flex min-w-0 flex-col">
          <span className="truncate text-sm font-medium">{topic.title}</span>
          {line ? (
            <span className="truncate text-xs text-muted-foreground">
              {line}
            </span>
          ) : null}
          <span className="mt-0.5 truncate text-xs font-medium text-muted-foreground/70 tabular-nums">
            {/* On this page the state is the heading above, so the readout says
                the thing the heading cannot: how far in, and how long ago. */}
            {progressLabel(topic)} ·{" "}
            {topic.archivedAt
              ? `put away ${relativeTime(topic.archivedAt)} ago`
              : relativeTime(topic.updatedAt)}
          </span>
        </span>
      </Link>

      {/* Always there rather than on hover: this is the page you came to in
          order to do one of these, and a control you have to find first is a
          control this page has failed at. */}
      <div className="flex shrink-0 items-center gap-1">
        <RowAction
          label={
            filed ? `Take ${topic.title} back out` : `Archive ${topic.title}`
          }
          disabled={pending}
          onClick={() => void toggle()}
        >
          {filed ? (
            <ArrowCounterClockwiseIcon className="size-4" />
          ) : (
            <ArchiveIcon className="size-4" />
          )}
        </RowAction>

        <RowAction
          label={`Delete ${topic.title}`}
          destructive
          onClick={() => onDelete(topic)}
        >
          <TrashIcon className="size-4" />
        </RowAction>
      </div>
    </Card>
  )
}

function RowAction({
  label,
  destructive = false,
  disabled = false,
  onClick,
  children,
}: {
  label: string
  destructive?: boolean
  disabled?: boolean
  onClick: () => void
  children: React.ReactNode
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={onClick}
      // A real 40px square rather than a small mark with a widened area behind
      // it: there are two of these side by side, and two pseudo-elements each
      // reaching 8px past their button would be one target overlapping the
      // other — the row would archive what you meant to delete.
      className={cn(
        "flex size-10 items-center justify-center rounded-lg text-muted-foreground/70 transition-[background-color,color,transform] duration-150 ease-out active:scale-[0.96] disabled:opacity-50 motion-reduce:transition-none",
        destructive
          ? "hover:bg-background hover:text-destructive"
          : "hover:bg-background hover:text-foreground"
      )}
    >
      {children}
    </button>
  )
}
