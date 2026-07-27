import { steppedBack } from "@/components/chat/focus"
import type { Topic } from "@/lib/learning"
import { cn } from "@workspace/ui/lib/utils"

/** Opens the conversation — scrolls away, unlike the header it replaces. */
export function TopicIntro({
  topic,
  isDimmed,
}: {
  topic: Topic
  isDimmed: boolean
}) {
  return (
    <div className="border-b border-border/60 bg-background">
      <div
        className={cn(
          "mx-auto w-full max-w-3xl px-6 pt-12 pb-8",
          steppedBack(isDimmed)
        )}
      >
        <h1 className="text-lg font-semibold tracking-tight">{topic.title}</h1>
        <p className="mt-1 text-sm text-muted-foreground">{topic.goal}</p>
      </div>
    </div>
  )
}
