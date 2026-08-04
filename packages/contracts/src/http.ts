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
  Source,
  Thread,
  TopicCategory,
  TopicUsage,
  TutorCharacter,
  UsageByModel,
  UsageDay,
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

/**
 * The Knowledge Passport, whole. Null until something has been written to it —
 * an empty Passport and an absent one are the same thing to a reader.
 */
export const PassportResponse = Type.Object({
  markdown: Type.Union([Type.String(), Type.Null()]),
})
export type PassportResponse = Static<typeof PassportResponse>

/**
 * The learner's own two settings: what to call them, and how the tutor sounds.
 *
 * A singleton like the Passport and beside it on purpose — but written only
 * from this screen. The Passport is what the tutor concluded about them and it
 * rewrites whole sections of it; a name that could be rewritten that way is a
 * name that goes missing.
 */
export const ProfileResponse = Type.Object({
  /** Null while they have not said, which is the normal state. */
  name: Type.Union([Type.String(), Type.Null()]),
  character: TutorCharacter,
})
export type ProfileResponse = Static<typeof ProfileResponse>

/** Both fields together: the screen holds both, and saves what it holds. */
export const ProfileUpdateRequest = Type.Object({
  /** Blank clears it — that is how a name is taken back. */
  name: Type.String(),
  character: TutorCharacter,
})
export type ProfileUpdateRequest = Static<typeof ProfileUpdateRequest>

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
  /** The tutor's line under the name. Null until it has named the topic. */
  description: Type.Union([Type.String(), Type.Null()]),
  /** The shelf it sits on — what the mark beside the name is drawn from. */
  category: Type.Union([TopicCategory, Type.Null()]),
  /**
   * First line of MISSION.md's purpose section, if it has one — what stands
   * under the name while there is no description.
   */
  goal: Type.Union([Type.String(), Type.Null()]),
  /** 1-based position of the lesson in progress within the roadmap, or null. */
  lessonNumber: Type.Union([Type.Integer(), Type.Null()]),
  /** Roadmap length — the course's committed horizon, not points. */
  lessonCount: Type.Integer(),
  /**
   * Lessons with a record written. What tells a finished course from one that
   * has not started: neither has a lesson in progress.
   */
  lessonsDone: Type.Integer(),
  pointsDone: Type.Integer(),
  /** Set once the learner has put it away — see `Workspace.archivedAt`. */
  archivedAt: Type.Union([Type.String(), Type.Null()]),
  /** What it has cost so far, in the provider's own numbers. */
  usage: TopicUsage,
  updatedAt: Type.String(),
})
export type TopicSummary = Static<typeof TopicSummary>

/** Putting a topic away, or taking it back out. */
export const TopicArchiveRequest = Type.Object({
  archived: Type.Boolean(),
})
export type TopicArchiveRequest = Static<typeof TopicArchiveRequest>

export const TopicListResponse = Type.Object({
  topics: Type.Array(TopicSummary),
})
export type TopicListResponse = Static<typeof TopicListResponse>

/**
 * The bill, from every angle the app can honestly give it.
 *
 * One call rather than four, because nothing here is useful on its own: a total
 * with no span is not a rate, a day with no total is not a share, and the page
 * that asks any of these questions asks all of them at once.
 *
 * Per topic is not here — the topic list already carries it, and a second copy
 * that could disagree with the sidebar is worse than a join on the client.
 */
export const UsageReportResponse = Type.Object({
  /** Every course added up, including finished and archived ones. */
  total: TopicUsage,
  /** Newest last. Only days something was spent — see `UsageDay`. */
  days: Type.Array(UsageDay),
  /** Heaviest first. */
  models: Type.Array(UsageByModel),
})
export type UsageReportResponse = Static<typeof UsageReportResponse>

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
  /** Pages the tutor cited, in the order each turn named them. */
  sources: Type.Array(Source),
  watchItems: Type.Array(WatchItem),
})
export type TopicDetailResponse = Static<typeof TopicDetailResponse>

/**
 * Starting a topic creates the directory, the mission file, the workspace row
 * and the thread together. They are useless apart, and leaving the learner to
 * assemble them by hand is how the system had no "new topic" button at all.
 */
export const CreateTopicRequest = Type.Object({
  /**
   * What they want to learn, in their own words — the first thing said in the
   * conversation, not a title. The tutor names the topic from it.
   */
  intro: Type.String(),
  /** What the opening turn runs on. The thread remembers it from there. */
  model: Type.Optional(Type.String({ description: "`provider/id`" })),
  reasoning: Type.Optional(ReasoningLevel),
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

/**
 * What a cited page says about itself, for the card its pill opens.
 *
 * Fetched from the page on demand and stored nowhere: an article's title is
 * what the site is publishing now, and a copy kept here would be a second
 * answer that quietly goes stale. Every field is optional because most of the
 * web fills in some of them.
 *
 * Words only. `og:image` is a banner made for a social feed — it is the
 * publication's logo as often as it is anything about the page, it arrives
 * broken often enough to matter, and it costs a second request to say nothing
 * the title did not.
 */
export const PagePreviewResponse = Type.Object({
  title: Type.Union([Type.String(), Type.Null()]),
  description: Type.Union([Type.String(), Type.Null()]),
  /** `og:site_name` — the publication, as it calls itself. */
  siteName: Type.Union([Type.String(), Type.Null()]),
})
export type PagePreviewResponse = Static<typeof PagePreviewResponse>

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
