import assert from "node:assert/strict"
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join, resolve } from "node:path"
import { after, describe, it } from "node:test"
import type { ToolDefinition } from "@earendil-works/pi-coding-agent"
import { openDb } from "../../db/index.ts"
import {
  getArtifactBySlug,
  listArtifactShowings,
  listArtifactVersions,
  versionFile,
} from "../../store/artifacts.ts"
import { createThread } from "../../store/threads.ts"
import { createWorkspace } from "../../store/workspaces.ts"
import { ThreadHub } from "../../threads/hub.ts"
import { AssistantTurn } from "../../threads/turn.ts"
import { artifactTools } from "./artifacts.ts"

const tmp = mkdtempSync(join(tmpdir(), "faden-artifacts-"))
after(() => rmSync(tmp, { recursive: true, force: true }))

let counter = 0

async function call(
  tool: ToolDefinition | undefined,
  params: unknown
): Promise<string> {
  assert.ok(tool, "tool not registered")
  const result = await tool.execute(
    `call_${++counter}`,
    params as never,
    undefined,
    undefined,
    {} as never
  )
  return result.content
    .map((part) => (part.type === "text" ? part.text : ""))
    .join("")
}

function fixture(
  options: { artifactsSrcDir?: string; artifactsBaseDir?: string } = {}
) {
  const db = openDb(":memory:")
  const hub = new ThreadHub(db)
  // Workspace directory basename becomes the artifact topic namespace.
  const workspace = createWorkspace(db, {
    dir: join(tmp, `physics-${++counter}`),
  })
  const thread = createThread(db, {
    workspaceId: workspace.id,
    title: "Physics",
  })
  const artifactsSrcDir = options.artifactsSrcDir ?? join(tmp, `src-${counter}`)
  const artifactsBaseDir =
    options.artifactsBaseDir ?? join(tmp, `base-${counter}`)
  const topic = `physics-${counter}`

  const state: { turn: AssistantTurn | null; turnId: string | null } = {
    turn: null,
    turnId: null,
  }

  const tools = artifactTools(
    {
      db,
      hub,
      artifactsSrcDir,
      artifactsBaseDir,
      artifactBaseUrl: "http://localhost:4819",
    },
    {
      threadId: thread.id,
      getTurn: () => state.turn,
      tagTurn: () => {},
      getTurnId: () => state.turnId,
      fetchedUrls: () => new Set<string>(),
    }
  )

  /** Stands in for the agent writing the component with its file tools. */
  const writeSource = (
    slug: string,
    version: number,
    body = "export default () => null"
  ) => {
    const file = versionFile(artifactsSrcDir, topic, slug, version)
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(file, body, "utf8")
    return file
  }

  const beginTurn = (turnId: string) => {
    state.turnId = turnId
    state.turn = new AssistantTurn(db, hub, { threadId: thread.id, turnId })
  }

  return {
    db,
    hub,
    threadId: thread.id,
    topic,
    artifactsSrcDir,
    artifactsBaseDir,
    writeSource,
    beginTurn,
    byName: (name: string) => tools.find((t) => t.name === name),
  }
}

describe("artifact_path", () => {
  it("tells the agent exactly where to write", async () => {
    const f = fixture()
    f.beginTurn("trn_1")
    const reply = await call(f.byName("artifact_path"), {
      slug: "wave-explorer",
      version: 1,
    })
    assert.match(reply, /wave-explorer/)
    assert.match(reply, /v1\.tsx/)
    assert.match(reply, new RegExp(f.topic))
  })
})

describe("register_artifact", () => {
  it("refuses to publish a version that was never written", async () => {
    const f = fixture()
    f.beginTurn("trn_1")
    await assert.rejects(
      call(f.byName("register_artifact"), { slug: "ghost", version: 1 }),
      /No source file/,
      "registering without writing must fail loudly, not create a broken panel"
    )
  })

  it("publishes a written version and emits a usable URL", async () => {
    const f = fixture()
    const created: { slug: string; url: string; turnId: string | null }[] = []
    f.hub.subscribe(f.threadId, (frame) => {
      if (frame.event.type === "artifact.created") {
        created.push({
          slug: frame.event.slug,
          url: frame.event.url,
          turnId: frame.event.turnId,
        })
      }
    })

    f.beginTurn("trn_1")
    f.writeSource("wave-explorer", 1)
    const reply = await call(f.byName("register_artifact"), {
      slug: "wave-explorer",
      version: 1,
      title: "Wave explorer",
    })

    assert.match(reply, /v1/)
    assert.equal(created.length, 1)
    assert.equal(
      created[0]?.url,
      `http://localhost:4819/a/${f.topic}/wave-explorer/v1`
    )
    assert.equal(created[0]?.turnId, "trn_1")
  })

  it("refuses a version that breaks a rule the guide states", async () => {
    const f = fixture()
    f.beginTurn("trn_1")
    f.writeSource(
      "wave-explorer",
      1,
      `import { useState } from "react"
export default function WaveExplorer() {
  const [speed, setSpeed] = useState(0)
  return <Slider label="Speed" value={speed} min={0} max={9} onChange={setSpeed} />
}`
    )

    await assert.rejects(
      call(f.byName("register_artifact"), {
        slug: "wave-explorer",
        version: 1,
      }),
      /own minimum/,
      "a checkable rule must stop the version, not reach the learner"
    )
    assert.equal(getArtifactBySlug(f.db, f.threadId, "wave-explorer"), null)
  })

  it("versions across turns and binds each version to its turn", async () => {
    const f = fixture()
    f.beginTurn("trn_1")
    f.writeSource("wave-explorer", 1)
    await call(f.byName("register_artifact"), {
      slug: "wave-explorer",
      version: 1,
      title: "Wave explorer",
    })

    // A later turn — the "make the wave faster" case.
    f.beginTurn("trn_2")
    f.writeSource("wave-explorer", 2)
    await call(f.byName("register_artifact"), {
      slug: "wave-explorer",
      version: 2,
      changeNote: "faster wave",
    })

    const artifact = getArtifactBySlug(f.db, f.threadId, "wave-explorer")
    assert.equal(artifact?.currentVersion, 2)
    assert.equal(artifact?.title, "Wave explorer", "title survives a revision")

    // This is what lets an older message reopen the artifact as it was then.
    assert.deepEqual(
      listArtifactVersions(f.db, artifact!).map((v) => v.turnId),
      ["trn_1", "trn_2"]
    )
  })

  it("rejects a version that would overwrite a published one", async () => {
    const f = fixture()
    f.beginTurn("trn_1")
    f.writeSource("wave-explorer", 1)
    await call(f.byName("register_artifact"), {
      slug: "wave-explorer",
      version: 1,
    })

    // Re-registering v1 would mean an older message silently changes.
    f.beginTurn("trn_2")
    await assert.rejects(
      call(f.byName("register_artifact"), {
        slug: "wave-explorer",
        version: 1,
      }),
      /Expected version 2/
    )

    // Skipping ahead is refused too — versions are a sequence, not a label.
    f.writeSource("wave-explorer", 5)
    await assert.rejects(
      call(f.byName("register_artifact"), {
        slug: "wave-explorer",
        version: 5,
      }),
      /Expected version 2/
    )
  })

  it("normalises the slug the agent chose", async () => {
    const f = fixture()
    f.beginTurn("trn_1")
    f.writeSource("Wave Explorer!!", 1)
    await call(f.byName("register_artifact"), {
      slug: "Wave Explorer!!",
      version: 1,
    })
    assert.ok(getArtifactBySlug(f.db, f.threadId, "wave-explorer"))
  })
})

describe("show_artifact", () => {
  const publish = async (
    f: ReturnType<typeof fixture>,
    slug: string,
    version: number
  ) => {
    f.writeSource(slug, version)
    await call(f.byName("register_artifact"), { slug, version })
  }

  it("shows an earlier artifact on a later turn, without a new version", async () => {
    const f = fixture()
    f.beginTurn("trn_1")
    await publish(f, "wave-explorer", 1)

    // Two turns later the tutor is still teaching with it. Republishing to get
    // it back on screen would bury the real revisions and reset the panel.
    f.beginTurn("trn_3")
    const reply = await call(f.byName("show_artifact"), {
      slug: "wave-explorer",
    })
    assert.match(reply, /v1/)

    const artifact = getArtifactBySlug(f.db, f.threadId, "wave-explorer")
    assert.equal(artifact?.currentVersion, 1, "showing is not publishing")
    assert.deepEqual(
      listArtifactShowings(f.db, f.threadId).map((s) => [s.turnId, s.version]),
      [
        ["trn_1", 1],
        ["trn_3", 1],
      ]
    )
  })

  it("defaults to the latest version and pins the one asked for", async () => {
    const f = fixture()
    f.beginTurn("trn_1")
    await publish(f, "wave-explorer", 1)
    f.beginTurn("trn_2")
    await publish(f, "wave-explorer", 2)

    f.beginTurn("trn_3")
    await call(f.byName("show_artifact"), { slug: "wave-explorer" })

    // Deliberately pointing back at the earlier figure — "compare it with the
    // one from before" is a real move, and the version is what carries it.
    f.beginTurn("trn_4")
    await call(f.byName("show_artifact"), {
      slug: "wave-explorer",
      version: 1,
    })

    assert.deepEqual(
      listArtifactShowings(f.db, f.threadId).map((s) => [s.turnId, s.version]),
      [
        ["trn_1", 1],
        ["trn_2", 2],
        ["trn_3", 2],
        ["trn_4", 1],
      ]
    )
  })

  it("refuses an artifact or version that was never published", async () => {
    const f = fixture()
    f.beginTurn("trn_1")
    await publish(f, "wave-explorer", 1)

    f.beginTurn("trn_2")
    await assert.rejects(
      call(f.byName("show_artifact"), { slug: "ghost" }),
      /No artifact/
    )
    await assert.rejects(
      call(f.byName("show_artifact"), { slug: "wave-explorer", version: 7 }),
      /no version 7/
    )
  })

  it("emits the event that puts it in the panel", async () => {
    const f = fixture()
    const shown: { path: string; turnId: string | null }[] = []
    f.hub.subscribe(f.threadId, (frame) => {
      if (frame.event.type === "artifact.shown") {
        shown.push({ path: frame.event.path, turnId: frame.event.turnId })
      }
    })

    f.beginTurn("trn_1")
    await publish(f, "wave-explorer", 1)
    f.beginTurn("trn_2")
    await call(f.byName("show_artifact"), { slug: "wave-explorer" })

    assert.deepEqual(shown, [
      { path: `${f.topic}/wave-explorer/v1`, turnId: "trn_2" },
    ])
  })
})

describe("artifact_path", () => {
  it("gives absolute paths", async () => {
    const f = fixture()
    const reply = await call(f.byName("artifact_path"), {
      slug: "wave-explorer",
      version: 1,
    })

    // The agent's working directory is the learner's workspace, which need not
    // be anywhere near this repository — a relative path sent it hunting the
    // filesystem and burning the turn on `find`.
    assert.match(reply, /AGENTS\.md/)
    assert.match(reply, /typecheck/)
    for (const line of reply.split("\n")) {
      const path = line.match(/\s(\/\S+)/)?.[1]
      if (path) assert.ok(path.startsWith("/"), `not absolute: ${path}`)
    }
  })

  it("surveys the real app: neighbours, the kit and the design system", async () => {
    // Against the actual artifacts app rather than a temp directory, because
    // the thing being tested is that the agent is handed what is really there.
    // A hand-written list in the guide was stale within a week — it named
    // twelve components when there were seventeen.
    const f = fixture({
      artifactsSrcDir: resolve(
        import.meta.dirname,
        "../../../../artifacts/src/instance"
      ),
      artifactsBaseDir: resolve(
        import.meta.dirname,
        "../../../../artifacts/src/base"
      ),
    })
    const reply = await call(f.byName("artifact_path"), {
      slug: "something-new",
      version: 1,
    })

    // The base tree, by shape: it ships with Faden, so it is there in a
    // checkout that has taught nothing — which the instance tree is not, and
    // asserting on that would be a test of what this machine has been taught.
    assert.match(
      reply,
      /\n {2}[a-z0-9-]+\/v\d+\.tsx/,
      "the reference set is listed"
    )
    assert.match(
      reply,
      /never write into that tree/,
      "base is marked read-only"
    )
    assert.match(reply, /Canvas/, "the kit's exports are listed")
    assert.match(reply, /tooltip/, "design-system components are listed")
  })

  it("lists published versions as off-limits", async () => {
    const f = fixture()
    f.beginTurn("trn_1")
    f.writeSource("wave-explorer", 1)
    await call(f.byName("register_artifact"), {
      slug: "wave-explorer",
      version: 1,
    })

    const reply = await call(f.byName("artifact_path"), {
      slug: "wave-explorer",
      version: 2,
    })
    // Overwriting v1 would silently rewrite history in every older message
    // that still renders it.
    assert.match(reply, /v1:/)
    assert.match(reply, /never edit these/)
  })
})
