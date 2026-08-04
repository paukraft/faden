#!/usr/bin/env node
import { spawn } from "node:child_process"
import { readFileSync } from "node:fs"
import { resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { MIN_NODE, atLeast, findBun, has, nodeOk } from "../src/env.js"
import {
  PACKAGE,
  ensureCheckout,
  install,
  isInstalled,
  latestLauncher,
  pull,
} from "../src/install.js"
import {
  appDir,
  dataDir,
  findCheckout,
  logFile,
  targetDir,
} from "../src/paths.js"
import {
  APP_PORT,
  appUrl,
  reportedAppPort,
  openBrowser,
  probe,
  running,
  services,
  start,
  stop,
  tail,
  waitForApp,
} from "../src/supervise.js"

// `faden status | head` closes the pipe as soon as it has its lines, and a
// write to a closed stdout throws — so the last thing the user sees is a Node
// stack trace from a command that did exactly what they asked.
process.stdout.on("error", (cause) => {
  if (cause.code === "EPIPE") process.exit(0)
  throw cause
})

const version = JSON.parse(
  readFileSync(
    resolve(fileURLToPath(import.meta.url), "../../package.json"),
    "utf8"
  )
).version

const HELP = `faden ${version} — a tutor that runs a course

  npx ${PACKAGE}           install if needed, start, and open the app
  faden start [-f]       start in the background, or -f to stay in the foreground
  faden stop
  faden restart
  faden status
  faden open             open the app in your browser
  faden logs [-f]        print the log, -f to follow it
  faden update           pull, reinstall, and restart if it was running
                         (\`upgrade\` does the same thing)
  faden doctor           check this machine can run it
  faden topic <args>     drive a course without the UI (topics, new-topic, say, next…)

Faden installs to ~/.faden/app and keeps its database and courses in ~/.faden.
Run any command inside a checkout and that checkout is used instead.
Set FADEN_DATA_DIR to put all of it somewhere else.`

/** Everything the app needs before any of it can be true. */
function requirements() {
  if (!nodeOk()) {
    throw new Error(
      `Faden needs Node ${MIN_NODE} or newer — this is ${process.versions.node}. ` +
        `It runs TypeScript directly and opens its database with node:sqlite, ` +
        `and neither exists before ${MIN_NODE}.`
    )
  }
  if (!has("git")) {
    throw new Error(
      "git is not installed, and it is how Faden is fetched and updated."
    )
  }
  const bun = findBun()
  if (bun === null) {
    throw new Error(
      "No bun available to install the workspace, and the bundled copy is " +
        "missing — this platform may have no prebuilt binary. Install it from " +
        "https://bun.sh and run this again."
    )
  }
  return bun
}

/** Clone and install as needed; returns the checkout to work in. */
function prepare(bun) {
  const dir = targetDir()
  const cloned = ensureCheckout(dir)
  if (cloned || !isInstalled(dir)) install(dir, bun)
  return dir
}

async function report() {
  const pid = running()
  if (pid === null) {
    console.log("stopped")
  } else {
    console.log(`running (pid ${pid})`)
  }
  const actual = reportedAppPort()
  for (const { name, port } of services()) {
    // The app is the one that is allowed to have moved.
    const on = name === "app" && actual !== null ? actual : port
    const listening = await probe(on)
    console.log(`  ${name.padEnd(9)} :${on}  ${listening ? "up" : "—"}`)
  }
  if (pid !== null) console.log(`  url       ${appUrl(actual ?? APP_PORT)}`)
  const checkout = findCheckout()
  console.log(
    `  checkout  ${checkout ?? appDir()}${checkout ? " (you are in it)" : ""}`
  )
  console.log(`  data      ${dataDir()}`)
}

async function up({ open = true } = {}) {
  const bun = requirements()
  const dir = prepare(bun)

  let port = reportedAppPort() ?? APP_PORT
  const pid = running()
  if (pid !== null) {
    console.log(`already running (pid ${pid})`)
  } else {
    const { from } = start(dir, bun)
    process.stdout.write("starting")
    // Probed over 127.0.0.1, not the advertised host: this is a TCP connection
    // and should not depend on how the resolver feels about `.localhost`.
    const ready = await waitForApp({ from })
    console.log(ready ? " — up" : " — timed out")
    if (!ready) {
      console.log(
        `Nothing came up on :${APP_PORT}. \`faden logs\` has the reason.`
      )
      process.exitCode = 1
      return
    }
    port = ready
  }

  console.log(`\n  app   ${appUrl(port)}`)
  if (port !== APP_PORT) {
    console.log(`        (:${APP_PORT} was taken, so Vite took the next one)`)
  }
  console.log(`  logs  faden logs -f`)
  console.log(`  stop  faden stop\n`)
  console.log(
    "Open Settings → Providers and connect a model before teaching anything."
  )
  if (open) openBrowser(appUrl(port))
}

/**
 * The app is updated by then; this is the one part of Faden a pull cannot reach.
 */
async function reportLauncherVersion() {
  const latest = await latestLauncher()
  if (latest === null || !atLeast(latest, version) || latest === version) return
  console.log(
    `\nThe faden launcher itself is ${version}, and ${latest} is out.\n` +
      `  npm i -g ${PACKAGE}@latest    ` +
      `(or keep using npx ${PACKAGE}, which fetches it each time)`
  )
}

/** Forwards to the server's own CLI, which talks to the running server. */
function topic(args) {
  const dir = targetDir()
  const server = resolve(dir, "apps", "server")
  const child = spawn(
    process.execPath,
    ["--env-file-if-exists=.env", "src/cli/index.ts", ...args],
    { cwd: server, stdio: "inherit", env: { ...process.env } }
  )
  child.on("exit", (code) => {
    process.exitCode = code ?? 0
  })
}

async function doctor() {
  const bun = findBun()
  const checks = [
    [nodeOk(), `node ${process.versions.node} (need ${MIN_NODE})`],
    [has("git"), "git"],
    [bun !== null, `bun${bun && bun !== "bun" ? " (bundled)" : ""}`],
  ]
  for (const [ok, label] of checks)
    console.log(`  ${ok ? "ok  " : "MISS"} ${label}`)

  const pid = running()
  for (const { name, port } of services()) {
    const listening = await probe(port)
    // A port in use with nothing of ours running is somebody else's server, and
    // the reason a start would fail with a message about the port rather than us.
    const note = listening
      ? pid === null
        ? "in use by something else"
        : "ours"
      : "free"
    console.log(
      `  ${listening && pid === null ? "WARN" : "ok  "} :${port} ${name} — ${note}`
    )
  }
  console.log(`\n  checkout  ${targetDir()}`)
  console.log(`  data      ${dataDir()}`)
  console.log(`  log       ${logFile()}`)
}

async function main(argv) {
  const [command = "up", ...rest] = argv
  const flag = (...names) => names.some((name) => rest.includes(name))

  switch (command) {
    case "up":
      return up({ open: !flag("--no-open") })
    case "start": {
      const bun = requirements()
      const dir = prepare(bun)
      const foreground = flag("-f", "--foreground")
      const { pid, started } = start(dir, bun, { detach: !foreground })
      if (foreground) return
      console.log(
        started ? `started (pid ${pid})` : `already running (pid ${pid})`
      )
      return
    }
    case "stop":
      console.log((await stop()) ? "stopped" : "not running")
      return
    case "restart": {
      await stop()
      const bun = requirements()
      const dir = prepare(bun)
      const { pid } = start(dir, bun)
      console.log(`restarted (pid ${pid})`)
      return
    }
    case "open": {
      // Opening an address nothing is serving gives a browser error page and no
      // clue why, so check first — this is the one command whose whole job is
      // to hand the URL to something else.
      const port = reportedAppPort() ?? APP_PORT
      if (!(await probe(port))) {
        console.log(`nothing on :${port} — \`faden start\` first`)
        process.exitCode = 1
        return
      }
      console.log(appUrl(port))
      openBrowser(appUrl(port))
      return
    }
    case "status":
      return report()
    case "logs":
      return tail({ follow: flag("-f", "--follow") })
    case "update":
    case "upgrade": {
      const bun = requirements()
      const dir = prepare(bun)
      const was = running() !== null
      pull(dir)
      install(dir, bun)
      if (was) {
        await stop()
        start(dir, bun)
        console.log("updated and restarted")
      } else {
        console.log("updated")
      }
      await reportLauncherVersion()
      return
    }
    case "doctor":
      return doctor()
    case "topic":
      return topic(rest)
    case "help":
    case "--help":
    case "-h":
      console.log(HELP)
      return
    case "version":
    case "--version":
    case "-v":
      console.log(version)
      return
    default:
      console.error(`Unknown command: ${command}\n`)
      console.log(HELP)
      process.exitCode = 1
  }
}

main(process.argv.slice(2)).catch((cause) => {
  console.error(cause instanceof Error ? cause.message : cause)
  process.exitCode = 1
})
