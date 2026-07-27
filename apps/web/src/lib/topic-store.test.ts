import assert from "node:assert/strict"
import { describe, it } from "node:test"
import type {
  ArtifactShowing,
  ArtifactWithVersions,
  LessonPlan,
  Message as ServerMessage,
  TopicDetailResponse,
} from "@workspace/contracts"

import {
  conversationOutline,
  groupIntoBlocks,
  streamStops,
} from "./learning.ts"
import type { TopicState } from "./topic-store.ts"
import {
  RELOAD_EVENTS,
  applyEvent,
  messageTime,
  toTopic,
} from "./topic-store.ts"

/**
 * The projection from server state to what the screen reads.
 *
 * Worth testing on its own: the pointer, the lesson a turn belongs to and the
 * turn an artifact belongs to are all derived here, and getting any of them
 * wrong is silent — a panel that never opens, a legend entry that never
 * appears, no error anywhere.
 */

const lesson = (over: Partial<LessonPlan> = {}): LessonPlan => ({
  id: "lsn_1",
  workspaceId: "wsp_1",
  slug: "01-motion",
  title: "Motion",
  stage: null,
  status: "active",
  points: [
    { id: "p1", title: "Speed", brief: "", callbacks: [] },
    { id: "p2", title: "Velocity", brief: "", callbacks: [] },
    { id: "p3", title: "Acceleration", brief: "", callbacks: [] },
  ],
  checks: [],
  createdAt: "2026-07-01T00:00:00.000Z",
  ...over,
})

let ordinal = 0
const message = (over: Partial<ServerMessage> = {}): ServerMessage => ({
  id: `msg_${++ordinal}`,
  threadId: "thr_1",
  turnId: "trn_1",
  ordinal,
  role: "assistant",
  kind: null,
  label: null,
  status: "complete",
  lessonId: "lsn_1",
  pointId: null,
  content: "…",
  thinking: null,
  attachments: [],
  createdAt: "2026-07-01T00:00:00.000Z",
  ...over,
})

function state(over: {
  lessons?: LessonPlan[]
  pointerIndex?: number
  currentLessonId?: string | null
  roadmap?: TopicDetailResponse["roadmap"]
  artifacts?: ArtifactWithVersions[]
  showings?: ArtifactShowing[]
  messages?: ServerMessage[]
}): TopicState {
  const detail: TopicDetailResponse = {
    topic: {
      id: "thr_1",
      workspaceId: "wsp_1",
      title: "Physics",
      goal: "Intuition first.",
      lessonNumber: 1,
      lessonCount: 3,
      pointsDone: 0,
      updatedAt: new Date().toISOString(),
    },
    thread: {
      id: "thr_1",
      workspaceId: "wsp_1",
      title: "Physics",
      currentLessonId:
        over.currentLessonId === undefined ? "lsn_1" : over.currentLessonId,
      pointerIndex: over.pointerIndex ?? 0,
      piSessionPath: null,
      model: null,
      reasoning: null,
      lastSeq: 0,
      createdAt: "2026-07-01T00:00:00.000Z",
      updatedAt: "2026-07-01T00:00:00.000Z",
    },
    workspace: {
      id: "wsp_1",
      dir: "/tmp/physics",
      title: "Physics",
      roadmap: over.roadmap ?? [],
      createdAt: "2026-07-01T00:00:00.000Z",
    },
    roadmap: over.roadmap ?? [],
    lessons: over.lessons ?? [lesson()],
    artifacts: over.artifacts ?? [],
    showings: over.showings ?? [],
    watchItems: [],
  }

  return {
    detail,
    messages: over.messages ?? [],
    error: null,
    busy: false,
  }
}

describe("point status", () => {
  it("reads the pointer rather than storing a status", () => {
    const topic = toTopic(state({ pointerIndex: 1 }))
    assert.deepEqual(
      topic.lessons[0]!.points.map((point) => point.status),
      ["done", "active", "upcoming"]
    )
  })

  it("marks every point of a finished lesson done", () => {
    const topic = toTopic(
      state({
        lessons: [lesson({ status: "done" })],
        currentLessonId: null,
        pointerIndex: 0,
      })
    )
    assert.deepEqual(
      topic.lessons[0]!.points.map((point) => point.status),
      ["done", "done", "done"]
    )
  })
})

describe("the roadmap ahead", () => {
  it("lists only lessons with no plan written yet", () => {
    const topic = toTopic(
      state({
        roadmap: [
          { slug: "01-motion", title: "Motion", summary: null },
          { slug: "02-forces", title: "Forces", summary: "Why things move." },
        ],
      })
    )
    assert.deepEqual(
      topic.ahead.map((entry) => entry.slug),
      ["02-forces"],
      "a lesson that has been planned belongs in the stream, not ahead of it"
    )
  })
})

describe("artifacts", () => {
  const version = (n: number) => ({
    artifactId: "art_1",
    version: n,
    path: `physics/wave-explorer/v${n}`,
    messageId: null,
    turnId: `trn_${n}`,
    changeNote: null,
    createdAt: "2026-07-01T00:00:00.000Z",
  })

  const artifact: ArtifactWithVersions = {
    id: "art_1",
    threadId: "thr_1",
    topic: "physics",
    slug: "wave-explorer",
    title: "Wave explorer",
    hint: "Drag the wavelength.",
    currentVersion: 1,
    createdAt: "2026-07-01T00:00:00.000Z",
    versions: [version(1)],
  }

  const showing = (turnId: string, n = 1): ArtifactShowing => ({
    turnId,
    artifactId: "art_1",
    version: n,
    createdAt: "2026-07-01T00:00:00.000Z",
  })

  it("hangs the artifact off the reply, never off the question", () => {
    // The learner's message carries the same turn id as the answer it
    // produced. Handing the artifact to whichever came first gives it to the
    // question, whose block the panel never reads — so it silently vanishes.
    const topic = toTopic(
      state({
        artifacts: [artifact],
        showings: [showing("trn_1")],
        messages: [
          message({ role: "user", content: "show me?" }),
          message({ role: "assistant", content: "Here." }),
        ],
      })
    )

    const owner = topic.messages.find((m) => m.artifact)
    assert.equal(owner?.role, "assistant")
    assert.equal(owner?.artifact?.path, "physics/wave-explorer/v1")
    assert.equal(owner?.artifact?.hint, "Drag the wavelength.")
  })

  it("survives the empty tool-call messages of its own turn", () => {
    const topic = toTopic(
      state({
        artifacts: [artifact],
        showings: [showing("trn_1")],
        messages: [
          // Pi emits one assistant message per tool-call round; they hold no
          // prose and never reach the screen.
          message({ content: "" }),
          message({ content: "" }),
          message({ content: "Here it is." }),
        ],
      })
    )

    assert.equal(topic.messages.length, 1, "empty tool rounds are not messages")
    assert.equal(topic.messages[0]!.artifact?.path, "physics/wave-explorer/v1")
  })

  it("resolves through the block the reader is on", () => {
    const topic = toTopic(
      state({
        artifacts: [artifact],
        showings: [showing("trn_1")],
        messages: [
          message({ role: "user", content: "show me?" }),
          message({ role: "assistant", content: "Here." }),
        ],
      })
    )

    const blocks = groupIntoBlocks(topic.messages)
    const stops = streamStops(blocks, conversationOutline(topic))
    assert.ok(
      stops.at(-1)?.position.artifact,
      "the panel is a readout of scroll position, so the last stop must carry it"
    )
  })

  it("shows one artifact on every turn that teaches with it", () => {
    // A later turn re-showing an existing figure is a showing of its own, not a
    // revision — the panel follows the reader, so a turn that says nothing
    // shows nothing.
    const topic = toTopic(
      state({
        artifacts: [artifact],
        showings: [showing("trn_1"), showing("trn_3")],
        messages: [
          message({ turnId: "trn_1", content: "Built you one." }),
          message({ turnId: "trn_2", content: "Unrelated aside." }),
          message({ turnId: "trn_3", content: "Back to the wave — try 2 Hz." }),
        ],
      })
    )

    assert.deepEqual(
      topic.messages.map((m) => m.artifact?.path),
      ["physics/wave-explorer/v1", undefined, "physics/wave-explorer/v1"]
    )
  })

  it("pins a re-show to the version that turn taught with", () => {
    // Scrolling back must return the figure as it was then, not as it ended up
    // — which is the whole reason versions are separate files.
    const revised: ArtifactWithVersions = {
      ...artifact,
      currentVersion: 2,
      versions: [version(1), version(2)],
    }

    const topic = toTopic(
      state({
        artifacts: [revised],
        showings: [showing("trn_1"), showing("trn_2", 2), showing("trn_3", 1)],
        messages: [
          message({ turnId: "trn_1", content: "v1." }),
          message({ turnId: "trn_2", content: "v2." }),
          message({ turnId: "trn_3", content: "Compare with the first one." }),
        ],
      })
    )

    assert.deepEqual(
      topic.messages.map((m) => m.artifact?.path),
      [
        "physics/wave-explorer/v1",
        "physics/wave-explorer/v2",
        "physics/wave-explorer/v1",
      ]
    )
  })
})

describe("the stream", () => {
  it("keeps a turn with no lesson under the one before it", () => {
    // `finish_lesson` clears the thread's lesson, so planning turns and the
    // opening intake belong to none. They must not open a divider of their own
    // — and must not become a stop with no element behind it, which stalls the
    // scroll spy on whatever it last saw.
    const topic = toTopic(
      state({
        messages: [
          message({ content: "Point one." }),
          message({ lessonId: null, content: "Let me plan the next lesson." }),
        ],
      })
    )

    assert.deepEqual(
      topic.messages.map((m) => m.lessonId),
      ["lsn_1", "lsn_1"]
    )

    const blocks = groupIntoBlocks(topic.messages)
    const stops = streamStops(blocks, conversationOutline(topic))
    assert.equal(
      stops.filter((stop) => stop.id.startsWith("lesson-")).length,
      1
    )
  })

  it("splits adjacent turns, so pressing Next twice is two blocks", () => {
    // Advancing sends no learner message, so two assistant turns can sit next
    // to each other. Merged, they would share one artifact slot.
    const topic = toTopic(
      state({
        messages: [
          message({ turnId: "trn_1", content: "Point one." }),
          message({ turnId: "trn_2", content: "Point two." }),
        ],
      })
    )
    assert.equal(groupIntoBlocks(topic.messages).length, 2)
  })

  it("puts named detours in the legend and points under their titles", () => {
    const topic = toTopic(
      state({
        pointerIndex: 1,
        messages: [
          message({ kind: "point", pointId: "p1", content: "Speed is…" }),
          message({
            kind: "tangent",
            label: "Does a scale lie on the moon?",
            content: "Two halves…",
          }),
        ],
      })
    )

    const [outline] = conversationOutline(topic)
    assert.deepEqual(
      outline?.entries.map((entry) => [entry.kind, entry.title]),
      [
        // The point's name comes from the plan; a detour has only what the
        // tutor called it.
        ["point", "Speed"],
        ["side", "Does a scale lie on the moon?"],
      ]
    )
  })

  it("leaves an unnamed detour out rather than listing a blank row", () => {
    const topic = toTopic(
      state({
        messages: [message({ kind: "tangent", content: "Sure — …" })],
      })
    )
    assert.deepEqual(conversationOutline(topic)[0]?.entries, [])
  })
})

describe("rewinding", () => {
  it("drops the edited message and everything after it", () => {
    const messages = [
      message({ role: "user", content: "first" }),
      message({ content: "re: first" }),
      message({ role: "user", content: "second" }),
      message({ content: "re: second" }),
    ]

    const rewound = applyEvent(state({ messages }), {
      type: "thread.rewound",
      messageId: messages[2].id,
      fromOrdinal: messages[2].ordinal,
    })

    assert.deepEqual(
      rewound.messages.map((one) => one.content),
      ["first", "re: first"]
    )
  })

  it("is refetched, because lessons and artifacts went with those turns", () => {
    assert.ok(RELOAD_EVENTS.has("thread.rewound"))
  })
})

describe("message timestamps", () => {
  it("gives the clock alone for today, and the day once it isn't", () => {
    const now = new Date()
    const clock = (at: Date) =>
      at.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })

    // Midday today, so the assertion never straddles midnight.
    const today = new Date(now)
    today.setHours(12, 34, 0, 0)
    assert.equal(messageTime(today.toISOString()), clock(today))

    const earlier = new Date(now.getTime() - 3 * 24 * 60 * 60 * 1000)
    const weekday = earlier.toLocaleDateString([], { weekday: "long" })
    assert.equal(
      messageTime(earlier.toISOString()),
      `${weekday} ${clock(earlier)}`
    )

    // Past the week, the weekday stops locating it and the date takes over.
    const old = new Date(now.getTime() - 40 * 24 * 60 * 60 * 1000)
    assert.match(messageTime(old.toISOString()), /\d/)
    assert.ok(
      !messageTime(old.toISOString()).includes(
        old.toLocaleDateString([], { weekday: "long" })
      )
    )
  })
})
