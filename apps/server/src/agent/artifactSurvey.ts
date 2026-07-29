import { readFileSync, readdirSync } from "node:fs"
import { resolve } from "node:path"

/**
 * What already exists in the artifacts app, read from disk every time.
 *
 * The alternative — a list written into the guide — was wrong within a week:
 * it named twelve shadcn components when there were seventeen, and one worked
 * example when there were five. An agent that trusts a stale inventory
 * rebuilds what it already has, which is exactly the pile-of-one-offs the
 * shared kit exists to prevent.
 */

export interface ExistingArtifact {
  topic: string
  slug: string
  latestVersion: number
  /** First line of the file's doc comment, when it has one. */
  note: string | null
}

/** A module the tutor wrote for itself, to be imported by more than one artifact. */
export interface SharedModule {
  /** `_shared/<name>.tsx`, without the extension. */
  name: string
  /** Absolute path, since nothing here is reachable relatively. */
  file: string
  /** First line of the file's doc comment, when it has one. */
  note: string | null
}

export interface ArtifactSurvey {
  appDir: string
  kitDir: string
  agentsFile: string
  /** Everything this installation has published. */
  artifacts: ExistingArtifact[]
  /** The reference set that ships with Faden, under a reserved topic name. */
  examples: ExistingArtifact[]
  instanceDir: string
  /** `src/instance/_shared` — the tutor's own components, across topics. */
  sharedDir: string
  shared: SharedModule[]
  /** The same, per topic: `src/instance/<topic>/_shared`. */
  topicShared: Record<string, SharedModule[]>
  /** Names exported from the shared kit, grouped by the module they live in. */
  kit: Record<string, string[]>
  /** Importable as `@workspace/ui/components/<name>`. */
  components: string[]
  /** Icon packages installed in the app, in the order to reach for them. */
  icons: string[]
}

/** The directory shared components live in, in both trees that have one. */
export const SHARED_DIR = "_shared"

const dirsIn = (dir: string): string[] => {
  try {
    return readdirSync(dir, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)
      .sort()
  } catch {
    return []
  }
}

const filesIn = (dir: string): string[] => {
  try {
    return readdirSync(dir, { withFileTypes: true })
      .filter((entry) => entry.isFile())
      .map((entry) => entry.name)
      .sort()
  } catch {
    return []
  }
}

/** The opening sentence of a leading block comment, if the file has one. */
function firstDocLine(file: string): string | null {
  let source: string
  try {
    source = readFileSync(file, "utf8")
  } catch {
    return null
  }

  const comment = /^\s*\/\*\*?([\s\S]*?)\*\//.exec(source)?.[1]
  if (!comment) return null

  const line = comment
    .split("\n")
    .map((text) => text.replace(/^\s*\*?\s?/, "").trim())
    .find((text) => text.length > 0)

  return line ?? null
}

/**
 * Value exports of the kit's barrel, grouped by the module they come from —
 * `export type` names are not usable here.
 *
 * Grouped rather than flattened because the grouping is the advice. One
 * alphabetical run of thirty names says the kit is a bag of functions, and an
 * agent reading it takes what it recognises: the names it recognises are
 * `arrow` and `cart`, so every artifact comes out as a mechanics diagram
 * whatever it was meant to teach. Split by module, the same list says there is
 * a frame, a set of marks, a plotting surface and — separately, and last — a
 * small cast of physical objects, which is a truer picture of what is available
 * for a subject with no scene in it.
 */
function kitExports(kitDir: string): Record<string, string[]> {
  let source: string
  try {
    source = readFileSync(resolve(kitDir, "index.ts"), "utf8")
  } catch {
    return {}
  }

  const groups: Record<string, string[]> = {}
  const pattern = /export\s*\{([\s\S]*?)\}\s*from\s*"\.\/([^"]+)"/g
  for (const block of source.matchAll(pattern)) {
    const module = block[2]!.replace(/\.(tsx?|ts)$/, "")
    const names = block[1]!
      .split(",")
      .map((entry) => entry.trim())
      .filter((entry) => entry.length > 0 && !entry.startsWith("type "))
      .map((entry) => entry.split(/\s+as\s+/)[0]!.trim())
    if (names.length === 0) continue
    groups[module] = [...(groups[module] ?? []), ...names].sort()
  }
  return groups
}

/**
 * Icon packages the app can actually import, most-preferred first.
 *
 * Phosphor is what the surrounding app uses, so an artifact drawn with it
 * looks like part of the product rather than a visitor; anything else is a
 * fallback for a mark Phosphor does not have. Read from the manifest so
 * `bun add`-ing another one is all it takes to offer it.
 */
function iconPackages(appDir: string): string[] {
  const preferred = ["@phosphor-icons/react", "react-icons"]
  let manifest: { dependencies?: Record<string, string> }
  try {
    manifest = JSON.parse(readFileSync(resolve(appDir, "package.json"), "utf8"))
  } catch {
    return []
  }

  return Object.keys(manifest.dependencies ?? {})
    .filter((name) => /icons?(\/|$)/.test(name))
    .sort((a, b) => {
      const rank = (name: string) =>
        preferred.indexOf(name) === -1
          ? preferred.length
          : preferred.indexOf(name)
      return rank(a) - rank(b) || a.localeCompare(b)
    })
}

/** The artifacts in one tree, `<topic>/<slug>/v<n>.tsx` deep. */
function artifactsIn(treeDir: string): ExistingArtifact[] {
  return dirsIn(treeDir)
    .filter((topic) => topic !== SHARED_DIR)
    .flatMap((topic) =>
      dirsIn(resolve(treeDir, topic))
        .filter((slug) => slug !== SHARED_DIR)
        .flatMap((slug) => {
          const dir = resolve(treeDir, topic, slug)
          const versions = filesIn(dir)
            .map((name) => /^v(\d+)\.tsx$/.exec(name)?.[1])
            .flatMap((digits) => (digits ? [Number.parseInt(digits, 10)] : []))
          if (versions.length === 0) return []

          const latestVersion = Math.max(...versions)
          return [
            {
              topic,
              slug,
              latestVersion,
              note: firstDocLine(resolve(dir, `v${latestVersion}.tsx`)),
            },
          ]
        })
    )
}

/**
 * What a `_shared` directory holds.
 *
 * Reported rather than left to be discovered: a component the tutor extracted
 * last week is only worth extracting if the tutor writing this week's artifact
 * is told it exists, and it will not go looking.
 */
function sharedIn(dir: string): SharedModule[] {
  return filesIn(dir)
    .filter((name) => /\.tsx?$/.test(name) && !name.endsWith(".d.ts"))
    .map((name) => ({
      name: name.replace(/\.tsx?$/, ""),
      file: resolve(dir, name),
      note: firstDocLine(resolve(dir, name)),
    }))
}

export function surveyArtifacts(
  artifactsSrcDir: string,
  artifactsBaseDir: string
): ArtifactSurvey {
  const appDir = resolve(artifactsSrcDir, "..", "..")
  const kitDir = resolve(appDir, "src", "kit")
  const sharedDir = resolve(artifactsSrcDir, SHARED_DIR)

  const artifacts = artifactsIn(artifactsSrcDir)

  const topicShared: Record<string, SharedModule[]> = {}
  for (const topic of dirsIn(artifactsSrcDir).filter((n) => n !== SHARED_DIR)) {
    const modules = sharedIn(resolve(artifactsSrcDir, topic, SHARED_DIR))
    if (modules.length > 0) topicShared[topic] = modules
  }

  return {
    appDir,
    kitDir,
    agentsFile: resolve(appDir, "AGENTS.md"),
    artifacts,
    examples: artifactsIn(artifactsBaseDir),
    instanceDir: artifactsSrcDir,
    sharedDir,
    shared: sharedIn(sharedDir),
    topicShared,
    kit: kitExports(kitDir),
    // The monorepo's shared components. Absent in a stripped-down checkout,
    // which is survivable — the section simply goes unmentioned.
    components: filesIn(
      resolve(appDir, "..", "..", "packages", "ui", "src", "components")
    )
      .flatMap((name) => (name.endsWith(".tsx") ? [name.slice(0, -4)] : []))
      .sort(),
    icons: iconPackages(appDir),
  }
}
