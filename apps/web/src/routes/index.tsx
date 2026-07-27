import { createFileRoute, useNavigate } from "@tanstack/react-router"
import { useEffect } from "react"

import { TopicView } from "@/components/chat/topic-view"
import { useTopics } from "@/hooks/use-topics"
import { deleteTopic } from "@/lib/server"

export const Route = createFileRoute("/")({ component: Home })

/**
 * Opens whatever you were last working on.
 *
 * There is no home screen worth showing: a learner has a handful of topics and
 * comes back to continue one of them, so landing on the most recent is what
 * they wanted anyway. The sidebar is right there if it wasn't.
 */
function Home() {
  const navigate = useNavigate()
  const { topics, loaded, error, add, remove } = useTopics()
  const newest = topics[0]

  useEffect(() => {
    if (newest) {
      void navigate({
        to: "/t/$threadId",
        params: { threadId: newest.id },
        replace: true,
      })
    }
  }, [newest, navigate])

  if (error) return <ServerDown message={error} />
  if (!loaded || newest) return null

  return (
    <TopicView
      threadId={null}
      topics={topics}
      onOpenTopic={(threadId) =>
        void navigate({ to: "/t/$threadId", params: { threadId } })
      }
      onTopicCreated={(topic) => {
        add(topic)
        void navigate({ to: "/t/$threadId", params: { threadId: topic.id } })
      }}
      // Only reachable in the moment before the redirect above: a topic to
      // delete is a topic this route has already sent you to.
      onDeleteTopic={async (threadId) => {
        await deleteTopic(threadId)
        remove(threadId)
      }}
    />
  )
}

/**
 * The server runs on your own machine, so "unreachable" almost always means it
 * is not started — worth saying, rather than showing an empty app.
 */
export function ServerDown({ message }: { message: string }) {
  return (
    <main className="mx-auto flex h-svh max-w-md flex-col justify-center gap-2 p-6">
      <h1 className="text-sm font-semibold">
        Can't reach the Hekastos server
      </h1>
      <p className="text-sm text-pretty text-muted-foreground">
        Start it with{" "}
        <code className="rounded bg-muted px-1 py-0.5">bun run dev</code> in{" "}
        <code className="rounded bg-muted px-1 py-0.5">apps/server</code>.
      </p>
      <p className="text-xs text-muted-foreground/70">{message}</p>
    </main>
  )
}
