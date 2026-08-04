import { homedir } from "node:os"
import { resolve } from "node:path"

export interface Config {
  /** Root for the database, artifact files and default workspaces. */
  dataDir: string
  /** API + WebSocket (and later the built web app). */
  port: number
  /**
   * Origin serving the artifacts app (its Vite dev server).
   *
   * Deliberately a different port so artifacts run cross-origin: a runaway
   * script cannot reach into the app or take the chat down with it. Not a
   * security boundary — the agent has shell on this machine — purely crash
   * isolation.
   */
  artifactPort: number
  /**
   * Where the tutor writes artifacts: the instance tree, which is this
   * installation's own and is not in version control.
   */
  artifactsSrcDir: string
  /**
   * The artifacts that ship with Faden — a reference set the tutor reads and
   * never writes to, and the figures the seeded example course renders.
   *
   * Separate from the instance tree so that a checkout holds Faden and nothing
   * a learner has been taught, and so deleting a topic cannot reach them.
   */
  artifactsBaseDir: string
  /** `127.0.0.1` by default; `0.0.0.0` to reach it over Tailscale. */
  host: string
  /** When set, every request must carry `Authorization: Bearer <token>`. */
  token: string | null
}

const num = (value: string | undefined, fallback: number) => {
  if (!value) return fallback
  const parsed = Number.parseInt(value, 10)
  if (!Number.isInteger(parsed) || parsed < 1 || parsed > 65535) {
    throw new Error(`Invalid port: ${value}`)
  }
  return parsed
}

export function loadConfig(env = process.env): Config {
  const dataDir = resolve(env.FADEN_DATA_DIR ?? resolve(homedir(), ".faden"))
  const host = env.FADEN_HOST ?? "127.0.0.1"
  const token = env.FADEN_TOKEN?.trim() || null

  if (host !== "127.0.0.1" && host !== "localhost" && !token) {
    throw new Error(
      `Refusing to bind ${host} without FADEN_TOKEN set — ` +
        `a non-loopback bind exposes shell access via the agent.`
    )
  }

  return {
    dataDir,
    port: num(env.FADEN_PORT, 4818),
    artifactPort: num(env.FADEN_ARTIFACT_PORT, 4819),
    // Artifacts are source in the monorepo, not blobs in the data directory:
    // that is what lets them share a component kit and be typechecked. The
    // instance tree sits inside the app rather than beside the database for
    // that same reason — a file outside the project root resolves neither its
    // imports nor its Tailwind utilities, and the artifact renders unstyled.
    // `.gitignore` is what keeps it out of the repository.
    artifactsSrcDir: resolve(
      env.FADEN_ARTIFACTS_SRC ??
        resolve(import.meta.dirname, "../../artifacts/src/instance")
    ),
    artifactsBaseDir: resolve(
      env.FADEN_ARTIFACTS_BASE ??
        resolve(import.meta.dirname, "../../artifacts/src/base")
    ),
    host,
    token,
  }
}

export const paths = {
  db: (dataDir: string) => resolve(dataDir, "faden.db"),
  workspaces: (dataDir: string) => resolve(dataDir, "workspaces"),
  piSessions: (dataDir: string) => resolve(dataDir, "pi-sessions"),
}
