import { existsSync } from "node:fs"
import { homedir } from "node:os"
import { dirname, resolve } from "node:path"

/**
 * Everything one installation owns sits under a single directory — the same one
 * the server already keeps its database, workspaces and Pi sessions in.
 *
 * The checkout lives in there too, rather than beside it, because for Faden a
 * source tree is state: the tutor writes React into `apps/artifacts/src/instance`
 * and Vite compiles it live, so the artifacts app cannot be built ahead of time
 * and shipped as a blob. Keeping it with the database is also what makes
 * `faden update` safe — the instance tree is gitignored, so a pull cannot touch
 * a single thing the tutor has written.
 */
export const dataDir = () =>
  resolve(process.env.FADEN_DATA_DIR ?? resolve(homedir(), ".faden"))

/** The managed checkout, the one `npx faden` clones for you. */
export const appDir = () => resolve(dataDir(), "app")

/** Process bookkeeping: pidfile, log, and the bun symlink PATH needs. */
export const runDir = () => resolve(dataDir(), "run")
export const pidFile = () => resolve(runDir(), "faden.pid")
export const logFile = () => resolve(runDir(), "faden.log")
export const binDir = () => resolve(runDir(), "bin")

/**
 * The checkout the caller is standing in, if they are standing in one.
 *
 * Someone who cloned the repo to work on Faden should get their own tree, not a
 * second copy under `~/.faden` that shadows the edits they just made. Both files
 * have to match: a `turbo.json` alone is any monorepo, and `apps/server/src/bin.ts`
 * alone could be a stray path.
 */
export function findCheckout(from = process.cwd()) {
  let dir = resolve(from)
  for (;;) {
    if (
      existsSync(resolve(dir, "turbo.json")) &&
      existsSync(resolve(dir, "apps/server/src/bin.ts"))
    ) {
      return dir
    }
    const parent = dirname(dir)
    if (parent === dir) return null
    dir = parent
  }
}

/** What every command operates on: your own checkout if there is one. */
export const targetDir = (from = process.cwd()) =>
  findCheckout(from) ?? appDir()
