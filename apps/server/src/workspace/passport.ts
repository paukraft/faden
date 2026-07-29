import type { PassportSection } from "@workspace/contracts"
import { mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { resolve } from "node:path"
import { replaceSection } from "./files.ts"

/**
 * The Knowledge Passport: what is true about the learner rather than about a
 * subject.
 *
 * A workspace is a course, and everything in it is scoped to that course — which
 * means starting a second topic starts from nothing, and the tutor re-discovers
 * that they want one point at a time, that proofs bore them, that they own
 * exponents already. Those are not facts about physics. They belong to the
 * person, so they live one directory up, beside the topics rather than inside
 * any of them, and every course reads them.
 *
 * The admission rule is the whole design: an entry belongs here only if a tutor
 * of a *different* subject would teach differently knowing it. "Bailed on the
 * Pythagoras picture proof" is evidence and stays in the topic's NOTES.md;
 * "proofs only on demand, keep the maths load-bearing" is a conclusion and comes
 * here. Let evidence in and the file grows without bound, goes stale, and stops
 * being worth reading — which is the failure mode of every profile that tried to
 * remember everything.
 *
 * Markdown, and small enough to load whole. It is the learner's own file: they
 * can open it, disagree with it, and cross a line out.
 */

export const PASSPORT_FILE = "PASSPORT.md"

/**
 * Where each section lands in the file. Matched loosely on the way back in,
 * because the learner edits this by hand and a renamed heading should not cost
 * them the section.
 */
export const PASSPORT_HEADINGS: Record<
  PassportSection,
  { heading: string; match: RegExp }
> = {
  learning: { heading: "How they learn", match: /how they learn/i },
  skills: {
    heading: "What they can already do",
    match: /what they can already do|skills/i,
  },
  slips: { heading: "Watch out for", match: /watch out for|slips/i },
}

/**
 * What a Passport says before anyone has learned anything.
 *
 * The blurbs are for whoever opens the file next — the learner reading their own
 * Passport, or a tutor about to write to it. They are replaced by real content
 * rather than kept.
 */
const TEMPLATE = `# Knowledge Passport

_What stays true about this learner whatever they are studying. Evidence for any
of it lives in the topic it came from; only conclusions that would change how a
tutor of a different subject teaches belong here._

## How they learn

_Pacing, format, what makes them engage or switch off._

## What they can already do

_Transferable skills, dated. One confirmed months ago is a lead, not a fact._

## Watch out for

_Mistakes that keep coming back, phrased generally enough to be recognised in
another subject._
`

/** `<workspacesDir>/PASSPORT.md` — a sibling of the topic directories. */
export function passportPath(workspacesDir: string): string {
  return resolve(workspacesDir, PASSPORT_FILE)
}

/** The Passport as written, or null before anything has been put in it. */
export function readPassport(workspacesDir: string): string | null {
  try {
    const text = readFileSync(passportPath(workspacesDir), "utf8").trim()
    return text || null
  } catch {
    return null
  }
}

export function writePassport(workspacesDir: string, body: string): string {
  mkdirSync(workspacesDir, { recursive: true })
  const text = body.trim() + "\n"
  writeFileSync(passportPath(workspacesDir), text, "utf8")
  return text
}

/**
 * Rewrites one section, whole.
 *
 * The tutor has just read the Passport in its briefing, so handing back a
 * replacement section is how a person would edit it: promoting a provisional
 * line, dropping one that stopped being true, and adding a new one are all the
 * same operation, and none of them need machinery for merging.
 */
export function updatePassportSection(
  workspacesDir: string,
  section: PassportSection,
  markdown: string
): string {
  const { heading, match } = PASSPORT_HEADINGS[section]
  const current = readPassport(workspacesDir) ?? TEMPLATE

  // A hand-edited Passport may not have the heading any more, in which case the
  // section is appended rather than the edit being lost.
  const next =
    replaceSection(current, match, markdown) ??
    `${current.trimEnd()}\n\n## ${heading}\n\n${markdown.trim()}`

  return writePassport(workspacesDir, next)
}
