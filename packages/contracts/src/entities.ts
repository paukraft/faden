import { Type, type Static } from "typebox"

/**
 * What function an assistant turn served. Derived from the turn functions the
 * predecessor physics course actually used, not invented:
 *
 * - `point`      one lesson point from the queue — the spine
 * - `tangent`    off-queue answer; must never move the pointer
 * - `check`      a check-understanding question awaiting an answer
 * - `verdict`    scoring an answer (correct / partial / wrong + correction)
 * - `drill`      remedial generated problem in an escalation loop
 * - `diagnostic` calibration, where the course genuinely forks on the answer
 * - `recap`      mini-rerun after a gap, or a lesson-opening recap hook
 * - `plan`       the mission and roadmap, stated — not a gate to be waved past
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

/**
 * How the tutor sounds.
 *
 * Three settings of one dial rather than a persona the learner writes: what the
 * tutor does is doctrine and is not theirs to rewrite, but the manner it does it
 * in is a matter of taste and always was. `standard` adds nothing at all — it is
 * the doctrine's own voice, which is what everyone gets until they say
 * otherwise.
 */
export const TutorCharacter = Type.Union([
  Type.Literal("standard"),
  Type.Literal("enthusiastic"),
  Type.Literal("neutral"),
])
export type TutorCharacter = Static<typeof TutorCharacter>

export const TUTOR_CHARACTERS: TutorCharacter[] = [
  "standard",
  "enthusiastic",
  "neutral",
]

export const CheckVerdict = Type.Union([
  Type.Literal("correct"),
  Type.Literal("partial"),
  Type.Literal("wrong"),
])
export type CheckVerdict = Static<typeof CheckVerdict>

/**
 * The three parts of the Knowledge Passport, kept apart because they age at
 * different rates: how someone learns barely moves, what they can do rots, and
 * what they get wrong eventually closes.
 */
export const PassportSection = Type.Union([
  Type.Literal("learning"),
  Type.Literal("skills"),
  Type.Literal("slips"),
])
export type PassportSection = Static<typeof PassportSection>

export const PASSPORT_SECTIONS: PassportSection[] = [
  "learning",
  "skills",
  "slips",
]

/**
 * The shelf a topic sits on — one of a closed set, so a list of courses can be
 * marked, grouped and sorted by subject rather than by name alone.
 *
 * Closed rather than free text because the whole value of it is that two
 * courses about the same kind of thing file together: a tutor left to invent
 * the word would write "Physics" for one and "Natural sciences" for the next,
 * and a shelf with one book on it is not a shelf. Coarse for the same reason —
 * these are the dozen a general tutor's courses actually fall into, and a
 * finer set would put every course in a category of its own.
 */
export const TopicCategory = Type.Union([
  Type.Literal("science"),
  Type.Literal("mathematics"),
  Type.Literal("computing"),
  Type.Literal("engineering"),
  Type.Literal("humanities"),
  Type.Literal("language"),
  Type.Literal("arts"),
  Type.Literal("society"),
  Type.Literal("business"),
  Type.Literal("health"),
  Type.Literal("craft"),
  Type.Literal("other"),
])
export type TopicCategory = Static<typeof TopicCategory>

/**
 * Each category, in the order they group in, with the line that says where its
 * edges are.
 *
 * `covers` is read by two audiences and written for both: it is composed into
 * `name_topic`'s prompt so the tutor files a course rather than guesses, and it
 * is the only definition of what "Craft" means for anyone reading this later.
 * The icon is the client's — an icon set is not a contract.
 */
export const TOPIC_CATEGORIES: {
  id: TopicCategory
  label: string
  covers: string
}[] = [
  {
    id: "science",
    label: "Science",
    covers: "physics, chemistry, biology, earth and space",
  },
  {
    id: "mathematics",
    label: "Mathematics",
    covers: "arithmetic through analysis, statistics, logic",
  },
  {
    id: "computing",
    label: "Computing",
    covers: "programming, computer science, AI, getting on with software",
  },
  {
    id: "engineering",
    label: "Engineering",
    covers: "how built things work — electronics, machines, materials",
  },
  {
    id: "humanities",
    label: "Humanities",
    covers: "history, philosophy, religion, reading literature",
  },
  {
    id: "language",
    label: "Language",
    covers: "learning a language, and how language itself works",
  },
  {
    id: "arts",
    label: "Arts",
    covers: "music, drawing, film, design, writing as a craft",
  },
  {
    id: "society",
    label: "Society",
    covers: "economics, politics, law, psychology, how people organise",
  },
  {
    id: "business",
    label: "Business",
    covers: "running one — money, marketing, management",
  },
  {
    id: "health",
    label: "Health",
    covers: "medicine, the body, fitness, food and nutrition",
  },
  {
    id: "craft",
    label: "Craft",
    covers: "hands-on skills — cooking, building, repair, gardening, sport",
  },
  { id: "other", label: "Other", covers: "nothing above is close" },
]

/**
 * Whether a stored string is still one of the categories.
 *
 * The column is plain text and the set is ours to revise, so a row written by
 * an older build — or by hand, the workspace being a directory people edit —
 * can hold a word that has since gone. Unfiled is the honest reading of that:
 * an icon for a category nobody can name is worse than no icon.
 */
export function isTopicCategory(value: string): value is TopicCategory {
  return TOPIC_CATEGORIES.some((category) => category.id === value)
}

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
  /**
   * One line under the name, wherever the topic is listed. Written with the
   * title by `name_topic`, so it is empty for as long as the title is a
   * stand-in.
   */
  description: Type.String(),
  /** The shelf it sits on. Null until the tutor files it, same as the name. */
  category: Type.Union([TopicCategory, Type.Null()]),
  /** Ordered; may be revised as the course goes. Empty until the tutor sets it. */
  roadmap: Type.Array(RoadmapEntry),
  /**
   * When the learner put the topic away, or null while it is out.
   *
   * A date rather than a flag because it is the one thing a list of filed
   * courses can be ordered by, and because "archived, in March" is worth more
   * than "archived" to someone deciding whether to take it out again. Nothing
   * about it deletes anything: the directory, the conversation and the records
   * are exactly as they were.
   */
  archivedAt: Type.Union([Type.String(), Type.Null()]),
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

/**
 * A page a turn cited, shown as a pill under the prose it backs.
 *
 * Bound to the turn rather than to a message for the same reason an artifact
 * is: the tool runs in a tool-call message the learner never sees, while the
 * citation belongs under the paragraph it supports.
 *
 * Only a page the turn actually fetched can become one of these — the server
 * checks every url against what this turn's tools really returned, so a
 * plausible-looking address the model wrote from memory is refused rather than
 * rendered as evidence.
 */
export const Source = Type.Object({
  turnId: Type.String(),
  url: Type.String(),
  /** The page's own title, for the tooltip. Falls back to the url. */
  title: Type.String(),
  /** Host without `www.`, lowercased — what the pill reads and the favicon key. */
  host: Type.String(),
  createdAt: Type.String(),
})
export type Source = Static<typeof Source>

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

/**
 * Which agent spent it.
 *
 * `builder` is history: figures were briefly built by a second agent in a
 * session of its own, and the rows it wrote are still in the log. Nothing
 * writes it today — the tutor builds its own figures again — but the union
 * keeps those rows readable and the per-agent split in the usage view honest
 * about what it is showing.
 */
export const UsageAgent = Type.Union([
  Type.Literal("tutor"),
  Type.Literal("builder"),
])
export type UsageAgent = Static<typeof UsageAgent>

/**
 * What a topic has cost so far.
 *
 * Reported rather than estimated: every figure here is the provider's own
 * count, which on a subscription that reports no price means a real zero
 * against real tokens rather than a guess dressed up as a number.
 *
 * `cacheRead` is separate from `input` because they are priced about ten to one
 * — a course whose prompt tokens are mostly cache reads is being served
 * cheaply, and one whose reads have collapsed has a broken prefix and a bill to
 * match. It is the most useful single diagnostic here, so it is not folded in.
 */
export const TopicUsage = Type.Object({
  /** Dollars, as the provider priced it. */
  cost: Type.Number(),
  /** Prompt tokens billed at full rate. */
  input: Type.Integer(),
  output: Type.Integer(),
  /** Prompt tokens served from the provider's cache. */
  cacheRead: Type.Integer(),
  /** How much of `cost` went on building figures rather than teaching. */
  builderCost: Type.Number(),
  /** Turns the tutor has served, so a cost per turn can be read off. */
  turns: Type.Integer(),
})
export type TopicUsage = Static<typeof TopicUsage>

/** A topic that has cost nothing yet, which every topic does to begin with. */
export const NO_TOPIC_USAGE: TopicUsage = {
  cost: 0,
  input: 0,
  output: 0,
  cacheRead: 0,
  builderCost: 0,
  turns: 0,
}

/**
 * What was spent on one day.
 *
 * Days rather than turns, because a rate needs a denominator anyone recognises:
 * "what this costs me" is a question about weeks, and a list of turns is not an
 * answer to it. Local to the machine the tutor runs on — this is a local app,
 * and the day a lesson happened is the day the learner had, not UTC's.
 *
 * Only days with spend are sent. A course is taught in bursts, and a year of
 * zeroes is a year of rows saying nothing; the gaps are the reader's to draw.
 */
export const UsageDay = Type.Object({
  /** `YYYY-MM-DD`. */
  date: Type.String(),
  cost: Type.Number(),
  input: Type.Integer(),
  output: Type.Integer(),
  cacheRead: Type.Integer(),
  turns: Type.Integer(),
})
export type UsageDay = Static<typeof UsageDay>

/**
 * What one model has spent, across every course it taught.
 *
 * The most actionable split there is: what a course costs depends more on who
 * taught it than on what it was about, and this app invites switching model
 * mid-course from the composer. Two courses at the same length and wildly
 * different bills are usually two models, and this is where that shows.
 */
export const UsageByModel = Type.Object({
  /** `provider/id`, or null for spend recorded before models were kept. */
  model: Type.Union([Type.String(), Type.Null()]),
  /** The half of it that names who was paid. */
  provider: Type.Union([Type.String(), Type.Null()]),
  cost: Type.Number(),
  input: Type.Integer(),
  output: Type.Integer(),
  cacheRead: Type.Integer(),
  turns: Type.Integer(),
})
export type UsageByModel = Static<typeof UsageByModel>
