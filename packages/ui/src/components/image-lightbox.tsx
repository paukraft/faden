import * as React from "react"
import { ArrowSquareOutIcon, XIcon } from "@phosphor-icons/react"

import { Button } from "@workspace/ui/components/button"
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogTitle,
  DialogTrigger,
} from "@workspace/ui/components/dialog"
import { cn } from "@workspace/ui/lib/utils"

/** A 28px control with a 36px target around it — a small button is still a
 *  thing a thumb has to land on. */
const controlHitArea =
  "relative after:absolute after:top-1/2 after:left-1/2 after:size-9 after:-translate-1/2"

/**
 * An image you can look at properly, without leaving the page.
 *
 * A picture in a message is usually shown smaller than it was taken, and the
 * old way to see the rest of it — a link to the raw file — threw the reader out
 * of the conversation onto a blank tab with a JPEG in it. So the image opens
 * over the page instead: the room dims, the picture takes the space it needs,
 * and Escape or a press on the room puts everything back where it was.
 *
 * The link to the original is still there, in the corner, for saving it.
 */
export function ImageLightbox({
  className,
  alt,
  src,
  ...props
}: React.ComponentProps<"img">) {
  const [open, setOpen] = React.useState(false)
  const label = alt?.trim() || "Image"

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      {/* The press scale is on the button, not the picture: the whole thing has
          to give at once, and a scale on the img alone would leave its outline
          standing still. */}
      <DialogTrigger
        render={<button type="button" aria-label={`View ${label} larger`} />}
        className="group/lightbox block cursor-zoom-in rounded-xl transition-transform duration-150 ease-out outline-none focus-visible:ring-2 focus-visible:ring-ring/30 active:scale-[0.96]"
      >
        <img
          src={src}
          alt={alt}
          className={cn(
            // A hairline that is only ever black or white: a tinted one picks up
            // the surface behind it and reads as dirt along the edge.
            "outline-1 -outline-offset-1 outline-black/10 transition-[outline-color] duration-150 ease-out group-hover/lightbox:outline-black/20 dark:outline-white/10 dark:group-hover/lightbox:outline-white/20",
            className
          )}
          {...props}
        />
      </DialogTrigger>

      {/* The picture fills the room rather than sitting in a card: a lightbox
          that framed the image in another surface would be showing its own
          furniture. That leaves no backdrop to press, so — as with the passport
          — the room itself closes, but only when the press landed on the room
          and not on the picture or the controls lying in it. */}
      <DialogContent
        showCloseButton={false}
        onClick={(event) => {
          if (event.target === event.currentTarget) setOpen(false)
        }}
        className="inset-0 flex max-h-none w-full max-w-none translate-x-0 translate-y-0 items-center justify-center bg-transparent p-4 shadow-none ring-0 sm:p-10"
      >
        <DialogTitle className="sr-only">{label}</DialogTitle>

        <img
          src={src}
          alt={alt}
          className="max-h-full max-w-full rounded-lg object-contain shadow-lg outline-1 -outline-offset-1 outline-black/10 dark:outline-white/10"
        />

        {/* Two 28px controls 8px apart, each with a 36px hit area: as large as
            the pair can be without their targets running into one another. */}
        <div className="absolute top-3 right-3 flex gap-2">
          <Button
            variant="ghost"
            size="icon"
            aria-label="Open original"
            className={controlHitArea}
            render={<a href={src} target="_blank" rel="noreferrer" />}
          >
            <ArrowSquareOutIcon />
          </Button>
          <DialogClose
            render={
              <Button variant="ghost" size="icon" className={controlHitArea} />
            }
          >
            <XIcon />
            <span className="sr-only">Close</span>
          </DialogClose>
        </div>
      </DialogContent>
    </Dialog>
  )
}

/**
 * The same, for markdown: a lesson can hand back a diagram, and clicking it
 * should behave like clicking any other image here.
 */
export function MarkdownImage({
  className,
  ...props
}: React.ComponentProps<"img">) {
  return (
    <ImageLightbox
      className={cn("my-3 max-h-96 rounded-lg", className)}
      {...props}
    />
  )
}
