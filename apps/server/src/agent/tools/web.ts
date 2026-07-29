import { CiteParams, TOOL_NAMES } from "@workspace/contracts"
import {
  defineTool,
  type ToolDefinition,
} from "@earendil-works/pi-coding-agent"
import type { Db } from "../../db/index.ts"
import { citeSources, normalizeUrl } from "../../store/sources.ts"
import type { ThreadHub } from "../../threads/hub.ts"
import type { ToolContext } from "../piDriver.ts"

export interface WebToolDeps {
  db: Db
  hub: ThreadHub
}

/**
 * Citations: which pages a turn taught from.
 *
 * The tutor is the only one who knows which of the pages it opened the point
 * actually rests on, so it names them — but it is not trusted with the urls.
 * Every one is checked against what this turn's tools really returned, because
 * a model writing a plausible address from memory is exactly how a citation
 * becomes worse than none: a pill under a paragraph reads as evidence, and a
 * fabricated one is evidence of nothing pointing at a 404.
 */
export function webTools(
  deps: WebToolDeps,
  context: ToolContext
): ToolDefinition[] {
  const { db, hub } = deps
  const { threadId, getTurnId, fetchedUrls } = context

  const cite = defineTool({
    name: TOOL_NAMES.cite,
    label: "Cite sources",
    description:
      "Name the pages this turn taught from. They appear as pills under " +
      "your reply, so the learner can tell a fetched fact from the rest of " +
      "the course and go and read it themselves.\n\n" +
      "Call it once, after you have written the point, when the point rests " +
      "on something you searched for or fetched. Cite the pages the claim " +
      "actually came from — not everything you opened, and never a page you " +
      "did not retrieve this turn: urls are checked against what your tools " +
      "returned, and an invented one is refused.\n\n" +
      "Nothing to cite is the normal case. A point you taught from what you " +
      "already know has no sources, and pills under it would be a lie about " +
      "where it came from.",
    promptSnippet:
      "cite — name the pages this turn taught from, shown as pills under it",
    parameters: CiteParams,
    execute: async (_id, params) => {
      const turnId = getTurnId()
      if (!turnId) throw new Error("No turn in progress to cite sources in")

      const fetched = fetchedUrls()
      const entries: { url: string; title: string; host: string }[] = []
      const refused: string[] = []

      for (const source of params.sources) {
        const parsed = normalizeUrl(source.url)
        if (!parsed || !fetched.has(parsed.key)) {
          refused.push(source.url)
          continue
        }
        entries.push({
          url: parsed.url,
          title: source.title.trim() || parsed.url,
          host: parsed.host,
        })
      }

      if (refused.length > 0) {
        throw new Error(
          `Not retrieved this turn, so not citable: ${refused.join(", ")}. ` +
            `Cite a url exactly as a search or fetch result gave it to you, ` +
            `or fetch the page first.`
        )
      }

      const sources = citeSources(db, { threadId, turnId, entries })

      hub.emit(threadId, {
        type: "source.cited",
        turnId,
        sources: sources.map(({ url, title, host }) => ({ url, title, host })),
      })

      return {
        content: [
          {
            type: "text" as const,
            text:
              `Cited ${sources.length} source${sources.length === 1 ? "" : "s"}` +
              ` under this turn: ${sources.map((s) => s.host).join(", ")}. ` +
              `They are on screen — say nothing further about them.`,
          },
        ],
        details: {},
      }
    },
  })

  return [cite]
}
