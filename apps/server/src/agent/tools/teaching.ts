import {
  ADVANCING_KINDS,
  AdvanceParams,
  ClearWatchItemParams,
  FlagWatchItemParams,
  NameTopicParams,
  RecordCheckParams,
  SearchHistoryParams,
  TOOL_NAMES,
  UpdatePassportParams,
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
import { getThread, setPointer, setThreadTitle } from "../../store/threads.ts"
import { getWorkspace, setWorkspaceName } from "../../store/workspaces.ts"
import type { ThreadHub } from "../../threads/hub.ts"
import { retitleMission } from "../../workspace/files.ts"
import { updatePassportSection } from "../../workspace/passport.ts"
import type { ToolContext } from "../piDriver.ts"

export interface TeachingToolDeps {
  db: Db
  hub: ThreadHub
  /** Where the topic directories live, and with them the Knowledge Passport. */
  workspacesDir: string
}

const ok = (text: string) => ({
  content: [{ type: "text" as const, text }],
  details: {},
})

/**
 * The tools that turn teaching from a prose convention into state.
 *
 * The predecessor course worked, but everything structural about it lived in the
 * model's head: the queue position, the score table, the list of recurring slips.
 * That is what compaction kept eating. These tools move each of those into the
 * database, where a tangent cannot lose them.
 */
export function teachingTools(
  deps: TeachingToolDeps,
  context: ToolContext
): ToolDefinition[] {
  const { db, hub, workspacesDir } = deps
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

  const nameTopic = defineTool({
    name: TOOL_NAMES.nameTopic,
    label: "Name topic",
    description:
      "Write the topic's card — its name, the line under it, and the shelf it " +
      "is filed on. Call it in your opening turn, before you ask anything: it " +
      "is sitting under the sentence the learner typed to start it, which is a " +
      "description and not a name.\n\n" +
      "Then call it again whenever the card has stopped matching the course. " +
      "Not only when the subject changes — a name pitched at the wrong level, " +
      "a line written before you knew what they were really after, a shelf " +
      "chosen from one sentence, are each the card being wrong about a course " +
      "that is still running. The current card is in your briefing.\n\n" +
      "All three fields are written every time, so restate the ones you are " +
      "keeping. Nothing is lost by a rewrite: the conversation, the records " +
      "and the roadmap are untouched.",
    promptSnippet:
      "name_topic — write or correct the topic's name, line and shelf",
    parameters: NameTopicParams,
    execute: async (_id, params) => {
      const title = params.title.trim()
      if (!title) throw new Error("A topic needs a name with something in it.")
      const description = params.description.trim()

      const thread = getThread(db, threadId)
      if (!thread) throw new Error(`Unknown thread: ${threadId}`)
      const workspace = getWorkspace(db, thread.workspaceId)
      if (!workspace) throw new Error("Workspace missing")

      setWorkspaceName(db, workspace.id, {
        title,
        description,
        category: params.category,
      })
      setThreadTitle(db, threadId, title)
      // The directory of markdown outlives this app and is read by hand, so
      // the name has to reach the file as well as the row. Not the line under
      // it: MISSION.md's own Why says the same thing at length, and two
      // statements of purpose in one file drift apart.
      retitleMission(workspace.dir, title)

      hub.emit(threadId, {
        type: "topic.named",
        title,
        description,
        category: params.category,
      })

      return ok(`This topic is now called "${title}".`)
    },
  })

  const recordCheckTool = defineTool({
    name: TOOL_NAMES.recordCheck,
    label: "Record check",
    description:
      "Score the learner's answer to a check question. Recorded as data so " +
      "the learning record's score table is assembled rather than rewritten, " +
      "and so this check can come back later as spaced repetition.\n\n" +
      "Score what the check was actually testing: an answer that does the real " +
      "work and misses a label you did not set out to test is correct, while a " +
      "fluent recital that gets the substance wrong is not.",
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

  const updatePassport = defineTool({
    name: TOOL_NAMES.updatePassport,
    label: "Update Passport",
    description:
      "Rewrite one section of the Knowledge Passport — the file that follows " +
      "this learner into every subject they study. Write here only what a " +
      "tutor of a different subject would teach differently for knowing: how " +
      "they want to be taught, a skill they now own, a mistake that will " +
      "follow them. What happened in this lesson is evidence, and belongs in " +
      "the workspace notes instead.\n\n" +
      "When the learner *states* a preference — asks for something, or " +
      "complains about how you are teaching — write it here in that same " +
      "turn, unmarked: they told you about themselves, and having to tell you " +
      "twice is this file failing. Mark only what you **inferred** from their " +
      "behaviour as provisional, and let a second subject be what confirms " +
      "it — a Passport that generalised from one bad afternoon describes " +
      "someone who does not exist.",
    promptSnippet:
      "update_passport — carry a fact about the learner across subjects",
    parameters: UpdatePassportParams,
    execute: async (_id, params) => {
      updatePassportSection(workspacesDir, params.section, params.markdown)
      return ok(`Passport section "${params.section}" rewritten.`)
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

  return [
    advance,
    nameTopic,
    recordCheckTool,
    flagWatch,
    clearWatch,
    updatePassport,
    searchHistory,
  ]
}
