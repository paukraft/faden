import assert from "node:assert/strict"
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { after, describe, it } from "node:test"
import { openDb } from "../db/index.ts"
import {
  artifactNamespace,
  recordArtifactVersion,
  versionFile,
} from "./artifacts.ts"
import { createThread } from "./threads.ts"
import { createWorkspace } from "./workspaces.ts"

const tmp = mkdtempSync(join(tmpdir(), "faden-artifact-store-"))
after(() => rmSync(tmp, { recursive: true, force: true }))

let counter = 0

describe("artifact namespace", () => {
  function topic(db: ReturnType<typeof openDb>, dir: string) {
    const workspace = createWorkspace(db, { dir })
    const thread = createThread(db, {
      workspaceId: workspace.id,
      title: "Physics",
    })
    return { workspace, thread }
  }

  it("reads as the topic's own directory", () => {
    const db = openDb(":memory:")
    const { workspace } = topic(db, join(tmp, `root-${++counter}`, "physics"))
    assert.equal(artifactNamespace(db, workspace), "physics")
  })

  it("steps aside when another topic already publishes under that name", () => {
    const db = openDb(":memory:")
    const artifactsSrcDir = join(tmp, `src-${++counter}`)

    // Same basename, different roots — nothing stops two topics reading as
    // "physics", and the artifacts app has one directory of that name.
    const first = topic(db, join(tmp, `root-${counter}-a`, "physics"))
    const second = topic(db, join(tmp, `root-${counter}-b`, "physics"))

    const namespace = artifactNamespace(db, first.workspace)
    const source = versionFile(artifactsSrcDir, namespace, "wave-explorer", 1)
    mkdirSync(dirname(source), { recursive: true })
    writeFileSync(source, "export default () => null\n", "utf8")
    recordArtifactVersion(db, artifactsSrcDir, {
      threadId: first.thread.id,
      topic: namespace,
      slug: "wave-explorer",
      version: 1,
    })

    assert.equal(namespace, "physics")
    assert.equal(
      artifactNamespace(db, second.workspace),
      "physics-2",
      "sharing it would let one topic overwrite the other's v1.tsx"
    )
    // And the topic that took "physics" keeps it: the tutor is handed a path
    // before it writes, so a namespace that moved would break registration.
    assert.equal(artifactNamespace(db, first.workspace), "physics")
  })
})
