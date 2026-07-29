import type { Icon } from "@phosphor-icons/react"
import {
  ArrowRightIcon,
  ArrowUpIcon,
  CheckIcon,
  ClockCounterClockwiseIcon,
  ExamIcon,
  HandPalmIcon,
  LightbulbIcon,
  PaperclipIcon,
  PencilSimpleIcon,
  QuestionIcon,
  StopIcon,
} from "@phosphor-icons/react"
import type { DragEvent, ReactNode, Ref, RefObject } from "react"
import { useRef, useState } from "react"

import { ComposerAttachments } from "@/components/chat/attachments"
import { ModelPicker } from "@/components/chat/model-picker"
import type { AttachmentsHandle } from "@/hooks/use-attachments"
import { hitArea } from "@/lib/layout"
import type { Message } from "@/lib/learning"
import type { ModelChoice, ModelListResponse } from "@/lib/models"
import { findModel } from "@/lib/models"
import { Button } from "@workspace/ui/components/button"
import { Reveal } from "@workspace/ui/components/reveal"
import { cn } from "@workspace/ui/lib/utils"

/**
 * A click here is the learner speaking, so every one of these lands in the
 * transcript as their message, in words they would own months later.
 *
 * What differs is what the tutor is told. The queue pointer lives on the
 * server, so continuing goes as a command rather than a sentence it has to
 * interpret — which is what makes a four-turn detour unable to lose anyone's
 * place. The rest are ordinary questions, and they exist for the moves the
 * doctrine waits to be asked for: a derivation it parks rather than imposes, a
 * check the learner wants before moving on. Typing those is friction; not
 * typing them is a course that never goes deep.
 */
type QuickReply = {
  label: string
  command: "advance" | "text"
  icon: Icon
}

const LOST: QuickReply = {
  label: "lost me",
  command: "text",
  icon: HandPalmIcon,
}

/** The ordinary stop: a point delivered, the floor handed back. */
const AFTER_A_POINT: QuickReply[] = [
  { label: "next", command: "advance", icon: ArrowRightIcon },
  LOST,
  { label: "why is that?", command: "text", icon: QuestionIcon },
  { label: "quiz me", command: "text", icon: ExamIcon },
]

/**
 * The tutor asked *them* something. Next is deliberately absent: it would tell
 * the tutor to deliver the following point, which is the learner skipping being
 * assessed with a button that looks like agreement.
 */
const AWAITING_AN_ANSWER: QuickReply[] = [
  { label: "not sure — hint?", command: "text", icon: LightbulbIcon },
  LOST,
]

/** A mission or roadmap on the table, which is blocked until they say. */
const AWAITING_AGREEMENT: QuickReply[] = [
  { label: "looks good", command: "text", icon: CheckIcon },
  { label: "not quite — change it", command: "text", icon: PencilSimpleIcon },
]

const RESUMING: QuickReply = {
  label: "where were we?",
  command: "text",
  icon: ClockCounterClockwiseIcon,
}

/** Long enough that the last turn is a memory rather than the thing on screen. */
const GAP_MS = 24 * 60 * 60 * 1000

/**
 * What to offer, read off the turn being answered.
 *
 * A course runs for months, so the composer is looked at in three quite
 * different states, and one fixed row is wrong in two of them. The tutor
 * already declares what each turn was doing; this is that declaration spent.
 */
export function quickReplies(
  messages: Array<Message>,
  now: number
): QuickReply[] {
  let last: Message | undefined
  for (let index = messages.length - 1; index >= 0; index--) {
    if (messages[index].role === "assistant") {
      last = messages[index]
      break
    }
  }

  const row =
    last?.kind === "check" || last?.kind === "drill"
      ? AWAITING_AN_ANSWER
      : last?.kind === "plan"
        ? AWAITING_AGREEMENT
        : AFTER_A_POINT

  // Back after a day away, the useful move is not the next point but the last
  // one. Only the row's first reply survives alongside it: the rest ask about
  // an explanation nobody has reread yet.
  const said = messages.at(-1)?.createdAt
  const away = said ? now - Date.parse(said) > GAP_MS : false

  return away ? [RESUMING, row[0]] : row
}

/**
 * How far above the composer the stream masks itself out, and the gap between
 * the end of that dissolve and the quick replies.
 *
 * A run-up chosen for a laptop is a third of a phone held sideways — the box,
 * the replies and the dissolve above them would leave two lines of conversation
 * on screen. So on a short window it is spent rather than kept: enough of a
 * dissolve that the controls stay legible against whatever passes under them,
 * and no more. The stream masks itself with these numbers, so they are read
 * from one place.
 */
export function composerFade(isShort: boolean) {
  return isShort ? { fade: 40, clearance: 10 } : { fade: 96, clearance: 24 }
}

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
  fieldRef,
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
  /**
   * The field itself, not the box around it — the only thing a caller outside
   * ever wants a handle on is where the cursor goes.
   */
  fieldRef?: Ref<HTMLTextAreaElement>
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
    if (attachments.enabled && files && files.length > 0) attachments.add(files)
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
        if (!attachments.enabled) return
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
        ref={fieldRef}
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
        // Capped against the window rather than at a fixed height: 12rem of box
        // on a phone held sideways is the whole screen, and a composer that
        // covers the thing being answered is not a composer.
        className="field-sizing-content max-h-[min(12rem,40svh)] min-h-11 w-full resize-none bg-transparent px-4 pt-3.5 pb-1 text-sm outline-none"
      />

      {unseenImages ? (
        <p className="px-4 pb-1 text-xs text-muted-foreground">
          {unseenImages} can't see images — it will be told to read the file
          instead. Pick a model that can, if it matters.
        </p>
      ) : null}

      <div className="flex items-center justify-between gap-2 p-2">
        {/* The model picker is the widest thing in here and the only one that
            can give ground, so it is what shrinks — the buttons either side
            keep their size, because a target that scales with the window is a
            target that stops being hittable on the windows that need it most. */}
        <div className="flex min-w-0 items-center gap-0.5">
          {/* Absent rather than disabled where there is no thread to upload
              into yet: nothing about a topic being started is broken. */}
          {attachments.enabled ? (
            <>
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
                className={cn(
                  hitArea,
                  "rounded-lg text-muted-foreground hover:text-foreground pointer-coarse:size-9"
                )}
                aria-label="Attach a file"
                onClick={() => fileRef.current?.click()}
              >
                <PaperclipIcon />
              </Button>
            </>
          ) : null}

          {catalogue && model ? (
            <ModelPicker
              catalogue={catalogue}
              value={model}
              onChange={onModelChange}
            />
          ) : null}
        </div>

        <div className="flex shrink-0 items-center gap-1">
          {onCancel ? (
            <Button
              variant="ghost"
              size="sm"
              className="pointer-coarse:h-8 pointer-coarse:px-2.5"
              onClick={onCancel}
            >
              Cancel
            </Button>
          ) : null}

          {busy && onInterrupt ? (
            <Button
              size="icon"
              variant="secondary"
              className={cn(hitArea, "rounded-lg pointer-coarse:size-9")}
              aria-label="Stop"
              onClick={onInterrupt}
            >
              <StopIcon weight="fill" />
            </Button>
          ) : (
            <Button
              size="icon"
              disabled={!canSend}
              className={cn(hitArea, "rounded-lg pointer-coarse:size-9")}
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
  isShort,
  peek,
  catalogue,
  model,
  messages,
  attachments,
  busy,
  onModelChange,
  onSend,
  onAdvance,
  onInterrupt,
}: {
  ref: RefObject<HTMLDivElement | null>
  isLifted: boolean
  /** A window with no height to spare: the run-up above the box shrinks. */
  isShort: boolean
  /** The artifact readout, where the window is too narrow to dock one. */
  peek?: ReactNode
  catalogue: ModelListResponse | null
  model: ModelChoice | null
  /** The conversation so far — what the quick replies are chosen against. */
  messages: Array<Message>
  attachments: AttachmentsHandle
  onModelChange: (choice: ModelChoice) => void
  /** A turn is running: the send button becomes a stop button. */
  busy: boolean
  onSend: (text: string) => void
  onAdvance: (label: string) => void
  onInterrupt: () => void
}) {
  const [value, setValue] = useState("")

  // Read at render rather than held in state: the row is hidden mid-turn and
  // every event that could change it re-renders this anyway, so a timer to
  // notice the day passing would be a subscription with nothing to show for it.
  const replies = quickReplies(messages, Date.now())
  const { fade, clearance } = composerFade(isShort)

  return (
    <div
      ref={ref}
      className="pointer-events-none absolute inset-x-0 bottom-0 px-4 sm:px-6"
      style={{
        paddingTop: fade + clearance,
        // The home indicator is not a place a send button can live.
        paddingBottom: `calc(env(safe-area-inset-bottom) + ${isShort ? "0.5rem" : "1rem"})`,
      }}
    >
      <div className="pointer-events-auto mx-auto w-full max-w-3xl">
        {peek}

        {/*
         * Seated on the composer rather than floating over the stream: same
         * radius family, same raised surface, no outline of their own — a row of
         * pills in their own shape read as a control from another app.
         *
         * Mid-turn there is nothing here to press, so they leave, and they take
         * their row of height with them: a gap held open for absent chips is a
         * hole between the artifact and the box, and reads as a bug. The box is
         * anchored to the bottom, so what moves is what sits above the replies,
         * never the thing being typed into.
         *
         * They run off the edge rather than onto a second line: wrapping costs
         * a row of height on exactly the windows with none to give, and the
         * replies are in the order they are worth pressing, so the ones that
         * fall off the end are the ones that mattered least.
         */}
        <Reveal open={!busy} className="-mx-4 sm:mx-0">
          <div className="mb-2 no-scrollbar flex items-center gap-1 overflow-x-auto px-4 sm:flex-wrap sm:px-0">
            {replies.map(({ label, command, icon: Icon }) => (
              <Button
                key={label}
                variant="ghost"
                size="sm"
                disabled={busy}
                className={cn(
                  "shrink-0 rounded-lg bg-card text-muted-foreground pointer-coarse:h-8 pointer-coarse:px-2.5",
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
        </Reveal>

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
