import { Type, type Static, type TProperties } from "typebox"
import {
  Attachment,
  CheckVerdict,
  MessageKind,
  MessageRole,
  MessageStatus,
  RoadmapEntry,
  TopicCategory,
} from "./entities.ts"

/**
 * Thread events are the durable, append-only record of everything that happened
 * in a thread, and simultaneously the wire format the UI consumes.
 *
 * Every event is persisted with a monotonic `seq` before broadcast, so a client
 * that reconnects with `afterSeq` replays exactly what it missed. A browser
 * refresh mid-turn is the common case and must work.
 *
 * Events carry no `seq` themselves — the envelope adds it (see protocol.ts).
 */

const ev = <T extends string, P extends TProperties>(type: T, payload: P) =>
  Type.Object({ type: Type.Literal(type), ...payload })

export const MessageStartEvent = ev("message.start", {
  messageId: Type.String(),
  turnId: Type.Union([Type.String(), Type.Null()]),
  ordinal: Type.Integer(),
  role: MessageRole,
  kind: Type.Union([MessageKind, Type.Null()]),
  lessonId: Type.Union([Type.String(), Type.Null()]),
  pointId: Type.Union([Type.String(), Type.Null()]),
  /** Present immediately for user turns; assistant turns stream instead. */
  content: Type.Optional(Type.String()),
  /** Files sent with it. Only ever a learner's message, so usually absent. */
  attachments: Type.Optional(Type.Array(Attachment)),
  createdAt: Type.String(),
})

/** Coalesced token batch. Deltas are flushed ~50ms so a crash loses little. */
export const MessageDeltaEvent = ev("message.delta", {
  messageId: Type.String(),
  channel: Type.Union([Type.Literal("text"), Type.Literal("thinking")]),
  text: Type.String(),
})

export const MessageEndEvent = ev("message.end", {
  messageId: Type.String(),
  status: MessageStatus,
  kind: Type.Union([MessageKind, Type.Null()]),
  label: Type.Union([Type.String(), Type.Null()]),
  /** Authoritative final content; clients should replace accumulated deltas. */
  content: Type.String(),
  thinking: Type.Union([Type.String(), Type.Null()]),
})

/** Emitted when `advance` tags a turn whose kind was not known at start. */
export const MessageKindEvent = ev("message.kind", {
  messageId: Type.String(),
  kind: MessageKind,
  pointId: Type.Union([Type.String(), Type.Null()]),
  label: Type.Union([Type.String(), Type.Null()]),
})

export const ToolStartEvent = ev("tool.start", {
  callId: Type.String(),
  messageId: Type.Union([Type.String(), Type.Null()]),
  name: Type.String(),
  /** JSON-encoded arguments. Kept opaque so tool schemas can evolve freely. */
  argsJson: Type.String(),
})

export const ToolUpdateEvent = ev("tool.update", {
  callId: Type.String(),
  patchJson: Type.String(),
})

export const ToolEndEvent = ev("tool.end", {
  callId: Type.String(),
  ok: Type.Boolean(),
  resultJson: Type.Union([Type.String(), Type.Null()]),
  error: Type.Union([Type.String(), Type.Null()]),
})

/**
 * The pacing fix. The pointer is server-authoritative, so a tangent cannot
 * silently lose the learner's place in the queue and the UI can render
 * Next / I-have-a-question from state rather than from the model remembering
 * to ask "Question or next?".
 */
export const PointerMovedEvent = ev("pointer.moved", {
  lessonId: Type.Union([Type.String(), Type.Null()]),
  pointerIndex: Type.Integer(),
  pointId: Type.Union([Type.String(), Type.Null()]),
  kind: MessageKind,
})

export const LessonStartedEvent = ev("lesson.started", {
  lessonId: Type.String(),
  slug: Type.String(),
  title: Type.String(),
  pointCount: Type.Integer(),
})

/**
 * The tutor named the topic.
 *
 * A topic starts under whatever sentence the learner typed to begin it, which
 * is a description rather than a name. This is the name replacing it, live —
 * the sidebar row and the conversation's own heading are both showing the
 * placeholder when it arrives.
 */
export const TopicNamedEvent = ev("topic.named", {
  title: Type.String(),
  /** The line under it, which arrives in the same breath. */
  description: Type.String(),
  /** And the shelf, which is the mark that appears beside the new name. */
  category: TopicCategory,
})

/** The course's visible horizon changed — titles only, no points. */
export const RoadmapSetEvent = ev("roadmap.set", {
  entries: Type.Array(RoadmapEntry),
})

export const LessonFinishedEvent = ev("lesson.finished", {
  lessonId: Type.String(),
  /** Sum of check scores over count, 0..1. */
  score: Type.Union([Type.Number(), Type.Null()]),
  recordPath: Type.Union([Type.String(), Type.Null()]),
})

export const ArtifactCreatedEvent = ev("artifact.created", {
  artifactId: Type.String(),
  slug: Type.String(),
  title: Type.String(),
  hint: Type.Union([Type.String(), Type.Null()]),
  version: Type.Integer(),
  /** `<topic>/<slug>/v<n>`, the route in the artifacts app. */
  path: Type.String(),
  messageId: Type.Union([Type.String(), Type.Null()]),
  turnId: Type.Union([Type.String(), Type.Null()]),
  url: Type.String(),
})

export const ArtifactVersionEvent = ev("artifact.version", {
  artifactId: Type.String(),
  slug: Type.String(),
  title: Type.String(),
  hint: Type.Union([Type.String(), Type.Null()]),
  version: Type.Integer(),
  path: Type.String(),
  messageId: Type.Union([Type.String(), Type.Null()]),
  turnId: Type.Union([Type.String(), Type.Null()]),
  changeNote: Type.Union([Type.String(), Type.Null()]),
  url: Type.String(),
})

/** A turn brought an already-published artifact back into the panel. */
export const ArtifactShownEvent = ev("artifact.shown", {
  artifactId: Type.String(),
  slug: Type.String(),
  title: Type.String(),
  hint: Type.Union([Type.String(), Type.Null()]),
  version: Type.Integer(),
  path: Type.String(),
  turnId: Type.Union([Type.String(), Type.Null()]),
  url: Type.String(),
})

/** A turn named the pages it taught from. */
export const SourceCitedEvent = ev("source.cited", {
  turnId: Type.String(),
  sources: Type.Array(
    Type.Object({
      url: Type.String(),
      title: Type.String(),
      host: Type.String(),
    })
  ),
})

export const CheckRecordedEvent = ev("check.recorded", {
  checkResultId: Type.String(),
  checkRef: Type.String(),
  verdict: CheckVerdict,
  score: Type.Number(),
})

export const WatchFlaggedEvent = ev("watch.flagged", {
  watchItemId: Type.String(),
  skill: Type.String(),
  note: Type.String(),
  hits: Type.Integer(),
})

export const TurnStartEvent = ev("turn.start", {
  turnId: Type.String(),
  /**
   * Verbatim instruction the tutor was given. Not for display.
   *
   * Recorded so a turn that never produced a reply — the process was killed, the
   * provider refused — can be re-run exactly as it was first asked. The learner's
   * own message is not enough on its own: `advance` records the button they
   * pressed while telling the tutor something rather longer, and the opening turn
   * of a topic records nothing at all.
   *
   * Optional because turns from before this was recorded carry none.
   */
  prompt: Type.Optional(Type.String()),
})

export const TurnEndEvent = ev("turn.end", {
  turnId: Type.String(),
  reason: Type.Union([
    Type.Literal("complete"),
    Type.Literal("aborted"),
    Type.Literal("error"),
  ]),
})

/**
 * A Pi session was replaced underneath this thread. The user sees no seam —
 * the thread transcript is continuous — but the UI may want to mark it.
 */
export const SessionRolledEvent = ev("session.rolled", {
  fromPath: Type.Union([Type.String(), Type.Null()]),
  toPath: Type.String(),
  reason: Type.Union([
    Type.Literal("lesson-boundary"),
    Type.Literal("budget"),
    Type.Literal("compaction-signal"),
    Type.Literal("rewind"),
    // Something the whole install reads changed — a name, the tutor's voice.
    // The prompt is only built at session start, so a course already running
    // would otherwise keep the old one for another forty turns.
    Type.Literal("settings"),
    Type.Literal("manual"),
  ]),
})

/**
 * The learner edited one of their own messages, so the thread was cut back to
 * it: that message and everything after it is gone, and the edit is re-sent as
 * a new turn.
 *
 * The log itself stays append-only — this is the entry that says the rows are
 * no longer there, so a client replaying from zero folds the removal exactly
 * where a live client saw it. Everything the removed turns produced goes with
 * them: their artifact versions, their scores, the queue position they moved.
 */
export const ThreadRewoundEvent = ev("thread.rewound", {
  /** The edited message. Already deleted by the time this is emitted. */
  messageId: Type.String(),
  /** First ordinal removed — everything from here on is gone. */
  fromOrdinal: Type.Integer(),
})

export const ErrorEvent = ev("error", {
  message: Type.String(),
  code: Type.Union([Type.String(), Type.Null()]),
})

export const ThreadEvent = Type.Union([
  MessageStartEvent,
  MessageDeltaEvent,
  MessageEndEvent,
  MessageKindEvent,
  ToolStartEvent,
  ToolUpdateEvent,
  ToolEndEvent,
  PointerMovedEvent,
  TopicNamedEvent,
  RoadmapSetEvent,
  LessonStartedEvent,
  LessonFinishedEvent,
  ArtifactCreatedEvent,
  ArtifactVersionEvent,
  ArtifactShownEvent,
  SourceCitedEvent,
  CheckRecordedEvent,
  WatchFlaggedEvent,
  TurnStartEvent,
  TurnEndEvent,
  SessionRolledEvent,
  ThreadRewoundEvent,
  ErrorEvent,
])
export type ThreadEvent = Static<typeof ThreadEvent>

export type ThreadEventType = ThreadEvent["type"]

/** Narrow a ThreadEvent by its `type` tag. */
export type ThreadEventOf<T extends ThreadEventType> = Extract<
  ThreadEvent,
  { type: T }
>
