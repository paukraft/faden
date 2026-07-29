import type { TopicSummary } from "@workspace/contracts"
import { useState } from "react"

import {
  AlertDialog,
  AlertDialogClose,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@workspace/ui/components/alert-dialog"
import { Button } from "@workspace/ui/components/button"

/**
 * The one thing about a topic that cannot be undone, so it asks first and says
 * what it takes — the notes and the artifacts go with the conversation, and the
 * server keeps no copy of any of it.
 *
 * Lives where every topic there is can be reached rather than in the panel
 * beside a lesson: putting a course away is the everyday gesture and belongs on
 * the row you are looking at, and ending one is a decision worth walking to.
 */
export function DeleteTopicDialog({
  topic,
  onClose,
  onConfirm,
}: {
  topic: TopicSummary | null
  onClose: () => void
  onConfirm: (topic: TopicSummary) => Promise<void>
}) {
  const [error, setError] = useState<string | null>(null)
  const [pending, setPending] = useState(false)

  const confirm = async () => {
    if (!topic || pending) return
    setPending(true)
    setError(null)
    try {
      await onConfirm(topic)
      onClose()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not delete it")
    } finally {
      setPending(false)
    }
  }

  return (
    <AlertDialog
      open={!!topic}
      onOpenChange={(open) => {
        if (open || pending) return
        setError(null)
        onClose()
      }}
    >
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Delete {topic?.title}?</AlertDialogTitle>
          <AlertDialogDescription>
            The conversation, everything the tutor wrote down about you on this
            subject, and the artifacts it built go with it. There is no undo —
            if you only want it out of the way, archive it instead.
          </AlertDialogDescription>
        </AlertDialogHeader>

        {error ? <p className="text-xs text-destructive">{error}</p> : null}

        <AlertDialogFooter>
          <AlertDialogClose
            render={<Button variant="ghost" size="sm" disabled={pending} />}
          >
            Cancel
          </AlertDialogClose>
          <Button
            variant="destructive"
            size="sm"
            disabled={pending}
            onClick={() => void confirm()}
          >
            {pending ? "Deleting…" : "Delete"}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
