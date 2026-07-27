import { Type, type Static } from "typebox"

/**
 * What function an assistant turn served. Derived from the turn functions the
 * `/dev/learn` physics course actually used, not invented:
 *
 * - `point`      one lesson point from the queue — the spine
 * - `tangent`    off-queue answer; must never move the pointer
 * - `check`      a check-understanding question awaiting an answer
 * - `verdict`    scoring an answer (correct / partial / wrong + correction)
 * - `drill`      remedial generated problem in an escalation loop
 * - `diagnostic` calibration battery (topic start, or a new prerequisite)
 * - `recap`      mini-rerun after a gap, or a lesson-opening recap hook
 * - `plan`       mission/roadmap proposal needing explicit agreement
 */
export const MessageKind = Type.Union([
  Type.Literal("point"),
  Type.Literal("tangent"),
  Type.Literal("check"),
  Type.Literal("verdict"),
  Type.Literal("drill"),
  Type.Literal("diagnostic"),
  Type.Literal("recap"),
  Type.Literal("plan"),
])
export type MessageKind = Static<typeof MessageKind>

export const MESSAGE_KINDS: MessageKind[] = [
  "point",
  "tangent",
  "check",
  "verdict",
  "drill",
  "diagnostic",
  "recap",
  "plan",
]

/** Kinds that are safe to advance the lesson pointer. */
export const ADVANCING_KINDS: MessageKind[] = ["point", "check"]

export const MessageRole = Type.Union([
  Type.Literal("user"),
  Type.Literal("assistant"),
])
export type MessageRole = Static<typeof MessageRole>

export const MessageStatus = Type.Union([
  Type.Literal("streaming"),
  Type.Literal("complete"),
  Type.Literal("interrupted"),
  Type.Literal("error"),
])
export type MessageStatus = Static<typeof MessageStatus>

/**
 * How much the model is allowed to think. These are Pi's own thinking levels,
 * verbatim — a model's `thinkingLevelMap` marks the ones it cannot do, so the
 * ladder a client offers is per-model rather than fixed (see /api/models).
 */
export const ReasoningLevel = Type.Union([
  Type.Literal("off"),
  Type.Literal("minimal"),
  Type.Literal("low"),
  Type.Literal("medium"),
  Type.Literal("high"),
  Type.Literal("xhigh"),
  Type.Literal("max"),
])
export type ReasoningLevel = Static<typeof ReasoningLevel>

export const REASONING_LEVELS: ReasoningLevel[] = [
  "off",
  "minimal",
  "low",
  "medium",
  "high",
  "xhigh",
  "max",
]

export const CheckVerdict = Type.Union([
  Type.Literal("correct"),
  Type.Literal("partial"),
  Type.Literal("wrong"),
])
export type CheckVerdict = Static<typeof CheckVerdict>

/**
 * One lesson the course intends to reach, before it has been written.
 *
 * The roadmap exists because a lesson plan is authored just before it is taught
 * — planning ten lessons up front would pitch every one of them at the learner
 * you had on day one. But a course with no visible horizon reads as an endless
 * drip, so the titles are committed early and the points are not.
 */
export const RoadmapEntry = Type.Object({
  /** Matches the eventual lesson plan's slug, which is how the two are joined. */
  slug: Type.String(),
  title: Type.String(),
  /** One line on what it covers — enough to look forward to, not a plan. */
  summary: Type.Union([Type.String(), Type.Null()]),
})
export type RoadmapEntry = Static<typeof RoadmapEntry>

/** A learning topic. Backed by a directory of markdown on disk. */
export const Workspace = Type.Object({
  id: Type.String(),
  dir: Type.String({ description: "Absolute path to the workspace directory" }),
  title: Type.String(),
  /** Ordered; may be revised as the course goes. Empty until the tutor sets it. */
  roadmap: Type.Array(RoadmapEntry),
  createdAt: Type.String(),
})
export type Workspace = Static<typeof Workspace>

/**
 * One forever-conversation per topic. Deliberately decoupled from Pi sessions:
 * a thread outlives any number of them (see the context assembler). The thread
 * is the infinite transcript; Pi sessions are disposable windows over it.
 */
export const Thread = Type.Object({
  id: Type.String(),
  workspaceId: Type.String(),
  title: Type.String(),
  /** Lesson currently being delivered, if any. */
  currentLessonId: Type.Union([Type.String(), Type.Null()]),
  /** Server-authoritative position in the current lesson's point queue. */
  pointerIndex: Type.Integer(),
  /** Path to the Pi session JSONL currently backing this thread. */
  piSessionPath: Type.Union([Type.String(), Type.Null()]),
  /** Last model used here, as `provider/id`. Remembered so a reload keeps it. */
  model: Type.Union([Type.String(), Type.Null()]),
  reasoning: Type.Union([ReasoningLevel, Type.Null()]),
  lastSeq: Type.Integer({ description: "Highest event seq for this thread" }),
  createdAt: Type.String(),
  updatedAt: Type.String(),
})
export type Thread = Static<typeof Thread>

/**
 * A file the learner attached to a message — a photo of their working, a
 * diagram, a PDF of the problem set.
 *
 * The bytes live in the workspace directory, not the database: the tutor's
 * working directory *is* the workspace, so a relative path is all it needs to
 * open one with ordinary file tools, and an attachment outlives this app the
 * same way the markdown does. Images are additionally handed to the model
 * inline, because a path is no use to something that cannot run a shell.
 */
export const Attachment = Type.Object({
  id: Type.String(),
  threadId: Type.String(),
  /** Null between upload and the send that carries it. */
  messageId: Type.Union([Type.String(), Type.Null()]),
  /** The learner's own filename. Display only — never a path. */
  name: Type.String(),
  mimeType: Type.String(),
  size: Type.Integer(),
  /** `attachments/<file>`, relative to the workspace directory. */
  path: Type.String(),
  createdAt: Type.String(),
})
export type Attachment = Static<typeof Attachment>

/** Whether the model can see this file, as opposed to having to read it. */
export const isImageAttachment = (attachment: { mimeType: string }): boolean =>
  attachment.mimeType.startsWith("image/")

export const Message = Type.Object({
  id: Type.String(),
  threadId: Type.String(),
  ordinal: Type.Integer(),
  role: MessageRole,
  /**
   * Groups the messages produced by one prompt. Pi emits a separate assistant
   * message per tool-call round plus one for the prose, so a turn is the unit
   * the UI should render and the unit an artifact belongs to.
   */
  turnId: Type.Union([Type.String(), Type.Null()]),
  /** Only meaningful for assistant turns. */
  kind: Type.Union([MessageKind, Type.Null()]),
  /**
   * A few words naming what this turn was about, supplied by `advance`.
   *
   * Points already have a title in the lesson plan; a tangent has nothing, and
   * the learner's own question is far too long to list. Without this, a detour
   * cannot appear in a table of contents at all.
   */
  label: Type.Union([Type.String(), Type.Null()]),
  status: MessageStatus,
  lessonId: Type.Union([Type.String(), Type.Null()]),
  pointId: Type.Union([Type.String(), Type.Null()]),
  /** Markdown. Rendered incrementally, so it must stay valid half-written. */
  content: Type.String(),
  /** Reasoning stream, kept separate so the UI can collapse it. */
  thinking: Type.Union([Type.String(), Type.Null()]),
  /** Files the learner sent with it, in the order they picked them. */
  attachments: Type.Array(Attachment),
  createdAt: Type.String(),
})
export type Message = Static<typeof Message>

/**
 * Agent-authored interactive document, rendered in a side panel.
 *
 * Versions are append-only and each is bound to the message that produced it,
 * so scrolling to an older message shows the artifact as it was *then* — not
 * the latest. The agent iterates on visualizations across turns, so this is
 * load-bearing.
 */
export const Artifact = Type.Object({
  id: Type.String(),
  threadId: Type.String(),
  /** Directory artifacts for this subject share, from the workspace name. */
  topic: Type.String(),
  slug: Type.String({ description: "Stable per-thread handle for the agent" }),
  title: Type.String(),
  /**
   * One line on what playing with it is meant to show.
   *
   * Distinct from a version's `changeNote`: that says what changed, this says
   * what to do with it. The panel shows this under the title, and an artifact
   * nobody knows how to poke at teaches nothing.
   */
  hint: Type.Union([Type.String(), Type.Null()]),
  currentVersion: Type.Integer(),
  createdAt: Type.String(),
})
export type Artifact = Static<typeof Artifact>

export const ArtifactVersion = Type.Object({
  artifactId: Type.String(),
  version: Type.Integer(),
  /** `<topic>/<slug>/v<n>` — its route in the artifacts app. */
  path: Type.String(),
  /** Message live when the tool ran. */
  messageId: Type.Union([Type.String(), Type.Null()]),
  /** Turn that produced this version — resolve from any message of that turn. */
  turnId: Type.Union([Type.String(), Type.Null()]),
  changeNote: Type.Union([Type.String(), Type.Null()]),
  createdAt: Type.String(),
})
export type ArtifactVersion = Static<typeof ArtifactVersion>

/**
 * An artifact put in the panel by a turn.
 *
 * Publishing a version shows it, but showing is not publishing: a later turn
 * that keeps teaching with the same figure says so, rather than shipping a
 * version whose only change is that it exists. Which is also why this is a
 * binding of its own and not a column on the version — one says who wrote it,
 * the other says who is using it, and after the second turn they differ.
 */
export const ArtifactShowing = Type.Object({
  /** One artifact per turn: the panel has a single slot. */
  turnId: Type.String(),
  artifactId: Type.String(),
  /** Pinned, so a turn keeps showing what it taught with. */
  version: Type.Integer(),
  createdAt: Type.String(),
})
export type ArtifactShowing = Static<typeof ArtifactShowing>

/** One item in a lesson's ordered point queue. */
export const LessonPoint = Type.Object({
  id: Type.String(),
  title: Type.String(),
  /** Teaching notes for this point — the agent's brief, not user-facing copy. */
  brief: Type.String(),
  /** Cross-references to earlier lessons, kept explicit so callbacks survive. */
  callbacks: Type.Array(Type.String()),
})
export type LessonPoint = Static<typeof LessonPoint>

export const LessonCheck = Type.Object({
  id: Type.String(),
  question: Type.String(),
  /** What a correct answer must contain. */
  expects: Type.String(),
  /** Skill this check probes, for watch-list correlation. */
  skill: Type.Union([Type.String(), Type.Null()]),
})
export type LessonCheck = Static<typeof LessonCheck>

export const LessonStatus = Type.Union([
  Type.Literal("planned"),
  Type.Literal("active"),
  Type.Literal("done"),
  Type.Literal("abandoned"),
])
export type LessonStatus = Static<typeof LessonStatus>

export const LessonPlan = Type.Object({
  id: Type.String(),
  workspaceId: Type.String(),
  slug: Type.String(),
  title: Type.String(),
  /** Roadmap stage this lesson serves. */
  stage: Type.Union([Type.String(), Type.Null()]),
  status: LessonStatus,
  points: Type.Array(LessonPoint),
  checks: Type.Array(LessonCheck),
  createdAt: Type.String(),
})
export type LessonPlan = Static<typeof LessonPlan>

export const CheckResult = Type.Object({
  id: Type.String(),
  threadId: Type.String(),
  lessonId: Type.Union([Type.String(), Type.Null()]),
  checkRef: Type.String(),
  verdict: CheckVerdict,
  /** 0..1, so half-credit ("5.5/6") survives. */
  score: Type.Number(),
  notes: Type.Union([Type.String(), Type.Null()]),
  createdAt: Type.String(),
})
export type CheckResult = Static<typeof CheckResult>

export const WatchItemStatus = Type.Union([
  Type.Literal("open"),
  Type.Literal("cleared"),
])
export type WatchItemStatus = Static<typeof WatchItemStatus>

/**
 * A recurring slip to re-check in later lessons. In the physics course the
 * zero-counting off-by-one recurred three times across lessons 3-4 and was only
 * caught by eye; here repeated hits increment a counter.
 */
export const WatchItem = Type.Object({
  id: Type.String(),
  workspaceId: Type.String(),
  skill: Type.String(),
  note: Type.String(),
  status: WatchItemStatus,
  hits: Type.Integer(),
  lastSeenAt: Type.String(),
  createdAt: Type.String(),
})
export type WatchItem = Static<typeof WatchItem>
