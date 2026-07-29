import { createFileRoute } from "@tanstack/react-router"

import { TopicsLibrary } from "@/components/topics-library"
import { useTopics } from "@/hooks/use-topics"
import { deleteTopic, setTopicArchived } from "@/lib/server"

export const Route = createFileRoute("/topics")({ component: TopicsRoute })

/**
 * The page every other list points at when it leaves something out.
 *
 * Its own route rather than a mode of the home page: what you came here to do —
 * find the course you finished in spring, take one back out of the archive — is
 * not what you go home to do, and a page that is both is a page that is neither.
 */
function TopicsRoute() {
  const { topics, loaded, patch, remove } = useTopics()

  // Nothing rather than three empty shelves that turn out to have twelve
  // courses on them.
  if (!loaded) return null

  return (
    <TopicsLibrary
      topics={topics}
      // The row the server hands back is the row that was just filed, so the
      // group it belongs to changes under the same key rather than the list
      // being refetched to find out.
      onArchive={async (threadId, archived) => {
        patch(await setTopicArchived(threadId, archived))
      }}
      onDelete={async (threadId) => {
        await deleteTopic(threadId)
        remove(threadId)
      }}
    />
  )
}
