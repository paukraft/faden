import { useEffect, useState } from "react"

/**
 * Starts `false` and corrects after mount — the server has no viewport, so
 * anything gated on this must be safe to render as "not matching" for one frame.
 */
export function useMediaQuery(query: string) {
  const [matches, setMatches] = useState(false)

  useEffect(() => {
    const list = window.matchMedia(query)
    const sync = () => setMatches(list.matches)

    sync()
    list.addEventListener("change", sync)
    return () => list.removeEventListener("change", sync)
  }, [query])

  return matches
}
