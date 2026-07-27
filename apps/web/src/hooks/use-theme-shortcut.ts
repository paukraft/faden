import { useHotkey } from "@tanstack/react-hotkeys"

import { toggleTheme } from "@/lib/theme"

/** Press "d" outside a text field to flip light/dark. */
export function useThemeShortcut() {
  useHotkey("D", toggleTheme)
}
