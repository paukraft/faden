import { mkdirSync } from "node:fs"
import { loadConfig, paths } from "../config.ts"
import { openDb } from "../db/index.ts"
import { ThreadHub } from "../threads/hub.ts"
import { seedExampleTopic } from "./exampleTopic.ts"

/**
 * Writes the worked example straight into the database.
 *
 *   node src/dev/seed.ts
 *
 * Safe to run against a live server: SQLite is in WAL mode, and the seed is
 * re-runnable — it drops its own workspace first, so the example comes back
 * identical rather than doubling.
 */

const config = loadConfig()
const workspacesDir = paths.workspaces(config.dataDir)
mkdirSync(workspacesDir, { recursive: true })

const db = openDb(paths.db(config.dataDir))

try {
  const { threadId, dir } = seedExampleTopic({
    db,
    hub: new ThreadHub(db),
    workspacesDir,
    artifactsBaseDir: config.artifactsBaseDir,
    artifactBaseUrl: `http://localhost:${config.artifactPort}`,
  })

  console.log(`seeded  ${threadId}`)
  console.log(`files   ${dir}`)
  console.log(`open    http://faden.localhost:4820/t/${threadId}`)
} finally {
  db.close()
}
