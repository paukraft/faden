import type { TopicSummary } from "@workspace/contracts"
import { useEffect, useMemo, useRef, useState } from "react"

import {
  ArtifactSidecar,
  SIDECAR_DOCK_QUERY,
  SIDECAR_WIDTH,
} from "@/components/chat/artifact-sidecar"
import { COMPOSER_FADE, Composer } from "@/components/chat/composer"
import { LessonDivider } from "@/components/chat/lesson-divider"
import type { EditControls } from "@/components/chat/message-block"
import {
  MessageBlock,
  PendingTurn,
  StalledTurn,
} from "@/components/chat/message-block"
import { MessageEditor } from "@/components/chat/message-editor"
import { NewTopicDialog } from "@/components/chat/new-topic-dialog"
import { TopicIntro } from "@/components/chat/topic-intro"
import { TopicSidebar } from "@/components/chat/topic-sidebar"
import { useAttachments } from "@/hooks/use-attachments"
import { useMediaQuery } from "@/hooks/use-media-query"
import { useTopic } from "@/hooks/use-topic"
import type { MessageBlock as Block, StreamPosition } from "@/lib/learning"
import {
  conversationOutline,
  groupIntoBlocks,
  messageAnchorId,
  pointIntroMessageIds,
  streamStops,
} from "@/lib/learning"
import type { ModelChoice } from "@/lib/models"
import { initialChoice, useModels } from "@/lib/models"
import {
  scrollToStop,
  useElementHeight,
  useHeadSpace,
  useMessageKeys,
  useStreamScroll,
  useTailSpace,
} from "@/lib/use-stream-scroll"
import {
  SidebarInset,
  SidebarProvider,
  SidebarTrigger,
} from "@workspace/ui/components/sidebar"
import { cn } from "@workspace/ui/lib/utils"

/**
 * One topic, live.
 *
 * The whole screen is a readout of two things: where the reader is scrolled to,
 * and what the server says the state is. Nothing about the lesson lives here —
 * the pointer, the queue and the artifact bindings are all the server's, which
 * is what stops the sidebar from ever disagreeing with the tutor.
 */
export function TopicView({
  threadId,
  topics,
  onOpenTopic,
  onTopicCreated,
  onDeleteTopic,
}: {
  threadId: string | null
  topics: Array<TopicSummary>
  onOpenTopic: (threadId: string) => void
  onTopicCreated: (topic: TopicSummary) => void
  onDeleteTopic: (threadId: string) => Promise<void>
}) {
  const {
    topic,
    threadModel,
    busy,
    stalled,
    error,
    connection,
    send,
    edit,
    advance,
    resume,
    interrupt,
  } = useTopic(threadId)
  const { catalogue } = useModels()
  const attachments = useAttachments(threadId)
  const [creating, setCreating] = useState(false)
  const [model, setModel] = useState<ModelChoice | null>(null)
  const [editingId, setEditingId] = useState<string | null>(null)

  // The catalogue and the thread's remembered choice both arrive
  // asynchronously; the picker cannot be filled in until they have. Reset per
  // thread, because a choice made in one topic is not a choice made in another.
  useEffect(() => {
    if (!catalogue || !threadModel) return
    setModel(initialChoice(catalogue, threadModel))
  }, [catalogue, threadModel])

  const blocks = useMemo(
    () => (topic ? groupIntoBlocks(topic.messages) : []),
    [topic]
  )
  const outline = useMemo(
    () => (topic ? conversationOutline(topic) : []),
    [topic]
  )
  const stops = useMemo(() => streamStops(blocks, outline), [blocks, outline])
  const stopIds = useMemo(() => stops.map((stop) => stop.id), [stops])
  const pointIntros = useMemo(
    () => pointIntroMessageIds(topic?.messages ?? []),
    [topic]
  )

  // The editor is built here rather than down in the stream: it is the
  // composer, so whoever owns the model picker and the file tray has to wire
  // it. What the rewind costs is counted here too — the stream is the only
  // thing that knows what comes after what.
  const editControls: EditControls = useMemo(
    () => ({
      editingId,
      enabled: !busy && connection === "live",
      onStart: setEditingId,
      renderEditor: (message) => {
        const messages = topic?.messages ?? []
        const index = messages.findIndex((one) => one.id === message.id)

        return (
          <MessageEditor
            message={message}
            threadId={threadId}
            catalogue={catalogue}
            model={model}
            onModelChange={setModel}
            busy={busy}
            removes={index === -1 ? 1 : messages.length - index}
            onCancel={() => setEditingId(null)}
            onSubmit={(text, attachmentIds) => {
              setEditingId(null)
              edit(message.id, text, toChoice(model), attachmentIds)
            }}
          />
        )
      },
    }),
    [editingId, busy, connection, topic, edit, model, catalogue, threadId]
  )

  // An edit is answered by the turn it starts, and both the message being
  // rewritten and the composer's draft belong to the topic they were in.
  useEffect(() => {
    setEditingId(null)
  }, [threadId])

  const streamRef = useRef<HTMLDivElement>(null)
  const composerRef = useRef<HTMLDivElement>(null)
  const { activeStopId, atBottom } = useStreamScroll(streamRef, stopIds)
  const composerHeight = useElementHeight(composerRef)
  const headRef = useHeadSpace(streamRef, stopIds.at(0))
  const tailRef = useTailSpace(streamRef, stopIds.at(-1))

  // One reading position, three readouts: the legend row, the highlighted turn
  // in the stream, and the artifact that turn shows.
  //
  // A stop can vanish under the spy — an empty tool round is dropped the moment
  // it stops streaming — and the spy is a render behind. Holding the last
  // position resolved is what stops the legend and the panel snapping back to
  // the top of the conversation for that frame.
  const lastPosition = useRef<StreamPosition | undefined>(undefined)
  const position =
    stops.find((stop) => stop.id === activeStopId)?.position ??
    lastPosition.current ??
    stops.at(0)?.position
  lastPosition.current = position

  const canDock = useMediaQuery(SIDECAR_DOCK_QUERY)
  const artifact = canDock ? position?.artifact : undefined
  const isOpen = !!artifact
  const [expanded, setExpanded] = useState(false)

  // Reading on past the turn that showed the figure closes the panel, and a
  // closed panel has nothing to be big about.
  useEffect(() => {
    if (!isOpen) setExpanded(false)
  }, [isOpen])

  /** The turn being read — everything else in the stream steps back. */
  const currentTurnId = position?.blockId

  // Arrow keys walk what the tutor said, message by message — the same places
  // the legend jumps to, so a press moves the highlight, the legend and the
  // panel together. Only the tutor's: a reply is read with the answer it
  // belongs to rather than stopped at on the way past.
  const messageAnchors = useMemo(
    () =>
      blocks
        .filter((block) => block.role === "assistant")
        .flatMap((block) =>
          block.messages.map((message) => messageAnchorId(message.id))
        ),
    [blocks]
  )
  useMessageKeys(
    streamRef,
    messageAnchors,
    // Rewriting a message, naming a new topic or reading an artifact full size
    // is its own thing on top of the stream; the stream underneath does not
    // move while it is open.
    !editingId && !creating && !expanded
  )

  // A new block parks its own opening and stops there, so the reader reads down
  // through the answer instead of being dragged along by every token it adds.
  // Only while they are still on the newest turn: someone reading back through
  // lesson one is not asking to be moved.
  const parked = useRef<Block | undefined>(undefined)

  // A different topic is a different reading position, not a scroll away from
  // this one. Before the parking below, so a switch never animates through the
  // topic it is leaving.
  useEffect(() => {
    parked.current = undefined
  }, [threadId])

  useEffect(() => {
    const container = streamRef.current
    const block = blocks.at(-1)
    if (!container || !block || block.id === parked.current?.id) return

    // Whether they are still following, taken off the page rather than off the
    // spy: the turn just parked is somewhere in view, or below it if they have
    // scrolled back up. Its own stop can be gone by now — an empty tool round is
    // dropped the moment it stops streaming — and a missing one means the turn
    // it belonged to is the one arriving.
    const previous = parked.current
      ? document.getElementById(messageAnchorId(parked.current.messages[0].id))
      : null
    const following =
      !previous ||
      previous.getBoundingClientRect().top <=
        container.getBoundingClientRect().bottom
    // Nothing to animate away from on the first block of a topic — the reader
    // never saw the top of it.
    const instant = !parked.current
    parked.current = block

    if (following)
      scrollToStop(container, messageAnchorId(block.messages[0].id), instant)
  }, [blocks])

  return (
    <SidebarProvider
      className="h-svh min-h-0"
      style={{ "--sidebar-width": "17.5rem" } as React.CSSProperties}
    >
      <TopicSidebar
        topics={topics}
        activeTopicId={threadId ?? undefined}
        outline={outline}
        ahead={topic?.ahead ?? []}
        aheadFrom={(topic?.lessons.length ?? 0) + 1}
        activeLessonId={position?.lessonId}
        activeEntryId={position?.entryId}
        onNavigate={(anchorId) => scrollToStop(streamRef.current, anchorId)}
        onOpenTopic={onOpenTopic}
        onNewTopic={() => setCreating(true)}
        onDeleteTopic={onDeleteTopic}
      />

      {/*
       * Sibling of the sidebar so it can read the sidebar's state — and so it
       * can be uncovered by it rather than replace it. It arrives on the same
       * curve the sidebar leaves on, a beat behind so the edge has cleared
       * before anything appears there, and goes back fast when the sidebar
       * returns to take the corner: the same in-slow, out-quick the artifact
       * panel opens and closes with.
       */}
      <SidebarTrigger
        className={cn(
          "fixed top-2.5 left-2.5 z-20 transition-[opacity,translate,filter] delay-100 duration-[280ms] ease-[cubic-bezier(0.32,0.72,0,1)] motion-reduce:transition-none",
          "md:peer-data-[state=expanded]:pointer-events-none md:peer-data-[state=expanded]:-translate-x-1 md:peer-data-[state=expanded]:opacity-0 md:peer-data-[state=expanded]:blur-[3px] md:peer-data-[state=expanded]:delay-0 md:peer-data-[state=expanded]:duration-150"
        )}
      />

      <SidebarInset className="min-w-0 overflow-hidden">
        {/*
         * The panel takes its width from the conversation rather than covering
         * it — a docked artifact is meant to be read alongside the message that
         * made it, not on top of it. Tweening the track is what narrows the
         * chat and reveals the panel in one move.
         */}
        <div
          className="grid min-h-0 flex-1 grid-rows-[minmax(0,1fr)] transition-[grid-template-columns] duration-[280ms] ease-[cubic-bezier(0.32,0.72,0,1)] motion-reduce:transition-none"
          style={{
            gridTemplateColumns: `minmax(0,1fr) ${isOpen ? SIDECAR_WIDTH : "0rem"}`,
          }}
        >
          {/* min-h-0: a grid item sizes to its content otherwise, and the
              stream below it would grow instead of scrolling */}
          <div className="relative flex min-h-0 min-w-0 flex-col">
            <div
              ref={streamRef}
              className="flex-1 overflow-y-auto"
              style={{
                paddingBottom: composerHeight,
                // gone by the time it reaches the composer, so the controls stay legible
                maskImage: `linear-gradient(to bottom, #000 calc(100% - ${composerHeight}px), transparent calc(100% - ${composerHeight - COMPOSER_FADE}px))`,
              }}
            >
              {/* run-up, so the opening turn can be carried to the turn line */}
              <div ref={headRef} aria-hidden />

              {topic ? (
                <TopicIntro topic={topic} isDimmed={!!currentTurnId} />
              ) : (
                <EmptyState hasTopics={topics.length > 0} />
              )}

              {topic
                ? blocks.map((block, index) => {
                    const lessonIndex = topic.lessons.findIndex(
                      (lesson) => lesson.id === block.lessonId
                    )
                    const lesson = topic.lessons[lessonIndex]
                    // A lesson opens a divider; the planning and intake turns
                    // between lessons carry none and run on under the last one.
                    const startsLesson =
                      !!lesson && blocks[index - 1]?.lessonId !== block.lessonId
                    // the question that prompted the turn and the reply to it are
                    // part of reading it, so both stay lit alongside the answer
                    const isDimmed =
                      !!currentTurnId &&
                      block.turnId !== currentTurnId &&
                      block.nextTurnId !== currentTurnId

                    return (
                      <div key={block.id}>
                        {startsLesson ? (
                          <LessonDivider
                            lesson={lesson}
                            index={lessonIndex}
                            isDimmed={isDimmed}
                          />
                        ) : null}
                        <MessageBlock
                          block={block}
                          lesson={lesson}
                          pointIntros={pointIntros}
                          isCurrent={block.id === currentTurnId}
                          isDimmed={isDimmed}
                          edit={editControls}
                        />
                      </div>
                    )
                  })
                : null}

              {busy ? <PendingTurn /> : null}

              {stalled ? (
                <StalledTurn
                  message={error}
                  onRetry={() => resume(toChoice(model))}
                />
              ) : error ? (
                <TurnError message={error} />
              ) : null}

              {/* room to carry the last turn up to the turn line */}
              <div ref={tailRef} aria-hidden />
            </div>

            {threadId ? (
              <Composer
                ref={composerRef}
                isLifted={!atBottom}
                catalogue={catalogue}
                model={model}
                attachments={attachments}
                onModelChange={setModel}
                busy={busy || connection !== "live"}
                onSend={(text) => {
                  send(text, toChoice(model), attachments.ids)
                  // Every send funnels through here, quick replies included, so
                  // a picked file cannot be left behind by answering "ok" with
                  // it in the tray. The transcript renders them from the
                  // server's copy from now on.
                  attachments.clear()
                }}
                onAdvance={(label) => advance(label, toChoice(model))}
                onInterrupt={interrupt}
              />
            ) : null}
          </div>

          {/* The second track is the room the panel is given, not where it
              lives: the panel is laid over the window, so expanding it is a
              move across the app rather than an escape from a column it was
              clipped inside. */}
          <ArtifactSidecar
            artifact={artifact}
            isOpen={isOpen}
            isExpanded={expanded}
            onExpandedChange={setExpanded}
          />
        </div>
      </SidebarInset>

      <NewTopicDialog
        open={creating}
        onClose={() => setCreating(false)}
        onCreated={(created) => {
          setCreating(false)
          onTopicCreated(created)
        }}
      />
    </SidebarProvider>
  )
}

const toChoice = (model: ModelChoice | null) =>
  model ? { model: model.modelId, reasoning: model.reasoning } : {}

function EmptyState({ hasTopics }: { hasTopics: boolean }) {
  return (
    <div className="mx-auto w-full max-w-3xl px-6 pt-24">
      <h1 className="text-lg font-semibold tracking-tight">
        {hasTopics ? "Pick a topic" : "Nothing on the go"}
      </h1>
      <p className="mt-1 text-sm text-muted-foreground">
        {hasTopics
          ? "Choose one from the sidebar to carry on where you left off."
          : "Start a topic and the tutor will ask what you're after before it teaches anything."}
      </p>
    </div>
  )
}

/**
 * A failed turn, shown where it happened.
 *
 * Errors here are usually provider errors — a model that refuses the request,
 * a subscription that will not serve a third-party app — and the message is the
 * only thing that says which. A failure that left nothing behind is offered as
 * a retry instead; this is the one that ruined an answer already on screen.
 */
function TurnError({ message }: { message: string }) {
  return (
    <div className="mx-auto w-full max-w-3xl px-6 pb-6">
      <p className="rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-pretty text-destructive">
        {message}
      </p>
    </div>
  )
}
