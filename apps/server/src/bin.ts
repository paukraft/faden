import { createServer } from "node:http"
import { mkdirSync } from "node:fs"
import { resolve } from "node:path"
import { SHARED_DIR } from "./agent/artifactSurvey.ts"
import type { TurnDriver } from "./agent/driver.ts"
import { EchoDriver } from "./agent/echoDriver.ts"
import { briefingScale, buildBriefing } from "./agent/context.ts"
import { modelLister } from "./agent/models.ts"
import { PiDriver } from "./agent/piDriver.ts"
import { tutorSystemPrompt } from "./agent/prompt.ts"
import { providerHost } from "./agent/providers.ts"
import { artifactTools } from "./agent/tools/artifacts.ts"
import { lessonTools } from "./agent/tools/lessons.ts"
import { teachingTools } from "./agent/tools/teaching.ts"
import { webTools } from "./agent/tools/web.ts"
import { loadConfig, paths } from "./config.ts"
import { openDb } from "./db/index.ts"
import { createRequestHandler } from "./http.ts"
import { getPreferences } from "./store/preferences.ts"
import { ThreadHub } from "./threads/hub.ts"
import { reconcileInterruptedTurns } from "./threads/recovery.ts"
import { runTurn } from "./threads/turn.ts"
import { attachWebSocket } from "./ws.ts"

const config = loadConfig()
const workspacesDir = paths.workspaces(config.dataDir)

for (const dir of [
  config.dataDir,
  workspacesDir,
  paths.piSessions(config.dataDir),
  // The instance tree is not in version control, so a fresh checkout has
  // neither it nor the directory the tutor's own shared components go in.
  config.artifactsSrcDir,
  resolve(config.artifactsSrcDir, SHARED_DIR),
]) {
  mkdirSync(dir, { recursive: true })
}

const db = openDb(paths.db(config.dataDir))
const hub = new ThreadHub(db)

// A hard kill leaves the in-flight message mid-stream; close it out before any
// client can subscribe, or it renders as typing forever.
const recovered = reconcileInterruptedTurns(db, hub)
if (recovered > 0) console.log(`recovered ${recovered} interrupted turn(s)`)

// Pi is the real driver; the echo driver stays selectable so the substrate can be
// exercised offline and without burning tokens. Its delay knob also lets a turn
// be held open long enough to test crash recovery mid-stream.
const useEcho = process.env.FADEN_DRIVER === "echo"

// Declared up front so the tool closures can reach the driver that owns them.
// They run per turn, long after construction, so this is always assigned by then
// — and it keeps `scheduleRoll` honest instead of casting a TurnDriver.
let piDriver: PiDriver | undefined

const driver: TurnDriver = useEcho
  ? new EchoDriver(db, hub, {
      tokenDelayMs: Number(process.env.FADEN_ECHO_DELAY_MS ?? 8),
    })
  : (piDriver = new PiDriver({
      db,
      hub,
      dataDir: config.dataDir,
      // Codex by default: Anthropic refuses third-party apps on plan limits
      // ("draw from your extra usage, not your plan limits"), so an unmetered
      // Max subscription cannot serve this. Override to anthropic/claude-opus-5
      // once extra usage or an API key is in place.
      model: process.env.FADEN_MODEL ?? "openai-codex/gpt-5.6-sol",
      // The briefing is sized to what the model can hold: the structured spine
      // always survives, the verbatim tail is what gives.
      // Read per session rather than at boot: the prompt is rebuilt on every
      // roll, so changing the voice in settings reaches a course already running.
      buildSystemPrompt: (threadId, budgetTokens) =>
        tutorSystemPrompt(
          buildBriefing(db, threadId, {
            ...briefingScale(budgetTokens),
            workspacesDir,
          }),
          getPreferences(db).character
        ),
      customTools: (context) => [
        ...teachingTools({ db, hub, workspacesDir }, context),
        ...lessonTools(
          {
            db,
            hub,
            scheduleRoll: (threadId, reason) =>
              piDriver?.scheduleRoll(threadId, reason),
          },
          context
        ),
        ...artifactTools(
          {
            db,
            hub,
            artifactsSrcDir: config.artifactsSrcDir,
            artifactsBaseDir: config.artifactsBaseDir,
            artifactBaseUrl: `http://localhost:${config.artifactPort}`,
          },
          context
        ),
        ...webTools({ db, hub }, context),
      ],
    }))

// Credentials are Pi's, so there is nothing to manage without it.
const providers = piDriver ? providerHost(piDriver, db) : undefined

const api = createServer(
  createRequestHandler(db, config, {
    ...(piDriver ? { listModels: modelLister(piDriver, db) } : {}),
    ...(providers ? { providers } : {}),
    workspacesDir,
    beginTopic: (threadId, intro, choice) =>
      void runTurn(hub, threadId, () => driver.begin(threadId, intro, choice)),
    endTopic: (threadId) => driver.release(threadId),
    settingsChanged: () => piDriver?.scheduleRollAll("settings"),
  })
)
attachWebSocket(api, {
  db,
  hub,
  driver,
  config,
  ...(providers ? { providers } : {}),
})

api.listen(config.port, config.host, () => {
  console.log(`api    http://${config.host}:${config.port}`)
  console.log(`ws     ws://${config.host}:${config.port}/ws`)
})

console.log(`data   ${config.dataDir}`)
console.log(
  `assets http://localhost:${config.artifactPort} ` +
    `(run \`bun run dev\` in apps/artifacts)`
)
if (!config.token) console.log("auth   none (loopback)")
console.log(`driver ${useEcho ? "echo" : "pi"}`)

// Builds the model catalogue — a network round trip when its overlay is stale —
// while nothing is waiting on it, rather than on whoever opens the picker first.
void piDriver?.runtime().catch((cause) => {
  console.warn(`[pi] catalogue unavailable: ${cause}`)
})

let shuttingDown = false
const shutdown = async () => {
  if (shuttingDown) return
  shuttingDown = true
  console.log("\nshutting down")
  api.close()
  // Let in-flight turns finish writing before the database goes away.
  await driver.shutdown()
  db.close()
  process.exit(0)
}

process.on("SIGINT", () => void shutdown())
process.on("SIGTERM", () => void shutdown())
