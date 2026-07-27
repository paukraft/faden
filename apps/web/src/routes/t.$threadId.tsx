import { createFileRoute, useNavigate, useParams } from "@tanstack/react-router"

import { TopicView } from "@/components/chat/topic-view"
import { useTopics } from "@/hooks/use-topics"
import { deleteTopic } from "@/lib/server"
import { ServerDown } from "@/routes/index"

export const Route = createFileRoute("/t/$threadId")({
  component: Conversation,
})

/** One topic's forever-thread. The thread id is the topic, from here on. */
function Conversation() {
  const { threadId } = useParams({ from: "/t/$threadId" })
  const navigate = useNavigate()
  const { topics, error, add, remove } = useTopics()

  if (error) return <ServerDown message={error} />

  return (
    <TopicView
      // Remounts on a topic switch, so no state crosses between two
      // conversations — a half-typed message least of all.
      key={threadId}
      threadId={threadId}
      topics={topics}
      onOpenTopic={(next) =>
        void navigate({ to: "/t/$threadId", params: { threadId: next } })
      }
      onTopicCreated={(topic) => {
        add(topic)
        void navigate({ to: "/t/$threadId", params: { threadId: topic.id } })
      }}
      onDeleteTopic={async (deleted) => {
        await deleteTopic(deleted)
        remove(deleted)
        // Deleting the one you are reading leaves nothing to read. The next in
        // the list is the most recently touched, which is where `/` would land
        // you anyway — and `/` itself when that was the last topic.
        if (deleted !== threadId) return
        const next = topics.find((topic) => topic.id !== deleted)
        void navigate(
          next
            ? {
                to: "/t/$threadId",
                params: { threadId: next.id },
                replace: true,
              }
            : { to: "/", replace: true }
        )
      }}
    />
  )
}
