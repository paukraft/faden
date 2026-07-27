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
  /** Where artifact source files live, inside the artifacts app. */
  artifactsSrcDir: string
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
  const dataDir = resolve(
    env.HEKASTOS_DATA_DIR ?? resolve(homedir(), ".hekastos")
  )
  const host = env.HEKASTOS_HOST ?? "127.0.0.1"
  const token = env.HEKASTOS_TOKEN?.trim() || null

  if (host !== "127.0.0.1" && host !== "localhost" && !token) {
    throw new Error(
      `Refusing to bind ${host} without HEKASTOS_TOKEN set — ` +
        `a non-loopback bind exposes shell access via the agent.`
    )
  }

  return {
    dataDir,
    port: num(env.HEKASTOS_PORT, 4317),
    artifactPort: num(env.HEKASTOS_ARTIFACT_PORT, 4819),
    // Artifacts are source in the monorepo, not blobs in the data directory:
    // that is what lets them share a component kit and be typechecked.
    artifactsSrcDir: resolve(
      env.HEKASTOS_ARTIFACTS_SRC ??
        resolve(import.meta.dirname, "../../artifacts/src/artifacts")
    ),
    host,
    token,
  }
}

export const paths = {
  db: (dataDir: string) => resolve(dataDir, "hekastos.db"),
  workspaces: (dataDir: string) => resolve(dataDir, "workspaces"),
  piSessions: (dataDir: string) => resolve(dataDir, "pi-sessions"),
}
