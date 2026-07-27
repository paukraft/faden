import { CheckIcon, CopyIcon, PencilSimpleIcon } from "@phosphor-icons/react"
import { useEffect, useRef, useState } from "react"

import { messageTime } from "@/lib/topic-store"
import { Button } from "@workspace/ui/components/button"

/** How long the copy button stays on its tick before swapping back. */
const COPIED_MS = 1600

/**
 * What you can do with something you said, and when you said it.
 *
 * Lives in the padding under the message rather than in the flow: it appears
 * for the message under the cursor and takes no space from the ones that are
 * only being read. Out of the flow also means nothing reflows as it fades in —
 * the transcript is being read while this happens.
 */
export function MessageMeta({
  content,
  createdAt,
  canEdit,
  onEdit,
}: {
  content: string
  createdAt: string
  /** False while a turn is running: an edit cannot land mid-answer. */
  canEdit: boolean
  onEdit: () => void
}) {
  const [copied, setCopied] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current)
    },
    []
  )

  const copy = async () => {
    await navigator.clipboard.writeText(content)
    setCopied(true)
    if (timer.current) clearTimeout(timer.current)
    timer.current = setTimeout(() => setCopied(false), COPIED_MS)
  }

  return (
    <div
      className="absolute right-0 -bottom-5 flex items-center gap-0.5 opacity-0 transition-opacity duration-150 group-hover:opacity-100 focus-within:opacity-100 motion-reduce:transition-none"
      // The row is a hover affordance, so it must not be the thing that
      // decides how wide the message is.
    >
      <time
        dateTime={createdAt}
        className="mr-1 text-[0.6875rem] text-muted-foreground tabular-nums"
      >
        {messageTime(createdAt)}
      </time>

      <Button
        variant="ghost"
        size="icon-sm"
        aria-label={copied ? "Copied" : "Copy message"}
        onClick={() => void copy()}
        className="text-muted-foreground"
      >
        {/* Both icons stay in the slot and cross-fade, so the tick reads as
            this button having done something rather than as a different one. */}
        <span className="t-icon-swap" data-state={copied ? "b" : "a"}>
          <span className="t-icon" data-icon="a">
            <CopyIcon />
          </span>
          <span className="t-icon" data-icon="b">
            <CheckIcon weight="bold" />
          </span>
        </span>
      </Button>

      <Button
        variant="ghost"
        size="icon-sm"
        aria-label="Edit and resend"
        disabled={!canEdit}
        onClick={onEdit}
        className="text-muted-foreground disabled:opacity-0"
      >
        <PencilSimpleIcon />
      </Button>
    </div>
  )
}
