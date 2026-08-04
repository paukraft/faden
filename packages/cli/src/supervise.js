import { spawn, spawnSync } from "node:child_process"
import {
  createReadStream,
  existsSync,
  mkdirSync,
  openSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs"
import { connect } from "node:net"
import { resolve } from "node:path"
import { pathWithBun } from "./env.js"
import { logFile, pidFile, runDir } from "./paths.js"

/**
 * The three servers Faden runs on, and what each one is for.
 *
 * All three are dev servers, which is not a shortcut: the tutor writes React
 * into the artifacts app and Vite compiles it on the spot, so there is no build
 * output to serve instead.
 */
export const APP_PORT = 3000

export const services = () => [
  { name: "app", port: APP_PORT },
  { name: "api", port: Number(process.env.FADEN_PORT ?? 4317) },
  { name: "artifacts", port: Number(process.env.FADEN_ARTIFACT_PORT ?? 4819) },
]

/**
 * The address the app is advertised at.
 *
 * `faden.localhost` rather than `localhost`, because RFC 6761 reserves
 * everything under `.localhost` for loopback and every browser resolves it
 * internally — no hosts file, no daemon, no administrator, and the same string
 * on macOS, Windows and Linux. The port is the part that cannot be dropped
 * without a privileged bind, so it stays.
 *
 * Nothing depends on this: it is a nicer spelling of an address that also
 * answers to `localhost` and to `127.0.0.1`, and the health checks deliberately
 * still use the latter, since they are TCP connections rather than browsers.
 */
export const APP_HOST = process.env.FADEN_APP_HOST ?? "faden.localhost"
export const appUrl = () => `http://${APP_HOST}:${APP_PORT}`

export function readPid() {
  try {
    const pid = Number(readFileSync(pidFile(), "utf8").trim())
    return Number.isInteger(pid) && pid > 0 ? pid : null
  } catch {
    return null
  }
}

/** Signal 0 asks the kernel whether it could deliver, and delivers nothing. */
export function isAlive(pid) {
  try {
    process.kill(pid, 0)
    return true
  } catch (cause) {
    // EPERM means it exists and belongs to somebody else, which still counts.
    return cause.code === "EPERM"
  }
}

/** The pid we recorded, if that process is in fact still there. */
export function running() {
  const pid = readPid()
  if (pid === null) return null
  if (isAlive(pid)) return pid
  // A hard reboot leaves the file behind; a stale one must not block a start.
  rmSync(pidFile(), { force: true })
  return null
}

const turboBin = (dir) =>
  resolve(
    dir,
    "node_modules",
    ".bin",
    process.platform === "win32" ? "turbo.cmd" : "turbo"
  )

/**
 * Starts all three, via the turbo task that already knows how.
 *
 * Turbo is invoked directly rather than through `bun run dev` so that the
 * streaming renderer can be asked for by name — its terminal UI paints escape
 * codes at a log file nobody can then read. Detached puts it in its own process
 * group, which is the handle `stop` needs: killing the group takes the three
 * servers with it, where killing turbo alone would orphan them.
 */
export function start(dir, bun, { detach = true } = {}) {
  const already = running()
  if (already !== null) return { pid: already, started: false }

  mkdirSync(runDir(), { recursive: true })
  const env = {
    ...process.env,
    PATH: pathWithBun(bun),
    FORCE_COLOR: detach ? "0" : "1",
  }
  const args = ["dev", "--ui", "stream"]

  if (!detach) {
    const child = spawn(turboBin(dir), args, {
      cwd: dir,
      env,
      stdio: "inherit",
    })
    return { pid: child.pid, started: true, child }
  }

  const out = openSync(logFile(), "a")
  const child = spawn(turboBin(dir), args, {
    cwd: dir,
    env,
    detached: true,
    stdio: ["ignore", out, out],
  })
  child.unref()
  writeFileSync(pidFile(), String(child.pid))
  return { pid: child.pid, started: true }
}

const sleep = (ms) => new Promise((done) => setTimeout(done, ms))

/**
 * SIGTERM the whole group, then insist.
 *
 * The negative pid is the group — Vite and the two Node processes are turbo's
 * children, and a signal to turbo alone leaves them holding the ports.
 */
export async function stop({ timeoutMs = 10_000 } = {}) {
  const pid = running()
  if (pid === null) return false

  const signal = (name) => {
    try {
      if (process.platform === "win32") {
        spawnSync("taskkill", ["/pid", String(pid), "/T", "/F"], {
          stdio: "ignore",
        })
      } else {
        process.kill(-pid, name)
      }
    } catch {
      // Already gone between the check and the signal, which is the goal anyway.
    }
  }

  signal("SIGTERM")
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if (!isAlive(pid)) break
    await sleep(200)
  }
  if (isAlive(pid)) signal("SIGKILL")

  rmSync(pidFile(), { force: true })
  return true
}

/** Whether something is listening, which is the only claim a port can support. */
export function probe(port, { timeoutMs = 400 } = {}) {
  return new Promise((done) => {
    const socket = connect({ port, host: "127.0.0.1" })
    const finish = (listening) => {
      socket.destroy()
      done(listening)
    }
    socket.setTimeout(timeoutMs)
    socket.once("connect", () => finish(true))
    socket.once("timeout", () => finish(false))
    socket.once("error", () => finish(false))
  })
}

export async function waitForPort(port, { timeoutMs = 90_000 } = {}) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if (await probe(port)) return true
    await sleep(500)
  }
  return false
}

/**
 * Prints the log, and then keeps printing it.
 *
 * Polled rather than watched: `fs.watch` reports differently on every platform
 * and this file only ever grows, so tracking how far we have read is both
 * simpler and right on all of them.
 */
export async function tail({ follow = false } = {}) {
  const file = logFile()
  if (!existsSync(file)) {
    console.log("no log yet — nothing has been started")
    return
  }

  await new Promise((done, fail) =>
    createReadStream(file)
      .on("error", fail)
      .on("end", done)
      .pipe(process.stdout, { end: false })
  )
  if (!follow) return

  let offset = statSync(file).size
  for (;;) {
    await sleep(300)
    const { size } = statSync(file)
    // Truncated out from under us — start over rather than read garbage.
    if (size < offset) offset = 0
    if (size === offset) continue
    await new Promise((done, fail) =>
      createReadStream(file, { start: offset, end: size - 1 })
        .on("error", fail)
        .on("end", done)
        .pipe(process.stdout, { end: false })
    )
    offset = size
  }
}

export function openBrowser(url) {
  const command =
    process.platform === "darwin"
      ? "open"
      : process.platform === "win32"
        ? "start"
        : "xdg-open"
  try {
    spawn(command, [url], {
      stdio: "ignore",
      detached: true,
      shell: process.platform === "win32",
    }).unref()
  } catch {
    // A machine with no browser to open is not a reason to fail a start.
  }
}
