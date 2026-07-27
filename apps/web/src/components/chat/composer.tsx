import {
  ArrowRightIcon,
  ArrowsClockwiseIcon,
  ArrowUpIcon,
  CheckIcon,
  PaperclipIcon,
  StopIcon,
} from "@phosphor-icons/react"
import type { DragEvent, RefObject } from "react"
import { useRef, useState } from "react"

import { ComposerAttachments } from "@/components/chat/attachments"
import { ModelPicker } from "@/components/chat/model-picker"
import type { AttachmentsHandle } from "@/hooks/use-attachments"
import type { ModelChoice, ModelListResponse } from "@/lib/models"
import { findModel } from "@/lib/models"
import { Button } from "@workspace/ui/components/button"
import { cn } from "@workspace/ui/lib/utils"

/**
 * A click here is the learner speaking, so every one of these lands in the
 * transcript as their message.
 *
 * What differs is what the tutor is told. The queue pointer lives on the
 * server, so "ok" and "next" go as a command rather than a sentence it has to
 * interpret — which is what makes a four-turn detour unable to lose anyone's
 * place. The rest are ordinary questions.
 */
const quickReplies = [
  { label: "ok", command: "advance" as const, icon: CheckIcon },
  { label: "next", command: "advance" as const, icon: ArrowRightIcon },
  {
    label: "explain that differently",
    command: "text" as const,
    icon: ArrowsClockwiseIcon,
  },
]

/** How far above the composer the stream masks itself out. */
export const COMPOSER_FADE = 96

/** Gap between the end of that dissolve and the quick replies. */
const CLEARANCE = 24

/**
 * Writing a message: the box, the files, the model it will run on.
 *
 * One component rather than two lookalikes, because rewriting an earlier
 * message is the same act as writing a new one — the same files can ride along,
 * the same model choice applies to the turn it starts, and a second box with
 * two of those three would be a different thing that looks the same.
 */
export function ComposerBox({
  value,
  onValueChange,
  onSubmit,
  onCancel,
  placeholder = "Answer, ask about anything you didn't get, or attach a file…",
  catalogue,
  model,
  onModelChange,
  attachments,
  busy,
  onInterrupt,
  submitLabel = "Send",
  autoFocus = false,
  className,
}: {
  value: string
  onValueChange: (value: string) => void
  /** Enter or the send button, once there is something to send. */
  onSubmit: (text: string) => void
  /** Escape and a Cancel button, where leaving is a thing you can do. */
  onCancel?: () => void
  placeholder?: string
  catalogue: ModelListResponse | null
  model: ModelChoice | null
  onModelChange: (choice: ModelChoice) => void
  /** Files picked for this message, uploading as they are chosen. */
  attachments: AttachmentsHandle
  /** A turn is running: nothing new can be sent until it ends. */
  busy: boolean
  /** Given, the send button becomes a stop button while busy. */
  onInterrupt?: () => void
  submitLabel?: string
  autoFocus?: boolean
  className?: string
}) {
  const [dragging, setDragging] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)

  const text = value.trim()
  // A photo on its own is a message — "mark this" is what the picture says.
  const hasSomethingToSay = text.length > 0 || attachments.ids.length > 0
  const canSend = hasSomethingToSay && !busy && !attachments.uploading

  const submit = () => {
    if (!canSend) return
    onSubmit(text)
  }

  /** Files can arrive from the picker, a paste, or a drop; all land here. */
  const take = (files: FileList | null | undefined) => {
    if (files && files.length > 0) attachments.add(files)
  }

  const onDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault()
    setDragging(false)
    take(event.dataTransfer.files)
  }

  // Only what the picked model cannot see. Providers drop images a text-only
  // model cannot read, so saying nothing here would let a photo disappear.
  const selected = model ? findModel(catalogue, model.modelId) : undefined
  const unseenImages =
    selected &&
    !selected.acceptsImages &&
    attachments.pending.some((entry) => entry.mimeType.startsWith("image/"))
      ? selected.name
      : null

  return (
    <div
      onDragOver={(event) => {
        event.preventDefault()
        setDragging(true)
      }}
      onDragLeave={(event) => {
        // Only when the pointer leaves the composer itself, not on every
        // child it crosses on the way in.
        if (!event.currentTarget.contains(event.relatedTarget as Node)) {
          setDragging(false)
        }
      }}
      onDrop={onDrop}
      // On the box rather than the textarea: leaving is a thing you can do from
      // anywhere in here, including from the model picker you just closed.
      onKeyDown={(event) => {
        if (event.key === "Escape") onCancel?.()
      }}
      // No outline of its own: the raised surface is the edge. A drop target
      // does need one, and a ring can appear without shifting anything.
      className={cn(
        "rounded-2xl bg-card transition-[box-shadow,background-color] duration-200 ease-out",
        dragging && "bg-accent/40 ring-2 ring-ring/50",
        className
      )}
    >
      <ComposerAttachments
        pending={attachments.pending}
        onRemove={attachments.remove}
      />

      <textarea
        value={value}
        autoFocus={autoFocus}
        onChange={(event) => onValueChange(event.target.value)}
        onKeyDown={(event) => {
          // Enter sends; shift-enter is a newline. Answers here are short.
          if (event.key === "Enter" && !event.shiftKey) {
            event.preventDefault()
            submit()
          }
        }}
        // A screenshot pasted straight in is the fastest way to hand over
        // working; the text of the same clipboard event still types itself.
        onPaste={(event) => take(event.clipboardData.files)}
        rows={1}
        placeholder={dragging ? "Drop it in…" : placeholder}
        className="field-sizing-content max-h-48 min-h-11 w-full resize-none bg-transparent px-4 pt-3.5 pb-1 text-sm outline-none"
      />

      {unseenImages ? (
        <p className="px-4 pb-1 text-xs text-muted-foreground">
          {unseenImages} can't see images — it will be told to read the file
          instead. Pick a model that can, if it matters.
        </p>
      ) : null}

      <div className="flex items-center justify-between gap-2 p-2">
        <div className="flex items-center gap-0.5">
          <input
            ref={fileRef}
            type="file"
            multiple
            className="hidden"
            onChange={(event) => {
              take(event.target.files)
              // Cleared so picking the same file twice still fires.
              event.target.value = ""
            }}
          />
          <Button
            size="icon"
            variant="ghost"
            className="rounded-lg text-muted-foreground hover:text-foreground"
            aria-label="Attach a file"
            onClick={() => fileRef.current?.click()}
          >
            <PaperclipIcon />
          </Button>

          {catalogue && model ? (
            <ModelPicker
              catalogue={catalogue}
              value={model}
              onChange={onModelChange}
            />
          ) : null}
        </div>

        <div className="flex items-center gap-1">
          {onCancel ? (
            <Button variant="ghost" size="sm" onClick={onCancel}>
              Cancel
            </Button>
          ) : null}

          {busy && onInterrupt ? (
            <Button
              size="icon"
              variant="secondary"
              className="rounded-lg"
              aria-label="Stop"
              onClick={onInterrupt}
            >
              <StopIcon weight="fill" />
            </Button>
          ) : (
            <Button
              size="icon"
              disabled={!canSend}
              className="rounded-lg"
              aria-label={submitLabel}
              onClick={submit}
            >
              <ArrowUpIcon weight="bold" />
            </Button>
          )}
        </div>
      </div>
    </div>
  )
}

/**
 * Floats over the conversation — no backdrop of its own, the stream fades itself
 * out underneath. `isLifted` means there's still conversation down there to cast
 * a shadow onto.
 */
export function Composer({
  ref,
  isLifted,
  catalogue,
  model,
  attachments,
  busy,
  onModelChange,
  onSend,
  onAdvance,
  onInterrupt,
}: {
  ref: RefObject<HTMLDivElement | null>
  isLifted: boolean
  catalogue: ModelListResponse | null
  model: ModelChoice | null
  attachments: AttachmentsHandle
  onModelChange: (choice: ModelChoice) => void
  /** A turn is running: the send button becomes a stop button. */
  busy: boolean
  onSend: (text: string) => void
  onAdvance: (label: string) => void
  onInterrupt: () => void
}) {
  const [value, setValue] = useState("")

  return (
    <div
      ref={ref}
      className="pointer-events-none absolute inset-x-0 bottom-0 px-6 pb-4"
      style={{ paddingTop: COMPOSER_FADE + CLEARANCE }}
    >
      <div className="pointer-events-auto mx-auto w-full max-w-3xl">
        {/*
         * Seated on the composer rather than floating over the stream: same
         * radius family, same raised surface, no outline of their own — a row of
         * pills in their own shape read as a control from another app.
         *
         * Mid-turn there is nothing here to press, and three greyed-out chips
         * say that louder than an empty margin does, so they step out.
         */}
        <div
          className={cn(
            "mb-2 flex flex-wrap items-center gap-1 transition-[opacity,transform] duration-200 ease-out",
            busy && "translate-y-1 opacity-0"
          )}
        >
          {quickReplies.map(({ label, command, icon: Icon }) => (
            <Button
              key={label}
              variant="ghost"
              size="sm"
              disabled={busy}
              className={cn(
                "rounded-lg bg-card text-muted-foreground",
                isLifted && "shadow-xs"
              )}
              onClick={() => {
                if (command === "advance") onAdvance(label)
                else onSend(label)
              }}
            >
              <Icon data-icon="inline-start" />
              {label}
            </Button>
          ))}
        </div>

        <ComposerBox
          value={value}
          onValueChange={setValue}
          onSubmit={(text) => {
            onSend(text)
            setValue("")
          }}
          catalogue={catalogue}
          model={model}
          onModelChange={onModelChange}
          attachments={attachments}
          busy={busy}
          onInterrupt={onInterrupt}
          // layered rather than one blur — the near shadow gives the edge,
          // the far one the lift
          className={cn(
            isLifted &&
              "shadow-[0_1px_2px_rgba(0,0,0,0.05),0_12px_32px_-12px_rgba(0,0,0,0.2)]"
          )}
        />
      </div>
    </div>
  )
}
