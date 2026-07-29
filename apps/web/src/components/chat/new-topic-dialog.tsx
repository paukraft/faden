import type { TopicSummary } from "@workspace/contracts"
import { useEffect } from "react"

import { StartTopic } from "@/components/chat/start-topic"
import { useModels } from "@/lib/models"

/**
 * Starting a topic from beside whatever page the app is on, which is where it
 * is when the thought arrives.
 *
 * Only the chrome lives here — the box, the model it will run on and the
 * request are `StartTopic`'s, and the same ones the home page puts on the page
 * rather than over it. Mounted only while open, so a sentence abandoned last
 * time is not waiting in it the next, and the catalogue is fetched when there
 * is a picker to fill rather than on every page the `+` sits on.
 */
export function NewTopicDialog({
  onClose,
  onCreated,
}: {
  onClose: () => void
  onCreated: (topic: TopicSummary) => void
}) {
  const { catalogue } = useModels()

  // The box closes itself on Escape, but only while the focus is still in it —
  // this covers a click on the backdrop first.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose()
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [onClose])

  return (
    // Centred where there is a window to be centred in. On a phone the keyboard
    // takes the bottom half the moment this opens, so it sits at the bottom
    // instead — where the box is already, and where it will still be once the
    // keyboard is under it.
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-background/60 p-3 backdrop-blur-sm sm:items-center sm:p-6"
      style={{ paddingBottom: "max(0.75rem, env(safe-area-inset-bottom))" }}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <div className="max-h-full w-full max-w-xl overflow-y-auto rounded-2xl border border-border bg-card p-4 shadow-[0_1px_2px_rgba(0,0,0,0.05),0_24px_48px_-24px_rgba(0,0,0,0.35)] sm:p-5">
        <h2 className="text-sm font-semibold">What do you want to learn?</h2>
        <p className="mt-1 text-xs text-muted-foreground">
          Say as much or as little as you like — why you want it, what you
          already know, how far you want to go. The tutor asks for the rest.
        </p>

        <StartTopic
          catalogue={catalogue}
          onCreated={onCreated}
          onCancel={onClose}
          autoFocus
          // Sunk into the dialog rather than raised off it — the card is the
          // surface here, the same way the editor sits inside the transcript.
          className="mt-4 bg-background"
        />
      </div>
    </div>
  )
}
