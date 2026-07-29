import assert from "node:assert/strict"
import { describe, it } from "node:test"
import type { ToolDefinition } from "@earendil-works/pi-coding-agent"
import { openDb } from "../../db/index.ts"
import { listSources } from "../../store/sources.ts"
import { createThread } from "../../store/threads.ts"
import { createWorkspace } from "../../store/workspaces.ts"
import { ThreadHub } from "../../threads/hub.ts"
import { webTools } from "./web.ts"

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

function fixture(fetched: string[] = []) {
  const db = openDb(":memory:")
  const hub = new ThreadHub(db)
  const workspace = createWorkspace(db, { dir: `/tmp/faden-web-${++counter}` })
  const thread = createThread(db, {
    workspaceId: workspace.id,
    title: "Orbits",
  })

  const tools = webTools(
    { db, hub },
    {
      threadId: thread.id,
      getTurn: () => null,
      tagTurn: () => {},
      getTurnId: () => "trn_1",
      fetchedUrls: () => new Set(fetched),
    }
  )

  return { db, threadId: thread.id, cite: tools.find((t) => t.name === "cite") }
}

describe("cite", () => {
  it("records what the turn fetched, with its host", async () => {
    const { db, threadId, cite } = fixture(["https://science.nasa.gov/webb"])

    await call(cite, {
      sources: [
        { url: "https://science.nasa.gov/webb", title: "Webb, at NASA" },
      ],
    })

    assert.deepEqual(
      listSources(db, threadId).map((source) => ({
        turnId: source.turnId,
        url: source.url,
        title: source.title,
        host: source.host,
      })),
      [
        {
          turnId: "trn_1",
          url: "https://science.nasa.gov/webb",
          title: "Webb, at NASA",
          host: "science.nasa.gov",
        },
      ]
    )
  })

  it("matches a url the model retyped with a fragment or trailing slash", async () => {
    const { db, threadId, cite } = fixture(["https://phys.org/news/jwst"])

    await call(cite, {
      sources: [
        { url: "https://www.PHYS.org/news/jwst/#abstract", title: "JWST" },
      ],
    })

    const [source] = listSources(db, threadId)
    // The fragment and the trailing slash go; the hostname it was given stays,
    // because some hosts only answer at `www.`.
    assert.equal(source?.url, "https://www.phys.org/news/jwst")
    assert.equal(source?.host, "phys.org")
  })

  it("refuses a page this turn never retrieved", async () => {
    const { db, threadId, cite } = fixture(["https://phys.org/news/jwst"])

    await assert.rejects(
      call(cite, {
        sources: [
          { url: "https://phys.org/news/jwst", title: "JWST" },
          { url: "https://example.com/invented", title: "Invented" },
        ],
      }),
      /example\.com\/invented/
    )

    // All or nothing: a call that named a page the tutor did not open is a
    // call to make again, not one to half-apply.
    assert.deepEqual(listSources(db, threadId), [])
  })

  it("keeps the later title when a page is cited twice", async () => {
    const { db, threadId, cite } = fixture(["https://phys.org/news/jwst"])

    await call(cite, {
      sources: [{ url: "https://phys.org/news/jwst", title: "phys.org" }],
    })
    await call(cite, {
      sources: [
        { url: "https://phys.org/news/jwst", title: "JWST sees a filament" },
      ],
    })

    const sources = listSources(db, threadId)
    assert.equal(sources.length, 1)
    assert.equal(sources[0]?.title, "JWST sees a filament")
  })
})
