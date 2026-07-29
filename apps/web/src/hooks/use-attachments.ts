import type { Attachment } from "@workspace/contracts"
import { isImageAttachment } from "@workspace/contracts"
import { useCallback, useEffect, useRef, useState } from "react"

import { attachmentUrl, uploadAttachment } from "@/lib/server"

/** One file in the composer, from the moment it is picked. */
export interface PendingAttachment {
  /** Stable while the upload is in flight, which is before there is a server id. */
  key: string
  name: string
  mimeType: string
  size: number
  /**
   * Local blob URL for an image, so the preview appears the instant they pick
   * it rather than after a round trip through the server.
   */
  previewUrl: string | null
  /** The server's id, once the upload lands. This is what a send names. */
  id: string | null
  error: string | null
}

export interface AttachmentsHandle {
  /**
   * Whether files can be taken at all. A message being written to start a
   * topic has no thread to upload into yet, and a paperclip that silently
   * does nothing is worse than no paperclip.
   */
  enabled: boolean
  pending: PendingAttachment[]
  /** An upload is still in flight, so a send would leave a file behind. */
  uploading: boolean
  add: (files: Iterable<File>) => void
  remove: (key: string) => void
  /** Uploaded ids in the order they were picked — what the send carries. */
  ids: string[]
  clear: () => void
}

const describe = (cause: unknown) =>
  cause instanceof Error ? cause.message : "Upload failed"

/**
 * A file already on the server, in the shape the tray renders.
 *
 * What makes editing a message work without a second code path: the ones it
 * already carries start out in the tray exactly as a fresh pick ends up, so
 * removing one and adding another are the same gesture, and the send names
 * whatever is left.
 */
const fromServer = (attachment: Attachment): PendingAttachment => ({
  key: attachment.id,
  name: attachment.name,
  mimeType: attachment.mimeType,
  size: attachment.size,
  previewUrl: isImageAttachment(attachment)
    ? attachmentUrl(attachment.id)
    : null,
  id: attachment.id,
  error: null,
})

/**
 * The composer's file tray.
 *
 * Files go up as they are picked rather than on send: by the time the learner
 * has finished typing the photo is already there, and a failure is theirs to see
 * and retry while they are still looking at the message — not something that
 * surfaces as a broken turn afterwards.
 *
 * `carried` seeds the tray with files a message already has; it is read once,
 * when the tray appears.
 */
export function useAttachments(
  threadId: string | null,
  carried: readonly Attachment[] = []
): AttachmentsHandle {
  const [pending, setPending] = useState<PendingAttachment[]>(() =>
    carried.map(fromServer)
  )
  const counter = useRef(0)
  // Every blob URL handed out, so none of them outlive the composer.
  const urls = useRef(new Set<string>())

  const revoke = useCallback((url: string | null) => {
    if (!url) return
    URL.revokeObjectURL(url)
    urls.current.delete(url)
  }, [])

  const clear = useCallback(() => {
    for (const url of urls.current) URL.revokeObjectURL(url)
    urls.current.clear()
    setPending([])
  }, [])

  // A different topic is a different message. Also the unmount cleanup, which
  // is what stops a blob URL surviving the composer that made it.
  useEffect(() => clear, [threadId, clear])

  const add = useCallback(
    (files: Iterable<File>) => {
      if (!threadId) return
      const picked = [...files]
      if (picked.length === 0) return

      const entries = picked.map((file): PendingAttachment => {
        const previewUrl = file.type.startsWith("image/")
          ? URL.createObjectURL(file)
          : null
        if (previewUrl) urls.current.add(previewUrl)

        return {
          key: `pick-${++counter.current}`,
          name: file.name,
          mimeType: file.type || "application/octet-stream",
          size: file.size,
          previewUrl,
          id: null,
          error: null,
        }
      })

      setPending((current) => [...current, ...entries])

      const patch = (key: string, over: Partial<PendingAttachment>) =>
        // A removed pick simply has nothing to patch: the upload it left behind
        // is unclaimed on the server and no send will ever name it.
        setPending((current) =>
          current.map((entry) =>
            entry.key === key ? { ...entry, ...over } : entry
          )
        )

      entries.forEach((entry, index) => {
        uploadAttachment(threadId, picked[index])
          .then((attachment) => patch(entry.key, { id: attachment.id }))
          .catch((cause: unknown) =>
            patch(entry.key, { error: describe(cause) })
          )
      })
    },
    [threadId]
  )

  const remove = useCallback(
    (key: string) => {
      setPending((current) => {
        revoke(current.find((entry) => entry.key === key)?.previewUrl ?? null)
        return current.filter((entry) => entry.key !== key)
      })
    },
    [revoke]
  )

  return {
    enabled: threadId !== null,
    pending,
    uploading: pending.some((entry) => !entry.id && !entry.error),
    add,
    remove,
    ids: pending.flatMap((entry) => (entry.id ? [entry.id] : [])),
    clear,
  }
}
