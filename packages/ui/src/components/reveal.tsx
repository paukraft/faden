import type { ComponentProps } from "react"

import { cn } from "@workspace/ui/lib/utils"

/**
 * Something that is only sometimes there, taking only sometimes the room.
 *
 * A control that comes and goes leaves a hole the width of itself if it merely
 * fades, and the hole reads as a broken layout rather than as an absence. So the
 * space goes with it: 0fr → 1fr tweens the height without anyone measuring, and
 * the slide keeps the two ends from looking like a jump cut.
 *
 * `className` lands on the collapsing wrapper — duration and easing are the
 * caller's to set. Margins belong on the child, inside the clip, or they stay
 * behind as the gap this exists to remove.
 */
function Reveal({
  open,
  className,
  children,
  ...props
}: { open: boolean } & ComponentProps<"div">) {
  return (
    <div
      data-slot="reveal"
      aria-hidden={!open}
      className={cn(
        "grid transition-[grid-template-rows,opacity,translate] duration-200 ease-out motion-reduce:transition-none",
        open
          ? "grid-rows-[1fr] opacity-100"
          : "translate-y-1 grid-rows-[0fr] opacity-0",
        className
      )}
      {...props}
    >
      <div className="overflow-hidden">{children}</div>
    </div>
  )
}

export { Reveal }
