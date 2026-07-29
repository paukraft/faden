import type { ThreadEvent } from "@workspace/contracts"

/**
 * The kinds of work worth showing, which is to say the icon vocabulary.
 *
 * Coarser than the tool list on purpose: the mark beside a line is read at a
 * glance and in the corner of the eye, so it wants to say "it is off looking
 * something up" rather than name which of three lookup tools ran. The words
 * carry the detail; this carries the category.
 */
export type ActivityKind =
  | "teach"
  | "check"
  | "mark"
  | "drill"
  | "tangent"
  | "plan"
  | "write"
  | "watch"
  | "search"
  | "read"
  | "recall"
  | "cite"
  | "figure"

export interface Activity {
  kind: ActivityKind
  text: string
  /**
   * Stands until something newer takes its place, rather than expiring.
   *
   * For work that is one announcement and then a long silence — building a
   * figure is a minute of file writing that says nothing about itself. A line
   * that timed out mid-build would leave exactly the blank wait it was added
   * to fill.
   */
  lasting?: boolean
}

/**
 * What the tutor is doing, in a phrase the learner can read at a glance.
 *
 * A turn is mostly silence: a minute of searching, planning and writing a figure
 * before the first token of prose arrives. The tool events were already on the
 * wire and already thrown away by the projection — all this does is give the
 * ones worth watching a sentence, so the wait has a running commentary instead
 * of a spinner.
 *
 * Present tense and the learner's framing, not the tutor's: "Reading
 * wikipedia.org", not "fetch_content(url=…)". Only what someone learning
 * physics would recognise as a thing being done for them — the machinery under
 * it is the tutor's business. So this is a closed list rather than a fallback
 * that names whatever ran: an unrecognised tool says nothing, which is the
 * right answer for reading a file and the only honest one for a tool this app
 * has never heard of.
 */
export function describeActivity(event: ThreadEvent): Activity | null {
  if (event.type !== "tool.start") return null

  const args = parseArgs(event.argsJson)

  switch (event.name) {
    /* ------------------------------------------------------ what it teaches */

    case "advance":
      switch (str(args.kind)) {
        case "point":
          return { kind: "teach", text: "Taking the next point" }
        case "check":
          return { kind: "check", text: "Checking you got it" }
        case "verdict":
          return { kind: "mark", text: "Marking your answer" }
        case "drill":
          return { kind: "drill", text: "Setting a drill" }
        case "tangent":
          // The only kind that leaves the queue, so the only one whose subject
          // is not already on screen somewhere.
          return {
            kind: "tangent",
            text:
              quoted("Going off on", str(args.label)) ??
              "Going off on a tangent",
          }
        default:
          return null
      }

    case "start_lesson":
      return { kind: "plan", text: "Starting the lesson" }
    case "finish_lesson":
      return { kind: "write", text: "Writing up the lesson" }
    case "create_lesson_plan":
      return {
        kind: "plan",
        text: quoted("Planning", str(args.title)) ?? "Planning the lesson",
      }
    case "set_roadmap":
      return { kind: "plan", text: "Sketching the course" }
    case "name_topic":
      return {
        kind: "write",
        text: quoted("Calling this", str(args.title)) ?? "Naming the topic",
      }

    /* -------------------------------------------------------- what it marks */

    case "record_check":
      return { kind: "mark", text: "Recording the score" }
    case "flag_watch_item":
      return { kind: "watch", text: "Noting something to watch" }
    case "clear_watch_item":
      return { kind: "watch", text: "Clearing a watch item" }

    /* ------------------------------------------------------- where it looks */

    case "web_search":
      return {
        kind: "search",
        text: quoted("Searching for", str(args.query)) ?? "Searching the web",
      }
    case "fetch_content":
      return {
        kind: "read",
        text: prefixed("Reading", host(str(args.url))) ?? "Opening a page",
      }
    case "search_history":
      return {
        kind: "recall",
        text: quoted("Looking back for", str(args.query)) ?? "Looking back",
      }
    case "cite":
      return { kind: "cite", text: "Citing its sources" }

    /* ------------------------------------------------------- what it builds */

    // The tutor is told to call this before writing any code, so it is the one
    // reliable "a figure is being built" signal — and the last thing said for
    // the minute of file writing that follows, which is why it stands.
    case "artifact_path":
      return { kind: "figure", text: "Building a figure", lasting: true }
    case "register_artifact":
      return {
        kind: "figure",
        text:
          num(args.version) > 1
            ? "Revising the figure"
            : "Publishing the figure",
      }
    case "show_artifact":
      return { kind: "figure", text: "Bringing back a figure" }

    default:
      // Everything Pi brings of its own — reading, writing and listing files,
      // running commands. Real work, but plumbing: naming it would tell someone
      // learning physics that a `write_file` happened, which is nobody's idea of
      // knowing what is going on. The line that stands through it is the one
      // that says what the plumbing is for.
      return null
  }
}

/** `"Searching for"` + `"orbital period"` → `Searching for “orbital period”`. */
function quoted(lead: string, value: string | null): string | null {
  return value ? `${lead} “${clip(value)}”` : null
}

function prefixed(lead: string, value: string | null): string | null {
  return value ? `${lead} ${clip(value)}` : null
}

/** The recognisable half of a url. A path tells the learner nothing here. */
function host(url: string | null): string | null {
  if (!url) return null
  try {
    return new URL(url).hostname.replace(/^www\./, "")
  } catch {
    return null
  }
}

/** One line, and short enough not to wrap beside a 64px orb. */
const LIMIT = 42

function clip(value: string): string {
  const flat = value.replace(/\s+/g, " ").trim()
  return flat.length > LIMIT ? `${flat.slice(0, LIMIT - 1)}…` : flat
}

/**
 * Tool arguments are carried as an opaque string on purpose — the schemas are
 * free to change without the event contract following. So nothing here may
 * assume a shape: a tool whose arguments moved keeps running, it just stops
 * having anything interesting to say about itself.
 */
function parseArgs(json: string): Record<string, unknown> {
  try {
    const parsed: unknown = JSON.parse(json)
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {}
  } catch {
    return {}
  }
}

function str(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value : null
}

function num(value: unknown): number {
  return typeof value === "number" ? value : 0
}
