import { useEffect, useState } from "react"

export type ThemeMode = "light" | "dark"

/**
 * The theme as a value rather than a class, so things outside this document —
 * the artifact iframes — can be told about it.
 */
export function useThemeMode(): ThemeMode {
  const [mode, setMode] = useState<ThemeMode>("light")

  useEffect(() => {
    const read = () =>
      setMode(
        document.documentElement.classList.contains("dark") ? "dark" : "light"
      )

    read()
    const observer = new MutationObserver(read)
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["class"],
    })

    return () => observer.disconnect()
  }, [])

  return mode
}
