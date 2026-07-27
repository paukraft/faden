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

export interface ArtifactSurvey {
  appDir: string
  kitDir: string
  agentsFile: string
  artifacts: ExistingArtifact[]
  /** Names exported from the shared kit. */
  kit: string[]
  /** Importable as `@workspace/ui/components/<name>`. */
  components: string[]
  /** Icon packages installed in the app, in the order to reach for them. */
  icons: string[]
}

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

/** Value exports of the kit's barrel — `export type` names are not usable here. */
function kitExports(kitDir: string): string[] {
  let source: string
  try {
    source = readFileSync(resolve(kitDir, "index.ts"), "utf8")
  } catch {
    return []
  }

  const names = new Set<string>()
  for (const block of source.matchAll(/export\s*\{([\s\S]*?)\}/g)) {
    for (const entry of block[1]!.split(",")) {
      const name = entry.trim()
      if (!name || name.startsWith("type ")) continue
      names.add(name.split(/\s+as\s+/)[0]!.trim())
    }
  }
  return [...names].sort()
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

export function surveyArtifacts(artifactsSrcDir: string): ArtifactSurvey {
  const appDir = resolve(artifactsSrcDir, "..", "..")
  const kitDir = resolve(appDir, "src", "kit")

  const artifacts = dirsIn(artifactsSrcDir).flatMap((topic) =>
    dirsIn(resolve(artifactsSrcDir, topic)).flatMap((slug) => {
      const dir = resolve(artifactsSrcDir, topic, slug)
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

  return {
    appDir,
    kitDir,
    agentsFile: resolve(appDir, "AGENTS.md"),
    artifacts,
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
