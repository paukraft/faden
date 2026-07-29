import type { TopicSummary } from "@workspace/contracts"
import { useNavigate } from "@tanstack/react-router"
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
} from "react"

import { fetchTopics } from "@/lib/server"

/** Every field of a row is a scalar, so this is the whole comparison. */
const sameRow = (a: TopicSummary, b: TopicSummary) =>
  (Object.keys(b) as Array<keyof TopicSummary>).every(
    (key) => a[key] === b[key]
  )

interface Topics {
  topics: Array<TopicSummary>
  /** Unreachable server, said in the words the server said it in. */
  error: string | null
  /** The first fetch has answered — a page with a list on it waits for this. */
  loaded: boolean
  reload: () => Promise<void>
  add: (topic: TopicSummary) => void
  /**
   * One row, as the server now has it.
   *
   * The conversation is where a topic gets its name and where its lessons are
   * finished, and this list is not refetched while one is open — so without
   * this the row for whatever is on screen keeps the sentence the learner
   * started with and the lesson they were on when the app was opened. Written
   * only when something actually differs, so the sidebar does not re-render
   * behind a streaming answer.
   */
  patch: (summary: TopicSummary) => void
  remove: (threadId: string) => void
}

const TopicsContext = createContext<Topics | null>(null)

/**
 * The topic list, once for the whole app.
 *
 * Above the router rather than inside a page, because the sidebar it fills
 * outlives every page under it: a copy per page is a second fetch, a list that
 * arrives empty on the way between two pages, and a search box that forgets
 * what was typed into it. It changes when a topic is created or last touched,
 * not on every token.
 */
export function TopicsProvider({ children }: { children: React.ReactNode }) {
  const [topics, setTopics] = useState<Array<TopicSummary>>([])
  const [error, setError] = useState<string | null>(null)
  const [loaded, setLoaded] = useState(false)

  const reload = useCallback(async () => {
    try {
      const { topics: next } = await fetchTopics()
      setTopics(next)
      setError(null)
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "Could not reach the Faden server"
      )
    } finally {
      setLoaded(true)
    }
  }, [])

  useEffect(() => {
    void reload()
  }, [reload])

  const add = useCallback((topic: TopicSummary) => {
    setTopics((current) => [topic, ...current])
  }, [])

  const patch = useCallback((summary: TopicSummary) => {
    setTopics((current) =>
      current.map((topic) =>
        topic.id === summary.id && !sameRow(topic, summary) ? summary : topic
      )
    )
  }, [])

  const remove = useCallback((threadId: string) => {
    setTopics((current) => current.filter((topic) => topic.id !== threadId))
  }, [])

  return (
    <TopicsContext.Provider
      value={{ topics, error, loaded, reload, add, patch, remove }}
    >
      {children}
    </TopicsContext.Provider>
  )
}

export function useTopics() {
  const topics = useContext(TopicsContext)
  if (!topics) throw new Error("useTopics needs a TopicsProvider above it")
  return topics
}

/** Where every row that names a topic leads. */
export function useOpenTopic() {
  const navigate = useNavigate()

  return useCallback(
    (threadId: string) =>
      void navigate({ to: "/t/$threadId", params: { threadId } }),
    [navigate]
  )
}

/**
 * A topic that has just been started: it joins the list, and it is opened.
 *
 * Both halves, everywhere — the box on the home page and the one the `+` opens
 * over any other page are the same act, and a topic created but not opened is
 * a conversation nobody is having.
 */
export function useOpenNewTopic() {
  const { add } = useTopics()
  const open = useOpenTopic()

  return useCallback(
    (topic: TopicSummary) => {
      add(topic)
      open(topic.id)
    },
    [add, open]
  )
}
