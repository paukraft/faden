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
