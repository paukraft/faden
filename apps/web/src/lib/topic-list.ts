import type { TopicSummary } from "@workspace/contracts"

// Relative rather than aliased: this module and its tests are plain functions
// over server data, and `node --test` runs them without Vite to resolve `@/`.
import { isComplete } from "./topic-store.ts"

/**
 * Which topics a list of topics shows, and which it does not.
 *
 * One rule, said once: the sidebar and the home page are what you are working
 * on, and everything else is somewhere you go looking. A course leaves "what
 * you are working on" two ways — you finished it, or you put it away — and
 * neither is a length problem, so neither is solved by showing more rows.
 *
 * Length is its own problem and gets its own answer: the list shows a page of
 * what is on the go and pages further on request. What it never does is hand
 * back a course that left for one of the two reasons above; those are found by
 * name, or in the one place that shows every topic there is.
 */

/** How many topics a list shows at once, and how many more each press adds. */
export const VISIBLE_TOPICS = 8

/**
 * The courses on the go.
 *
 * Finished and put away are both out, with one exception: the topic open on
 * screen stays on the list whatever state it is in. Reading a topic does not
 * touch it — only saying something does — so the course being read can be a
 * finished one, and a panel that leaves out the row for the page you are on is
 * a panel disagreeing with the window around it.
 */
export function onTheGoTopics(
  topics: Array<TopicSummary>,
  activeTopicId?: string | undefined
): Array<TopicSummary> {
  const onTheGo = topics.filter(
    (topic) =>
      topic.id === activeTopicId || (!isComplete(topic) && !topic.archivedAt)
  )

  // Every course finished or filed is still a shelf worth seeing rather than an
  // empty panel: the rule is there to shorten the list, not to deny there is one.
  return onTheGo.length > 0 ? onTheGo : topics
}

/**
 * A page of them, and the one being read wherever it sits.
 *
 * Takes an already-narrowed list rather than narrowing one: the count this
 * pages through is the count the list is honest about, and a caller that
 * cannot see the whole pool cannot tell whether there is another page.
 */
export function recentTopics(
  topics: Array<TopicSummary>,
  {
    activeTopicId,
    limit = VISIBLE_TOPICS,
  }: { activeTopicId?: string | undefined; limit?: number } = {}
): Array<TopicSummary> {
  // Already newest-first: the server sorts them, and that is the order they
  // are picked back up in.
  const visible = topics.slice(0, limit)
  if (visible.some((topic) => topic.id === activeTopicId)) return visible

  const active = topics.find((topic) => topic.id === activeTopicId)
  return active ? [...visible, active] : visible
}

/**
 * Every topic the words fit, whatever state it is in.
 *
 * The point of searching is to reach past what the list is showing — a course
 * finished in spring is exactly the sort of thing someone types a name to find
 * — so nothing is filtered out here but the words themselves.
 *
 * Each word has to land somewhere, but not in the same place: "orbit kepler"
 * finds the course named for one and described by the other. Matches on the
 * name come first, because a name is what was typed.
 */
export function matchTopics(
  topics: Array<TopicSummary>,
  query: string
): Array<TopicSummary> {
  const terms = query.toLowerCase().split(/\s+/).filter(Boolean)
  if (terms.length === 0) return topics
  // What was typed first is what the name is ranked against.
  const [first] = terms

  return (
    topics
      .flatMap((topic) => {
        const title = topic.title.toLowerCase()
        const rest = [topic.description, topic.goal, topic.category]
          .filter(Boolean)
          .join(" ")
          .toLowerCase()

        if (
          !terms.every((term) => title.includes(term) || rest.includes(term))
        ) {
          return []
        }

        const rank = title.startsWith(first) ? 0 : title.includes(first) ? 1 : 2
        return [{ topic, rank }]
      })
      // Stable, so recency still decides between two equally good matches.
      .sort((a, b) => a.rank - b.rank)
      .map((match) => match.topic)
  )
}
