import { useEffect, useState } from "react"
import type { PagePreviewResponse } from "@workspace/contracts"
import {
  PreviewCard,
  PreviewCardContent,
  PreviewCardTrigger,
} from "@workspace/ui/components/preview-card"
import { Skeleton } from "@workspace/ui/components/skeleton"

import type { MessageSource } from "@/lib/learning"
import { faviconUrl, fetchPreview } from "@/lib/server"

/**
 * The site's own mark, or its initial when it has none.
 *
 * A monogram rather than a generic globe: a row of identical globes is a row
 * that tells the reader nothing, while a letter still separates one publication
 * from the next at a glance.
 */
function SourceIcon({ host, className }: { host: string; className?: string }) {
  const [failed, setFailed] = useState(false)

  if (failed) {
    return (
      <span
        className={
          className ??
          "flex size-4 shrink-0 items-center justify-center rounded-[3px] bg-muted text-[0.625rem] font-medium text-muted-foreground uppercase"
        }
      >
        {host.slice(0, 1)}
      </span>
    )
  }

  return (
    <img
      src={faviconUrl(host)}
      alt=""
      aria-hidden
      loading="lazy"
      onError={() => setFailed(true)}
      className={className ?? "size-4 shrink-0 rounded-[3px] object-contain"}
    />
  )
}

/**
 * The page's own blurb, read when the card opens.
 *
 * Fetched on open rather than with the message: a conversation carries dozens
 * of citations and nobody hovers most of them, so this asks the web only about
 * the one a reader actually stopped on. It is a page as it stands right now,
 * which is also why nothing here is remembered between openings — the delay is
 * the price of the card being true.
 */
function usePreview(url: string, open: boolean) {
  const [preview, setPreview] = useState<PagePreviewResponse | null>(null)
  const [settled, setSettled] = useState(false)

  useEffect(() => {
    if (!open) return
    const abort = new AbortController()

    setSettled(false)
    fetchPreview(url, abort.signal)
      .then((result) => {
        setPreview(result)
        setSettled(true)
      })
      .catch(() => {
        // A page that will not describe itself is not an error worth showing;
        // the card falls back to what the citation already knew.
        if (!abort.signal.aborted) setSettled(true)
      })

    return () => abort.abort()
  }, [url, open])

  return { preview, settled }
}

function SourceCard({ source }: { source: MessageSource }) {
  const [open, setOpen] = useState(false)
  const { preview, settled } = usePreview(source.url, open)

  const title = preview?.title ?? source.title

  return (
    <PreviewCard onOpenChange={setOpen}>
      <PreviewCardTrigger
        href={source.url}
        target="_blank"
        rel="noreferrer"
        className="flex items-center gap-1.5 rounded-full border border-border bg-card py-1 pr-2.5 pl-1.5 text-xs text-muted-foreground transition-colors hover:border-ring/50 hover:text-foreground"
      >
        <SourceIcon host={source.host} />
        <span className="max-w-44 truncate">{source.host}</span>
      </PreviewCardTrigger>

      <PreviewCardContent>
        <div className="space-y-1.5 p-3">
          <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <SourceIcon host={source.host} />
            <span className="truncate">{preview?.siteName ?? source.host}</span>
          </div>

          <p className="text-sm leading-snug font-medium text-foreground">
            {title}
          </p>

          {preview?.description ? (
            // Three lines: enough to say what the page is, not so many that the
            // card becomes the reading rather than a way to choose it.
            <p className="line-clamp-3 text-xs leading-relaxed text-muted-foreground">
              {preview.description}
            </p>
          ) : settled ? null : (
            <div className="space-y-1.5 pt-0.5">
              <Skeleton className="h-2.5 w-full" />
              <Skeleton className="h-2.5 w-4/5" />
            </div>
          )}
        </div>
      </PreviewCardContent>
    </PreviewCard>
  )
}

/**
 * Where a turn got what it taught, under the prose it backs.
 *
 * The host is the label because it is the part a reader recognises — the page
 * title is a sentence, and five sentences in a row stop being a row. The title
 * and the rest of the page arrive on hover, and the page itself on a click.
 */
export function MessageSources({ sources }: { sources: MessageSource[] }) {
  if (sources.length === 0) return null

  return (
    <div className="mt-4 flex flex-wrap items-center gap-1.5">
      {sources.map((source) => (
        <SourceCard key={source.url} source={source} />
      ))}
    </div>
  )
}
