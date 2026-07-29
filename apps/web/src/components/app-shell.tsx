import { PlusIcon } from "@phosphor-icons/react"
import { useParams } from "@tanstack/react-router"
import { createContext, useContext, useEffect, useMemo, useState } from "react"

import type { Legend } from "@/components/chat/topic-sidebar"
import { NewTopicDialog } from "@/components/chat/new-topic-dialog"
import { TopicSidebar } from "@/components/chat/topic-sidebar"
import { ServerDown } from "@/components/server-down"
import { useMediaQuery } from "@/hooks/use-media-query"
import { useOpenNewTopic, useOpenTopic, useTopics } from "@/hooks/use-topics"
import { SHORT_QUERY, hitArea } from "@/lib/layout"
import { setTopicArchived } from "@/lib/server"
import { Button } from "@workspace/ui/components/button"
import {
  SidebarInset,
  SidebarProvider,
  SidebarTrigger,
} from "@workspace/ui/components/sidebar"
import { cn } from "@workspace/ui/lib/utils"

/** What the page inside the frame has to say about itself. */
interface ShellPage {
  /** Where the reader is in the open topic — the sidebar's lower half. */
  legend?: Legend
  /**
   * Instead of opening the new-topic box over this page. A page that is already
   * a box for starting a topic has no business opening a second one over
   * itself.
   */
  onNewTopic?: () => void
}

interface Shell {
  /** The frame has something open over the page: nothing under it moves. */
  covered: boolean
  publish: (page: ShellPage) => void
}

const ShellContext = createContext<Shell>({ covered: false, publish: () => {} })

/**
 * The frame, from the page inside it.
 *
 * One channel in both directions: the page says what the sidebar can show for
 * it and what the `+` should do, and hears back whether the frame has put
 * something over it. Everything passed in has to be stable across renders —
 * memoise the legend, and the callback with it.
 */
export function useShell(page: ShellPage = {}) {
  const { covered, publish } = useContext(ShellContext)
  const { legend, onNewTopic } = page

  useEffect(() => {
    publish({ legend, onNewTopic })
    // The page is leaving, so what it had to say about itself leaves with it —
    // before the next page's, which is published in the same commit.
    return () => publish({})
  }, [publish, legend, onNewTopic])

  return { covered }
}

/**
 * The app around whatever page is open.
 *
 * Mounted once, above the router: the sidebar is not the conversation's — it is
 * the way between everything there is — so it stays put while the pages come
 * and go under it. Anything else and every navigation is the list being
 * unmounted, refetched and animated back in, which reads as the app blinking.
 *
 * It owns what it is made of, too: the topic list, where a row leads, putting
 * one away, and the box that starts one. A page adds only what the frame cannot
 * know — where its reader is, and whether it is already a box.
 */
export function AppShell({ children }: { children: React.ReactNode }) {
  const { topics, error, patch } = useTopics()
  const openTopic = useOpenTopic()
  const openNewTopic = useOpenNewTopic()
  // The one route with a topic in it, read off the URL rather than handed down:
  // which topic is open is the router's answer, not a page's.
  const { threadId } = useParams({ strict: false })
  const [page, setPage] = useState<ShellPage>({})
  const [creating, setCreating] = useState(false)
  const isShort = useMediaQuery(SHORT_QUERY)

  // Load-bearing rather than tidy: what a page publishes here is a reading
  // position, which changes with every token the tutor writes. Held steady, the
  // page it came from is not re-rendered by having sent it — the sidebar reads
  // the new legend and the conversation under it is left alone.
  const shell = useMemo(
    () => ({ covered: creating, publish: setPage }),
    [creating]
  )

  // A phone on its side is wide enough for the sidebar to pin itself open and
  // has nothing like the height to justify it: the list would be a third of the
  // window standing next to four lines of lesson. So a window that short gives
  // the room back and keeps the trigger, which is the whole of what was lost.
  // Only on the way in — reopening it there is a decision, and one this is not
  // entitled to overrule on the next render.
  const [navOpen, setNavOpen] = useState(true)
  useEffect(() => {
    if (isShort) setNavOpen(false)
  }, [isShort])

  if (error) return <ServerDown message={error} />

  const onNewTopic = page.onNewTopic ?? (() => setCreating(true))

  return (
    <ShellContext.Provider value={shell}>
      <SidebarProvider
        open={navOpen}
        onOpenChange={setNavOpen}
        className="h-svh min-h-0"
        style={{ "--sidebar-width": "17.5rem" } as React.CSSProperties}
      >
        <TopicSidebar
          topics={topics}
          activeTopicId={threadId}
          {...(page.legend ? { legend: page.legend } : {})}
          onOpenTopic={openTopic}
          onNewTopic={onNewTopic}
          // Out of the way, not gone: the row comes back as the server now has
          // it, and the lists read the date on it rather than being refetched.
          onArchiveTopic={async (topicId) => {
            patch(await setTopicArchived(topicId, true))
          }}
        />

        {/*
         * Sibling of the sidebar so it can read the sidebar's state — and so it
         * can be uncovered by it rather than replace it. It arrives on the same
         * curve the sidebar leaves on, a beat behind so the edge has cleared
         * before anything appears there, and goes back fast when the sidebar
         * returns to take the corner: the same in-slow, out-quick the artifact
         * panel opens and closes with.
         *
         * On a phone there is no edge for it to be tucked into and no sidebar to
         * uncover it, so it stops being a mark in the corner and becomes a
         * control: raised off the page running under it, and big enough to hit.
         * Starting a topic joins it there for the same reason — the one other way
         * in lives inside the sheet this opens.
         */}
        <div
          className="fixed z-20 flex items-center gap-1.5 transition-[opacity,translate,filter] delay-100 duration-[280ms] ease-[cubic-bezier(0.32,0.72,0,1)] motion-reduce:transition-none md:peer-data-[state=expanded]:pointer-events-none md:peer-data-[state=expanded]:-translate-x-1 md:peer-data-[state=expanded]:opacity-0 md:peer-data-[state=expanded]:blur-[3px] md:peer-data-[state=expanded]:delay-0 md:peer-data-[state=expanded]:duration-150"
          style={{
            top: "calc(env(safe-area-inset-top) + 0.625rem)",
            left: "calc(env(safe-area-inset-left) + 0.625rem)",
          }}
        >
          <SidebarTrigger
            className={cn(
              hitArea,
              "md:size-6 md:rounded-md md:bg-transparent md:shadow-none md:ring-0 md:backdrop-blur-none",
              "size-9 rounded-xl bg-card/80 shadow-xs ring-1 ring-border supports-backdrop-filter:backdrop-blur-sm [&_svg]:size-4 md:[&_svg]:size-3"
            )}
          />
          <Button
            variant="ghost"
            aria-label="New topic"
            onClick={onNewTopic}
            className={cn(
              hitArea,
              "size-9 rounded-xl bg-card/80 shadow-xs ring-1 ring-border supports-backdrop-filter:backdrop-blur-sm md:hidden [&_svg]:size-4"
            )}
          >
            <PlusIcon weight="bold" />
          </Button>
        </div>

        {/*
         * How far down the page has to keep clear of its own top edge, published
         * as a length rather than measured in JS: the answer is entirely a
         * question of whether those floating controls are over the page or tucked
         * back behind an open sidebar, and that is something CSS can see for
         * itself. The stream dissolves itself over this much; a page with nothing
         * running under the corner is free to ignore it.
         */}
        <SidebarInset className="min-w-0 overflow-hidden [--head-fade:56px] md:peer-data-[state=expanded]:[--head-fade:0px]">
          {children}
        </SidebarInset>

        {/* Every page can start a topic, so the box that starts one lives with
            the `+` that opens it rather than with any one page. */}
        {creating ? (
          <NewTopicDialog
            onClose={() => setCreating(false)}
            onCreated={(topic) => {
              setCreating(false)
              openNewTopic(topic)
            }}
          />
        ) : null}
      </SidebarProvider>
    </ShellContext.Provider>
  )
}
