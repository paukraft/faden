import { readFileSync } from "node:fs"
import { resolve } from "node:path"
import {
  RegisterArtifactParams,
  ShowArtifactParams,
  TOOL_NAMES,
} from "@workspace/contracts"
import {
  defineTool,
  type ToolDefinition,
} from "@earendil-works/pi-coding-agent"
import type { Db } from "../../db/index.ts"
import {
  artifactNamespace,
  getArtifactBySlug,
  listArtifactVersions,
  normalizeSlug,
  recordArtifactVersion,
  showArtifact,
  versionFile,
  versionPath,
  versionUrl,
} from "../../store/artifacts.ts"
import { getThread } from "../../store/threads.ts"
import { getWorkspace } from "../../store/workspaces.ts"
import type { ThreadHub } from "../../threads/hub.ts"
import type { ToolContext } from "../piDriver.ts"
import { SHARED_DIR, surveyArtifacts } from "../artifactSurvey.ts"
import { checkArtifactSource } from "../artifactLint.ts"

export interface ArtifactToolDeps {
  db: Db
  hub: ThreadHub
  /** `apps/artifacts/src/instance` — where this installation's artifacts go. */
  artifactsSrcDir: string
  /** `apps/artifacts/src/base` — the reference set, read but never written. */
  artifactsBaseDir: string
  /** Base URL of the artifacts app, e.g. `http://localhost:4819`. */
  artifactBaseUrl: string
}

const ok = (text: string) => ({
  content: [{ type: "text" as const, text }],
  details: {},
})

/**
 * Empty for a file that is not there — `recordArtifactVersion` says that
 * better, and says it about the path the agent was handed.
 */
const read = (file: string): string => {
  try {
    return readFileSync(file, "utf8")
  } catch {
    return ""
  }
}

/**
 * Artifact registration.
 *
 * The agent authors artifacts as real React source in `apps/artifacts`, using
 * its ordinary file tools, so it can import the shared kit, follow the patterns
 * neighbouring artifacts established, and typecheck before claiming it works.
 * This tool only records what was written — deliberately thin, because the
 * interesting part is code, not a payload squeezed through a schema.
 */
export function artifactTools(
  deps: ArtifactToolDeps,
  context: ToolContext
): ToolDefinition[] {
  const { db, hub, artifactsSrcDir, artifactsBaseDir, artifactBaseUrl } = deps
  const { threadId, getTurn, getTurnId } = context

  // Note on paths throughout: the agent's working directory is the learner's
  // workspace — a directory of markdown that need not sit anywhere near this
  // repository. Every path it is handed for the artifacts app is therefore
  // absolute, or it spends the turn hunting the filesystem for a kit it was
  // told about relatively.

  /** Artifacts are namespaced by topic — see `artifactNamespace`. */
  const topicOf = () => {
    const thread = getThread(db, threadId)
    if (!thread) throw new Error(`Unknown thread: ${threadId}`)
    const workspace = getWorkspace(db, thread.workspaceId)
    if (!workspace) throw new Error(`Unknown workspace: ${thread.workspaceId}`)
    // Read from the base tree rather than named here: what Faden ships is a
    // directory listing, and a constant would drift from it.
    const reserved = surveyArtifacts(artifactsSrcDir, artifactsBaseDir).examples
    return artifactNamespace(db, workspace, [
      ...new Set(reserved.map((example) => example.topic)),
    ])
  }

  const register = defineTool({
    name: TOOL_NAMES.registerArtifact,
    label: "Register artifact",
    description:
      "Publish an interactive artifact you have written, and show it to the " +
      "learner in the side panel.\n\n" +
      "Call `artifact_path` first: it tells you where to write, where the " +
      "shared kit is, and which versions already exist. Write the component, " +
      "typecheck it, then call this — a broken artifact renders as an error " +
      "overlay.\n\n" +
      "Deliver the point in prose before you start writing code. Building " +
      "takes minutes; the learner reads through them, and the figure appears " +
      "in the panel when it is ready.\n\n" +
      "Reach for an artifact when a concept is genuinely easier to grasp by " +
      "manipulating it than by reading about it. Prose is still the default.",
    promptSnippet:
      "register_artifact — publish an interactive artifact you wrote",
    parameters: RegisterArtifactParams,
    execute: async (_id, params) => {
      const topic = topicOf()
      const slug = normalizeSlug(params.slug)

      // Before it is a version anyone can read: the rules in the guide that a
      // reader can settle from the source. Refusing here is the whole point —
      // an agent told to run a check is an agent that can skip one, and a
      // published artifact is already in front of the learner.
      const file = versionFile(artifactsSrcDir, topic, slug, params.version)
      const problems = await checkArtifactSource(file, read(file))
      if (problems.length > 0) {
        throw new Error(
          `Not published. ${file} breaks ${problems.length === 1 ? "a rule" : "rules"} ` +
            `the guide states:\n` +
            problems
              .map((problem) => `  line ${problem.line}: ${problem.message}`)
              .join("\n") +
            `\nFix the file, then call register_artifact again.`
        )
      }

      const { artifact, version, created } = recordArtifactVersion(
        db,
        artifactsSrcDir,
        {
          threadId,
          topic,
          slug,
          version: params.version,
          ...(params.title !== undefined ? { title: params.title } : {}),
          hint: params.hint ?? null,
          changeNote: params.changeNote ?? null,
          messageId: getTurn()?.id ?? null,
          // The turn, not just the message: the tool runs during a tool-call
          // message while the learner reads the prose that follows, and both
          // must resolve to this artifact.
          turnId: getTurnId(),
        }
      )

      const url = versionUrl(artifactBaseUrl, topic, slug, version.version)

      const common = {
        artifactId: artifact.id,
        slug: artifact.slug,
        title: artifact.title,
        hint: artifact.hint,
        version: version.version,
        path: version.path,
        messageId: version.messageId,
        turnId: version.turnId,
        url,
      }

      hub.emit(
        threadId,
        created
          ? { type: "artifact.created", ...common }
          : {
              type: "artifact.version",
              ...common,
              changeNote: version.changeNote,
            }
      )

      return ok(
        `Published "${artifact.slug}" v${version.version} → ${url}\n` +
          `It is in the panel beside this turn. If the prose you already ` +
          `wrote points at it, you are done — say nothing further.`
      )
    },
  })

  /**
   * Bring a published artifact back into the panel.
   *
   * The panel belongs to the turn being read and closes when that turn shows
   * nothing — which is right for most turns, and wrong for the one asking the
   * learner to go back and drag something. Without this the only way to put a
   * figure back on screen was to republish it: a version whose sole change is
   * that it exists, burying the real revisions and resetting whatever state
   * they had set up in the panel.
   */
  const show = defineTool({
    name: TOOL_NAMES.showArtifact,
    label: "Show artifact",
    description:
      "Put an artifact you published earlier back in the side panel for this " +
      "turn.\n\n" +
      "The panel follows the reader and shows only what the turn they are on " +
      "shows — with no artifact it closes, which is the normal state. Call " +
      "this when the turn genuinely works with an existing figure: you are " +
      "asking them to change something in it, reading a result off it, or " +
      "building directly on what it showed. Not for a passing mention, and " +
      "never to keep the panel occupied.\n\n" +
      "This is also how you avoid republishing an unchanged artifact just to " +
      "get it on screen.",
    promptSnippet:
      "show_artifact — re-show an artifact you published in an earlier turn",
    parameters: ShowArtifactParams,
    execute: async (_id, params) => {
      const turnId = getTurnId()
      if (!turnId) throw new Error("No turn in progress to show an artifact in")

      const slug = normalizeSlug(params.slug)
      const artifact = getArtifactBySlug(db, threadId, slug)
      if (!artifact) {
        throw new Error(
          `No artifact "${slug}" in this thread. Write and register it first.`
        )
      }

      const version = params.version ?? artifact.currentVersion
      showArtifact(db, { turnId, artifact, version })

      const url = versionUrl(artifactBaseUrl, artifact.topic, slug, version)

      hub.emit(threadId, {
        type: "artifact.shown",
        artifactId: artifact.id,
        slug: artifact.slug,
        title: artifact.title,
        hint: artifact.hint,
        version,
        path: versionPath(artifact.topic, slug, version),
        turnId,
        url,
      })

      return ok(
        `Showing "${artifact.slug}" v${version} beside this turn → ${url}`
      )
    },
  })

  /**
   * Where everything is, in absolute terms.
   *
   * The artifacts app lives in this repository while the learner's workspace —
   * the agent's working directory — generally does not, so nothing about the
   * app is reachable by a relative path. Handing over the whole layout in one
   * call is also what makes reuse the obvious move: the kit is named before the
   * agent has written a line.
   */
  const where = defineTool({
    name: "artifact_path",
    label: "Artifact path",
    description:
      "Return the absolute paths for writing an artifact: where this version " +
      "goes, where the shared component kit is, and where the guide is. Call " +
      "this before writing so you never guess a location or overwrite a " +
      "published version.",
    parameters: RegisterArtifactParams,
    execute: async (_id, params) => {
      const topic = topicOf()
      const slug = normalizeSlug(params.slug)
      const next = versionFile(artifactsSrcDir, topic, slug, params.version)
      const survey = surveyArtifacts(artifactsSrcDir, artifactsBaseDir)

      const existing = getArtifactBySlug(db, threadId, slug)
      const published = existing
        ? listArtifactVersions(db, existing).map(
            (version) =>
              `  v${version.version}: ` +
              versionFile(artifactsSrcDir, topic, slug, version.version)
          )
        : []

      // Neighbours first, and the ones for this subject first among those:
      // the closest thing to a house style is the artifact standing next to
      // the one about to be written.
      const neighbours = [...survey.artifacts]
        .sort((a, b) =>
          a.topic === b.topic
            ? a.slug.localeCompare(b.slug)
            : a.topic === topic
              ? -1
              : b.topic === topic
                ? 1
                : a.topic.localeCompare(b.topic)
        )
        .map(
          (artifact) =>
            `  ${artifact.topic}/${artifact.slug}/v${artifact.latestVersion}.tsx` +
            (artifact.note ? ` — ${artifact.note}` : "")
        )

      const examples = survey.examples.map(
        (artifact) =>
          `  ${artifact.slug}/v${artifact.latestVersion}.tsx` +
          (artifact.note ? ` — ${artifact.note}` : "")
      )

      const describe = (module: { name: string; note: string | null }) =>
        `  ${module.name}${module.note ? ` — ${module.note}` : ""}`

      const topicSharedDir = resolve(artifactsSrcDir, topic, SHARED_DIR)
      const topicShared = (survey.topicShared[topic] ?? []).map(describe)
      const shared = survey.shared.map(describe)

      return ok(
        [
          `Write version ${params.version} of "${slug}" to:`,
          `  ${next}`,
          published.length > 0 &&
            `\nAlready published — never edit these, older messages still ` +
              `render them:\n${published.join("\n")}`,

          `\nRead ${survey.agentsFile} before your first artifact.`,

          neighbours.length > 0 &&
            `\nArtifacts you have built, under ${artifactsSrcDir} — read one ` +
              `close to yours and follow it rather than inventing a second ` +
              `house style:\n${neighbours.join("\n")}`,

          examples.length > 0 &&
            `\nThe reference set Faden ships, under ${artifactsBaseDir}/example ` +
              `— read these, and never write into that tree:\n` +
              examples.join("\n"),

          topicShared.length > 0 &&
            `\nYour components for this topic (${topicSharedDir}), import ` +
              `relatively as "../_shared/<name>":\n${topicShared.join("\n")}`,

          shared.length > 0 &&
            `\nYour components across topics (${survey.sharedDir}), import as ` +
              `"@shared/<name>":\n${shared.join("\n")}`,

          `\nAn artifact is a React page. Anything a React page can be, it can ` +
            `be — a table you can sort, a passage that highlights its own ` +
            `clauses, a stepped proof, a map, cards you can line up. Elements ` +
            `and the design system are the default; SVG for a diagram whose ` +
            `parts are countable; the kit's canvas only when you need motion ` +
            `or more things at once than the DOM should hold. Take what you ` +
            `need from the kit and leave the rest — nothing in it has to ` +
            `appear in your file.`,

          Object.keys(survey.kit).length > 0 &&
            `\nShared kit (${survey.kitDir}), import from "@kit" — grouped by ` +
              `module, because the grouping is the advice:\n` +
              Object.entries(survey.kit)
                .map(([module, names]) => `  ${module}: ${names.join(", ")}`)
                .join("\n") +
              `\nMuch of this is for figures drawn on a canvas, and most ` +
              `artifacts are not. \`Figure\`, \`Controls\` and \`formatNumber\` ` +
              `are the ones that earn their place in almost any artifact; ` +
              `\`sprites\` is a cast for scenes and most subjects have no ` +
              `scene in them.` +
              `\nThe kit is Faden's own and read-only to you: never edit a ` +
              `file in it, and never add one.`,

          `\nWhen a second artifact needs something the first one built, ` +
            `extract it rather than copying it — that is how a course comes ` +
            `to look like one course. Write it to ` +
            `${topicSharedDir}/<name>.tsx while it is about this subject, and ` +
            `move it to ${survey.sharedDir}/<name>.tsx once a second topic ` +
            `wants it too. Both are yours to create; neither is a route, so ` +
            `nothing there needs a version. Give each a one-line doc comment: ` +
            `it is what you will be shown about it next time.`,

          survey.components.length > 0 &&
            `\nDesign system, import from "@workspace/ui/components/<name>":\n  ` +
              survey.components.join(", ") +
              `\nAdd another with \`bunx shadcn@latest add <name> -c ${survey.appDir}\`.`,

          survey.icons.length > 0 &&
            `\nIcons — never draw one by hand, and never emoji:\n  ` +
              survey.icons.join(", ") +
              `\nUse the first (the app's own set, e.g. ` +
              `\`import { PlayIcon } from "@phosphor-icons/react"\`); fall ` +
              `back to the next only for a mark it lacks, such as a brand ` +
              `logo (\`import { SiNasa } from "react-icons/si"\`).`,

          `\nTypecheck with \`cd ${survey.appDir} && bun run typecheck\`, then ` +
            `call register_artifact with the same slug and version. ` +
            `Registration re-reads the file for the guide's mechanical rules — ` +
            `a control opening on its own minimum or maximum, for one — and ` +
            `refuses the version rather than publishing it.`,
        ]
          .filter((line): line is string => typeof line === "string")
          .join("\n")
      )
    },
  })

  return [register, show, where]
}
