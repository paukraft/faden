import type { EventFrame, ThreadEvent } from "@workspace/contracts"
import type { Db } from "../db/index.ts"
import { appendEvent, lastSeq, readEvents } from "../store/events.ts"
import { getThread } from "../store/threads.ts"

export type EventListener = (frame: EventFrame) => void

/**
 * The single write path for thread events, and the only place events are
 * broadcast from.
 *
 * Order matters: persist, then notify. A listener can therefore never observe
 * something a reconnecting client would not replay, which is what makes
 * "refresh mid-turn" and "restart the server mid-turn" behave the same.
 */
export class ThreadHub {
  #listeners = new Map<string, Set<EventListener>>()
  readonly #db: Db

  constructor(db: Db) {
    this.#db = db
  }

  /**
   * Null when the thread is gone: deleting a topic stops the turn running on
   * it, and a turn stopped mid-sentence still has a flush timer to fire. That
   * write lands from a timer with no caller to catch it, so treating a
   * vanished thread as an error would take the server down for doing exactly
   * what it was asked to do. Any other failure is still a real one.
   */
  emit(threadId: string, event: ThreadEvent): EventFrame | null {
    let frame: EventFrame
    try {
      frame = appendEvent(this.#db, threadId, event)
    } catch (error) {
      if (getThread(this.#db, threadId)) throw error
      return null
    }

    const listeners = this.#listeners.get(threadId)
    if (listeners) {
      for (const listener of [...listeners]) {
        try {
          listener(frame)
        } catch (error) {
          // A broken subscriber must not abort the turn producing the event.
          console.error(`[hub] listener failed on ${event.type}:`, error)
        }
      }
    }

    return frame
  }

  subscribe(threadId: string, listener: EventListener): () => void {
    let listeners = this.#listeners.get(threadId)
    if (!listeners) {
      listeners = new Set()
      this.#listeners.set(threadId, listeners)
    }
    listeners.add(listener)

    return () => {
      const current = this.#listeners.get(threadId)
      if (!current) return
      current.delete(listener)
      if (current.size === 0) this.#listeners.delete(threadId)
    }
  }

  replay(threadId: string, afterSeq: number): EventFrame[] {
    return readEvents(this.#db, threadId, afterSeq)
  }

  lastSeq(threadId: string): number {
    return lastSeq(this.#db, threadId)
  }

  subscriberCount(threadId: string): number {
    return this.#listeners.get(threadId)?.size ?? 0
  }
}
