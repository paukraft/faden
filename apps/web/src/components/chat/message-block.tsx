import { ArrowClockwiseIcon, WarningCircleIcon } from "@phosphor-icons/react"
import type { ReactNode } from "react"

import { MessageAttachments } from "@/components/chat/attachments"
import { MessageSources } from "@/components/chat/sources"
import { steppedBack } from "@/components/chat/focus"
import { MessageMeta } from "@/components/chat/message-meta"
import { WorkingOrb } from "@/components/chat/working-orb"
import type { ActivityNote } from "@/hooks/use-activity"
import type { Message, MessageBlock as MessageBlockType } from "@/lib/learning"
import { messageAnchorId } from "@/lib/learning"
import { Button } from "@workspace/ui/components/button"
import { Markdown } from "@workspace/ui/components/markdown"
import { cn } from "@workspace/ui/lib/utils"

/**
 * The surface a turn sits on. Nothing is drawn around a message — the band is
 * the whole of it, and the turn being read lifts a shade further, so nothing
 * moves as the reader passes from one turn to the next.
 */
const band = (variant: "user" | "current" | "past") =>
  cn(
    "transition-colors duration-300 ease-out motion-reduce:transition-none",
    variant === "user"
      ? "bg-card"
      : variant === "current"
        ? // dark needs more of a lift to clear the raised surface below it
          "bg-foreground/[0.05] dark:bg-foreground/[0.09]"
        : "bg-background"
  )

/**
 * The reading column. The gutter is the one measurement that cannot simply
 * scale: on a phone every point it keeps is a point off the line length, and
 * the lines are already short enough to fight the prose.
 */
const COLUMN = "mx-auto w-full max-w-3xl px-4 py-5 sm:px-6 sm:py-6"

/**
 * The turn that is running, for as long as the thread says one is — the same
 * state that turns the send button into a stop button.
 *
 * It sits at the end of the stream rather than inside a message, because a turn
 * is several messages — one per tool round, then the prose — and between them
 * there is no message at all, for seconds at a time. Reading it off the thread
 * means the box holds open across those gaps and simply ends when the turn does.
 */
export function PendingTurn({ activity }: { activity: ActivityNote[] }) {
  return (
    <div className={band("current")}>
      <div className={COLUMN}>
        <WorkingOrb notes={activity} />
      </div>
    </div>
  )
}

/**
 * The turn that never ran, in the place the turn that did would have been.
 *
 * Deliberately the same band as the pending one: from the reader's side these
 * are one state — the tutor's half of the exchange — and a reply that died on
 * the way should leave the conversation looking the shape it always does, not
 * grow a panel around the hole. The question is already above it, so the only
 * thing to say is that nothing came back, and the only thing to offer is asking
 * again.
 */
export function StalledTurn({
  message,
  onRetry,
}: {
  /** Why it failed, when the failure said. A killed process says nothing. */
  message: string | null
  onRetry: () => void
}) {
  return (
    <div className={band("current")}>
      <div
        className={cn(COLUMN, "flex flex-wrap items-center gap-x-4 gap-y-3")}
      >
        <FailureLine
          message={message ?? "No answer came back."}
          muted={!message}
        />
        <Button
          variant="outline"
          size="sm"
          className="rounded-full bg-card"
          onClick={onRetry}
        >
          <ArrowClockwiseIcon weight="bold" />
          Try again
        </Button>
      </div>
    </div>
  )
}

/**
 * A turn that broke after it had already said something, in the place it broke.
 *
 * Usually a provider error — a model that refuses the request, a subscription
 * that will not serve a third-party app — and the message is the only thing
 * that says which. The answer above it is real and stays; this is the sentence
 * that says it stops there. Same band and same line as the stalled turn,
 * because a reader meets them the same way — the tutor's half of the exchange,
 * gone wrong — and a bordered panel would be the only boxed thing in a stream
 * that draws nothing around anything. Nothing is offered to press: what failed
 * took an answer with it, and asking again is the question box, already below.
 */
export function TurnError({ message }: { message: string }) {
  return (
    <div className={band("current")}>
      <div className={COLUMN}>
        <FailureLine message={message} />
      </div>
    </div>
  )
}

/**
 * What went wrong, in one line.
 *
 * The mark carries as much of it as the colour does — red alone is not a
 * message to a reader who cannot see it as one, and these sit in a column of
 * prose that is otherwise all the same weight.
 */
function FailureLine({ message, muted }: { message: string; muted?: boolean }) {
  return (
    <p
      className={cn(
        "flex items-start gap-2 text-[0.9375rem] leading-7 text-pretty",
        muted ? "text-muted-foreground" : "text-destructive/90"
      )}
    >
      <WarningCircleIcon className="mt-[0.4375rem] size-4 shrink-0" />
      <span>{message}</span>
    </p>
  )
}

/**
 * Rewriting a question, from the stream.
 *
 * Only the learner's own messages, and only one at a time — this is the same
 * conversation being taken a different way, not a document with several open
 * revisions.
 */
export interface EditControls {
  /** The message being rewritten, anywhere in the stream. */
  editingId: string | null
  /** False while a turn is running: a rewind cannot land mid-answer. */
  enabled: boolean
  onStart: (messageId: string) => void
  /**
   * The editor for a message, built by the owner of the composer's state — the
   * box in the stream is the composer, and only one place should be wiring up
   * the model picker and the file tray.
   */
  renderEditor: (message: Message) => ReactNode
}

export function MessageBlock({
  block,
  isCurrent,
  isDimmed,
  edit,
}: {
  block: MessageBlockType
  /** Whether this is the assistant turn being read. */
  isCurrent: boolean
  isDimmed: boolean
  edit: EditControls
}) {
  const isUser = block.role === "user"
  const editing =
    isUser && block.messages.some((message) => message.id === edit.editingId)

  return (
    // The band is the hover target, not the words: the whole strip is the
    // message as far as the reader is concerned, and a pencil that only
    // answers to the text makes them hunt for it.
    <div
      className={cn(
        "group",
        band(isUser ? "user" : isCurrent ? "current" : "past")
      )}
    >
      <div className={cn(COLUMN, steppedBack(isDimmed))}>
        {/* the editor is a working surface rather than a said thing, so it
            takes the column instead of sitting in the bubble's width */}
        {/* A said thing keeps its edge off the column's, so it reads as one
            side of an exchange — but only while there is width to give up.
            Narrow, that inset is the difference between a sentence on two
            lines and the same sentence on four. */}
        <div
          className={cn(
            "space-y-6",
            isUser && !editing && "ml-auto w-fit max-w-[92%] sm:max-w-[85%]"
          )}
        >
          {block.messages.map((message) =>
            message.id === edit.editingId ? (
              <div key={message.id} id={messageAnchorId(message.id)}>
                {edit.renderEditor(message)}
              </div>
            ) : (
              <div key={message.id} id={messageAnchorId(message.id)}>
                {/* above the words, in the order they were sent */}
                <MessageAttachments attachments={message.attachments} />
                {!message.content ? null : isUser ? (
                  <div className="relative">
                    {/* Verbatim. A learner typing `F = m*a` means two
                        asterisks and a multiplication, not emphasis —
                        markdown would silently render it `F = ma` and change
                        what they said. */}
                    <p className="text-[0.9375rem] leading-7 whitespace-pre-wrap text-foreground/90">
                      {message.content}
                    </p>
                    <MessageMeta
                      content={message.content}
                      createdAt={message.createdAt}
                      canEdit={edit.enabled}
                      onEdit={() => edit.onStart(message.id)}
                    />
                  </div>
                ) : (
                  <Markdown
                    // Streamdown holds back a trailing partial token so a
                    // half-written `**bold` never flashes as literal asterisks.
                    parseIncompleteMarkdown={message.streaming ?? false}
                  >
                    {message.content}
                  </Markdown>
                )}
                {/* under the words, because they are where the words came from */}
                {message.sources ? (
                  <MessageSources sources={message.sources} />
                ) : null}
              </div>
            )
          )}
        </div>
      </div>
    </div>
  )
}
