import { createFileRoute, useParams } from "@tanstack/react-router"

import { TopicView } from "@/components/chat/topic-view"

export const Route = createFileRoute("/t/$threadId")({
  component: Conversation,
})

/** One topic's forever-thread. The thread id is the topic, from here on. */
function Conversation() {
  const { threadId } = useParams({ from: "/t/$threadId" })

  return (
    // Remounts on a topic switch, so no state crosses between two
    // conversations — a half-typed message least of all.
    <TopicView key={threadId} threadId={threadId} />
  )
}
