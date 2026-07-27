import type { Server } from "node:http"
import { WebSocketServer, type WebSocket } from "ws"
import { Check, Errors } from "typebox/value"
import {
  ClientCommand,
  PROTOCOL_VERSION,
  type AuthNotice,
  type AuthPrompt,
  type EventFrame,
  type ServerFrame,
} from "@workspace/contracts"
import type { TurnDriver } from "./agent/driver.ts"
import type { LoginTransport, ProviderHost } from "./agent/providers.ts"
import type { Config } from "./config.ts"
import type { Db } from "./db/index.ts"
import { SERVER_VERSION } from "./http.ts"
import { resolveAttachments } from "./store/attachments.ts"
import { getPreferences, isDisabled, setDefaults } from "./store/preferences.ts"
import { getThread } from "./store/threads.ts"
import type { ThreadHub } from "./threads/hub.ts"
import { isStalled } from "./threads/recovery.ts"
import { rewindThread } from "./threads/rewind.ts"
import { runTurn } from "./threads/turn.ts"

interface Deps {
  db: Db
  hub: ThreadHub
  driver: TurnDriver
  config: Config
  /** Absent on a driver with no credentials of its own — the echo one. */
  providers?: ProviderHost
}

/** "Login cancelled" is what Pi's own flows expect a withdrawn prompt to say. */
const CANCELLED = "Login cancelled"

/**
 * One login, in progress, on one connection.
 *
 * Pi's flows are conversations — open this URL, or paste the code; which method;
 * enter the key — so the socket carries them as they happen rather than as a
 * request that blocks for a minute and then either worked or didn't. Every
 * question it asks is outstanding until answered, withdrawn by the flow, or
 * dropped because the connection went.
 */
class LoginFlow implements LoginTransport {
  readonly #abort = new AbortController()
  readonly #pending = new Map<
    string,
    { resolve: (value: string) => void; reject: (error: Error) => void }
  >()
  #counter = 0
  readonly flowId: string
  readonly providerId: string
  readonly #emit: (frame: ServerFrame) => void

  constructor(
    flowId: string,
    providerId: string,
    emit: (frame: ServerFrame) => void
  ) {
    this.flowId = flowId
    this.providerId = providerId
    this.#emit = emit
  }

  get signal(): AbortSignal {
    return this.#abort.signal
  }

  notify(notice: AuthNotice): void {
    this.#emit({ type: "auth.notice", flowId: this.flowId, notice })
  }

  ask(prompt: AuthPrompt, signal?: AbortSignal): Promise<string> {
    return new Promise<string>((resolve, reject) => {
      const promptId = `${this.flowId}:${++this.#counter}`

      // The paste-the-code fallback races the browser callback and usually
      // loses, so a question has to be able to withdraw itself rather than sit
      // on screen after the flow has moved on.
      const withdraw = () => {
        if (!this.#pending.delete(promptId)) return
        this.#emit({
          type: "auth.prompt.closed",
          flowId: this.flowId,
          promptId,
        })
        reject(new Error(CANCELLED))
      }

      if (signal?.aborted) {
        reject(new Error(CANCELLED))
        return
      }
      signal?.addEventListener("abort", withdraw, { once: true })

      this.#pending.set(promptId, {
        resolve: (value) => {
          signal?.removeEventListener("abort", withdraw)
          resolve(value)
        },
        reject: (error) => {
          signal?.removeEventListener("abort", withdraw)
          reject(error)
        },
      })

      this.#emit({ type: "auth.prompt", flowId: this.flowId, promptId, prompt })
    })
  }

  answer(promptId: string, value: string): void {
    const pending = this.#pending.get(promptId)
    if (!pending) throw new Error("That question is no longer open")
    this.#pending.delete(promptId)
    pending.resolve(value)
  }

  /** Abandon it: the flow's own network work stops, its questions go. */
  cancel(): void {
    this.#abort.abort()
    for (const pending of this.#pending.values()) {
      pending.reject(new Error(CANCELLED))
    }
    this.#pending.clear()
  }
}

export function attachWebSocket(server: Server, deps: Deps): WebSocketServer {
  const wss = new WebSocketServer({ server, path: "/ws" })

  wss.on("connection", (socket, req) => {
    if (!socketAuthorized(req.url, req.headers.authorization, deps.config)) {
      socket.close(4401, "Unauthorized")
      return
    }
    new Connection(socket, deps).start()
  })

  return wss
}

function socketAuthorized(
  url: string | undefined,
  header: string | undefined,
  config: Config
): boolean {
  if (!config.token) return true
  // Browsers cannot set headers on a WebSocket handshake, so a query parameter
  // is the only option there; the header path exists for CLI clients.
  const fromQuery = new URL(url ?? "/", "http://localhost").searchParams.get(
    "token"
  )
  if (fromQuery === config.token) return true
  const [scheme, value] = (header ?? "").split(" ")
  return scheme?.toLowerCase() === "bearer" && value === config.token
}

class Connection {
  #subscriptions = new Map<string, () => void>()
  /** Logins this connection started, by flow id. */
  #logins = new Map<string, LoginFlow>()
  readonly #socket: WebSocket
  readonly #deps: Deps

  constructor(socket: WebSocket, deps: Deps) {
    this.#socket = socket
    this.#deps = deps
  }

  start(): void {
    this.#send({
      type: "hello",
      protocolVersion: PROTOCOL_VERSION,
      serverVersion: SERVER_VERSION,
    })

    this.#socket.on("message", (raw) => {
      void this.#onMessage(raw.toString())
    })

    this.#socket.on("close", () => {
      for (const unsubscribe of this.#subscriptions.values()) unsubscribe()
      this.#subscriptions.clear()
      // A login is a conversation with whoever opened this socket. There is
      // nobody left to answer it, and a browser callback server left listening
      // would hold the port against the next attempt.
      for (const flow of this.#logins.values()) flow.cancel()
      this.#logins.clear()
    })
  }

  async #onMessage(raw: string): Promise<void> {
    let parsed: unknown
    try {
      parsed = JSON.parse(raw)
    } catch {
      this.#fail(null, "Frame is not valid JSON")
      return
    }

    if (!Check(ClientCommand, parsed)) {
      const first = [...Errors(ClientCommand, parsed)][0]
      const commandId =
        typeof (parsed as { commandId?: unknown })?.commandId === "string"
          ? (parsed as { commandId: string }).commandId
          : null
      this.#fail(
        commandId,
        first?.message ?? "Invalid command",
        "invalid_command"
      )
      return
    }

    const command = parsed as ClientCommand
    try {
      await this.#dispatch(command)
    } catch (error) {
      this.#fail(
        command.commandId,
        error instanceof Error ? error.message : String(error)
      )
    }
  }

  async #dispatch(command: ClientCommand): Promise<void> {
    const { driver } = this.#deps

    switch (command.type) {
      case "ping":
        this.#send({ type: "pong", commandId: command.commandId })
        return

      case "subscribe": {
        this.#requireThread(command.threadId)
        this.#subscribe(command.threadId, command.afterSeq, command.commandId)
        return
      }

      case "unsubscribe": {
        this.#subscriptions.get(command.threadId)?.()
        this.#subscriptions.delete(command.threadId)
        this.#send({ type: "ack", commandId: command.commandId })
        return
      }

      case "send": {
        this.#requireThread(command.threadId)
        if (driver.isBusy(command.threadId)) {
          throw new Error("A turn is already running on this thread")
        }
        this.#checkModel(command.model)
        // Before the ack, so a send naming an attachment that is not this
        // thread's or has already been spent is refused to the client that sent
        // it rather than landing on the thread as an error.
        const attachments = resolveAttachments(
          this.#deps.db,
          command.threadId,
          command.attachmentIds ?? []
        )
        this.#send({ type: "ack", commandId: command.commandId })
        // Not awaited: the turn streams over the event channel, and holding the
        // command open would stall further commands such as interrupt.
        void runTurn(this.#deps.hub, command.threadId, () =>
          driver.send(command.threadId, command.text, {
            model: command.model,
            reasoning: command.reasoning,
            attachments,
          })
        )
        return
      }

      case "edit": {
        this.#requireThread(command.threadId)
        if (driver.isBusy(command.threadId)) {
          throw new Error("A turn is already running on this thread")
        }
        this.#checkModel(command.model)
        // The cut happens before the ack, and inside one transaction, so a
        // client that named a message it may not edit is simply refused — the
        // thread is either wholly rewound or wholly untouched. The attachments
        // it names are the edited message's own, released by the rewind, so
        // they are resolved after it rather than before.
        rewindThread(this.#deps.db, this.#deps.hub, {
          threadId: command.threadId,
          messageId: command.messageId,
        })
        const attachments = resolveAttachments(
          this.#deps.db,
          command.threadId,
          command.attachmentIds ?? []
        )
        this.#send({ type: "ack", commandId: command.commandId })

        void runTurn(this.#deps.hub, command.threadId, async () => {
          // The tutor answered the original and would otherwise still be
          // holding it. Rolling replaces the window with a briefing rebuilt
          // from the thread as it now stands, without the removed exchange.
          await driver.roll(command.threadId, "rewind")
          await driver.send(command.threadId, command.text, {
            model: command.model,
            reasoning: command.reasoning,
            attachments,
          })
        })
        return
      }

      case "advance": {
        this.#requireThread(command.threadId)
        if (driver.isBusy(command.threadId)) {
          throw new Error("A turn is already running on this thread")
        }
        this.#checkModel(command.model)
        this.#send({ type: "ack", commandId: command.commandId })
        void runTurn(this.#deps.hub, command.threadId, () =>
          driver.advance(command.threadId, command.label, {
            model: command.model,
            reasoning: command.reasoning,
          })
        )
        return
      }

      case "resume": {
        this.#requireThread(command.threadId)
        if (driver.isBusy(command.threadId)) {
          throw new Error("A turn is already running on this thread")
        }
        // Checked here as well as in the driver so a client asking to resume a
        // thread that is not stalled gets told so, rather than having it land on
        // the thread as an error every subscriber then sees.
        if (!isStalled(this.#deps.db, command.threadId)) {
          throw new Error("This thread is not waiting on a reply")
        }
        this.#checkModel(command.model)
        this.#send({ type: "ack", commandId: command.commandId })
        void runTurn(this.#deps.hub, command.threadId, () =>
          driver.resume(command.threadId, {
            model: command.model,
            reasoning: command.reasoning,
          })
        )
        return
      }

      case "interrupt": {
        this.#requireThread(command.threadId)
        await driver.interrupt(command.threadId)
        this.#send({ type: "ack", commandId: command.commandId })
        return
      }

      case "roll-session": {
        this.#requireThread(command.threadId)
        await driver.roll(command.threadId)
        this.#send({ type: "ack", commandId: command.commandId })
        return
      }

      case "provider.connect": {
        const providers = this.#requireProviders()
        for (const flow of this.#logins.values()) {
          if (flow.providerId === command.providerId) {
            throw new Error("A login for that provider is already running")
          }
        }

        const flow = new LoginFlow(
          command.commandId,
          command.providerId,
          (frame) => this.#send(frame)
        )
        this.#logins.set(flow.flowId, flow)
        this.#send({ type: "ack", commandId: command.commandId })

        // Not awaited: the flow talks over the frames above, and holding the
        // command open would block the answers it is waiting for.
        void providers
          .connect(command.providerId, command.method, flow, flow.signal)
          .then(() => {
            this.#send({
              type: "auth.done",
              flowId: flow.flowId,
              ok: true,
              error: null,
            })
          })
          .catch((error: unknown) => {
            this.#send({
              type: "auth.done",
              flowId: flow.flowId,
              ok: false,
              error: error instanceof Error ? error.message : String(error),
            })
          })
          .finally(() => this.#logins.delete(flow.flowId))
        return
      }

      case "provider.answer": {
        const flow = this.#logins.get(command.flowId)
        if (!flow) throw new Error("That login is no longer running")
        flow.answer(command.promptId, command.value)
        this.#send({ type: "ack", commandId: command.commandId })
        return
      }

      case "provider.cancel": {
        // Already gone is the outcome asked for, so this is never an error.
        this.#logins.get(command.flowId)?.cancel()
        this.#send({ type: "ack", commandId: command.commandId })
        return
      }

      case "provider.disconnect": {
        await this.#requireProviders().disconnect(command.providerId)
        this.#send({ type: "ack", commandId: command.commandId })
        return
      }

      case "provider.enable": {
        this.#requireProviders().setEnabled(command.providerId, command.enabled)
        this.#send({ type: "ack", commandId: command.commandId })
        return
      }

      case "defaults.set": {
        this.#checkModel(command.model)
        setDefaults(this.#deps.db, {
          model: command.model,
          reasoning: command.reasoning,
        })
        this.#send({ type: "ack", commandId: command.commandId })
        return
      }
    }
  }

  /**
   * A turn may not name a provider that is switched off.
   *
   * The picker does not offer one, so this is a client working from a
   * catalogue that has since changed — better told than quietly moved onto
   * some other model halfway through a lesson.
   */
  #checkModel(model: string | undefined): void {
    if (!model) return
    if (isDisabled(getPreferences(this.#deps.db), model)) {
      throw new Error(`${model.split("/")[0]} is switched off in settings`)
    }
  }

  #requireProviders(): ProviderHost {
    const { providers } = this.#deps
    if (!providers) throw new Error("This driver has no providers to manage")
    return providers
  }

  #subscribe(threadId: string, afterSeq: number, commandId: string): void {
    this.#subscriptions.get(threadId)?.()

    // Register before replaying, buffering anything that arrives mid-replay, so
    // an event emitted while the backlog is being sent is neither lost nor sent
    // twice. Everything between here and `live = true` stays synchronous.
    const buffered: EventFrame[] = []
    let live = false

    const unsubscribe = this.#deps.hub.subscribe(threadId, (frame) => {
      if (live) this.#send(frame)
      else buffered.push(frame)
    })
    this.#subscriptions.set(threadId, unsubscribe)

    const backlog = this.#deps.hub.replay(threadId, afterSeq)
    for (const frame of backlog) this.#send(frame)

    let highest = backlog.at(-1)?.seq ?? afterSeq
    for (const frame of buffered) {
      if (frame.seq <= highest) continue
      this.#send(frame)
      highest = frame.seq
    }
    live = true

    this.#send({
      type: "subscribed",
      commandId,
      threadId,
      lastSeq: highest,
      busy: this.#deps.driver.isBusy(threadId),
    })
  }

  #requireThread(threadId: string): void {
    if (!getThread(this.#deps.db, threadId)) {
      throw new Error(`Unknown thread: ${threadId}`)
    }
  }

  #fail(commandId: string | null, message: string, code?: string): void {
    this.#send({
      type: "command.error",
      commandId,
      message,
      code: code ?? null,
    })
  }

  #send(frame: ServerFrame): void {
    if (this.#socket.readyState !== this.#socket.OPEN) return
    this.#socket.send(JSON.stringify(frame))
  }
}
