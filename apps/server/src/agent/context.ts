import type { LessonPlan, Message, RoadmapEntry } from "@workspace/contracts"
import type { Db } from "../db/index.ts"
import { listArtifacts } from "../store/artifacts.ts"
import { getLesson, listLessons } from "../store/lessons.ts"
import { hasAssistantTurn, recentMessages } from "../store/messages.ts"
import { getPreferences } from "../store/preferences.ts"
import { listCheckResults, listWatchItems } from "../store/teaching.ts"
import { getThread } from "../store/threads.ts"
import { getWorkspace } from "../store/workspaces.ts"
import { extractSection, readWorkspace } from "../workspace/files.ts"
import { readPassport } from "../workspace/passport.ts"

/**
 * How many recent turns are replayed verbatim into a fresh session.
 *
 * Sized against how often a session is actually replaced, because this is the
 * bulk of what a roll costs: at a token target that works out to somewhere
 * around fifteen turns, replaying twenty-four of them means paying to restate
 * an entire session that was itself replayed from the one before. Twelve
 * carries the thread of the conversation across the seam, which is all this has
 * to do — the durable spine above it is what carries the course, and
 * `search_history` is what carries the rest.
 */
export const VERBATIM_WINDOW = 12

/** How many learning records are summarised into the spine. */
export const RECORD_WINDOW = 6

export interface BriefingOptions {
  verbatimWindow?: number
  recordWindow?: number
  /** Where the topic directories live, and with them the Knowledge Passport. */
  workspacesDir?: string
}

/**
 * How much briefing a token budget affords.
 *
 * Only the replayed parts scale. The structured spine — Passport, mission,
 * preferences, glossary, roadmap, watch-list, queue position — is what makes a rolled
 * session continuous rather than amnesiac, and it is small; cutting it to save
 * a few hundred tokens would trade the whole point of the design for nothing.
 * What gives is the verbatim tail and the older learning records, which are the
 * two things `search_history` can fetch back on demand.
 *
 * So a model with a modest window is briefed tightly rather than handed a
 * conversation it cannot read, and one with room is briefed exactly as before.
 */
export function briefingScale(budgetTokens: number): BriefingOptions {
  const clamp = (value: number, low: number, high: number) =>
    Math.max(low, Math.min(high, value))

  return {
    // Roughly 55 tokens an exchange in practice, so a thousand-token slice of
    // the budget buys one — floored at four, below which the tutor cannot see
    // the question it is answering.
    verbatimWindow: clamp(Math.round(budgetTokens / 1000), 4, VERBATIM_WINDOW),
    recordWindow: clamp(Math.round(budgetTokens / 4000), 2, RECORD_WINDOW),
  }
}

/**
 * Builds the briefing a fresh Pi session starts from.
 *
 * A thread runs for a whole topic and will always outgrow any context window.
 * Rather than compacting — letting a model summarise its own spent tokens and
 * hoping the important parts survive — the briefing is rebuilt from *structured*
 * state that never degrades: the mission, the learner's stated preferences, the
 * glossary they own, the open watch-list, recent scores, and the exact queue
 * position. That is the same information the predecessor course's markdown
 * files carried, which is what made sessions weeks apart feel continuous.
 *
 * Older conversation is not summarised at all. It stays queryable and the tutor
 * pulls back the specific exchange it needs with `search_history`.
 */
export function buildBriefing(
  db: Db,
  threadId: string,
  options: BriefingOptions = {}
): string {
  const thread = getThread(db, threadId)
  if (!thread) throw new Error(`Unknown thread: ${threadId}`)
  const workspace = getWorkspace(db, thread.workspaceId)
  if (!workspace) throw new Error(`Unknown workspace: ${thread.workspaceId}`)

  const snapshot = readWorkspace(workspace.dir, {
    recordLimit: options.recordWindow ?? RECORD_WINDOW,
  })

  // The one turn where most of this briefing is empty and the standing advice
  // ("you are mid-course", "deliver the point marked next") is simply untrue.
  const opening = !hasAssistantTurn(db, threadId)

  const sections: string[] = []

  sections.push(
    [
      `# Teaching context: ${workspace.title}`,
      "",
      opening
        ? "This topic has just been opened and you have not spoken yet. What " +
          "the learner typed to start it is your brief: name the topic, set " +
          "the roadmap from it, and teach the first point in this same turn. " +
          "Ask nothing their message or the Passport already answers, and ask " +
          "nothing at all before you have taught something."
        : "You are mid-course. This briefing is assembled from durable state, " +
          "not from a summary of earlier conversation, so it is accurate even " +
          "though the conversation above may be truncated.",
      "",
      // Sessions are weeks apart and everything durable here is dated — a
      // learning record's filename, a skill the Passport is vouching for. A
      // tutor guessing at today's date dates all of it wrong.
      `Today is ${new Date().toISOString().slice(0, 10)}.`,
    ].join("\n")
  )

  // Ahead of even the Passport, and one line long: the Passport is what the
  // tutor worked out about them, this is what they said about themselves, and
  // the second is never a guess.
  const { learnerName } = getPreferences(db)
  if (learnerName) {
    sections.push(
      `## Who you are teaching\n\nThey are called ${learnerName} — their own ` +
        `answer, not an inference, so use it. Sparingly: opening a session ` +
        `after a gap, or catching their attention. A tutor that says your name ` +
        `every paragraph is selling you something.`
    )
  }

  // Ahead of the mission, because it outranks it: the Passport is the same
  // person in every course they take, and a tutor that reads what to teach
  // before reading who is in front of it gets the pacing wrong on turn one.
  const passport = options.workspacesDir
    ? readPassport(options.workspacesDir)
    : null
  if (passport) {
    sections.push(
      `## Knowledge Passport\n\nTrue of this learner in every subject, not ` +
        `only this one. What it says about how they learn is settled — act on ` +
        `it, and never ask back something it already answers; they said it ` +
        `once and should not have to say it again. A dated skill is the one ` +
        `exception: carried in from another course, so it is a lead to check ` +
        `cheaply rather than a fact.\n\n` +
        passport
    )
  }

  // The card the learner picks this course out by, quoted back verbatim.
  //
  // It was written in the opening turn from one sentence, before anyone knew
  // what the course would become — and a tutor that cannot see the card has no
  // way of noticing it has stopped being true. Left out on the opening turn,
  // where all of it is still a stand-in and the header already says to write it.
  if (!opening) {
    sections.push(
      [
        "## How this topic is filed",
        "",
        "What the learner sees in their list of courses, and at the head of " +
          "this conversation:",
        "",
        `- **Name**: ${workspace.title}`,
        `- **Line under it**: ${workspace.description || "— nothing written yet"}`,
        `- **Shelf**: ${workspace.category ?? "— unfiled"}`,
        "",
        "Call `name_topic` again when any of the three has stopped describing " +
          "the course this actually became. The goal shown beside them is " +
          "MISSION.md's *Why*, which you keep true by editing the file.",
      ].join("\n")
    )
  }

  if (snapshot.mission) {
    sections.push(`## Mission\n\n${snapshot.mission}`)
  }

  // Style and pacing preferences are the highest-value thing to carry: they were
  // hard-won, and losing them means the learner has to ask for them again.
  const preferences =
    extractSection(snapshot.notes, /preference|style|pacing|how to teach/i) ??
    snapshot.notes
  if (preferences) {
    sections.push(
      `## How this learner wants to be taught\n\n${truncate(preferences, 2000)}`
    )
  }

  if (snapshot.glossary) {
    sections.push(
      `## Glossary they already own\n\nUse this wording; do not redefine these.\n\n` +
        truncate(snapshot.glossary, 2000)
    )
  }

  const watchItems = listWatchItems(db, workspace.id, { openOnly: true })
  if (watchItems.length > 0) {
    const lines = watchItems.map(
      (item) =>
        `- **${item.skill}** (slipped ${item.hits}×, last ${item.lastSeenAt.slice(0, 10)}): ${item.note}`
    )
    sections.push(
      `## Open watch-list\n\nRecurring slips to re-check when they come up. ` +
        `A repeat offender deserves addressing directly, not in passing.\n\n${lines.join("\n")}`
    )
  }

  if (snapshot.records.length > 0) {
    const lines = snapshot.records.map(
      (record) => `### ${record.title}\n\n${truncate(record.body, 900)}`
    )
    sections.push(`## Recent learning records\n\n${lines.join("\n\n")}`)
  }

  sections.push(artifactState(db, threadId))
  sections.push(
    roadmapState(workspace.roadmap, listLessons(db, workspace.id), opening)
  )
  sections.push(lessonState(db, thread.currentLessonId, thread.pointerIndex))

  const recentScores = listCheckResults(db, threadId).slice(-8)
  if (recentScores.length > 0) {
    const lines = recentScores.map(
      (result) =>
        `- ${result.checkRef}: ${result.verdict} (${result.score})` +
        (result.notes ? ` — ${result.notes}` : "")
    )
    sections.push(`## Recent check results\n\n${lines.join("\n")}`)
  }

  const window = recentMessages(
    db,
    threadId,
    options.verbatimWindow ?? VERBATIM_WINDOW
  )
  if (window.length > 0) {
    sections.push(
      `## Most recent exchanges, verbatim\n\n${window.map(renderMessage).join("\n\n")}`
    )
  }

  sections.push(
    [
      "## Retrieval",
      "",
      "Anything earlier than the exchanges above is not lost — it is stored and " +
        "searchable. When the learner refers back to something you cannot see, " +
        "call `search_history` instead of guessing or asking them to repeat " +
        "themselves.",
    ].join("\n")
  )

  return sections.join("\n\n")
}

/**
 * Figures already built for this learner.
 *
 * Carried every session for two reasons: a revision should extend the artifact
 * the learner already has open rather than start a rival one, and "the wave
 * explorer from lesson 7" is a callback — the same cross-reference that makes a
 * course feel like a course, applied to something they actually played with.
 */
function artifactState(db: Db, threadId: string): string {
  const artifacts = listArtifacts(db, threadId)
  if (artifacts.length === 0) {
    return (
      "## Artifacts\n\nNone yet. Build one the next time a point turns on a " +
      "relationship, a motion or a shape — do not wait to be asked."
    )
  }

  const lines = artifacts.map(
    (artifact) =>
      `- **${artifact.title}** (\`${artifact.slug}\`, v${artifact.currentVersion})` +
      (artifact.hint ? ` — ${artifact.hint}` : "")
  )

  return (
    `## Artifacts you have built here\n\nRefer back to these by name; revise ` +
    `one by writing its next version under the same slug. If a later turn ` +
    `actually works with one again, \`show_artifact\` puts it back in the ` +
    `panel for that turn.\n\n${lines.join("\n")}`
  )
}

/**
 * The course's shape, and how much of it exists yet.
 *
 * Worth carrying every session: it is what stops a rolled context window from
 * quietly re-deriving a different course, and it is the only thing that tells
 * the tutor a lesson has already been promised by title.
 */
function roadmapState(
  roadmap: RoadmapEntry[],
  lessons: LessonPlan[],
  opening: boolean
): string {
  if (roadmap.length === 0) {
    return (
      "## Roadmap\n\nNot set. Call `set_roadmap` with the whole course as " +
      "lesson titles — the learner cannot see where this is going until you " +
      "do. " +
      (opening
        ? "Do it this turn, from what they typed, and teach the first point " +
          "in the same turn: titles are revisable, so they do not need " +
          "agreeing first."
        : "Titles are revisable, so a roadmap you are unsure of beats none.")
    )
  }

  const bySlug = new Map(lessons.map((lesson) => [lesson.slug, lesson]))
  const lines = roadmap.map((entry, index) => {
    const status = bySlug.get(entry.slug)?.status
    const marker =
      status === "done" ? "[done]" : status === "active" ? "[now ]" : "[    ]"
    const summary = entry.summary ? ` — ${entry.summary}` : ""
    return `${marker} ${index + 1}. **${entry.title}** (\`${entry.slug}\`)${summary}`
  })

  return (
    `## Roadmap\n\nTitles are committed; points are written lesson by lesson.\n\n` +
    lines.join("\n")
  )
}

function lessonState(
  db: Db,
  lessonId: string | null,
  pointerIndex: number
): string {
  if (!lessonId) {
    return (
      "## Lesson state\n\nNo lesson is active. If the learner wants to press " +
      "on, plan the next one from the mission and the records above."
    )
  }

  const lesson = getLesson(db, lessonId)
  if (!lesson) return "## Lesson state\n\nThe active lesson has gone missing."

  const lines = lesson.points.map((point, index) => {
    const marker =
      index < pointerIndex
        ? "[done]"
        : index === pointerIndex
          ? "[next]"
          : "[  ]"
    const callbacks =
      point.callbacks.length > 0
        ? ` (callbacks: ${point.callbacks.join("; ")})`
        : ""
    return `${marker} ${index + 1}. **${point.title}** — ${point.brief}${callbacks}`
  })

  const checks =
    lesson.checks.length > 0
      ? `\n\nChecks, asked one at a time once the points are done:\n` +
        lesson.checks
          .map(
            (check) =>
              `- \`${check.id}\` ${check.question} → expects: ${check.expects}`
          )
          .join("\n")
      : ""

  return (
    `## Lesson state: ${lesson.title} (${lesson.slug})\n\n` +
    `The pointer is server-authoritative and sits at ${pointerIndex} of ` +
    `${lesson.points.length}. Answering an off-queue question does not move it, ` +
    `so you never have to remember where you were — deliver the point marked ` +
    `[next] when the learner is ready.\n\n${lines.join("\n")}${checks}`
  )
}

function renderMessage(message: Message): string {
  const who = message.role === "user" ? "Learner" : "You"
  const kind = message.kind ? ` (${message.kind})` : ""
  const body = message.content.trim() || "(no text — tool call only)"
  return `**${who}${kind}:** ${truncate(body, 1200)}`
}

function truncate(text: string, limit: number): string {
  const trimmed = text.trim()
  if (trimmed.length <= limit) return trimmed
  return `${trimmed.slice(0, limit)}\n…(truncated; use search_history for the rest)`
}
