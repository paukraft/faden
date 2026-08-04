import { spawnSync } from "node:child_process"
import { existsSync, mkdirSync } from "node:fs"
import { dirname, resolve } from "node:path"
import { pathWithBun } from "./env.js"

export const REPO =
  process.env.FADEN_REPO ?? "https://github.com/paukraft/faden.git"

/** Inherits stdio: cloning and installing are the slow parts, so they show. */
function run(command, args, options = {}) {
  const result = spawnSync(command, args, { stdio: "inherit", ...options })
  if (result.error) throw result.error
  if (result.status !== 0) {
    throw new Error(`\`${command} ${args.join(" ")}\` exited ${result.status}`)
  }
}

export const isCheckout = (dir) => existsSync(resolve(dir, "turbo.json"))
export const isInstalled = (dir) => existsSync(resolve(dir, "node_modules"))

/**
 * Clone if it isn't there yet.
 *
 * A full clone rather than `--depth 1`: the repository is small, and a shallow
 * one turns `faden update` into a special case for no gain.
 */
export function ensureCheckout(dir) {
  if (isCheckout(dir)) return false
  if (existsSync(dir)) {
    throw new Error(
      `${dir} exists but is not a Faden checkout. Move it aside, or set ` +
        `FADEN_DATA_DIR to install somewhere else.`
    )
  }
  console.log(`cloning ${REPO}`)
  mkdirSync(dirname(dir), { recursive: true })
  run("git", ["clone", REPO, dir])
  return true
}

export function install(dir, bun) {
  console.log("installing dependencies")
  run(bun, ["install"], {
    cwd: dir,
    env: { ...process.env, PATH: pathWithBun(bun) },
  })
}

/**
 * Fast-forward only, so a checkout someone has been editing says so rather than
 * growing a merge commit nobody asked for.
 */
export function pull(dir) {
  run("git", ["pull", "--ff-only"], { cwd: dir })
}

/**
 * The launcher's own published version, or null if the registry cannot say.
 *
 * `update` pulls the app, which is where everything actually lives — but a
 * globally installed launcher is not part of that checkout and would otherwise
 * never hear about a new one. Only ever reported, never acted on: upgrading the
 * program that is currently running is how you end up half-upgraded, and
 * whoever installed it knows whether that was npm, npx, or a package manager
 * with its own opinions.
 *
 * Published as `fadencli` rather than `faden`, which npm rejects as too close
 * to names like `faker` and `sade`. The command is still `faden` — a package's
 * bin name owes nothing to the name it ships under — so only the install line
 * differs, and this is the one place the package name has to be spelled out.
 */
export const PACKAGE = "fadencli"

export async function latestLauncher({ timeoutMs = 3000 } = {}) {
  try {
    const response = await fetch(
      `https://registry.npmjs.org/${PACKAGE}/latest`,
      {
        signal: AbortSignal.timeout(timeoutMs),
      }
    )
    if (!response.ok) return null
    const { version } = await response.json()
    return typeof version === "string" ? version : null
  } catch {
    // Offline, rate-limited, or not published yet. An update that worked is not
    // a failure because the version check could not run.
    return null
  }
}
