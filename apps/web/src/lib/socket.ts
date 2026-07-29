import type {
  ClientCommand,
  EventFrame,
  ReasoningLevel,
  ServerFrame,
} from "@workspace/contracts"

import { socketUrl } from "@/lib/server"

/** Backoff between reconnects, in ms. Caps quickly — this is localhost. */
const RETRY_MS = [250, 500, 1000, 2000, 4000]

export type ConnectionState = "connecting" | "live" | "offline"

/**
 * A command before it is numbered. Distributive on purpose — a plain
 * `Omit<ClientCommand, …>` collapses the union to its shared fields, which is
 * every command's `type` and nothing else.
 */
type Unsent = ClientCommand extends infer C
  ? C extends { commandId: string }
    ? Omit<C, "commandId">
    : never
  : never

export interface ThreadSocketHandlers {
  /**
   * `replay` marks the backlog a subscription opens with — events that already
   * happened, being caught up on. The projection folds them exactly like live
   * ones; anything that animates or announces must not.
   */
  onEvent: (frame: EventFrame, replay: boolean) => void
  onState: (state: ConnectionState) => void
  /** Whether a turn is running, as of the moment the subscription went live. */
  onBusy: (busy: boolean) => void
  /** A command was rejected — a turn already running, an unknown thread. */
  onCommandError: (message: string) => void
}

/**
 * One thread's live connection.
 *
 * Every event the server persists carries a monotonic `seq`, and a subscription
 * names the last one it saw. So a reconnect is not a resync problem: the server
 * replays exactly the gap. Closing the laptop mid-answer and opening it later
 * lands on the finished message with nothing missing and nothing doubled.
 */
export class ThreadSocket {
  #socket: WebSocket | null = null
  #timer: ReturnType<typeof setTimeout> | null = null
  #attempt = 0
  #closed = false
  #commandCounter = 0
  #lastSeq: number
  /** Until `subscribed` lands, everything arriving is backlog. */
  #catchingUp = true

  readonly #threadId: string
  readonly #handlers: ThreadSocketHandlers

  constructor(
    threadId: string,
    afterSeq: number,
    handlers: ThreadSocketHandlers
  ) {
    this.#threadId = threadId
    this.#lastSeq = afterSeq
    this.#handlers = handlers
    this.#connect()
  }

  /** `attachmentIds` are uploads already on the server, in reading order. */
  send(text: string, model: ModelChoice, attachmentIds: string[] = []): void {
    this.#command({
      type: "send",
      threadId: this.#threadId,
      text,
      ...(attachmentIds.length > 0 ? { attachmentIds } : {}),
      ...model,
    })
  }

  /**
   * Rewrite an earlier message of the learner's and carry on from there.
   *
   * Destructive: the server deletes that message and everything after it before
   * running the edit as a new turn. Only send this once the learner has
   * confirmed it — there is no undo on the other side.
   */
  edit(
    messageId: string,
    text: string,
    model: ModelChoice,
    attachmentIds: string[] = []
  ): void {
    this.#command({
      type: "edit",
      threadId: this.#threadId,
      messageId,
      text,
      ...(attachmentIds.length > 0 ? { attachmentIds } : {}),
      ...model,
    })
  }

  /** The learner pressed Next; the server decides what comes next, not the UI. */
  advance(label: string, model: ModelChoice): void {
    this.#command({
      type: "advance",
      threadId: this.#threadId,
      label,
      ...model,
    })
  }

  /**
   * Ask again for a reply that never came. Sends nothing of its own — the
   * question is already in the transcript, and the server re-runs the turn it
   * recorded rather than one this client reconstructs.
   */
  resume(model: ModelChoice): void {
    this.#command({ type: "resume", threadId: this.#threadId, ...model })
  }

  interrupt(): void {
    this.#command({ type: "interrupt", threadId: this.#threadId })
  }

  close(): void {
    this.#closed = true
    if (this.#timer) clearTimeout(this.#timer)
    this.#socket?.close()
    this.#socket = null
  }

  #command(command: Unsent): void {
    if (this.#socket?.readyState !== WebSocket.OPEN) {
      this.#handlers.onCommandError("Not connected to the server")
      return
    }
    this.#socket.send(
      JSON.stringify({ ...command, commandId: `web-${++this.#commandCounter}` })
    )
  }

  #connect(): void {
    if (this.#closed) return
    this.#handlers.onState("connecting")
    // A reconnect replays the gap, and a gap that spans a whole turn is a
    // backlog again however brief the drop was.
    this.#catchingUp = true

    const socket = new WebSocket(socketUrl())
    this.#socket = socket

    // Attached before `open` resolves on purpose: the server sends `hello`
    // immediately, and a handler registered inside onopen misses it.
    socket.onmessage = (event) => {
      const frame = JSON.parse(event.data as string) as ServerFrame

      if (frame.type === "event") {
        this.#lastSeq = Math.max(this.#lastSeq, frame.seq)
        this.#handlers.onEvent(frame, this.#catchingUp)
        return
      }
      if (frame.type === "subscribed") {
        this.#attempt = 0
        this.#catchingUp = false
        // After the backlog, so it wins over any replayed turn.start.
        this.#handlers.onBusy(frame.busy)
        this.#handlers.onState("live")
        return
      }
      if (frame.type === "command.error") {
        this.#handlers.onCommandError(frame.message)
      }
    }

    socket.onopen = () => {
      // Resume from the last event seen rather than from zero, so a reconnect
      // replays the gap instead of the entire course.
      socket.send(
        JSON.stringify({
          type: "subscribe",
          commandId: `web-${++this.#commandCounter}`,
          threadId: this.#threadId,
          afterSeq: this.#lastSeq,
        })
      )
    }

    socket.onclose = () => {
      if (this.#closed) return
      this.#handlers.onState("offline")
      const delay = RETRY_MS[Math.min(this.#attempt++, RETRY_MS.length - 1)]
      this.#timer = setTimeout(() => this.#connect(), delay)
    }

    // `close` always follows, and that is where the retry lives.
    socket.onerror = () => socket.close()
  }
}

export interface ModelChoice {
  model?: string
  reasoning?: ReasoningLevel
}
