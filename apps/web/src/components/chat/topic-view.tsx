import { useCallback, useEffect, useMemo, useRef, useState } from "react"

import { useShell } from "@/components/app-shell"
import {
  ArtifactPeek,
  ArtifactSidecar,
  SIDECAR_WIDTH,
} from "@/components/chat/artifact-sidecar"
import { Composer, composerFade } from "@/components/chat/composer"
import { LessonDivider } from "@/components/chat/lesson-divider"
import type { EditControls } from "@/components/chat/message-block"
import {
  MessageBlock,
  PendingTurn,
  StalledTurn,
  TurnError,
} from "@/components/chat/message-block"
import { MessageEditor } from "@/components/chat/message-editor"
import { TopicIntro } from "@/components/chat/topic-intro"
import { useAttachments } from "@/hooks/use-attachments"
import { useDocumentTitle } from "@/hooks/use-document-title"
import { useMediaQuery } from "@/hooks/use-media-query"
import { useTopic } from "@/hooks/use-topic"
import { useTopics } from "@/hooks/use-topics"
import { COMPACT_QUERY, DOCK_QUERY, SHORT_QUERY } from "@/lib/layout"
import type { MessageBlock as Block, StreamPosition } from "@/lib/learning"
import {
  conversationOutline,
  groupIntoBlocks,
  messageAnchorId,
  streamStops,
} from "@/lib/learning"
import type { ModelChoice } from "@/lib/models"
import { initialChoice, useModels } from "@/lib/models"
import {
  scrollToDistantStop,
  scrollToStop,
  useElementHeight,
  useHeadSpace,
  useMessageKeys,
  useOlderMessages,
  useStreamScroll,
  useTailSpace,
} from "@/lib/use-stream-scroll"

/**
 * One topic, live.
 *
 * The whole screen is a readout of two things: where the reader is scrolled to,
 * and what the server says the state is. Nothing about the lesson lives here —
 * the pointer, the queue and the artifact bindings are all the server's, which
 * is what stops the sidebar from ever disagreeing with the tutor.
 */
export function TopicView({ threadId }: { threadId: string }) {
  const {
    topic,
    summary,
    threadModel,
    busy,
    activity,
    stalled,
    error,
    connection,
    send,
    edit,
    advance,
    resume,
    interrupt,
    loadOlder,
    hasOlder,
  } = useTopic(threadId)
  const { catalogue } = useModels()
  const { patch } = useTopics()
  const attachments = useAttachments(threadId)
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

  // The sidebar list is fetched once and added to when a topic is started, so
  // it is holding the sentence the learner opened with and the lesson they were
  // on then. The conversation is where the name arrives and where the lessons
  // are finished; this is that reaching the row.
  useEffect(() => {
    if (summary) patch(summary)
  }, [summary, patch])

  const title = topic?.title

  // And the tab, for the same reason: a course is read across months in a
  // window that has other things open in it.
  useDocumentTitle(title)

  const streamRef = useRef<HTMLDivElement>(null)
  const composerRef = useRef<HTMLDivElement>(null)
  const { activeStopId, atBottom } = useStreamScroll(streamRef, stopIds)
  const composerHeight = useElementHeight(composerRef)
  const headRef = useHeadSpace(streamRef, stopIds.at(0))
  const tailRef = useTailSpace(streamRef, stopIds.at(-1))
  const pullOlder = useOlderMessages(
    streamRef,
    loadOlder,
    topic?.messages[0]?.id
  )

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

  // The legend reaches further back than the stream is loaded, so a jump from
  // it can be a fetch — every other jump in the app is to something already on
  // the page.
  const jump = useCallback(
    (anchorId: string) =>
      void scrollToDistantStop(streamRef.current, anchorId, pullOlder),
    [pullOlder]
  )

  // What the sidebar can say about this page: the course seen from the side, and
  // where in it the reader is. Memoised because the frame is told about it in an
  // effect — a legend rebuilt on every render would be a new thing to say on
  // every render.
  const { covered } = useShell({
    legend: useMemo(
      () => ({
        outline,
        ahead: topic?.ahead ?? [],
        aheadFrom: (topic?.lessons.length ?? 0) + 1,
        activeLessonId: position?.lessonId,
        activeEntryId: position?.entryId,
        onNavigate: jump,
      }),
      [
        outline,
        topic?.ahead,
        topic?.lessons.length,
        position?.lessonId,
        position?.entryId,
        jump,
      ]
    ),
  })

  const canDock = useMediaQuery(DOCK_QUERY)
  const isCompact = useMediaQuery(COMPACT_QUERY)
  const isShort = useMediaQuery(SHORT_QUERY)

  const { fade } = composerFade(isShort)

  // The figure the reader is on, whether or not there is anywhere to put it.
  // Where it can be docked it simply is; where it cannot, the peek bar above
  // the composer says it is there and the panel waits to be asked for. Either
  // way the same scroll position decides which figure this is, which is what
  // keeps a figure belonging to a turn rather than to the thread.
  const artifact = position?.artifact
  const [expanded, setExpanded] = useState(false)
  const isDocked = canDock && !!artifact
  const isOpen = canDock ? isDocked : expanded

  // Reading on past the turn that showed the figure closes the panel, and a
  // closed panel has nothing to be big about. Undocking the window mid-read is
  // the same event from the other side: the panel it was expanded out of is
  // gone, so what it would shrink back into is gone too.
  useEffect(() => {
    if (!artifact) setExpanded(false)
  }, [artifact])
  useEffect(() => {
    setExpanded(false)
  }, [canDock])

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
    // move while it is open — `covered` is the frame's own box, which is the one
    // of the three this page does not put up itself.
    !editingId && !covered && !expanded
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

  // Opening the editor makes that message the thing being read, so it is
  // carried to the turn line like any other jump — the same move the legend and
  // the arrow keys make. The box is taller than the sentence it replaces, and
  // one opened against the bottom edge would put its own controls off the page.
  useEffect(() => {
    if (editingId) scrollToStop(streamRef.current, messageAnchorId(editingId))
  }, [editingId])

  return (
    /*
     * The panel takes its width from the conversation rather than covering it —
     * a docked artifact is meant to be read alongside the message that made it,
     * not on top of it. Tweening the track is what narrows the chat and reveals
     * the panel in one move.
     */
    <div
      className="grid min-h-0 flex-1 grid-rows-[minmax(0,1fr)] transition-[grid-template-columns] duration-[280ms] ease-[cubic-bezier(0.32,0.72,0,1)] motion-reduce:transition-none"
      style={{
        gridTemplateColumns: `minmax(0,1fr) ${isDocked ? SIDECAR_WIDTH : "0rem"}`,
      }}
    >
      {/* min-h-0: a grid item sizes to its content otherwise, and the stream
          below it would grow instead of scrolling */}
      <div className="relative flex min-h-0 min-w-0 flex-col">
        <div
          ref={streamRef}
          className="flex-1 overflow-y-auto overscroll-contain"
          style={{
            paddingBottom: composerHeight,
            // Gone by the time it reaches the composer, so the controls stay
            // legible — and, where the app's own controls are floating over
            // the top of the conversation rather than sitting in a sidebar,
            // the same dissolve there, for the same reason. How much of that
            // there is to clear is the shell's answer, published as a length.
            maskImage: [
              "linear-gradient(to bottom",
              "transparent 0, #000 var(--head-fade)",
              `#000 calc(100% - ${composerHeight}px)`,
              `transparent calc(100% - ${composerHeight - fade}px))`,
            ].join(", "),
          }}
        >
          {/* run-up, so the opening turn can be carried to the turn line */}
          <div ref={headRef} aria-hidden />

          {/* The intro opens the conversation, so it belongs here only once this
              really is the opening. Until then the top of the stream is the
              middle of the course, and says so. */}
          {topic ? (
            hasOlder ? (
              <EarlierInTopic />
            ) : (
              <TopicIntro topic={topic} />
            )
          ) : null}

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
                      isCurrent={block.id === currentTurnId}
                      isDimmed={isDimmed}
                      edit={editControls}
                    />
                  </div>
                )
              })
            : null}

          {busy ? <PendingTurn activity={activity} /> : null}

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

        <Composer
          ref={composerRef}
          isLifted={!atBottom}
          isShort={isShort}
          catalogue={catalogue}
          model={model}
          messages={topic?.messages ?? []}
          attachments={attachments}
          // Where the panel cannot dock, this is what says the turn has a
          // figure at all — so it is handed the same artifact the dock
          // would have shown, and nothing at all when there is a dock.
          peek={
            canDock ? null : (
              <ArtifactPeek
                artifact={artifact}
                isShort={isShort}
                onOpen={() => setExpanded(true)}
              />
            )
          }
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
      </div>

      {/* The second track is the room the panel is given, not where it lives:
          the panel is laid over the window, so expanding it is a move across the
          app rather than an escape from a column it was clipped inside. */}
      <ArtifactSidecar
        artifact={artifact}
        isOpen={isOpen}
        isExpanded={expanded}
        isCompact={isCompact}
        canDock={canDock}
        onExpandedChange={setExpanded}
      />
    </div>
  )
}

const toChoice = (model: ModelChoice | null) =>
  model ? { model: model.modelId, reasoning: model.reasoning } : {}

/**
 * Standing in for the topic's opening while there is still conversation before
 * what is loaded — a course read across months arrives tail first, and the rest
 * of it is already on its way by the time this is on screen.
 */
function EarlierInTopic() {
  return (
    <div className="mx-auto w-full max-w-3xl px-4 pt-12 pb-6 text-sm text-muted-foreground/70 sm:px-6">
      Loading earlier lessons…
    </div>
  )
}
