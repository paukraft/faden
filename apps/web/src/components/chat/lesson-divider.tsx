import { steppedBack } from "@/components/chat/focus"
import type { Lesson } from "@/lib/learning"
import { lessonAnchorId } from "@/lib/learning"
import { cn } from "@workspace/ui/lib/utils"

/**
 * Where a lesson starts.
 *
 * Nothing is drawn around it — no rule across the column, no tinted band, no
 * card. The stream is already a run of full-bleed greys, so anything with a
 * container butts against the answer below it and the two read as one slab with
 * a heading floating in it. What separates a lesson from the conversation is
 * that it is given room and set at a size nothing else in the stream is set at.
 *
 * The number is the only graphic element, and it is almost not there: 12% ink,
 * large, sitting off the head of the title in the space the prose column
 * otherwise leaves empty. It reads as a chapter mark rather than as data, which
 * is the point — the small "Lesson 1" above the title is what anyone actually
 * reads the number from.
 */
export function LessonDivider({
  lesson,
  index,
  isDimmed,
}: {
  lesson: Lesson
  index: number
  isDimmed: boolean
}) {
  // Points are authored just before the lesson is taught, so one that is only
  // planned has a title and nothing under it yet.
  const contents = lesson.points.map((point) => point.title).join(" · ")

  return (
    <div id={lessonAnchorId(lesson.id)} className="bg-background">
      <div
        className={cn(
          "mx-auto w-full max-w-3xl px-4 pt-20 pb-10 sm:px-6 sm:pt-24 sm:pb-12",
          steppedBack(isDimmed)
        )}
      >
        <div className="flex items-start gap-5 sm:gap-7">
          <span
            aria-hidden
            className="text-4xl leading-none font-semibold text-foreground/12 tabular-nums sm:text-5xl"
          >
            {index + 1}
          </span>

          <div className="min-w-0 flex-1">
            <p className="text-xs font-medium text-muted-foreground/70 tabular-nums">
              Lesson {index + 1}
            </p>
            <h2 className="mt-1 text-xl font-semibold tracking-tight text-pretty sm:text-2xl">
              {lesson.title}
            </h2>

            {/* What is in it, in the tutor's own point titles. Two lines at
                most: this is read on the way past, not studied. */}
            {contents ? (
              <p className="mt-2.5 line-clamp-2 text-sm text-pretty text-muted-foreground">
                {contents}
              </p>
            ) : null}
          </div>
        </div>
      </div>
    </div>
  )
}
