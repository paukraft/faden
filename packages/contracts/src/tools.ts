import { Type, type Static } from "typebox"
import { CheckVerdict, MessageKind } from "./entities.ts"

/**
 * Parameter schemas for the custom tools exposed to Pi.
 *
 * These are shared so the server's `defineTool` calls and any consumer of the
 * tool.start/tool.end events agree on shape. The `description` strings are read
 * by the model — they are prompt, not documentation, and should be written that
 * way.
 */

export const AdvanceParams = Type.Object({
  kind: Type.Unsafe<Static<typeof MessageKind>>({
    ...MessageKind,
    description:
      "What this turn is doing. 'point' delivers the next queue item, " +
      "'check' asks a check question, 'verdict' scores an answer, " +
      "'drill' is a remedial problem, 'tangent' answers an off-queue " +
      "question. Only 'point' and 'check' move the pointer.",
  }),
  pointId: Type.Optional(
    Type.String({
      description:
        "Id of the point or check being delivered. Omit for tangents, " +
        "verdicts and drills.",
    })
  ),
  label: Type.Optional(
    Type.String({
      description:
        "Three to six words naming what this turn covers, written as the " +
        "learner would recognise it — 'Is slowing down acceleration too?', " +
        "not 'answering a question'. This is the line that appears in the " +
        "conversation's table of contents, so a tangent without one is a " +
        "detour nobody can navigate back to. Always supply it for tangents.",
    })
  ),
  note: Type.Optional(
    Type.String({ description: "Optional one-line reason, for the log." })
  ),
})
export type AdvanceParams = Static<typeof AdvanceParams>

export const RegisterArtifactParams = Type.Object({
  slug: Type.String({
    description:
      "Kebab-case handle, stable across versions. Reuse it when revising.",
  }),
  version: Type.Integer({
    minimum: 1,
    description:
      "The version number you just wrote — 1 for a new artifact, otherwise " +
      "one more than the highest existing version.",
  }),
  title: Type.Optional(
    Type.String({ description: "Human-readable title for the panel." })
  ),
  hint: Type.Optional(
    Type.String({
      description:
        "One line telling the learner what to do with it — 'Drag gravity, " +
        "see what refuses to move'. An instruction, not a description: an " +
        "interactive artifact nobody thinks to touch is a static picture.",
    })
  ),
  changeNote: Type.Optional(
    Type.String({ description: "One line on what changed, when revising." })
  ),
})
export type RegisterArtifactParams = Static<typeof RegisterArtifactParams>

export const ShowArtifactParams = Type.Object({
  slug: Type.String({
    description: "Slug of an artifact you have already published here.",
  }),
  version: Type.Optional(
    Type.Integer({
      minimum: 1,
      description:
        "Which version to show. Defaults to the latest, which is almost " +
        "always what you want — pass one only to point at an earlier state " +
        "of the figure on purpose.",
    })
  ),
})
export type ShowArtifactParams = Static<typeof ShowArtifactParams>

export const RecordCheckParams = Type.Object({
  checkRef: Type.String({
    description:
      "Id of the check from the lesson plan, or a short slug for an " +
      "ad-hoc question.",
  }),
  verdict: Type.Unsafe<Static<typeof CheckVerdict>>({
    ...CheckVerdict,
    description: "correct | partial | wrong.",
  }),
  score: Type.Number({
    minimum: 0,
    maximum: 1,
    description: "0..1. Use 0.5 for half credit.",
  }),
  notes: Type.Optional(
    Type.String({
      description:
        "What they got right or wrong, in a clause. Rolls straight into " +
        "the learning record's score table.",
    })
  ),
})
export type RecordCheckParams = Static<typeof RecordCheckParams>

export const FlagWatchItemParams = Type.Object({
  skill: Type.String({
    description:
      "Short stable name for the slipping skill, e.g. " +
      "'zero-counting-powers-of-ten'. Reuse the exact same string when the " +
      "same slip recurs so hits accumulate.",
  }),
  note: Type.String({
    description: "What the slip is and how to fix it, in one or two lines.",
  }),
})
export type FlagWatchItemParams = Static<typeof FlagWatchItemParams>

export const ClearWatchItemParams = Type.Object({
  skill: Type.String({
    description: "Skill name to mark cleared, once demonstrated reliably.",
  }),
})
export type ClearWatchItemParams = Static<typeof ClearWatchItemParams>

export const SearchHistoryParams = Type.Object({
  query: Type.String({
    description:
      "Full-text query over this thread's older turns — the parts no " +
      "longer in your context. Use it whenever the learner refers back to " +
      "something you cannot see.",
  }),
  limit: Type.Optional(
    Type.Integer({ minimum: 1, maximum: 50, description: "Default 10." })
  ),
})
export type SearchHistoryParams = Static<typeof SearchHistoryParams>

const LessonPointInput = Type.Object({
  id: Type.String({
    description: "Short kebab-case id, unique in the lesson.",
  }),
  title: Type.String(),
  brief: Type.String({
    description:
      "Your teaching notes for this point — what to convey, which " +
      "analogies land, what to avoid. Not user-facing copy; you write the " +
      "prose fresh at delivery time.",
  }),
  callbacks: Type.Optional(
    Type.Array(Type.String(), {
      description:
        "References to earlier lessons or points this should tie back to. " +
        "Callbacks are what make a course feel like a course.",
    })
  ),
})

const LessonCheckInput = Type.Object({
  id: Type.String(),
  question: Type.String(),
  expects: Type.String({ description: "What a correct answer must contain." }),
  skill: Type.Optional(
    Type.String({ description: "Skill probed, for watch-list correlation." })
  ),
})

export const CreateLessonPlanParams = Type.Object({
  slug: Type.String({ description: "Kebab-case, e.g. '06-electricity'." }),
  title: Type.String(),
  stage: Type.Optional(
    Type.String({ description: "Roadmap stage this serves." })
  ),
  points: Type.Array(LessonPointInput, {
    description:
      "Ordered queue. Keep it short — working memory is small. Each point " +
      "is one tangible win.",
  }),
  checks: Type.Array(LessonCheckInput, {
    description: "Check-understanding questions, asked one at a time.",
  }),
})
export type CreateLessonPlanParams = Static<typeof CreateLessonPlanParams>

export const SetRoadmapParams = Type.Object({
  lessons: Type.Array(
    Type.Object({
      slug: Type.String({
        description:
          "Kebab-case, numbered, e.g. '03-energy-and-momentum'. Use this same " +
          "slug when you later call create_lesson_plan for it.",
      }),
      title: Type.String(),
      summary: Type.Optional(
        Type.String({ description: "One line on what it covers." })
      ),
    }),
    {
      description:
        "The whole course in order, titles only. Replaces the previous " +
        "roadmap, so include the lessons already taught as well.",
    }
  ),
})
export type SetRoadmapParams = Static<typeof SetRoadmapParams>

export const StartLessonParams = Type.Object({
  slug: Type.String({ description: "Lesson plan slug to begin delivering." }),
})
export type StartLessonParams = Static<typeof StartLessonParams>

export const FinishLessonParams = Type.Object({
  recordMarkdown: Type.String({
    description:
      "The learning record body: what was covered, a score table, strong " +
      "moments, weak spots, and what to do next session.",
  }),
  slug: Type.Optional(
    Type.String({ description: "Filename slug for the record." })
  ),
})
export type FinishLessonParams = Static<typeof FinishLessonParams>

export const TOOL_NAMES = {
  advance: "advance",
  registerArtifact: "register_artifact",
  showArtifact: "show_artifact",
  recordCheck: "record_check",
  flagWatchItem: "flag_watch_item",
  clearWatchItem: "clear_watch_item",
  searchHistory: "search_history",
  setRoadmap: "set_roadmap",
  createLessonPlan: "create_lesson_plan",
  startLesson: "start_lesson",
  finishLesson: "finish_lesson",
} as const

export type ToolName = (typeof TOOL_NAMES)[keyof typeof TOOL_NAMES]
