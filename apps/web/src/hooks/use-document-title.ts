import { useEffect } from "react"

/** Last in every title, so a Faden tab is findable in a row of thirty. */
const APP = "Faden"

/**
 * The browser tab, named after what is on screen.
 *
 * Imperative rather than a route `head`, because the name of a topic is the
 * tutor's to write and arrives over the socket: `name_topic` lands in the
 * opening turn, replacing the sentence the learner started with, and a head
 * built when the route matched would still be showing that sentence. Routes
 * that know their own name — settings — declare it statically instead, and the
 * deepest match wins, so the two never fight over the same tab.
 *
 * The topic leads and the app follows it. A tab is read left-to-right and
 * truncated from the right, so the two or three words that say which course
 * this is have to come first.
 */
export function useDocumentTitle(title: string | null | undefined): void {
  useEffect(() => {
    document.title = title ? `${title} · ${APP}` : APP
  }, [title])
}
