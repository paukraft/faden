import type {
  Attachment,
  Message,
  MessageKind,
  MessageStatus,
} from "@workspace/contracts"
import type { Db } from "../db/index.ts"
import { claimAttachments } from "../store/attachments.ts"
import {
  appendContent,
  createMessage,
  finalizeMessage,
  tagMessage,
} from "../store/messages.ts"
import type { ThreadHub } from "./hub.ts"

/** How long tokens accumulate before being written and broadcast. */
export const DELTA_FLUSH_MS = 50

/** Flush early past this many buffered characters, whatever the timer says. */
const DELTA_FLUSH_CHARS = 2048

/**
 * One in-flight assistant message.
 *
 * Tokens are coalesced rather than persisted individually: per-token writes
 * would be thousands of tiny transactions, while never persisting until the end
 * would lose the whole turn on a crash. A short flush window bounds the loss to
 * roughly one interval and keeps a mid-turn refresh accurate.
 */
export class AssistantTurn {
  readonly message: Message

  #text = ""
  #thinking = ""
  #pending = { text: "", thinking: "" }
  #timer: NodeJS.Timeout | null = null
  #closed = false
  readonly #db: Db
  readonly #hub: ThreadHub

  constructor(
    db: Db,
    hub: ThreadHub,
    input: {
      threadId: string
      /** Groups every message this prompt produces. */
      turnId?: string | null
      kind?: MessageKind | null
      lessonId?: string | null
      pointId?: string | null
    }
  ) {
    this.#db = db
    this.#hub = hub
    this.message = createMessage(db, {
      threadId: input.threadId,
      role: "assistant",
      status: "streaming",
      turnId: input.turnId ?? null,
      kind: input.kind ?? null,
      lessonId: input.lessonId ?? null,
      pointId: input.pointId ?? null,
    })

    this.#hub.emit(input.threadId, {
      type: "message.start",
      messageId: this.message.id,
      turnId: this.message.turnId,
      ordinal: this.message.ordinal,
      role: "assistant",
      kind: this.message.kind,
      lessonId: this.message.lessonId,
      pointId: this.message.pointId,
      createdAt: this.message.createdAt,
    })
  }

  get id(): string {
    return this.message.id
  }

  get text(): string {
    return this.#text + this.#pending.text
  }

  delta(channel: "text" | "thinking", chunk: string): void {
    if (this.#closed || !chunk) return

    this.#pending[channel] += chunk

    const buffered = this.#pending.text.length + this.#pending.thinking.length
    if (buffered >= DELTA_FLUSH_CHARS) {
      this.flush()
      return
    }

    this.#timer ??= setTimeout(() => this.flush(), DELTA_FLUSH_MS)
  }

  flush(): void {
    if (this.#timer) {
      clearTimeout(this.#timer)
      this.#timer = null
    }

    for (const channel of ["text", "thinking"] as const) {
      const chunk = this.#pending[channel]
      if (!chunk) continue
      this.#pending[channel] = ""

      if (channel === "text") this.#text += chunk
      else this.#thinking += chunk

      appendContent(this.#db, this.message.id, channel, chunk)
      this.#hub.emit(this.message.threadId, {
        type: "message.delta",
        messageId: this.message.id,
        channel,
        text: chunk,
      })
    }
  }

  /**
   * Tags the turn once the agent declares what it is doing. Emitted separately
   * because the kind is generally not known until the agent calls `advance`,
   * which happens partway through the turn.
   *
   * Deliberately still allowed once the message has closed: a turn that writes
   * its prose before building a figure has already finished the message the
   * learner reads by the time the tools around it run, and an untagged message
   * is one the outline can never find again.
   */
  tag(tag: {
    kind: MessageKind
    pointId?: string | null
    label?: string | null
    lessonId?: string | null
  }): void {
    this.message.kind = tag.kind
    if (tag.pointId !== undefined) this.message.pointId = tag.pointId
    if (tag.label !== undefined) this.message.label = tag.label
    if (tag.lessonId !== undefined) this.message.lessonId = tag.lessonId
    tagMessage(this.#db, this.message.id, tag)
    this.#hub.emit(this.message.threadId, {
      type: "message.kind",
      messageId: this.message.id,
      kind: tag.kind,
      pointId: this.message.pointId,
      label: this.message.label,
    })
  }

  finish(status: MessageStatus = "complete"): Message {
    if (this.#closed) return this.message
    this.flush()
    this.#closed = true

    const thinking = this.#thinking || null
    finalizeMessage(this.#db, this.message.id, {
      status,
      content: this.#text,
      thinking,
      kind: this.message.kind,
    })

    this.#hub.emit(this.message.threadId, {
      type: "message.end",
      messageId: this.message.id,
      status,
      kind: this.message.kind,
      label: this.message.label,
      content: this.#text,
      thinking,
    })

    return { ...this.message, status, content: this.#text, thinking }
  }
}

/**
 * Runs a turn, surfacing a failure as a persisted `error` event on the thread
 * rather than to whoever asked for it.
 *
 * Turns outlive the request that starts them — the answer streams over the
 * event channel — so the caller is long gone by the time one fails. This is
 * what makes a failure visible to every client, including one that connects
 * later, and it matters most for failures before the turn produces anything at
 * all: a Pi session that cannot authenticate would otherwise be silence.
 */
export async function runTurn(
  hub: ThreadHub,
  threadId: string,
  run: () => Promise<void>
): Promise<void> {
  try {
    await run()
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    console.error("[turn] failed:", error)
    // A thread deleted mid-turn has nowhere to report this and nobody to read
    // it; the hub drops it rather than throwing back into a turn nobody awaits.
    hub.emit(threadId, { type: "error", message, code: "turn_failed" })
  }
}

/** Records a learner turn. Complete on arrival, so no streaming machinery. */
export function appendUserMessage(
  db: Db,
  hub: ThreadHub,
  input: {
    threadId: string
    text: string
    turnId?: string | null
    lessonId?: string | null
    /** Already resolved against the thread; bound to the message here. */
    attachments?: readonly Attachment[]
  }
): Message {
  const message = createMessage(db, {
    threadId: input.threadId,
    role: "user",
    status: "complete",
    turnId: input.turnId ?? null,
    lessonId: input.lessonId ?? null,
    content: input.text,
  })

  const attachments = claimAttachments(db, message.id, input.attachments ?? [])

  hub.emit(input.threadId, {
    type: "message.start",
    messageId: message.id,
    turnId: message.turnId,
    ordinal: message.ordinal,
    role: "user",
    kind: null,
    lessonId: message.lessonId,
    pointId: null,
    content: message.content,
    ...(attachments.length > 0 ? { attachments } : {}),
    createdAt: message.createdAt,
  })

  return { ...message, attachments }
}
