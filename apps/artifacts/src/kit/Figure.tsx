import type { ReactNode } from "react"

/**
 * Standard frame for an artifact: title, the thing itself, and a caption saying
 * what to notice.
 *
 * The caption is not decoration — an interactive figure with no stated point is
 * a toy. It should say what the learner is meant to see by playing with it.
 */
export function Figure({
  title,
  caption,
  children,
}: {
  title: ReactNode
  caption?: ReactNode
  children: ReactNode
}) {
  // The side panel puts the title in its own header, so repeating it inside the
  // frame is just a second heading. Standalone — a new tab — it is all there is.
  // Framed, the inset matches the panel header's, so the two read as one column;
  // it has to be here rather than on the panel, or the ring a card draws outside
  // its box would land past the frame's viewport and be clipped.
  const framed = window.self !== window.top

  // Centred in whatever it is given, because the panel it is read in is as tall
  // as the window and a figure is rarely that tall: pinned to the top it reads
  // as the start of a page that ran out, rather than as the whole of the thing.
  // `m-auto` rather than `justify-center` so a figure taller than the frame
  // still scrolls from its top instead of having it cut off.
  return (
    <div className="flex min-h-svh flex-col">
      <div
        className={
          framed ? "m-auto w-full max-w-3xl p-4" : "m-auto w-full max-w-3xl p-6"
        }
      >
        {framed ? null : <h1 className="mb-3 text-lg font-medium">{title}</h1>}
        {children}
        {caption ? (
          <p className="mt-4 text-balance text-muted-foreground">{caption}</p>
        ) : null}
      </div>
    </div>
  )
}
