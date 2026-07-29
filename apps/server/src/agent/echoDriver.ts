import type { Attachment } from "@workspace/contracts"
import type { Db } from "../db/index.ts"
import { newId } from "../ids.ts"
import { getThread } from "../store/threads.ts"
import type { ThreadHub } from "../threads/hub.ts"
import { isStalled, lastTurnPrompt } from "../threads/recovery.ts"
import { AssistantTurn, appendUserMessage } from "../threads/turn.ts"
import type { RollReason, SendOptions, TurnDriver } from "./driver.ts"

const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms))

const OPENING = "What do you want out of this?"

/**
 * Streams a canned reply token by token.
 *
 * Exists to prove the substrate without a model in the loop: it produces real
 * message.start/delta/end sequences through the same hub, so replay, paging and
 * mid-turn reconnection can all be verified deterministically and offline.
 */
export class EchoDriver implements TurnDriver {
  #running = new Map<string, AbortController>()
  readonly #db: Db
  readonly #hub: ThreadHub
  readonly #tokenDelayMs: number

  constructor(db: Db, hub: ThreadHub, options: { tokenDelayMs?: number } = {}) {
    this.#db = db
    this.#hub = hub
    this.#tokenDelayMs = options.tokenDelayMs ?? 8
  }

  isBusy(threadId: string): boolean {
    return this.#running.has(threadId)
  }

  async begin(threadId: string, intro: string): Promise<void> {
    await this.#run(threadId, OPENING, intro)
  }

  async send(
    threadId: string,
    text: string,
    options?: SendOptions
  ): Promise<void> {
    const thread = getThread(this.#db, threadId)
    if (!thread) throw new Error(`Unknown thread: ${threadId}`)

    const attachments = options?.attachments ?? []
    const named = attachments.map((one) => one.name).join(", ")
    await this.#run(
      threadId,
      named ? `You said: ${text} (with ${named})` : `You said: ${text}`,
      text,
      attachments
    )
  }

  async advance(threadId: string, label: string): Promise<void> {
    await this.#run(threadId, "Next point would go here.", label)
  }

  /** Answers the stranded question again without re-recording it. */
  async resume(threadId: string): Promise<void> {
    if (this.isBusy(threadId)) throw new Error("Turn already in progress")
    if (!isStalled(this.#db, threadId)) {
      throw new Error("This thread is not waiting on a reply")
    }
    const prompt = lastTurnPrompt(this.#db, threadId)
    await this.#run(threadId, prompt ? `You said: ${prompt}` : OPENING)
  }

  async interrupt(threadId: string): Promise<void> {
    this.#running.get(threadId)?.abort()
  }

  async roll(threadId: string, reason: RollReason = "manual"): Promise<void> {
    this.#hub.emit(threadId, {
      type: "session.rolled",
      fromPath: null,
      toPath: "(echo)",
      reason,
    })
  }

  async shutdown(): Promise<void> {
    for (const abort of this.#running.values()) abort.abort()
    // #run clears its entry in a finally block, so this settles once every
    // turn has finished writing.
    const deadline = Date.now() + 5000
    while (this.#running.size > 0 && Date.now() < deadline) {
      await sleep(5)
    }
  }

  async release(threadId: string): Promise<void> {
    await this.interrupt(threadId)
  }

  async #run(
    threadId: string,
    reply: string,
    userText?: string,
    attachments: readonly Attachment[] = []
  ): Promise<void> {
    if (this.#running.has(threadId)) throw new Error("Turn already in progress")

    const abort = new AbortController()
    this.#running.set(threadId, abort)

    const turnId = newId("turn")
    if (userText !== undefined) {
      appendUserMessage(this.#db, this.#hub, {
        threadId,
        text: userText,
        turnId,
        attachments,
      })
    }
    this.#hub.emit(threadId, {
      type: "turn.start",
      turnId,
      ...(userText !== undefined ? { prompt: userText } : {}),
    })

    const turn = new AssistantTurn(this.#db, this.#hub, { threadId, turnId })
    try {
      for (const token of reply.split(/(?= )/)) {
        if (abort.signal.aborted) break
        turn.delta("text", token)
        await sleep(this.#tokenDelayMs)
      }

      const aborted = abort.signal.aborted
      turn.finish(aborted ? "interrupted" : "complete")
      this.#hub.emit(threadId, {
        type: "turn.end",
        turnId,
        reason: aborted ? "aborted" : "complete",
      })
    } catch (error) {
      turn.finish("error")
      this.#hub.emit(threadId, {
        type: "error",
        message: error instanceof Error ? error.message : String(error),
        code: null,
      })
      this.#hub.emit(threadId, { type: "turn.end", turnId, reason: "error" })
      throw error
    } finally {
      this.#running.delete(threadId)
    }
  }
}
