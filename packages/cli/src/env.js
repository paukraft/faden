import { spawnSync } from "node:child_process"
import { existsSync, mkdirSync, rmSync, symlinkSync } from "node:fs"
import { createRequire } from "node:module"
import { dirname, resolve } from "node:path"
import { binDir } from "./paths.js"

/**
 * The server runs TypeScript directly and opens the database with `node:sqlite`.
 * Both arrived in Node 22.19, and neither degrades gracefully — an older Node
 * fails deep in a stack trace about an unknown module, so it is worth saying
 * plainly up front.
 */
export const MIN_NODE = "22.19.0"

/**
 * Enough semver to compare two release versions, which is all that is ever
 * asked of it — a prerelease tag sorts as its release, and Node's own
 * `22.19.0-nightly` is close enough to 22.19.0 for the one question here.
 */
export function atLeast(version, minimum) {
  const parse = (value) => value.split("-")[0].split(".").map(Number)
  const left = parse(version)
  const right = parse(minimum)
  for (let i = 0; i < 3; i++) {
    const a = left[i] ?? 0
    const b = right[i] ?? 0
    if (a !== b) return a > b
  }
  return true
}

export const nodeOk = () => atLeast(process.versions.node, MIN_NODE)

/** Present and runnable, which for these two is the same question. */
export function has(command) {
  return spawnSync(command, ["--version"], { stdio: "ignore" }).status === 0
}

/**
 * Bun installs the workspace; nothing runs on it.
 *
 * One already on PATH wins — a machine set up for this project has one, and a
 * second 60MB copy of it helps nobody. The npm dependency is what is left when
 * there isn't one, and it is the whole reason `npx faden` works on a machine
 * that has never heard of bun.
 */
export function findBun() {
  if (has("bun")) return "bun"
  try {
    const bundled = createRequire(import.meta.url).resolve("bun/bin/bun.exe")
    if (existsSync(bundled)) return bundled
  } catch {
    // Not installed — the platform had no prebuilt binary, or install skipped it.
  }
  return null
}

/**
 * A directory to put in front of PATH so `bun` resolves for what we spawn.
 *
 * Turbo runs each package's `dev` script through the declared package manager,
 * so it shells out to `bun` by name and PATH is the only way to hand it ours.
 * The npm package ships the binary as `bun.exe` on every platform, which
 * Windows already resolves for a bare `bun` and nothing else does — hence the
 * symlink. Returns null when PATH is already correct.
 */
export function bunPathDir(bun) {
  if (bun === "bun") return null
  if (process.platform === "win32") return dirname(bun)
  const dir = binDir()
  mkdirSync(dir, { recursive: true })
  const link = resolve(dir, "bun")
  rmSync(link, { force: true })
  symlinkSync(bun, link)
  return dir
}

/** PATH for a spawned child, with our bun in front of it when we have one. */
export function pathWithBun(bun) {
  const dir = bunPathDir(bun)
  const path = process.env.PATH ?? ""
  return dir ? `${dir}${process.platform === "win32" ? ";" : ":"}${path}` : path
}
