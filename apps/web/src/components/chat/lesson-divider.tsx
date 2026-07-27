import { steppedBack } from "@/components/chat/focus"
import type { Lesson } from "@/lib/learning"
import { lessonAnchorId, lessonProgress } from "@/lib/learning"
import { cn } from "@workspace/ui/lib/utils"

export function LessonDivider({
  lesson,
  index,
  isDimmed,
}: {
  lesson: Lesson
  index: number
  isDimmed: boolean
}) {
  const { done, total } = lessonProgress(lesson)

  return (
    <div id={lessonAnchorId(lesson.id)} className="bg-background">
      <div
        className={cn(
          "mx-auto flex w-full max-w-3xl items-center gap-4 px-6 py-8",
          steppedBack(isDimmed)
        )}
      >
        <div className="h-px flex-1 bg-border" />
        <div className="flex items-center gap-2.5 text-xs">
          <span className="font-medium tracking-wide text-muted-foreground uppercase">
            Lesson {index + 1}
          </span>
          <span className="font-semibold text-foreground">{lesson.title}</span>
          <span className="text-muted-foreground tabular-nums">
            {done}/{total}
          </span>
        </div>
        <div className="h-px flex-1 bg-border" />
      </div>
    </div>
  )
}
