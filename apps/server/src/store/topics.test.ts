import assert from "node:assert/strict"
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join, resolve } from "node:path"
import { after, describe, it } from "node:test"
import { openDb } from "../db/index.ts"
import { recordArtifactVersion, versionFile } from "./artifacts.ts"
import { createLessonPlan, setLessonStatus } from "./lessons.ts"
import { createThread, setPiSessionPath, setPointer } from "./threads.ts"
import {
  createTopic,
  deleteTopic,
  getTopic,
  listTopics,
  readGoal,
} from "./topics.ts"
import { createWorkspace, setRoadmap } from "./workspaces.ts"

const tmp = mkdtempSync(join(tmpdir(), "hekastos-topics-"))
after(() => rmSync(tmp, { recursive: true, force: true }))

let counter = 0
const workspacesDir = () => {
  const dir = join(tmp, `ws-root-${++counter}`)
  mkdirSync(dir, { recursive: true })
  return dir
}

describe("creating a topic", () => {
  it("makes the directory, the mission and the thread in one go", () => {
    const db = openDb(":memory:")
    const root = workspacesDir()

    const topic = createTopic(db, {
      title: "Music theory",
      workspacesDir: root,
    })

    assert.equal(topic.title, "Music theory")
    assert.equal(topic.lessonCount, 0)
    assert.equal(topic.lessonNumber, null)

    const mission = readFileSync(
      resolve(root, "music-theory", "MISSION.md"),
      "utf8"
    )
    assert.match(mission, /^# Music theory/)

    // The detail call is what the screen loads, so it must work on a topic
    // that has nothing in it yet.
    const detail = getTopic(db, topic.id)
    assert.deepEqual(detail?.roadmap, [])
    assert.deepEqual(detail?.lessons, [])
  })

  it("leaves the mission's prompts out of the goal", () => {
    const db = openDb(":memory:")
    const root = workspacesDir()
    const topic = createTopic(db, { title: "Spanish", workspacesDir: root })

    // The stub is headings and HTML comments. A learner should see no goal at
    // all rather than a note the tutor wrote to itself.
    assert.equal(topic.goal, null)

    writeFileSync(
      resolve(root, "spanish", "MISSION.md"),
      "# Spanish\n\n## Why\n\nTo talk to my in-laws.\n",
      "utf8"
    )
    assert.equal(readGoal(resolve(root, "spanish")), "To talk to my in-laws.")
  })
})

describe("deleting a topic", () => {
  it("takes the notes, the session and the artifact sources with it", () => {
    const db = openDb(":memory:")
    const root = workspacesDir()
    const artifactsSrcDir = join(tmp, `artifacts-${++counter}`)
    const topic = createTopic(db, { title: "Spanish", workspacesDir: root })

    const sessionDir = join(tmp, `pi-${counter}`)
    mkdirSync(sessionDir, { recursive: true })
    writeFileSync(join(sessionDir, "session.jsonl"), "{}", "utf8")
    setPiSessionPath(db, topic.id, sessionDir)

    const source = versionFile(artifactsSrcDir, "spanish", "conjugator", 1)
    mkdirSync(dirname(source), { recursive: true })
    writeFileSync(source, "export default () => null\n", "utf8")
    recordArtifactVersion(db, artifactsSrcDir, {
      threadId: topic.id,
      topic: "spanish",
      slug: "conjugator",
      version: 1,
    })

    assert.equal(deleteTopic(db, topic.id, { artifactsSrcDir }), true)

    assert.deepEqual(listTopics(db), [])
    assert.equal(getTopic(db, topic.id), null)
    assert.equal(existsSync(resolve(root, "spanish")), false)
    assert.equal(existsSync(sessionDir), false)
    assert.equal(existsSync(resolve(artifactsSrcDir, "spanish")), false)
  })

  it("is not an error to delete what is already gone", () => {
    const db = openDb(":memory:")
    const artifactsSrcDir = join(tmp, `artifacts-${++counter}`)
    const topic = createTopic(db, {
      title: "Music theory",
      workspacesDir: workspacesDir(),
    })

    assert.equal(deleteTopic(db, topic.id, { artifactsSrcDir }), true)
    assert.equal(deleteTopic(db, topic.id, { artifactsSrcDir }), false)
  })
})

describe("topic summary", () => {
  function fixture() {
    const db = openDb(":memory:")
    const dir = join(tmp, `ws-${++counter}`)
    mkdirSync(dir, { recursive: true })
    const workspace = createWorkspace(db, { dir, title: "Physics" })
    const thread = createThread(db, {
      workspaceId: workspace.id,
      title: "Physics",
    })
    return { db, workspace, thread }
  }

  it("counts position in the roadmap, not a fraction of it", () => {
    const { db, workspace, thread } = fixture()

    setRoadmap(db, workspace.id, [
      { slug: "01-motion", title: "Motion", summary: null },
      { slug: "02-forces", title: "Forces", summary: null },
      { slug: "03-energy", title: "Energy", summary: null },
    ])

    const motion = createLessonPlan(db, {
      workspaceId: workspace.id,
      slug: "01-motion",
      title: "Motion",
      points: [
        { id: "a", title: "A", brief: "", callbacks: [] },
        { id: "b", title: "B", brief: "", callbacks: [] },
      ],
      checks: [],
    })
    setLessonStatus(db, motion.id, "done")

    const forces = createLessonPlan(db, {
      workspaceId: workspace.id,
      slug: "02-forces",
      title: "Forces",
      points: [
        { id: "c", title: "C", brief: "", callbacks: [] },
        { id: "d", title: "D", brief: "", callbacks: [] },
      ],
      checks: [],
    })
    setLessonStatus(db, forces.id, "active")
    setPointer(db, thread.id, { lessonId: forces.id, pointerIndex: 1 })

    const [topic] = listTopics(db)
    assert.equal(topic?.lessonNumber, 2)
    assert.equal(topic?.lessonCount, 3, "the horizon is the roadmap's length")
    // Two from the finished lesson, plus one delivered in the current one.
    // Never a denominator: only the lesson being taught has points at all.
    assert.equal(topic?.pointsDone, 3)
  })

  it("still says where you are when a lesson was improvised", () => {
    const { db, workspace, thread } = fixture()
    setRoadmap(db, workspace.id, [
      { slug: "01-motion", title: "Motion", summary: null },
    ])

    const detour = createLessonPlan(db, {
      workspaceId: workspace.id,
      slug: "99-trigonometry",
      title: "Trigonometry, just in time",
      points: [{ id: "sin", title: "sin", brief: "", callbacks: [] }],
      checks: [],
    })
    setPointer(db, thread.id, { lessonId: detour.id, pointerIndex: 0 })

    const [topic] = listTopics(db)
    assert.equal(topic?.lessonNumber, 1, "falls back to lessons finished + 1")
    assert.equal(topic?.lessonCount, 1)
  })

  it("orders lessons by the roadmap, with improvised ones last", () => {
    const { db, workspace } = fixture()
    setRoadmap(db, workspace.id, [
      { slug: "01-motion", title: "Motion", summary: null },
      { slug: "02-forces", title: "Forces", summary: null },
    ])

    for (const slug of ["02-forces", "99-detour", "01-motion"]) {
      createLessonPlan(db, {
        workspaceId: workspace.id,
        slug,
        title: slug,
        points: [],
        checks: [],
      })
    }

    const detail = getTopic(db, listTopics(db)[0]!.id)
    assert.deepEqual(
      detail?.lessons.map((lesson) => lesson.slug).slice(0, 2),
      ["01-motion", "02-forces"],
      "listLessons sorts by slug; the roadmap has to win"
    )
  })
})
