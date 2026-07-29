import type {
  Attachment,
  LessonStatus,
  MessageKind,
  TopicCategory,
} from "@workspace/contracts"

/**
 * The one line under a topic's name, wherever it is shown.
 *
 * The tutor writes it with the name, so a topic has none for its opening turn
 * — and MISSION.md's purpose section says the same thing at length, in the
 * learner's own words. Falling back to that is what keeps a card from being a
 * bare title while the intake conversation is still going on.
 */
export function topicLine(topic: {
  description: string | null
  goal: string | null
}): string {
  return topic.description || topic.goal || ""
}

export type Role = "assistant" | "user"

export type Point = {
  id: string
  title: string
  /** done → covered & understood, active → currently being worked, upcoming → not reached */
  status: "done" | "active" | "upcoming"
}

export type Lesson = {
  id: string
  title: string
  /** `planned` is drafted but not begun — nothing has been said under it yet. */
  status: LessonStatus
  points: Array<Point>
}

/**
 * A lesson the course has committed to but not written yet.
 *
 * Plans are authored one lesson ahead of the learner, so anything past the
 * current one is a title and a line — enough to see where this is going,
 * without pretending the points already exist.
 */
export type PlannedLesson = {
  slug: string
  title: string
  summary: string | null
}

/** An interactive document the turn shows beside the conversation. */
export type MessageArtifact = {
  /** `<topic>/<slug>/v<n>` — the route it lives at in the artifacts app. */
  path: string
  title: string
  /** One line on what playing with it is meant to show. */
  hint: string
}

/** A page the turn taught from, drawn as a pill under its prose. */
export type MessageSource = {
  url: string
  title: string
  /** Host without `www.` — what the pill reads, and the icon's key. */
  host: string
}

export type Message = {
  id: string
  role: Role
  content: string
  /** Files the learner sent with it — always theirs, so usually empty. */
  attachments: Array<Attachment>
  /**
   * Which lesson this message belongs to — drives the dividers in the stream.
   * Empty between lessons and before the first one, which is where planning and
   * the opening intake happen; those run on under whatever came before.
   */
  lessonId: string
  /** which point it is teaching / answering about, if any */
  pointId?: string
  /** what the tutor declared this turn was doing */
  kind?: MessageKind
  /**
   * A few words naming the turn, from the tutor. Points take their title from
   * the plan instead; this is how a detour gets into the legend at all.
   */
  label?: string
  /** pinned to the message, not the topic — scrolling back shows what was there then */
  artifact?: MessageArtifact
  /**
   * Pages this turn cited. On the turn's last spoken message, so they sit at
   * the foot of the prose they back rather than in the middle of it.
   */
  sources?: Array<MessageSource>
  /** still being written — the last block in the stream, and only ever one */
  streaming?: boolean
  /**
   * The server's turn id: one prompt, which may be several messages. Blocks
   * break on it, and an artifact resolves through it.
   */
  serverTurnId: string | null
  /** When it was said. Read by the meta row under the learner's own messages. */
  createdAt: string
}

export type Topic = {
  id: string
  title: string
  /** The tutor's line under the name. Empty until it has named the topic. */
  description: string
  /** The shelf it sits on, filed in the same breath. Null until then. */
  category: TopicCategory | null
  /** MISSION.md's purpose, which stands in until then. See `topicLine`. */
  goal: string
  /** relative label for the sidebar, e.g. "2h" */
  lastActive: string
  /** 1-based position of the lesson being taught, within the roadmap */
  lessonNumber: number | null
  lessonCount: number
  lessons: Array<Lesson>
  /** Roadmap entries with no plan written yet. */
  ahead: Array<PlannedLesson>
  messages: Array<Message>
}

/** Consecutive same-role messages render as one background band. */
export type MessageBlock = {
  id: string
  role: Role
  lessonId: string
  /**
   * The assistant block at or before this one — itself, or, for a reply, the
   * turn it answers. What the artifact panel treats as "one turn".
   */
  turnId: string
  /**
   * The assistant block at or after it. A learner's question belongs to the
   * turn it leads into as much as to the one it followed, so it is read
   * alongside either.
   */
  nextTurnId: string
  messages: Array<Message>
}

export function groupIntoBlocks(messages: Array<Message>): Array<MessageBlock> {
  const blocks: Array<MessageBlock> = []
  let turnId = ""

  for (const message of messages) {
    const last = blocks.at(-1)

    if (
      last &&
      last.role === message.role &&
      last.lessonId === message.lessonId &&
      // Pressing Next produces an assistant turn with no learner message
      // before it, so two turns can sit adjacent. They must stay apart: an
      // artifact belongs to one of them.
      last.messages.at(-1)?.serverTurnId === message.serverTurnId
    ) {
      last.messages.push(message)
      continue
    }

    const id = `block-${message.id}`
    if (message.role === "assistant") turnId = id

    blocks.push({
      id,
      role: message.role,
      lessonId: message.lessonId,
      turnId,
      nextTurnId: "",
      messages: [message],
    })
  }

  let nextTurnId = ""
  for (let index = blocks.length - 1; index >= 0; index--) {
    const block = blocks[index]
    if (block.role === "assistant") nextTurnId = block.id
    block.nextTurnId = nextTurnId
  }

  return blocks
}

export function findLesson(topic: Topic, lessonId: string) {
  return topic.lessons.find((lesson) => lesson.id === lessonId)
}

/** One navigable line in the conversation legend. */
export type OutlineEntry = {
  /** Unique within the legend — two entries can land on the same turn. */
  id: string
  /**
   * The assistant message that covers it — where the entry scrolls to and where
   * it becomes current. For a detour that is the answer, not the question that
   * asked for it: the question belongs to the turn above it, so marking the
   * entry there would light one turn and name another.
   */
  messageId: string
  title: string
} & (
  | {
      kind: "point"
      status: Point["status"]
      /** 1-based position in the lesson's point list, so the legend can number it */
      position: number
    }
  | { kind: "side" }
)

export type OutlineLesson = {
  id: string
  /** 1-based position in the topic, so the legend keeps the real lesson numbers */
  number: number
  title: string
  anchorId: string
  /** progress across the lesson's full point list, covered or not */
  done: number
  total: number
  entries: Array<OutlineEntry>
}

export const lessonAnchorId = (lessonId: string) => `lesson-${lessonId}`
export const messageAnchorId = (messageId: string) => `message-${messageId}`

/**
 * What the course has covered: every lesson begun, in the roadmap's order, with
 * the turns that happened listed under each.
 *
 * The lessons come from the plan and not from the transcript, because only the
 * tail of a months-long thread is ever loaded. A legend read off the messages
 * loses lesson one the moment it falls out of that window — and takes its point
 * count with it, which is the half the reader was using to see how far they had
 * come. The entries are the other way round: they are turns, so a lesson that
 * has not been paged back in yet lists nothing until it has.
 *
 * Nothing upcoming — that is the roadmap's job, and it has its own list.
 */
export function conversationOutline(topic: Topic): Array<OutlineLesson> {
  const entries = outlineEntries(topic)

  return topic.lessons.flatMap((lesson, index) =>
    // A plan is drafted and begun as two separate moves, so a lesson can exist
    // with nothing said under it. It is not covered, and it has no anchor.
    lesson.status === "planned"
      ? []
      : [
          {
            id: lesson.id,
            number: index + 1,
            title: lesson.title,
            anchorId: lessonAnchorId(lesson.id),
            ...lessonProgress(lesson),
            entries: entries.get(lesson.id) ?? [],
          },
        ]
  )
}

/** The navigable turns of each lesson, in the order they were said. */
function outlineEntries(topic: Topic): Map<string, Array<OutlineEntry>> {
  const byLesson = new Map<string, Array<OutlineEntry>>()
  const seenPoints = new Set<string>()

  for (const message of topic.messages) {
    // Only the tutor's own turns are navigable: it names them, and the
    // learner's question is a paragraph rather than a heading.
    if (message.role !== "assistant") continue

    const source = findLesson(topic, message.lessonId)
    // Planning between lessons, and the opening intake, belong to no lesson.
    // They read fine in the stream and have nothing to list here.
    if (!source) continue

    const entries = byLesson.get(source.id) ?? []
    byLesson.set(source.id, entries)

    const pointIndex = message.pointId
      ? source.points.findIndex((candidate) => candidate.id === message.pointId)
      : -1
    const point = pointIndex === -1 ? undefined : source.points[pointIndex]

    // The tutor is asked for ids unique within a lesson, so a point is only
    // itself alongside the lesson it is in — both for "have we listed this
    // already" and for the row's own id, which has to be unique in the legend.
    const id = point ? `point-${source.id}-${point.id}` : ""

    if (point && !seenPoints.has(id)) {
      seenPoints.add(id)
      entries.push({
        kind: "point",
        id,
        messageId: message.id,
        title: point.title,
        status: point.status,
        position: pointIndex + 1,
      })
      continue
    }

    // A detour has no point behind it, so its name is all it has. The tutor
    // supplies one whenever it answers off the queue.
    if (message.kind === "tangent" && message.label) {
      entries.push({
        kind: "side",
        id: `side-${message.id}`,
        messageId: message.id,
        title: message.label,
      })
    }
  }

  return byLesson
}

/**
 * Where the reader is, in the one form every surface needs. The legend, the
 * stream and the sidecar all read this — so "which turn am I in" is answered
 * once instead of three times.
 */
export type StreamPosition = {
  /** Lesson being read — the legend unfolds this one. */
  lessonId: string
  /** Last legend entry reached inside it, if any. */
  entryId: string | undefined
  /** The assistant turn that owns the view. A reply belongs to the turn above it. */
  blockId: string | undefined
  /** The artifact that turn shows, if any. */
  artifact: MessageArtifact | undefined
}

/** A place the reader can be: a DOM id, and what it resolves to. */
export type StreamStop = {
  id: string
  position: StreamPosition
}

/**
 * Every stop in the conversation, in document order, each carrying the position
 * it puts the reader in. A single scroll spy walks this list and the three
 * surfaces are readouts of the entry it lands on, so they cannot disagree about
 * which turn is current.
 */
export function streamStops(
  blocks: Array<MessageBlock>,
  outline: Array<OutlineLesson>
): Array<StreamStop> {
  // Two entries can land on the same turn — a detour answered in the message
  // that also opens the next point. The later one wins, as it does in the list.
  const legend = new Map(
    outline.flatMap((lesson) =>
      lesson.entries.map((entry) => [entry.messageId, entry.id] as const)
    )
  )

  const stops: Array<StreamStop> = []
  let entryId: string | undefined
  let turn: Pick<StreamPosition, "blockId" | "artifact"> = {
    blockId: undefined,
    artifact: undefined,
  }

  blocks.forEach((block, index) => {
    // A divider is a stop of its own, so crossing it moves the legend to the new
    // lesson right away rather than at that lesson's first message.
    //
    // Only where one is actually drawn: turns between lessons carry no lesson,
    // and a stop with no element behind it stalls the scroll spy at it — every
    // id here must resolve to something on the page.
    if (block.lessonId && blocks[index - 1]?.lessonId !== block.lessonId) {
      entryId = undefined
      stops.push({
        id: lessonAnchorId(block.lessonId),
        position: { lessonId: block.lessonId, entryId, ...turn },
      })
    }

    // Only the assistant shows artifacts, and only its newest turn is current —
    // a turn that shows none clears the panel rather than inheriting one. A
    // turn that wants to keep one on screen says so, with `show_artifact`.
    if (block.role === "assistant") {
      turn = {
        blockId: block.id,
        artifact: block.messages.find((message) => message.artifact)?.artifact,
      }
    }

    for (const message of block.messages) {
      entryId = legend.get(message.id) ?? entryId

      stops.push({
        id: messageAnchorId(message.id),
        position: { lessonId: block.lessonId, entryId, ...turn },
      })
    }
  })

  return stops
}

export function lessonProgress(lesson: Lesson) {
  return {
    done: lesson.points.filter((point) => point.status === "done").length,
    total: lesson.points.length,
  }
}
