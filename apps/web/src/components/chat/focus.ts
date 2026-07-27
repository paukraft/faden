import { cn } from "@workspace/ui/lib/utils"

/**
 * Everything outside the turn being read steps back — faded and softened just
 * enough to stop competing. The turn itself is left untouched, so the eye lands
 * on it without anything being drawn around it.
 */
export function steppedBack(isDimmed: boolean) {
  return cn(
    "transition-[opacity,filter] duration-300 ease-out motion-reduce:transition-none",
    isDimmed && "opacity-45 blur-[1.5px]"
  )
}
