import type { TopicSummary } from "@workspace/contracts"
import { useCallback, useEffect, useState } from "react"

import { fetchTopics } from "@/lib/server"

/**
 * The topic list for the sidebar.
 *
 * Deliberately separate from the open conversation: it changes when a topic is
 * created or last touched, not on every token, and the sidebar should not
 * re-render behind a streaming answer.
 */
export function useTopics() {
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
          : "Could not reach the Hekastos server"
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

  const remove = useCallback((threadId: string) => {
    setTopics((current) => current.filter((topic) => topic.id !== threadId))
  }, [])

  return { topics, error, loaded, reload, add, remove }
}
