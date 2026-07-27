import {
  FileIcon,
  FilePdfIcon,
  FileTextIcon,
  XIcon,
} from "@phosphor-icons/react"
import type { Attachment } from "@workspace/contracts"
import { isImageAttachment } from "@workspace/contracts"

import type { PendingAttachment } from "@/hooks/use-attachments"
import { attachmentUrl } from "@/lib/server"
import { cn } from "@workspace/ui/lib/utils"

/** Rounded to something a person reads, not to bytes nobody counts. */
export function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  const kb = bytes / 1024
  if (kb < 1024) return `${Math.round(kb)} KB`
  return `${(kb / 1024).toFixed(kb / 1024 < 10 ? 1 : 0)} MB`
}

function FileGlyph({ mimeType }: { mimeType: string }) {
  const Icon = mimeType === "application/pdf"
    ? FilePdfIcon
    : mimeType.startsWith("text/")
      ? FileTextIcon
      : FileIcon
  return <Icon className="size-4 shrink-0 text-muted-foreground" />
}

/**
 * A file that is not an image, as a line rather than a picture.
 *
 * There is nothing to show of a PDF, so what matters is that it is there and
 * what it is called — the tutor opens it by path, and the learner only needs to
 * recognise which file they sent.
 */
function FileChip({
  name,
  mimeType,
  size,
  href,
  className,
}: {
  name: string
  mimeType: string
  size: number
  href?: string
  className?: string
}) {
  const body = (
    <>
      <FileGlyph mimeType={mimeType} />
      <span className="truncate">{name}</span>
      <span className="shrink-0 text-muted-foreground">
        {formatSize(size)}
      </span>
    </>
  )
  const shell = cn(
    "flex max-w-64 items-center gap-2 rounded-lg border border-border bg-card px-2.5 py-2 text-xs",
    className
  )

  return href ? (
    <a
      href={href}
      target="_blank"
      rel="noreferrer"
      className={cn(shell, "transition-colors hover:border-ring/50")}
    >
      {body}
    </a>
  ) : (
    <div className={shell}>{body}</div>
  )
}

/**
 * The tray above the composer: what is about to be sent.
 *
 * Uploads run as the files are picked, so a tile can be in flight — it dims
 * until its bytes have landed, because a send that went before them would be a
 * message about a photo the tutor never got.
 */
export function ComposerAttachments({
  pending,
  onRemove,
}: {
  pending: PendingAttachment[]
  onRemove: (key: string) => void
}) {
  if (pending.length === 0) return null

  return (
    <div className="flex flex-wrap gap-2 px-2 pt-2">
      {pending.map((entry) => (
        <div key={entry.key} className="group/tile relative">
          {entry.previewUrl ? (
            <img
              src={entry.previewUrl}
              alt={entry.name}
              title={entry.name}
              className={cn(
                "size-14 rounded-lg border border-border object-cover transition-opacity duration-200",
                !entry.id && !entry.error && "animate-pulse opacity-70",
                entry.error && "border-destructive/50"
              )}
            />
          ) : (
            <FileChip
              name={entry.name}
              mimeType={entry.mimeType}
              size={entry.size}
              className={cn(
                "transition-opacity duration-200",
                !entry.id && !entry.error && "opacity-70",
                entry.error && "border-destructive/50"
              )}
            />
          )}

          {entry.error ? (
            <p className="mt-1 max-w-40 text-xs text-destructive">
              {entry.error}
            </p>
          ) : null}

          <button
            type="button"
            aria-label={`Remove ${entry.name}`}
            onClick={() => onRemove(entry.key)}
            className="absolute -top-1.5 -right-1.5 flex size-5 items-center justify-center rounded-full border border-border bg-card text-muted-foreground shadow-xs transition-colors hover:text-foreground"
          >
            <XIcon className="size-3" weight="bold" />
          </button>
        </div>
      ))}
    </div>
  )
}

/**
 * What a learner's message carried, in the transcript.
 *
 * Images are shown at a size worth reading: a photo of someone's working is the
 * message, and a thumbnail of it says nothing. Full size is one click away, for
 * the ones that need it.
 */
export function MessageAttachments({
  attachments,
}: {
  attachments: Attachment[]
}) {
  if (attachments.length === 0) return null

  return (
    <div className="mb-3 flex flex-wrap justify-end gap-2">
      {attachments.map((attachment) =>
        isImageAttachment(attachment) ? (
          <a
            key={attachment.id}
            href={attachmentUrl(attachment.id)}
            target="_blank"
            rel="noreferrer"
            title={attachment.name}
          >
            <img
              src={attachmentUrl(attachment.id)}
              alt={attachment.name}
              className="max-h-64 rounded-xl border border-border object-contain transition-colors hover:border-ring/50"
            />
          </a>
        ) : (
          <FileChip
            key={attachment.id}
            name={attachment.name}
            mimeType={attachment.mimeType}
            size={attachment.size}
            href={attachmentUrl(attachment.id)}
          />
        )
      )}
    </div>
  )
}
