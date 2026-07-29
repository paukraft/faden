import { createFileRoute } from "@tanstack/react-router"

import { Home } from "@/components/home"
import { useOpenNewTopic, useTopics } from "@/hooks/use-topics"
import { useModels } from "@/lib/models"

export const Route = createFileRoute("/")({ component: HomeRoute })

/**
 * Where the app opens, and where the mark in the corner leads back to.
 *
 * Not a redirect to the newest topic, which is what this used to be: a course
 * you meant to carry on is one press from here, and the one thing that page
 * could never be is the place you decide what to learn next.
 */
function HomeRoute() {
  const { topics, loaded } = useTopics()
  const { catalogue } = useModels()
  const openNewTopic = useOpenNewTopic()

  // Nothing rather than a first run that turns out to have three courses in it.
  if (!loaded) return null

  return (
    <Home topics={topics} catalogue={catalogue} onTopicCreated={openNewTopic} />
  )
}
