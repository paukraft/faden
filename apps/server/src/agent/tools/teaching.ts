import {
  ADVANCING_KINDS,
  AdvanceParams,
  ClearWatchItemParams,
  FlagWatchItemParams,
  RecordCheckParams,
  SearchHistoryParams,
  TOOL_NAMES,
  type MessageKind,
} from "@workspace/contracts"
import {
  defineTool,
  type ToolDefinition,
} from "@earendil-works/pi-coding-agent"
import type { Db } from "../../db/index.ts"
import { getLesson } from "../../store/lessons.ts"
import { searchMessages } from "../../store/messages.ts"
import {
  clearWatchItem,
  flagWatchItem,
  recordCheck,
} from "../../store/teaching.ts"
import { getThread, setPointer } from "../../store/threads.ts"
import type { ThreadHub } from "../../threads/hub.ts"
import type { ToolContext } from "../piDriver.ts"

export interface TeachingToolDeps {
  db: Db
  hub: ThreadHub
}

const ok = (text: string) => ({
  content: [{ type: "text" as const, text }],
  details: {},
})

/**
 * The tools that turn teaching from a prose convention into state.
 *
 * The `/dev/learn` course worked, but everything structural about it lived in the
 * model's head: the queue position, the score table, the list of recurring slips.
 * That is what compaction kept eating. These tools move each of those into the
 * database, where a tangent cannot lose them.
 */
export function teachingTools(
  deps: TeachingToolDeps,
  context: ToolContext
): ToolDefinition[] {
  const { db, hub } = deps
  const { threadId, tagTurn } = context

  const advance = defineTool({
    name: TOOL_NAMES.advance,
    label: "Advance",
    description:
      "Declare what this turn is doing, and move the lesson pointer when " +
      "delivering queue material. Call this once per turn, before writing " +
      "your reply. Answering an off-queue question is a 'tangent' and must " +
      "not move the pointer — the learner's place is kept for you, so you " +
      "never have to remember where you were.\n\n" +
      "Name the turn with `label`. That name is how the learner finds this " +
      "moment again months later; an unnamed tangent is unreachable.",
    promptSnippet:
      "advance — declare turn kind (point/check/tangent/verdict/drill/...)",
    parameters: AdvanceParams,
    execute: async (_id, params) => {
      const kind = params.kind as MessageKind
      // Tags this message and any later ones in the same turn: `advance` runs
      // during the tool-call message, but the tag belongs on the prose.
      tagTurn({
        kind,
        pointId: params.pointId ?? null,
        label: params.label?.trim() || null,
      })

      if (!ADVANCING_KINDS.includes(kind)) {
        return ok(
          `Recorded this turn as "${kind}". The pointer stays where it was.`
        )
      }

      const thread = getThread(db, threadId)
      if (!thread) throw new Error(`Unknown thread: ${threadId}`)

      const lesson = thread.currentLessonId
        ? getLesson(db, thread.currentLessonId)
        : null

      // Clamp to the queue: a model that miscounts must not run off the end.
      const limit = lesson ? lesson.points.length : Number.MAX_SAFE_INTEGER
      const next = Math.min(thread.pointerIndex + 1, limit)

      setPointer(db, threadId, { pointerIndex: next })
      hub.emit(threadId, {
        type: "pointer.moved",
        lessonId: thread.currentLessonId,
        pointerIndex: next,
        pointId: params.pointId ?? null,
        kind,
      })

      const remaining = lesson ? Math.max(lesson.points.length - next, 0) : null
      return ok(
        remaining === null
          ? `Pointer at ${next}.`
          : `Pointer at ${next} of ${lesson?.points.length}. ` +
              `${remaining} point(s) left.`
      )
    },
  })

  const recordCheckTool = defineTool({
    name: TOOL_NAMES.recordCheck,
    label: "Record check",
    description:
      "Score the learner's answer to a check question. Recorded as data so " +
      "the learning record's score table is assembled rather than rewritten, " +
      "and so this check can come back later as spaced repetition.",
    promptSnippet: "record_check — score an answer (correct/partial/wrong)",
    parameters: RecordCheckParams,
    execute: async (_id, params) => {
      const thread = getThread(db, threadId)
      if (!thread) throw new Error(`Unknown thread: ${threadId}`)

      const result = recordCheck(db, {
        threadId,
        lessonId: thread.currentLessonId,
        checkRef: params.checkRef,
        verdict: params.verdict,
        score: params.score,
        notes: params.notes ?? null,
      })

      hub.emit(threadId, {
        type: "check.recorded",
        checkResultId: result.id,
        checkRef: result.checkRef,
        verdict: result.verdict,
        score: result.score,
      })

      return ok(
        `Recorded ${params.checkRef}: ${params.verdict} (${result.score}).`
      )
    },
  })

  const flagWatch = defineTool({
    name: TOOL_NAMES.flagWatchItem,
    label: "Flag watch item",
    description:
      "Flag a recurring slip to re-check in later lessons. Reuse the exact " +
      "same skill string when the same slip returns so the count builds up — " +
      "a mistake that keeps coming back should announce itself rather than " +
      "depend on you noticing.",
    promptSnippet: "flag_watch_item — record a recurring mistake to re-check",
    parameters: FlagWatchItemParams,
    execute: async (_id, params) => {
      const thread = getThread(db, threadId)
      if (!thread) throw new Error(`Unknown thread: ${threadId}`)

      const item = flagWatchItem(db, {
        workspaceId: thread.workspaceId,
        skill: params.skill,
        note: params.note,
      })

      hub.emit(threadId, {
        type: "watch.flagged",
        watchItemId: item.id,
        skill: item.skill,
        note: item.note,
        hits: item.hits,
      })

      return ok(
        item.hits > 1
          ? `"${item.skill}" has now slipped ${item.hits} times — worth ` +
              `addressing directly rather than in passing.`
          : `Flagged "${item.skill}".`
      )
    },
  })

  const clearWatch = defineTool({
    name: TOOL_NAMES.clearWatchItem,
    label: "Clear watch item",
    description:
      "Mark a watched skill as cleared, once the learner has demonstrated it " +
      "reliably rather than once.",
    parameters: ClearWatchItemParams,
    execute: async (_id, params) => {
      const thread = getThread(db, threadId)
      if (!thread) throw new Error(`Unknown thread: ${threadId}`)
      clearWatchItem(db, thread.workspaceId, params.skill)
      return ok(`Cleared "${params.skill}".`)
    },
  })

  const searchHistory = defineTool({
    name: TOOL_NAMES.searchHistory,
    label: "Search history",
    description:
      "Search this conversation's older turns — the part no longer in your " +
      "context. This thread runs for the whole topic and is far longer than " +
      "any context window, so when the learner refers back to something you " +
      "cannot see, retrieve it here instead of guessing or asking them to repeat.",
    promptSnippet: "search_history — retrieve older turns from this thread",
    parameters: SearchHistoryParams,
    execute: async (_id, params) => {
      const hits = searchMessages(
        db,
        threadId,
        params.query,
        params.limit ?? 10
      )
      if (hits.length === 0) {
        return ok(`No earlier turns match "${params.query}".`)
      }

      const rendered = hits
        .map((m) => {
          const label = m.kind ? `${m.role}/${m.kind}` : m.role
          return `[#${m.ordinal} ${label}] ${m.content.slice(0, 600)}`
        })
        .join("\n\n")

      return ok(`${hits.length} earlier turn(s):\n\n${rendered}`)
    },
  })

  return [advance, recordCheckTool, flagWatch, clearWatch, searchHistory]
}
