import { Type, type Static } from "typebox"
import {
  Artifact,
  ArtifactShowing,
  ArtifactVersion,
  CheckResult,
  LessonPlan,
  Message,
  ReasoningLevel,
  RoadmapEntry,
  Thread,
  WatchItem,
  Workspace,
} from "./entities.ts"

/**
 * HTTP read surface. Streaming and mutation go over the socket; these are the
 * plain JSON reads a client needs on load, and they are trivially curl-able.
 *
 * Two shapes of the same data live here on purpose. `/api/workspaces` and
 * `/api/threads` are the primitives — one row, one call, easy to poke at from
 * the CLI. `/api/topics` is the projection a learner's screen actually needs:
 * a topic is a workspace and its single forever-thread, and making the client
 * join those on every load would be paperwork with no reader.
 */

export const WorkspaceListResponse = Type.Object({
  workspaces: Type.Array(Workspace),
})
export type WorkspaceListResponse = Static<typeof WorkspaceListResponse>

/** Everything needed to render a workspace's sidebar and progress state. */
export const WorkspaceDetailResponse = Type.Object({
  workspace: Workspace,
  threads: Type.Array(Thread),
  lessons: Type.Array(LessonPlan),
  watchItems: Type.Array(WatchItem),
})
export type WorkspaceDetailResponse = Static<typeof WorkspaceDetailResponse>

export const ThreadDetailResponse = Type.Object({
  thread: Thread,
  /** Active lesson plan, so the UI can show queue progress. */
  lesson: Type.Union([LessonPlan, Type.Null()]),
  artifacts: Type.Array(Artifact),
})
export type ThreadDetailResponse = Static<typeof ThreadDetailResponse>

/* ------------------------------------------------------------------ topics */

/** One row in the topic list: enough to render it, nothing more. */
export const TopicSummary = Type.Object({
  /** The thread id. A topic *is* its forever-thread, from the client's side. */
  id: Type.String(),
  workspaceId: Type.String(),
  title: Type.String(),
  /** First line of MISSION.md's purpose section, if it has one. */
  goal: Type.Union([Type.String(), Type.Null()]),
  /** 1-based position of the lesson in progress within the roadmap, or null. */
  lessonNumber: Type.Union([Type.Integer(), Type.Null()]),
  /** Roadmap length — the course's committed horizon, not points. */
  lessonCount: Type.Integer(),
  pointsDone: Type.Integer(),
  updatedAt: Type.String(),
})
export type TopicSummary = Static<typeof TopicSummary>

export const TopicListResponse = Type.Object({
  topics: Type.Array(TopicSummary),
})
export type TopicListResponse = Static<typeof TopicListResponse>

/** An artifact with its versions, which is the only useful way to have one. */
export const ArtifactWithVersions = Type.Object({
  ...Artifact.properties,
  versions: Type.Array(ArtifactVersion),
})
export type ArtifactWithVersions = Static<typeof ArtifactWithVersions>

/**
 * Everything needed to paint a topic on a cold load, in one call.
 *
 * `lessons` is every plan for the workspace, not just the active one: the
 * conversation legend names points from lessons finished weeks ago, and
 * fetching those one at a time as the learner scrolls back would be absurd.
 */
export const TopicDetailResponse = Type.Object({
  topic: TopicSummary,
  thread: Thread,
  workspace: Workspace,
  roadmap: Type.Array(RoadmapEntry),
  lessons: Type.Array(LessonPlan),
  artifacts: Type.Array(ArtifactWithVersions),
  /** Which turn shows which artifact — how the panel resolves what to dock. */
  showings: Type.Array(ArtifactShowing),
  watchItems: Type.Array(WatchItem),
})
export type TopicDetailResponse = Static<typeof TopicDetailResponse>

/**
 * Starting a topic creates the directory, the mission file, the workspace row
 * and the thread together. They are useless apart, and leaving the learner to
 * assemble them by hand is how the system had no "new topic" button at all.
 */
export const CreateTopicRequest = Type.Object({
  title: Type.String(),
  /** Why they want it. Seeds MISSION.md; the tutor takes it from there. */
  goal: Type.Optional(Type.String()),
})
export type CreateTopicRequest = Static<typeof CreateTopicRequest>

/* ------------------------------------------------------------------ models */

export const ModelInfo = Type.Object({
  /** `provider/id` — what a command sends back. */
  id: Type.String(),
  name: Type.String(),
  providerId: Type.String(),
  /** Levels this model actually supports, in ascending order. */
  reasoningLevels: Type.Array(ReasoningLevel),
  /**
   * Tokens it can hold at once.
   *
   * What the server sizes a thread's briefing against and decides when to
   * replace its context window — a model with a small one is briefed more
   * tightly and rolled sooner, rather than being handed a conversation it
   * cannot read and refusing the turn.
   */
  contextWindow: Type.Integer(),
  /**
   * Whether it takes images. Providers silently drop them from a request a
   * text-only model cannot read, so the composer says so up front instead of
   * letting a photo vanish on the way.
   */
  acceptsImages: Type.Boolean(),
})
export type ModelInfo = Static<typeof ModelInfo>

export const ModelProvider = Type.Object({
  id: Type.String(),
  name: Type.String(),
  models: Type.Array(ModelInfo),
})
export type ModelProvider = Static<typeof ModelProvider>

/**
 * Only providers with working credentials appear. A picker offering a
 * subscription you are not logged into is a list of ways to fail.
 */
export const ModelListResponse = Type.Object({
  providers: Type.Array(ModelProvider),
  defaultModelId: Type.Union([Type.String(), Type.Null()]),
  defaultReasoning: ReasoningLevel,
})
export type ModelListResponse = Static<typeof ModelListResponse>

/**
 * Everything one provider offers, reachable or not.
 *
 * The other half of `/api/models`: that one is what can be run, this one is
 * what an account would be *for* — which is the question you are asking when
 * you open a provider in settings, quite possibly before signing into it.
 * Fetched per provider rather than folded into the list, because a single
 * provider can carry a hundred models and the list carries forty providers.
 */
export const ProviderModelsResponse = Type.Object({
  models: Type.Array(ModelInfo),
})
export type ProviderModelsResponse = Static<typeof ProviderModelsResponse>

/**
 * Paged message history, newest-last. `before` pages backwards through an
 * infinite thread; the socket handles anything newer than `lastSeq`.
 */
export const MessagePageResponse = Type.Object({
  messages: Type.Array(Message),
  /** Ordinal to pass as `before` for the previous page, or null at the start. */
  nextBefore: Type.Union([Type.Integer(), Type.Null()]),
  lastSeq: Type.Integer(),
})
export type MessagePageResponse = Static<typeof MessagePageResponse>

export const ArtifactDetailResponse = Type.Object({
  artifact: Artifact,
  versions: Type.Array(ArtifactVersion),
})
export type ArtifactDetailResponse = Static<typeof ArtifactDetailResponse>

export const CheckResultListResponse = Type.Object({
  results: Type.Array(CheckResult),
})
export type CheckResultListResponse = Static<typeof CheckResultListResponse>

export const CreateThreadRequest = Type.Object({
  workspaceId: Type.String(),
  title: Type.Optional(Type.String()),
})
export type CreateThreadRequest = Static<typeof CreateThreadRequest>

export const CreateWorkspaceRequest = Type.Object({
  dir: Type.String({ description: "Absolute path; created if absent." }),
  title: Type.Optional(Type.String()),
})
export type CreateWorkspaceRequest = Static<typeof CreateWorkspaceRequest>

export const ErrorResponse = Type.Object({
  error: Type.String(),
  code: Type.Optional(Type.String()),
})
export type ErrorResponse = Static<typeof ErrorResponse>
