import assert from "node:assert/strict"
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { after, describe, it } from "node:test"
import { openDb, type Db } from "../db/index.ts"
import { newId } from "../ids.ts"
import {
  listArtifactShowings,
  listArtifacts,
  listArtifactVersions,
  recordArtifactVersion,
  versionFile,
} from "../store/artifacts.ts"
import { createAttachment, getAttachment } from "../store/attachments.ts"
import {
  createLessonPlan,
  getLesson,
  setLessonStatus,
} from "../store/lessons.ts"
import { listMessages } from "../store/messages.ts"
import { listCheckResults, recordCheck } from "../store/teaching.ts"
import { createThread, getThread, setPointer } from "../store/threads.ts"
import {
  createWorkspace,
  getWorkspace,
  setRoadmap,
} from "../store/workspaces.ts"
import { ThreadHub } from "./hub.ts"
import { rewindThread } from "./rewind.ts"
import { AssistantTurn, appendUserMessage } from "./turn.ts"

const tmp = mkdtempSync(join(tmpdir(), "hekastos-rewind-"))
after(() => rmSync(tmp, { recursive: true, force: true }))

let counter = 0

interface Harness {
  db: Db
  hub: ThreadHub
  threadId: string
  workspaceId: string
  artifactsSrc: string
}

function harness(): Harness {
  const db = openDb(":memory:")
  const hub = new ThreadHub(db)
  const workspace = createWorkspace(db, { dir: join(tmp, `ws-${++counter}`) })
  const thread = createThread(db, {
    workspaceId: workspace.id,
    title: "Physics",
  })
  return {
    db,
    hub,
    threadId: thread.id,
    workspaceId: workspace.id,
    artifactsSrc: join(tmp, `artifacts-${counter}`),
  }
}

/**
 * One prompt end to end: the learner's message, whatever the tutor did with its
 * tools, and the reply. Exactly the shape the driver produces, because that is
 * what a rewind has to be able to undo.
 */
function exchange(
  h: Harness,
  text: string,
  during: (turnId: string) => void = () => {}
): { turnId: string; messageId: string } {
  const turnId = newId("turn")
  const message = appendUserMessage(h.db, h.hub, {
    threadId: h.threadId,
    text,
    turnId,
  })
  h.hub.emit(h.threadId, { type: "turn.start", turnId, prompt: text })

  const turn = new AssistantTurn(h.db, h.hub, { threadId: h.threadId, turnId })
  during(turnId)
  turn.delta("text", `re: ${text}`)
  turn.finish("complete")
  h.hub.emit(h.threadId, { type: "turn.end", turnId, reason: "complete" })

  return { turnId, messageId: message.id }
}

/** Writes the source the way the agent would, then registers the version. */
function publish(h: Harness, turnId: string, version: number): void {
  const file = versionFile(h.artifactsSrc, "physics", "waves", version)
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, "export default () => null\n")

  recordArtifactVersion(h.db, h.artifactsSrc, {
    threadId: h.threadId,
    topic: "physics",
    slug: "waves",
    version,
    title: "Waves",
    turnId,
  })
}

function startLesson(h: Harness, slug: string): string {
  const lesson = createLessonPlan(h.db, {
    workspaceId: h.workspaceId,
    slug,
    title: slug,
    points: [
      { id: `${slug}-1`, title: "One", brief: "", callbacks: [] },
      { id: `${slug}-2`, title: "Two", brief: "", callbacks: [] },
    ],
    checks: [],
  })
  setPointer(h.db, h.threadId, { lessonId: lesson.id, pointerIndex: 0 })
  setLessonStatus(h.db, lesson.id, "active")
  h.hub.emit(h.threadId, {
    type: "lesson.started",
    lessonId: lesson.id,
    slug: lesson.slug,
    title: lesson.title,
    pointCount: lesson.points.length,
  })
  return lesson.id
}

/** What `record_check` does: the row, and the event that announces it. */
function score(h: Harness, checkRef: string): void {
  const result = recordCheck(h.db, {
    threadId: h.threadId,
    lessonId: null,
    checkRef,
    verdict: "correct",
    score: 1,
    notes: null,
  })
  h.hub.emit(h.threadId, {
    type: "check.recorded",
    checkResultId: result.id,
    checkRef: result.checkRef,
    verdict: result.verdict,
    score: result.score,
  })
}

/** What `advance` does when the turn delivers a queue point. */
function deliverPoint(
  h: Harness,
  lessonId: string,
  pointerIndex: number
): void {
  setPointer(h.db, h.threadId, { pointerIndex })
  h.hub.emit(h.threadId, {
    type: "pointer.moved",
    lessonId,
    pointerIndex,
    pointId: null,
    kind: "point",
  })
}

const contents = (h: Harness) =>
  listMessages(h.db, h.threadId).messages.map((message) => message.content)

describe("rewinding a thread", () => {
  it("removes the edited message and everything after it", () => {
    const h = harness()
    exchange(h, "first")
    const second = exchange(h, "second")
    exchange(h, "third")

    const rewind = rewindThread(h.db, h.hub, {
      threadId: h.threadId,
      messageId: second.messageId,
    })

    assert.deepEqual(contents(h), ["first", "re: first"])
    assert.equal(rewind.fromOrdinal, 2)
    // second, its reply, third and its reply.
    assert.equal(rewind.removed, 4)
  })

  it("says so on the event log, without rewriting it", () => {
    const h = harness()
    exchange(h, "first")
    const second = exchange(h, "second")

    const before = h.hub.lastSeq(h.threadId)
    rewindThread(h.db, h.hub, {
      threadId: h.threadId,
      messageId: second.messageId,
    })

    // A client replaying from zero sees the whole history and then the entry
    // that removes its tail — the same fold a live client performed.
    const events = h.hub.replay(h.threadId, 0)
    assert.ok(events.some((frame) => frame.event.type === "turn.start"))

    const last = events.at(-1)
    assert.ok(last && last.event.type === "thread.rewound")
    assert.equal(last.event.fromOrdinal, 2)
    assert.equal(last.event.messageId, second.messageId)
    assert.ok(last.seq > before, "the log only ever grows")
  })

  it("refuses to rewind to anything but the learner's own message", () => {
    const h = harness()
    exchange(h, "first")
    const assistant = listMessages(h.db, h.threadId).messages[1]
    assert.ok(assistant)

    assert.throws(
      () =>
        rewindThread(h.db, h.hub, {
          threadId: h.threadId,
          messageId: assistant.id,
        }),
      /Only your own messages/
    )
    assert.throws(
      () =>
        rewindThread(h.db, h.hub, {
          threadId: h.threadId,
          messageId: "msg_nope",
        }),
      /No message/
    )
    assert.deepEqual(contents(h), ["first", "re: first"])
  })

  it("unpublishes versions the removed turns wrote, keeping the earlier ones", () => {
    const h = harness()
    const first = exchange(h, "first", (turnId) => publish(h, turnId, 1))
    const second = exchange(h, "second", (turnId) => publish(h, turnId, 2))

    rewindThread(h.db, h.hub, {
      threadId: h.threadId,
      messageId: second.messageId,
    })

    const artifact = listArtifacts(h.db, h.threadId)[0]
    assert.ok(artifact)
    assert.equal(artifact.currentVersion, 1, "v2 is no longer the artifact")
    assert.deepEqual(
      listArtifactVersions(h.db, artifact).map((version) => version.version),
      [1]
    )
    assert.deepEqual(
      listArtifactShowings(h.db, h.threadId).map((showing) => showing.turnId),
      [first.turnId],
      "the removed turn's panel binding goes with it"
    )
  })

  it("forgets an artifact whose every version was written by a removed turn", () => {
    const h = harness()
    exchange(h, "first")
    const second = exchange(h, "second", (turnId) => publish(h, turnId, 1))

    rewindThread(h.db, h.hub, {
      threadId: h.threadId,
      messageId: second.messageId,
    })

    assert.deepEqual(listArtifacts(h.db, h.threadId), [])
    assert.deepEqual(listArtifactShowings(h.db, h.threadId), [])
  })

  it("puts the queue pointer back where the surviving conversation left it", () => {
    const h = harness()
    let lessonId = ""
    exchange(h, "start", () => {
      lessonId = startLesson(h, "waves")
    })
    exchange(h, "go on", () => deliverPoint(h, lessonId, 1))
    const third = exchange(h, "and again", () => deliverPoint(h, lessonId, 2))

    rewindThread(h.db, h.hub, {
      threadId: h.threadId,
      messageId: third.messageId,
    })

    const thread = getThread(h.db, h.threadId)
    assert.equal(thread?.pointerIndex, 1)
    assert.equal(thread?.currentLessonId, lessonId)
    assert.equal(getLesson(h.db, lessonId)?.status, "active")
  })

  it("drops a lesson the removed turns planned, and the horizon they set", () => {
    const h = harness()
    exchange(h, "first", () => {
      setRoadmap(h.db, h.workspaceId, [
        { slug: "waves", title: "Waves", summary: null },
      ])
      h.hub.emit(h.threadId, {
        type: "roadmap.set",
        entries: [{ slug: "waves", title: "Waves", summary: null }],
      })
    })

    let lessonId = ""
    const second = exchange(h, "second", () => {
      setRoadmap(h.db, h.workspaceId, [
        { slug: "waves", title: "Waves", summary: null },
        { slug: "optics", title: "Optics", summary: null },
      ])
      h.hub.emit(h.threadId, {
        type: "roadmap.set",
        entries: [
          { slug: "waves", title: "Waves", summary: null },
          { slug: "optics", title: "Optics", summary: null },
        ],
      })
      lessonId = startLesson(h, "optics")
    })

    rewindThread(h.db, h.hub, {
      threadId: h.threadId,
      messageId: second.messageId,
    })

    assert.equal(getLesson(h.db, lessonId), null, "the plan went with its turn")
    assert.deepEqual(
      getWorkspace(h.db, h.workspaceId)?.roadmap.map((entry) => entry.slug),
      ["waves"]
    )
    const thread = getThread(h.db, h.threadId)
    assert.equal(thread?.currentLessonId, null)
    assert.equal(thread?.pointerIndex, 0)
  })

  it("keeps a lesson the surviving conversation is still in", () => {
    const h = harness()
    let lessonId = ""
    exchange(h, "start", () => {
      lessonId = startLesson(h, "waves")
    })
    const second = exchange(h, "second", () => deliverPoint(h, lessonId, 1))

    rewindThread(h.db, h.hub, {
      threadId: h.threadId,
      messageId: second.messageId,
    })

    assert.equal(getLesson(h.db, lessonId)?.status, "active")
    assert.equal(getThread(h.db, h.threadId)?.currentLessonId, lessonId)
  })

  it("unscores the answers the removed turns marked", () => {
    const h = harness()
    exchange(h, "first", () => score(h, "c1"))
    const second = exchange(h, "second", () => score(h, "c2"))

    rewindThread(h.db, h.hub, {
      threadId: h.threadId,
      messageId: second.messageId,
    })

    assert.deepEqual(
      listCheckResults(h.db, h.threadId).map((result) => result.checkRef),
      ["c1"]
    )
  })

  it("frees the edited message's files so the edit can send them again", () => {
    const h = harness()
    const attachment = createAttachment(h.db, {
      id: newId("attachment"),
      threadId: h.threadId,
      name: "working.jpeg",
      mimeType: "image/jpeg",
      size: 10,
      path: "attachments/working.jpeg",
    })
    const turnId = newId("turn")
    const message = appendUserMessage(h.db, h.hub, {
      threadId: h.threadId,
      text: "is this right?",
      turnId,
      attachments: [attachment],
    })
    assert.equal(getAttachment(h.db, attachment.id)?.messageId, message.id)

    rewindThread(h.db, h.hub, {
      threadId: h.threadId,
      messageId: message.id,
    })

    const freed = getAttachment(h.db, attachment.id)
    assert.ok(freed, "the upload outlives the message it was on")
    assert.equal(freed.messageId, null, "and can be claimed by the edit")
  })
})
