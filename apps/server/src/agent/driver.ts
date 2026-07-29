/**
 * What the socket layer needs from whatever is actually producing turns.
 *
 * Phase 1 ships an echo implementation so the persistence, streaming and replay
 * paths can be exercised before Pi is wired in; the Pi-backed driver implements
 * the same surface.
 */
import type {
  Attachment,
  ReasoningLevel,
  ThreadEventOf,
} from "@workspace/contracts"

/**
 * Why a thread's context window is being replaced. Taken from the event it is
 * announced with, so the two cannot drift apart.
 */
export type RollReason = ThreadEventOf<"session.rolled">["reason"]

/**
 * Which model to run this turn on. Absent fields continue with whatever the
 * thread last used, so a client that does not care never has to say.
 */
export interface ModelChoice {
  model?: string | undefined
  reasoning?: ReasoningLevel | undefined
}

/** A learner's message can carry files; every other turn is text alone. */
export interface SendOptions extends ModelChoice {
  /** Resolved uploads, in the order the learner picked them. */
  attachments?: readonly Attachment[] | undefined
}

export interface TurnDriver {
  /**
   * Open a freshly created topic. `intro` is what the learner typed to start
   * it — recorded as their first message, and what the tutor names the topic
   * from before it asks them anything.
   */
  begin(threadId: string, intro: string, choice?: ModelChoice): Promise<void>
  /** Deliver a learner message, with any files they attached, and run a turn. */
  send(threadId: string, text: string, options?: SendOptions): Promise<void>
  /**
   * The learner pressed Next — ask for the next queue item. `label` is what
   * they clicked, recorded as their message.
   */
  advance(threadId: string, label: string, choice?: ModelChoice): Promise<void>
  /**
   * Re-run the turn the tutor owes, recording no new learner message.
   *
   * The rescue path for a turn that died before it said anything. Must reject on
   * a thread that is not stalled — an answer already given is not re-rollable
   * from here.
   */
  resume(threadId: string, choice?: ModelChoice): Promise<void>
  /** Stop the in-flight turn, if any. */
  interrupt(threadId: string): Promise<void>
  /**
   * Replace this thread's context window, keeping the transcript.
   *
   * The next turn starts from a briefing rebuilt out of current state rather
   * than from anything the previous window remembered — which is what a rewind
   * needs, and what a lesson boundary uses.
   */
  roll(threadId: string, reason?: RollReason): Promise<void>
  /** Release any resources held for a thread. */
  release(threadId: string): Promise<void>
  /**
   * Stop every in-flight turn and wait for them to settle.
   *
   * Must be awaited before the database is closed: a turn that is still
   * streaming will keep writing, and yanking the connection out from under it
   * throws "database is not open" mid-write.
   */
  shutdown(): Promise<void>
  /** True while a turn is running, used to reject overlapping sends. */
  isBusy(threadId: string): boolean
}
