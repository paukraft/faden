import { useCallback, useEffect, useMemo, useRef, useState } from "react"

import type { ReasoningLevel } from "@workspace/contracts"

import type { Topic } from "@/lib/learning"
import { fetchMessages, fetchTopic } from "@/lib/server"
import type { ConnectionState, ModelChoice } from "@/lib/socket"
import { ThreadSocket } from "@/lib/socket"
import type { TopicState } from "@/lib/topic-store"
import { RELOAD_EVENTS, applyEvent, toTopic } from "@/lib/topic-store"

export interface TopicHandle {
  topic: Topic | null
  /** What the last turn here ran on, so the picker resumes on it. */
  threadModel: { model: string | null; reasoning: ReasoningLevel | null } | null
  busy: boolean
  /** The tutor owes a reply that never arrived, and can be asked for it again. */
  stalled: boolean
  error: string | null
  connection: ConnectionState
  /** `attachmentIds` are files already uploaded for this message. */
  send: (text: string, model: ModelChoice, attachmentIds?: string[]) => void
  /**
   * Rewrite one of the learner's earlier messages and take the thread from
   * there again. Everything after it is deleted, so confirm before calling.
   */
  edit: (
    messageId: string,
    text: string,
    model: ModelChoice,
    attachmentIds?: string[]
  ) => void
  /** `label` is the button pressed; it lands in the transcript as the learner's. */
  advance: (label: string, model: ModelChoice) => void
  /** Re-run the turn that never answered. Nothing is re-sent. */
  resume: (model: ModelChoice) => void
  interrupt: () => void
}

/**
 * A topic, live.
 *
 * The history comes over HTTP and everything after it over the socket, joined
 * at the thread's `lastSeq` — so nothing is missed in the gap between the two
 * requests, and a reconnect resumes from the last event actually seen rather
 * than replaying the course.
 */
export function useTopic(threadId: string | null): TopicHandle {
  const [state, setState] = useState<TopicState | null>(null)
  const [connection, setConnection] = useState<ConnectionState>("connecting")
  const socketRef = useRef<ThreadSocket | null>(null)

  useEffect(() => {
    if (!threadId) return
    let live = true
    setState(null)

    // Reloads the structural half — lessons, roadmap, artifacts — leaving the
    // message list alone, because it is authoritative and still streaming.
    const refresh = async () => {
      const detail = await fetchTopic(threadId)
      if (live) setState((current) => (current ? { ...current, detail } : null))
    }

    const open = async () => {
      const [detail, page] = await Promise.all([
        fetchTopic(threadId),
        fetchMessages(threadId),
      ])
      if (!live) return

      setState({
        detail,
        messages: page.messages,
        error: null,
        // Corrected a moment later by the `subscribed` frame, which is what
        // knows whether a turn is running — the tutor's opening turn on a brand
        // new topic, or one a reload landed in the middle of.
        busy: false,
      })

      socketRef.current = new ThreadSocket(threadId, page.lastSeq, {
        onEvent: (frame) => {
          setState((current) =>
            current ? applyEvent(current, frame.event) : current
          )
          if (RELOAD_EVENTS.has(frame.event.type)) void refresh()
        },
        onBusy: (busy) =>
          setState((current) => (current ? { ...current, busy } : current)),
        onState: setConnection,
        onCommandError: (message) =>
          setState((current) =>
            current ? { ...current, error: message } : current
          ),
      })
    }

    void open()

    return () => {
      live = false
      socketRef.current?.close()
      socketRef.current = null
    }
  }, [threadId])

  const topic = useMemo(() => (state ? toTopic(state) : null), [state])

  // Stable across the deltas of a streaming turn, so the composer's picker is
  // not reset out from under the learner on every token.
  const model = state?.detail.thread.model ?? null
  const reasoning = state?.detail.thread.reasoning ?? null
  const threadModel = useMemo(
    () => (state ? { model, reasoning } : null),
    [state === null, model, reasoning]
  )

  const send = useCallback(
    (text: string, model: ModelChoice, attachmentIds?: string[]) => {
      socketRef.current?.send(text, model, attachmentIds)
    },
    []
  )

  const edit = useCallback(
    (
      messageId: string,
      text: string,
      model: ModelChoice,
      attachmentIds?: string[]
    ) => {
      socketRef.current?.edit(messageId, text, model, attachmentIds)
    },
    []
  )

  const advance = useCallback((label: string, model: ModelChoice) => {
    socketRef.current?.advance(label, model)
  }, [])

  const resume = useCallback((model: ModelChoice) => {
    socketRef.current?.resume(model)
  }, [])

  const interrupt = useCallback(() => socketRef.current?.interrupt(), [])

  const busy = state?.busy ?? false

  /**
   * The tutor owes a reply that never arrived.
   *
   * Read off the transcript rather than tracked, because everything that can
   * strand a turn — the server killed mid-answer, a provider that refused, a
   * session that would not start — leaves the same shape behind: the learner
   * spoke last. Empty assistant messages are already dropped by the projection,
   * so a turn that failed before its prose does not read as an answer. An empty
   * topic counts too: that is an opening turn that never landed.
   *
   * Only once the subscription is live, because `busy` is a guess until the
   * server says otherwise — without this, every reload mid-answer would flash a
   * retry over a turn that is still running.
   */
  const stalled =
    !!topic &&
    !busy &&
    connection === "live" &&
    (topic.messages.at(-1)?.role ?? "user") === "user"

  return {
    topic,
    threadModel,
    busy,
    stalled,
    error: state?.error ?? null,
    connection,
    send,
    edit,
    advance,
    resume,
    interrupt,
  }
}
