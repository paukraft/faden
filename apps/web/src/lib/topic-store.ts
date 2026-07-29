import type {
  LessonPlan,
  Message as ServerMessage,
  ThreadEvent,
  TopicDetailResponse,
  TopicSummary,
} from "@workspace/contracts"

// Relative rather than aliased: this module and its tests are plain functions
// over server data, and `node --test` runs them without Vite to resolve `@/`.
import type {
  Lesson,
  Message,
  MessageArtifact,
  MessageSource,
  PlannedLesson,
  Point,
  Topic,
} from "./learning.ts"

/**
 * The server's state, in the shape the screen reads.
 *
 * Everything here is derived rather than stored twice. Point status is the
 * queue pointer seen from the side; the lesson order is the roadmap; an
 * artifact's owner is its turn. Keeping these as projections is what stops the
 * UI and the tutor from disagreeing about where the learner is — there is only
 * one place either of them can look.
 */

export interface TopicState {
  detail: TopicDetailResponse
  messages: ServerMessage[]
  /**
   * Ordinal the next page back starts below, or null once the whole thread is
   * loaded. Only the tail arrives on a cold load, so this is how much of the
   * conversation the client is still missing.
   */
  nextBefore: number | null
  /** Set when a turn failed; cleared when the next one starts. */
  error: string | null
  /** True between turn.start and turn.end. */
  busy: boolean
}

/* ------------------------------------------------------------- projection */

export function toTopic(state: TopicState): Topic {
  const { detail } = state
  const planned = new Set(detail.lessons.map((lesson) => lesson.slug))

  const ahead: PlannedLesson[] = detail.roadmap
    .filter((entry) => !planned.has(entry.slug))
    .map((entry) => ({
      slug: entry.slug,
      title: entry.title,
      summary: entry.summary,
    }))

  return {
    id: detail.topic.id,
    title: detail.topic.title,
    description: detail.topic.description ?? "",
    category: detail.topic.category,
    goal: detail.topic.goal ?? "",
    lastActive: relativeTime(detail.topic.updatedAt),
    lessonNumber: detail.topic.lessonNumber,
    lessonCount: detail.topic.lessonCount,
    // Already in roadmap order — the server sorts them, so lesson numbers here
    // and lesson numbers in the tutor's briefing cannot drift apart.
    lessons: detail.lessons.map((lesson) => toLesson(lesson, detail)),
    ahead,
    messages: toMessages(state),
  }
}

/**
 * Point status, read off the pointer.
 *
 * Not stored anywhere: the server owns one number per thread, and "done /
 * active / upcoming" is that number seen from the side. Storing it as well
 * would give a tangent a second chance to lose the learner's place.
 */
function toLesson(lesson: LessonPlan, detail: TopicDetailResponse): Lesson {
  const isCurrent = lesson.id === detail.thread.currentLessonId

  const points: Point[] = lesson.points.map((point, index) => ({
    id: point.id,
    title: point.title,
    status:
      lesson.status === "done"
        ? "done"
        : !isCurrent
          ? "upcoming"
          : index < detail.thread.pointerIndex
            ? "done"
            : index === detail.thread.pointerIndex
              ? "active"
              : "upcoming",
  }))

  return {
    id: lesson.id,
    title: lesson.title,
    status: lesson.status,
    points,
  }
}

function toMessages(state: TopicState): Message[] {
  const owners = artifactsByTurn(state.detail)
  const cited = sourcesByTurn(state.detail)
  const lastSpoken = lastSpokenByTurn(state.messages)
  const claimed = new Set<string>()
  // Between lessons the server records no lesson at all. Those turns continue
  // under the divider above them rather than opening one of their own.
  let lessonId = ""

  return state.messages.flatMap((message) => {
    lessonId = message.lessonId ?? lessonId
    const streaming = message.status === "streaming"

    // Pi emits one assistant message per tool-call round and one for the
    // prose. The tool rounds are empty and are represented by the pending turn
    // instead; rendering them would put blank bubbles in the transcript. An
    // answer with no first token yet is one of them — the pending turn holds
    // its place, and it becomes a block when it has something to say.
    if (message.role === "assistant" && !message.content.trim()) {
      return []
    }

    // The artifact belongs to the turn, not to the message the tool happened
    // to run in — usually an empty one that never reaches the screen. Give it
    // to the first surviving *assistant* message of that turn: the learner's
    // own message carries the same turn id, and an artifact hanging off the
    // question rather than the answer is one no panel will ever show.
    const turnId = message.turnId
    const artifact =
      message.role === "assistant" && turnId && !claimed.has(turnId)
        ? owners.get(turnId)
        : undefined
    if (artifact && turnId) claimed.add(turnId)

    // Citations go at the foot of the turn, under the last thing it said —
    // where a reader looks for them, and where they cannot interrupt prose
    // that continues below.
    const sources =
      turnId && lastSpoken.get(turnId) === message.id
        ? cited.get(turnId)
        : undefined

    return [
      {
        id: message.id,
        role: message.role,
        content: message.content,
        attachments: message.attachments,
        lessonId: message.lessonId ?? lessonId,
        serverTurnId: message.turnId,
        createdAt: message.createdAt,
        ...(message.pointId ? { pointId: message.pointId } : {}),
        ...(message.kind ? { kind: message.kind } : {}),
        ...(message.label ? { label: message.label } : {}),
        ...(artifact ? { artifact } : {}),
        ...(sources ? { sources } : {}),
        ...(streaming ? { streaming: true } : {}),
      },
    ]
  })
}

/**
 * What each turn shows in the panel.
 *
 * The server holds this as a binding per turn rather than the client inferring
 * it from who wrote which version: a turn shows the artifact it published, and
 * a later turn that keeps teaching with the same figure shows it too — pinned
 * to the version it taught with, so scrolling back returns the artifact as it
 * was then rather than as it ended up.
 */
function artifactsByTurn(
  detail: TopicDetailResponse
): Map<string, MessageArtifact> {
  const artifacts = new Map(
    detail.artifacts.map((artifact) => [artifact.id, artifact])
  )
  const byTurn = new Map<string, MessageArtifact>()

  for (const showing of detail.showings) {
    const artifact = artifacts.get(showing.artifactId)
    const version = artifact?.versions.find(
      (candidate) => candidate.version === showing.version
    )
    if (!artifact || !version) continue

    byTurn.set(showing.turnId, {
      path: version.path,
      title: artifact.title,
      hint: artifact.hint ?? version.changeNote ?? "",
    })
  }

  return byTurn
}

/**
 * What each turn cited, in the order it named them.
 *
 * A turn can cite twice — the tutor searched again after a follow-up — so this
 * accumulates rather than replaces, and the server has already made the url
 * unique within a turn.
 */
function sourcesByTurn(
  detail: TopicDetailResponse
): Map<string, MessageSource[]> {
  const byTurn = new Map<string, MessageSource[]>()

  for (const source of detail.sources) {
    const pills = byTurn.get(source.turnId) ?? []
    pills.push({ url: source.url, title: source.title, host: source.host })
    byTurn.set(source.turnId, pills)
  }

  return byTurn
}

/**
 * The last message of each turn that actually said something.
 *
 * Pi emits an assistant message per tool-call round, and the tutor cites after
 * it has written the point — so the citing tool call is usually the *last*
 * message of the turn, and it is empty. Hanging the pills off it would put them
 * under nothing.
 */
function lastSpokenByTurn(messages: ServerMessage[]): Map<string, string> {
  const byTurn = new Map<string, string>()

  for (const message of messages) {
    if (message.role !== "assistant" || !message.turnId) continue
    if (!message.content.trim()) continue
    byTurn.set(message.turnId, message.id)
  }

  return byTurn
}

const MINUTE = 60_000
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR

/**
 * When a message was said, at the precision the answer needs.
 *
 * The time is the useful part — a lesson is read in one sitting and "19:23" is
 * what places it. The day only earns its space once "today" stops being
 * obvious, and the year only once it is not this one.
 */
export function messageTime(iso: string): string {
  const at = new Date(iso)
  const clock = at.toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
  })

  const elapsed = Date.now() - at.getTime()
  if (elapsed < DAY && at.getDate() === new Date().getDate()) return clock
  if (elapsed < 7 * DAY) {
    return `${at.toLocaleDateString([], { weekday: "long" })} ${clock}`
  }

  const sameYear = at.getFullYear() === new Date().getFullYear()
  const day = at.toLocaleDateString([], {
    day: "numeric",
    month: "short",
    ...(sameYear ? {} : { year: "numeric" }),
  })
  return `${day} ${clock}`
}

/**
 * Every lesson on the roadmap has its record written, and none is in progress.
 *
 * Between two lessons there is no lesson in progress either, and a course whose
 * last record is written never has one again — so the count behind it is what
 * tells a finished course from one nobody has opened. Read by the label below
 * and by the lists that stop showing a course once it is done, which have to
 * agree about what done means.
 */
export function isComplete(topic: TopicSummary): boolean {
  return (
    !topic.lessonNumber &&
    topic.lessonsDone > 0 &&
    topic.lessonsDone >= topic.lessonCount
  )
}

/**
 * Position, not a percentage.
 *
 * Only the lesson being taught has points at all — the rest of the course is
 * titles until the tutor writes it — so a fraction of the whole would be a
 * denominator that moves every time a lesson is planned.
 */
export function progressLabel(topic: TopicSummary): string {
  if (topic.lessonNumber && topic.lessonCount) {
    return `Lesson ${topic.lessonNumber} of ${topic.lessonCount}`
  }
  if (isComplete(topic)) return "Course complete"
  if (topic.pointsDone > 0) return `${topic.pointsDone} points`
  return "Not started"
}

/** "2h", "3d" — how long ago a topic was last touched. */
export function relativeTime(iso: string): string {
  const elapsed = Date.now() - new Date(iso).getTime()
  if (elapsed < HOUR) return `${Math.max(Math.floor(elapsed / MINUTE), 1)}m`
  if (elapsed < DAY) return `${Math.floor(elapsed / HOUR)}h`
  if (elapsed < 7 * DAY) return `${Math.floor(elapsed / DAY)}d`
  return `${Math.floor(elapsed / (7 * DAY))}w`
}

/* ---------------------------------------------------------------- reducer */

/**
 * Folds one persisted event into the state.
 *
 * Every event was written to the database before it was sent, so this is the
 * same fold a cold load performs over replayed history — which is why a refresh
 * mid-answer resumes rather than restarts.
 */
export function applyEvent(state: TopicState, event: ThreadEvent): TopicState {
  switch (event.type) {
    case "message.start": {
      if (state.messages.some((message) => message.id === event.messageId)) {
        return state
      }
      const message: ServerMessage = {
        id: event.messageId,
        threadId: state.detail.thread.id,
        turnId: event.turnId,
        ordinal: event.ordinal,
        role: event.role,
        kind: event.kind,
        label: null,
        status: event.role === "user" ? "complete" : "streaming",
        lessonId: event.lessonId,
        pointId: event.pointId,
        content: event.content ?? "",
        thinking: null,
        attachments: event.attachments ?? [],
        createdAt: event.createdAt,
      }
      return { ...state, messages: [...state.messages, message] }
    }

    case "message.delta":
      // Thinking is persisted but not shown; the tutor's reasoning is not the
      // lesson, and a learner reading it is reading the wrong thing.
      if (event.channel !== "text") return state
      return patchMessage(state, event.messageId, (message) => ({
        ...message,
        content: message.content + event.text,
      }))

    case "message.end":
      return patchMessage(state, event.messageId, (message) => ({
        ...message,
        // Authoritative: deltas may have been coalesced or partly missed.
        content: event.content,
        status: event.status,
        kind: event.kind,
        label: event.label,
      }))

    case "message.kind":
      return patchMessage(state, event.messageId, (message) => ({
        ...message,
        kind: event.kind,
        pointId: event.pointId,
        label: event.label,
      }))

    case "pointer.moved":
      return {
        ...state,
        detail: {
          ...state.detail,
          thread: {
            ...state.detail.thread,
            currentLessonId: event.lessonId,
            pointerIndex: event.pointerIndex,
          },
        },
      }

    case "topic.named":
      // The tutor named it mid-turn, over the sentence the learner started it
      // with. Folded rather than refetched: it is three short fields, and the
      // heading it replaces is on screen while the answer under it is still
      // streaming.
      return {
        ...state,
        detail: {
          ...state.detail,
          topic: {
            ...state.detail.topic,
            title: event.title,
            description: event.description,
            category: event.category,
          },
          workspace: {
            ...state.detail.workspace,
            title: event.title,
            description: event.description,
            category: event.category,
          },
        },
      }

    case "thread.rewound":
      // The learner edited a message, so the server deleted it and everything
      // after it. Folding it here rather than refetching is what makes replay
      // from zero end up where the live client already is — and the reload
      // below picks up the lessons and artifacts that went with those turns.
      return {
        ...state,
        messages: state.messages.filter(
          (message) => message.ordinal < event.fromOrdinal
        ),
      }

    case "turn.start":
      return { ...state, busy: true, error: null }

    case "turn.end":
      return { ...state, busy: false }

    case "error":
      return { ...state, error: event.message }

    default:
      return state
  }
}

/**
 * Events after which the topic must be refetched.
 *
 * A new lesson, a published artifact or a revised roadmap all introduce whole
 * objects the client has never seen. Half-reconstructing those from an event
 * payload is how the panel and the sidebar start disagreeing with the tutor;
 * they happen a handful of times a lesson, so one small request is cheaper than
 * a second source of truth. A rewind is the same in reverse — it takes those
 * objects away.
 */
export const RELOAD_EVENTS: ReadonlySet<ThreadEvent["type"]> = new Set([
  "lesson.started",
  "lesson.finished",
  "roadmap.set",
  "artifact.created",
  "artifact.version",
  "artifact.shown",
  "source.cited",
  "thread.rewound",
])

function patchMessage(
  state: TopicState,
  messageId: string,
  patch: (message: ServerMessage) => ServerMessage
): TopicState {
  let changed = false
  const messages = state.messages.map((message) => {
    if (message.id !== messageId) return message
    changed = true
    return patch(message)
  })
  return changed ? { ...state, messages } : state
}
