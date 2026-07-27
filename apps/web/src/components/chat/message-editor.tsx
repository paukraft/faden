import { useState } from "react"

import { ComposerBox } from "@/components/chat/composer"
import { useAttachments } from "@/hooks/use-attachments"
import type { Message } from "@/lib/learning"
import type { ModelChoice, ModelListResponse } from "@/lib/models"
import { Button } from "@workspace/ui/components/button"
import {
  AlertDialog,
  AlertDialogClose,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@workspace/ui/components/alert-dialog"

/**
 * Rewriting something already said.
 *
 * The composer itself, in the place of the message — same box, same file tray,
 * same model picker, because this is the same act as writing a new one and the
 * turn it starts is an ordinary turn. What differs is where it lands: a
 * conversation is not a document, and there is no version of this where the
 * tutor's answers stay while the question they answered changes. So the thread
 * is cut back to here, and the learner is told the size of that before it
 * happens rather than after.
 */
export function MessageEditor({
  message,
  threadId,
  catalogue,
  model,
  onModelChange,
  busy,
  /** How many messages a resend would delete, this one included. */
  removes,
  onCancel,
  onSubmit,
}: {
  message: Message
  threadId: string | null
  catalogue: ModelListResponse | null
  model: ModelChoice | null
  onModelChange: (choice: ModelChoice) => void
  busy: boolean
  removes: number
  onCancel: () => void
  onSubmit: (text: string, attachmentIds: string[]) => void
}) {
  const [value, setValue] = useState(message.content)
  const [confirming, setConfirming] = useState(false)
  // Seeded with the files this message already carries: the common edit is a
  // typo under a photo of someone's working, and making them find the photo
  // again would be a strange price for fixing a word. Removing one here is how
  // it is dropped — the resend names what is left.
  const attachments = useAttachments(threadId, message.attachments)

  return (
    <>
      <ComposerBox
        value={value}
        onValueChange={setValue}
        onSubmit={() => setConfirming(true)}
        onCancel={onCancel}
        placeholder="Say it differently…"
        catalogue={catalogue}
        model={model}
        onModelChange={onModelChange}
        attachments={attachments}
        busy={busy}
        submitLabel="Resend"
        autoFocus
        className="bg-background"
      />

      <AlertDialog open={confirming} onOpenChange={setConfirming}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Carry on from here?</AlertDialogTitle>
            <AlertDialogDescription>
              {removes === 1
                ? "This message is the end of the thread, so nothing else goes with it."
                : `This deletes ${removes} messages — this one and the ${removes - 1} after it — along with anything the tutor built or scored in them. The lesson goes back to where it was here.`}{" "}
              It cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>

          <AlertDialogFooter>
            <AlertDialogClose render={<Button variant="ghost" size="sm" />}>
              Cancel
            </AlertDialogClose>
            <Button
              variant="destructive"
              size="sm"
              onClick={() => {
                setConfirming(false)
                onSubmit(value.trim(), attachments.ids)
              }}
            >
              Delete and resend
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  )
}
