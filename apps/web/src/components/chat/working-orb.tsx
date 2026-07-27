import { ThinkingOrb } from "thinking-orbs"

import { useThemeMode } from "@/hooks/use-theme-mode"

/**
 * What the tutor is doing while it isn't talking.
 *
 * Most tool calls are bookkeeping and their effects speak for themselves — the
 * pointer moves, the panel opens. Writing an artifact does not: it is a minute
 * of real work with nothing on screen, and silence reads as a hung app. So the
 * reply box opens with this turning in it, and keeps it under the prose until
 * the turn ends.
 *
 * The mode is handed over rather than left to the orb's own detection: nothing
 * on this page's root says "light", so its fallback is the OS preference, which
 * paints pale dots onto a pale page whenever the two disagree.
 */
export function WorkingOrb() {
  const mode = useThemeMode()

  return <ThinkingOrb state="working" size={64} theme={mode} />
}
