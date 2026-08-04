import {
  CreateLessonPlanParams,
  FinishLessonParams,
  SetRoadmapParams,
  StartLessonParams,
  TOOL_NAMES,
} from "@workspace/contracts"
import {
  defineTool,
  type ToolDefinition,
} from "@earendil-works/pi-coding-agent"
import type { Db } from "../../db/index.ts"
import {
  createLessonPlan,
  getLesson,
  getLessonBySlug,
  setLessonStatus,
} from "../../store/lessons.ts"
import { listCheckResults } from "../../store/teaching.ts"
import { getThread, setPointer } from "../../store/threads.ts"
import { getWorkspace, setRoadmap } from "../../store/workspaces.ts"
import type { ThreadHub } from "../../threads/hub.ts"
import { writeLearningRecord } from "../../workspace/files.ts"
import type { RollReason } from "../driver.ts"
import type { ToolContext } from "../piDriver.ts"

export interface LessonToolDeps {
  db: Db
  hub: ThreadHub
  /** Lets finishing a lesson start the next one on a clean context window. */
  scheduleRoll?: (threadId: string, reason: RollReason) => void
}

const ok = (text: string) => ({
  content: [{ type: "text" as const, text }],
  details: {},
})

/**
 * The lesson lifecycle: plan, deliver, write back.
 *
 * The write-back is what made the predecessor course work across weeks of
 * irregular sessions — a record of what was actually learned, with evidence,
 * that the next session starts from. Here it is a tool rather than a habit, so
 * it cannot be forgotten when a session ends abruptly.
 */
export function lessonTools(
  deps: LessonToolDeps,
  context: ToolContext
): ToolDefinition[] {
  const { db, hub, scheduleRoll } = deps
  const { threadId } = context

  const requireThread = () => {
    const thread = getThread(db, threadId)
    if (!thread) throw new Error(`Unknown thread: ${threadId}`)
    return thread
  }

  const roadmap = defineTool({
    name: TOOL_NAMES.setRoadmap,
    label: "Set roadmap",
    description:
      "Lay out the whole course as an ordered list of lesson titles.\n\n" +
      "Titles only — you write each lesson's actual points just before " +
      "teaching it, when you know who you are teaching. This is the horizon " +
      "the learner sees: without it the course reads as an endless drip with " +
      "no shape, and with fabricated point lists it reads as a plan you have " +
      "already stopped following.\n\n" +
      "Do this in your opening turn, from what the learner typed to start the " +
      "topic, and teach the first point in that same turn — titles can be " +
      "reset by calling this again, so they do not need agreeing first. " +
      "Revise whenever the course genuinely changes direction, and include the " +
      "lessons already taught: this replaces the previous roadmap rather than " +
      "appending to it.",
    promptSnippet: "set_roadmap — lay out the course as lesson titles",
    parameters: SetRoadmapParams,
    execute: async (_id, params) => {
      const thread = requireThread()
      const entries = params.lessons.map((lesson) => ({
        slug: lesson.slug,
        title: lesson.title,
        summary: lesson.summary ?? null,
      }))

      setRoadmap(db, thread.workspaceId, entries)
      hub.emit(threadId, { type: "roadmap.set", entries })

      return ok(
        `Roadmap set: ${entries.length} lesson(s). ` +
          `Use the same slugs when you call create_lesson_plan.`
      )
    },
  })

  const plan = defineTool({
    name: TOOL_NAMES.createLessonPlan,
    label: "Create lesson plan",
    description:
      "Author the next lesson: an ordered queue of points and the check " +
      "questions that close it.\n\n" +
      "Plan for the learner in front of you. Read the mission, the recent " +
      "records and the watch-list in your briefing, and pitch it just past what " +
      "they can already do. Keep the queue short — each point should be one " +
      "tangible win, and a lesson they finish beats a lesson that covers more. " +
      "Teach any prerequisite inside the lesson that needs it rather than as a " +
      "separate stage, and give points explicit callbacks to what they already " +
      "know. Open on whatever this subject needs the learner to be holding " +
      "before the rest can land, rather than on the first interesting result.\n\n" +
      "Write checks the lesson does not already answer. If the expected answer " +
      "is a sentence in one of your points, it measures whether they were " +
      "reading. What a real check looks like is this subject's business — ask " +
      "what would be hard to get right without having understood the thing, " +
      "and ask that.\n\n" +
      "Re-planning the same slug replaces it, so you can revise before starting.",
    promptSnippet: "create_lesson_plan — author the next lesson's point queue",
    parameters: CreateLessonPlanParams,
    execute: async (_id, params) => {
      const thread = requireThread()
      const lesson = createLessonPlan(db, {
        workspaceId: thread.workspaceId,
        slug: params.slug,
        title: params.title,
        stage: params.stage ?? null,
        points: params.points.map((point) => ({
          id: point.id,
          title: point.title,
          brief: point.brief,
          callbacks: point.callbacks ?? [],
        })),
        checks: params.checks.map((check) => ({
          id: check.id,
          question: check.question,
          expects: check.expects,
          skill: check.skill ?? null,
        })),
      })

      return ok(
        `Planned "${lesson.slug}": ${lesson.points.length} point(s), ` +
          `${lesson.checks.length} check(s). Call start_lesson to begin.`
      )
    },
  })

  const start = defineTool({
    name: TOOL_NAMES.startLesson,
    label: "Start lesson",
    description:
      "Begin delivering a planned lesson. Resets the pointer to the first " +
      "point. Open with a short recap that reconnects to what they already " +
      "know — sessions are often days apart.",
    promptSnippet: "start_lesson — begin delivering a planned lesson",
    parameters: StartLessonParams,
    execute: async (_id, params) => {
      const thread = requireThread()
      const lesson = getLessonBySlug(db, thread.workspaceId, params.slug)
      if (!lesson) {
        throw new Error(
          `No lesson "${params.slug}". Call create_lesson_plan first.`
        )
      }

      setPointer(db, threadId, { lessonId: lesson.id, pointerIndex: 0 })
      setLessonStatus(db, lesson.id, "active")

      hub.emit(threadId, {
        type: "lesson.started",
        lessonId: lesson.id,
        slug: lesson.slug,
        title: lesson.title,
        pointCount: lesson.points.length,
      })

      return ok(
        `Started "${lesson.title}". ${lesson.points.length} point(s) queued; ` +
          `deliver the first one, then stop.`
      )
    },
  })

  const finish = defineTool({
    name: TOOL_NAMES.finishLesson,
    label: "Finish lesson",
    description:
      "Close the current lesson and write its learning record.\n\n" +
      "The record is what the next session starts from, so make it " +
      "decision-grade rather than a log: what was covered, the score table, the " +
      "moments where they reasoned well, the weak spots worth re-checking, and " +
      "what to do next. Scores you recorded are appended automatically — write " +
      "the judgement a table cannot carry.",
    promptSnippet: "finish_lesson — close the lesson and write its record",
    parameters: FinishLessonParams,
    execute: async (_id, params) => {
      const thread = requireThread()
      const workspace = getWorkspace(db, thread.workspaceId)
      if (!workspace) throw new Error("Workspace missing")
      if (!thread.currentLessonId) throw new Error("No lesson is active.")

      const lesson = getLesson(db, thread.currentLessonId)
      if (!lesson) throw new Error("Active lesson missing")

      const results = listCheckResults(db, threadId, lesson.id)
      const score =
        results.length > 0
          ? results.reduce((sum, r) => sum + r.score, 0) / results.length
          : null

      const table =
        results.length > 0
          ? [
              "",
              "## Check results",
              "",
              "| Check | Verdict | Score | Notes |",
              "|---|---|---|---|",
              ...results.map(
                (r) =>
                  `| ${r.checkRef} | ${r.verdict} | ${r.score} | ${r.notes ?? ""} |`
              ),
              "",
              `Overall: ${(score! * results.length).toFixed(1)} / ${results.length}`,
            ].join("\n")
          : ""

      // Agents usually open the record with their own heading; only supply one
      // when they have not, or the file ends up with two titles.
      const body = params.recordMarkdown.trim()
      const titled = /^#\s/.test(body) ? body : `# ${lesson.title}\n\n${body}`

      const path = writeLearningRecord(
        workspace.dir,
        params.slug ?? lesson.slug,
        `${titled}\n${table}`
      )

      setLessonStatus(db, lesson.id, "done")
      setPointer(db, threadId, { lessonId: null, pointerIndex: 0 })

      hub.emit(threadId, {
        type: "lesson.finished",
        lessonId: lesson.id,
        score,
        recordPath: path,
      })

      // A lesson boundary is the cleanest seam to replace the context window on:
      // nothing is half-delivered, and the next lesson starts from the record
      // just written rather than from a summary of spent tokens.
      scheduleRoll?.(threadId, "lesson-boundary")

      return ok(
        `Recorded "${lesson.title}" → ${path}` +
          (score === null ? "" : ` (mean score ${score.toFixed(2)})`) +
          `. The next lesson will start on a fresh context window.`
      )
    },
  })

  return [roadmap, plan, start, finish]
}
