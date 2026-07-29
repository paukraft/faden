import type { Topic } from "@/lib/learning"
import { categoryIcon, categoryLabel } from "@/lib/categories"
import { topicLine } from "@/lib/learning"

/**
 * Opens the conversation — scrolls away, unlike the header it replaces. It does
 * not step back with the rest of the stream: it names what is being read, so it
 * stays at full strength for as long as it is on screen.
 *
 * A title page rather than a title bar: the subject, and what the learner said
 * they were after. Where the course has got to is the sidebar's to say, and it
 * says it the whole way down the conversation rather than only at the top.
 *
 * The height costs the conversation nothing — the run-up above it exists to
 * carry the opening turn down to the reading line, so what the header takes is
 * blank space given back rather than stream pushed down.
 */
export function TopicIntro({ topic }: { topic: Topic }) {
  const line = topicLine(topic)
  const Mark = categoryIcon(topic.category)
  const shelf = categoryLabel(topic.category)

  return (
    <div className="border-b border-border/60 bg-background">
      <div className="mx-auto w-full max-w-3xl px-4 pt-12 pb-8 sm:px-6 sm:pt-16 sm:pb-10">
        {/* The one place the shelf is worth spelling out. In a list the mark
            alone does the work — twelve rows teach the reader the set — but a
            title page is read on its own, and a mark on its own there is a
            symbol nobody has been given a key to. */}
        {Mark && shelf ? (
          <p className="mb-2 flex items-center gap-1.5 text-xs font-medium text-muted-foreground/70">
            <Mark aria-hidden className="size-3.5 shrink-0" />
            {shelf}
          </p>
        ) : null}

        <h1 className="text-xl font-semibold tracking-tight text-balance sm:text-2xl">
          {topic.title}
        </h1>

        {/* What the course is for — the tutor's line, or the mission's while
            the topic is still unnamed. Set at the size of the prose below it
            rather than as a caption: it is the opening sentence of the
            document, in the same column. */}
        {line ? (
          <p className="mt-2.5 max-w-prose text-[0.9375rem] leading-7 text-pretty text-muted-foreground">
            {line}
          </p>
        ) : null}
      </div>
    </div>
  )
}
