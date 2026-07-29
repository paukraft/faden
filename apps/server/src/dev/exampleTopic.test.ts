import assert from "node:assert/strict"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { after, describe, it } from "node:test"
import { openDb } from "../db/index.ts"
import { listArtifactVersions, listArtifacts } from "../store/artifacts.ts"
import { listMessages } from "../store/messages.ts"
import { getThread } from "../store/threads.ts"
import { listTopics } from "../store/topics.ts"
import { ThreadHub } from "../threads/hub.ts"
import { seedExampleTopic } from "./exampleTopic.ts"

const tmp = mkdtempSync(join(tmpdir(), "faden-example-"))
after(() => rmSync(tmp, { recursive: true, force: true }))

/**
 * The example is the interface's reference shape, so it has to stay loadable.
 * Its artifacts are files in the artifacts app that nothing else imports —
 * exactly the kind of thing a tidy-up deletes without noticing.
 */
function seed() {
  const db = openDb(":memory:")
  const { threadId } = seedExampleTopic({
    db,
    hub: new ThreadHub(db),
    workspacesDir: tmp,
    artifactsBaseDir: resolve(
      import.meta.dirname,
      "../../../artifacts/src/base"
    ),
    artifactBaseUrl: "http://localhost:4819",
  })
  return { db, threadId }
}

describe("the example topic", () => {
  it("lands mid-lesson, with the pointer parked on F = m·a", () => {
    const { db, threadId } = seed()

    const [topic] = listTopics(db)
    assert.equal(topic?.title, "Physics (example)")
    assert.equal(topic?.lessonNumber, 2)
    assert.equal(topic?.lessonCount, 4)
    // Five points from the finished lesson, two into the current one.
    assert.equal(topic?.pointsDone, 7)
    assert.match(topic?.description ?? "", /intuition first/)
    assert.match(topic?.goal ?? "", /Intuition first/)

    assert.equal(getThread(db, threadId)?.pointerIndex, 2)
  })

  it("binds each artifact to the reply that published it", () => {
    const { db, threadId } = seed()

    const artifacts = listArtifacts(db, threadId)
    assert.deepEqual(artifacts.map((artifact) => artifact.slug).sort(), [
      "mass-vs-weight",
      "same-push-two-masses",
      "turning-is-accelerating",
    ])

    const { messages } = listMessages(db, threadId, { limit: 100 })
    for (const artifact of artifacts) {
      const [version] = listArtifactVersions(db, artifact)
      const owner = messages.find(
        (message) => message.turnId === version?.turnId
      )
      assert.ok(owner, `${artifact.slug} belongs to no turn`)
      assert.ok(artifact.hint, `${artifact.slug} has no hint for the panel`)
    }
  })

  it("names every detour and leaves the pointer where it was", () => {
    const { db, threadId } = seed()
    const { messages } = listMessages(db, threadId, { limit: 100 })

    const tangents = messages.filter((message) => message.kind === "tangent")
    assert.deepEqual(
      tangents.map((message) => message.label),
      ["Is slowing down acceleration too?", "Does a scale lie on the moon?"]
    )
    // A detour serves no queue item; giving it one would list it twice.
    assert.deepEqual(
      tangents.map((message) => message.pointId),
      [null, null]
    )
  })

  it("comes back identical when re-run", () => {
    const db = openDb(":memory:")
    const hub = new ThreadHub(db)
    const options = {
      db,
      hub,
      workspacesDir: tmp,
      artifactsBaseDir: resolve(
        import.meta.dirname,
        "../../../artifacts/src/base"
      ),
      artifactBaseUrl: "http://localhost:4819",
    }

    const first = seedExampleTopic(options)
    const second = seedExampleTopic(options)

    // A fixture that doubles on a second run is worse than no fixture.
    assert.equal(listTopics(db).length, 1)
    assert.notEqual(first.threadId, second.threadId)
    assert.equal(
      listMessages(db, second.threadId, { limit: 100 }).messages.length,
      16
    )
  })
})
