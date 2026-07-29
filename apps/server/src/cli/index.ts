import { WebSocket } from "ws"
import type { EventFrame, ServerFrame } from "@workspace/contracts"
import { loadConfig } from "../config.ts"

/**
 * Dev harness. The system is built backend-first, so this is the primary way to
 * drive and verify it: no UI required, and every command exercises the same HTTP
 * and socket surface a real client would.
 *
 *   node src/cli/index.ts topics
 *   node src/cli/index.ts new-topic <what you want to learn>
 *   node src/cli/index.ts watch <threadId> [afterSeq]
 *   node src/cli/index.ts say <threadId> <text...>
 *   node src/cli/index.ts next <threadId>
 *   node src/cli/index.ts interrupt <threadId>
 *   node src/cli/index.ts history <threadId>
 *   node src/cli/index.ts replay <threadId> [afterSeq]
 */

const config = loadConfig()
const base = `http://${config.host}:${config.port}`
const wsBase = `ws://${config.host}:${config.port}/ws`

const headers: Record<string, string> = { "content-type": "application/json" }
if (config.token) headers.authorization = `Bearer ${config.token}`

async function api(path: string, init?: RequestInit): Promise<unknown> {
  const res = await fetch(`${base}${path}`, { ...init, headers })
  const text = await res.text()
  const body = text ? JSON.parse(text) : null
  if (!res.ok) {
    throw new Error(`${res.status} ${JSON.stringify(body)}`)
  }
  return body
}

const print = (value: unknown) => console.log(JSON.stringify(value, null, 2))

function openSocket(): Promise<WebSocket> {
  const url = config.token ? `${wsBase}?token=${config.token}` : wsBase
  const socket = new WebSocket(url)
  return new Promise((resolve, reject) => {
    socket.once("open", () => resolve(socket))
    socket.once("error", reject)
  })
}

let commandCounter = 0
const nextCommandId = () => `cli-${++commandCounter}`

/** Renders the event stream the way a UI would consume it. */
function renderEvent(frame: EventFrame, options: { verbose: boolean }): void {
  const e = frame.event
  switch (e.type) {
    case "message.start":
      process.stdout.write(
        `\n[${frame.seq}] ${e.role}${e.kind ? ` (${e.kind})` : ""}: ` +
          (e.content ?? "")
      )
      return
    case "message.delta":
      if (e.channel === "text") process.stdout.write(e.text)
      else if (options.verbose) process.stdout.write(`\x1b[2m${e.text}\x1b[0m`)
      return
    case "message.end":
      process.stdout.write(`\n  ↳ ${e.status}${e.kind ? ` (${e.kind})` : ""}\n`)
      return
    case "pointer.moved":
      console.log(
        `  → pointer ${e.pointerIndex} (${e.kind}) ${e.pointId ?? ""}`
      )
      return
    case "tool.start":
      console.log(`  ⚙ ${e.name} ${e.argsJson.slice(0, 160)}`)
      return
    case "tool.end":
      console.log(`  ⚙ ${e.ok ? "ok" : `failed: ${e.error}`}`)
      return
    case "error":
      console.log(`  ✖ ${e.message}`)
      return
    default:
      if (options.verbose) console.log(`  · ${e.type}`)
  }
}

async function watch(threadId: string, afterSeq: number): Promise<void> {
  const socket = await openSocket()
  const verbose = process.env.VERBOSE === "1"

  socket.on("message", (raw) => {
    const frame = JSON.parse(raw.toString()) as ServerFrame
    if (frame.type === "event") renderEvent(frame, { verbose })
    else if (frame.type === "subscribed")
      console.log(`— live from seq ${frame.lastSeq} —`)
    else if (frame.type === "command.error")
      console.error(`command error: ${frame.message}`)
  })

  socket.send(
    JSON.stringify({
      type: "subscribe",
      commandId: nextCommandId(),
      threadId,
      afterSeq,
    })
  )

  await new Promise<void>((resolve) => socket.once("close", () => resolve()))
}

/** Sends one command, streams the resulting turn, exits when the turn ends. */
async function sendAndFollow(
  threadId: string,
  command: Record<string, unknown>
): Promise<void> {
  const socket = await openSocket()
  const verbose = process.env.VERBOSE === "1"
  let subscribed = false

  await new Promise<void>((resolve, reject) => {
    socket.on("message", (raw) => {
      const frame = JSON.parse(raw.toString()) as ServerFrame

      if (frame.type === "subscribed" && !subscribed) {
        subscribed = true
        socket.send(
          JSON.stringify({ ...command, commandId: nextCommandId(), threadId })
        )
        return
      }
      if (frame.type === "command.error") {
        reject(new Error(frame.message))
        return
      }
      if (frame.type !== "event") return

      renderEvent(frame, { verbose })
      if (frame.event.type === "turn.end") resolve()
    })

    socket.send(
      JSON.stringify({
        type: "subscribe",
        commandId: nextCommandId(),
        threadId,
        // Only interested in what this command produces.
        afterSeq: Number.MAX_SAFE_INTEGER,
      })
    )
  })

  socket.close()
}

const [command, ...args] = process.argv.slice(2)

try {
  switch (command) {
    case "topics":
      print(await api("/api/topics"))
      break

    case "topic": {
      const [id] = args
      if (!id) throw new Error("usage: topic <threadId>")
      print(await api(`/api/topics/${id}`))
      break
    }

    case "new-topic": {
      const intro = args.join(" ")
      if (!intro) throw new Error("usage: new-topic <what you want to learn>")
      print(
        await api("/api/topics", {
          method: "POST",
          body: JSON.stringify({ intro }),
        })
      )
      break
    }

    case "models":
      print(await api("/api/models"))
      break

    case "workspaces":
      print(await api("/api/workspaces"))
      break

    case "new-workspace": {
      const [dir, title] = args
      if (!dir) throw new Error("usage: new-workspace <dir> [title]")
      print(
        await api("/api/workspaces", {
          method: "POST",
          body: JSON.stringify({ dir, title }),
        })
      )
      break
    }

    case "workspace": {
      const [id] = args
      if (!id) throw new Error("usage: workspace <workspaceId>")
      print(await api(`/api/workspaces/${id}`))
      break
    }

    case "new-thread": {
      const [workspaceId, title] = args
      if (!workspaceId)
        throw new Error("usage: new-thread <workspaceId> [title]")
      print(
        await api("/api/threads", {
          method: "POST",
          body: JSON.stringify({ workspaceId, title }),
        })
      )
      break
    }

    case "thread": {
      const [id] = args
      if (!id) throw new Error("usage: thread <threadId>")
      print(await api(`/api/threads/${id}`))
      break
    }

    case "history": {
      const [id] = args
      if (!id) throw new Error("usage: history <threadId>")
      print(await api(`/api/threads/${id}/messages?limit=200`))
      break
    }

    case "checks": {
      const [id] = args
      if (!id) throw new Error("usage: checks <threadId>")
      print(await api(`/api/threads/${id}/checks`))
      break
    }

    case "watch": {
      const [id, after] = args
      if (!id) throw new Error("usage: watch <threadId> [afterSeq]")
      await watch(id, after ? Number.parseInt(after, 10) : 0)
      break
    }

    case "replay": {
      const [id, after] = args
      if (!id) throw new Error("usage: replay <threadId> [afterSeq]")
      const socket = await openSocket()
      const frames: EventFrame[] = []
      await new Promise<void>((resolve) => {
        socket.on("message", (raw) => {
          const frame = JSON.parse(raw.toString()) as ServerFrame
          if (frame.type === "event") frames.push(frame)
          if (frame.type === "subscribed") resolve()
        })
        socket.send(
          JSON.stringify({
            type: "subscribe",
            commandId: nextCommandId(),
            threadId: id,
            afterSeq: after ? Number.parseInt(after, 10) : 0,
          })
        )
      })
      socket.close()
      print(frames)
      break
    }

    case "say": {
      const [id, ...rest] = args
      if (!id || rest.length === 0)
        throw new Error("usage: say <threadId> <text>")
      await sendAndFollow(id, { type: "send", text: rest.join(" ") })
      break
    }

    case "next": {
      const [id] = args
      if (!id) throw new Error("usage: next <threadId>")
      await sendAndFollow(id, { type: "advance", label: "next" })
      break
    }

    case "roll": {
      const [id] = args
      if (!id) throw new Error("usage: roll <threadId>")
      const socket = await openSocket()
      socket.send(
        JSON.stringify({
          type: "roll-session",
          commandId: nextCommandId(),
          threadId: id,
        })
      )
      await new Promise((done) => setTimeout(done, 400))
      socket.close()
      console.log("session rolled")
      break
    }

    case "interrupt": {
      const [id] = args
      if (!id) throw new Error("usage: interrupt <threadId>")
      const socket = await openSocket()
      socket.send(
        JSON.stringify({
          type: "interrupt",
          commandId: nextCommandId(),
          threadId: id,
        })
      )
      await new Promise((done) => setTimeout(done, 200))
      socket.close()
      console.log("interrupted")
      break
    }

    default:
      console.log(
        [
          "usage: node src/cli/index.ts <command>",
          "",
          "  topics                         list topics",
          "  new-topic <what to learn>      start one: dir, mission, thread",
          "  topic <threadId>               everything the UI loads",
          "  models                         what Pi has credentials for",
          "",
          "  workspaces                     list workspaces",
          "  new-workspace <dir> [title]    register an existing directory",
          "  workspace <id>                 threads, lessons, watch-list",
          "  new-thread <wsId> [title]      start a thread on one",
          "  thread <id>                    thread + active lesson + artifacts",
          "  history <id>                   message history",
          "  checks <id>                    recorded check results",
          "  watch <id> [afterSeq]          stream events (Ctrl-C to stop)",
          "  replay <id> [afterSeq]         dump replayed events as JSON",
          "  say <id> <text>                send a message, follow the turn",
          "  next <id>                      press Next, follow the turn",
          "  interrupt <id>                 abort the in-flight turn",
          "  roll <id>                      force a fresh Pi session",
          "",
          "  VERBOSE=1 shows thinking deltas and low-level events",
        ].join("\n")
      )
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : error)
  process.exit(1)
}
