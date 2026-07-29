import type { TopicSummary } from "@workspace/contracts"
import type { Ref } from "react"
import { useEffect, useState } from "react"

import { ComposerBox } from "@/components/chat/composer"
import { useAttachments } from "@/hooks/use-attachments"
import type { ModelChoice, ModelListResponse } from "@/lib/models"
import { initialChoice } from "@/lib/models"
import { createTopic } from "@/lib/server"

/**
 * Starting a topic is the first message of the conversation, so it is written
 * in the box every other message is written in.
 *
 * There is no form for subject, goals, level or pace — a mission filled in from
 * three text fields is exactly the generic starting point this whole system
 * exists to avoid, and a one-word subject makes the tutor ask for what the
 * learner could simply have said. They describe what they want; that lands in
 * the transcript as theirs, the tutor answers it and names the topic from it.
 *
 * The same box in two places, because it is the same act: over the conversation
 * as a dialog, and on the home page as the page itself. Nothing about writing
 * that first sentence changes with where it is written.
 */
export function StartTopic({
  catalogue,
  fieldRef,
  autoFocus = false,
  onCancel,
  onCreated,
  className,
}: {
  catalogue: ModelListResponse | null
  /** The box, for a page that wants to put the cursor in it from elsewhere. */
  fieldRef?: Ref<HTMLTextAreaElement>
  autoFocus?: boolean
  /** Given, leaving is a thing you can do — Escape and a Cancel button. */
  onCancel?: () => void
  onCreated: (topic: TopicSummary) => void
  className?: string
}) {
  const [value, setValue] = useState("")
  const [error, setError] = useState<string | null>(null)
  const [pending, setPending] = useState(false)
  const [model, setModel] = useState<ModelChoice | null>(null)
  // No thread to upload into until the topic exists, so the box takes text
  // alone here — the tray and the paperclip step out on their own.
  const attachments = useAttachments(null)

  // Nothing remembered from a topic that was never started, and no thread to
  // take a model choice from — this is the first turn, so it opens on the
  // server's default as soon as there is a catalogue to read one from.
  useEffect(() => {
    setModel(initialChoice(catalogue, { model: null, reasoning: null }))
  }, [catalogue])

  const submit = async (text: string) => {
    if (!text || pending) return

    setPending(true)
    setError(null)
    try {
      onCreated(
        await createTopic({
          intro: text,
          ...(model
            ? { model: model.modelId, reasoning: model.reasoning }
            : {}),
        })
      )
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not create it")
    } finally {
      setPending(false)
    }
  }

  return (
    <>
      <ComposerBox
        value={value}
        onValueChange={setValue}
        onSubmit={(text) => void submit(text)}
        placeholder="I want to understand how satellites stay up…"
        catalogue={catalogue}
        model={model}
        onModelChange={setModel}
        attachments={attachments}
        busy={pending}
        submitLabel="Start"
        autoFocus={autoFocus}
        fieldRef={fieldRef}
        className={className}
        {...(onCancel ? { onCancel } : {})}
      />

      {error ? <p className="mt-2 text-xs text-destructive">{error}</p> : null}
    </>
  )
}
