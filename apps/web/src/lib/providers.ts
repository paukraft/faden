import type {
  AuthMethodType,
  AuthNotice,
  AuthPrompt,
  ProviderConnection,
  ServerFrame,
} from "@workspace/contracts"
import { useCallback, useEffect, useRef, useState } from "react"

import type { ModelChoice } from "@/lib/models"
import { fetchProviders, socketUrl } from "@/lib/server"

export type { AuthMethodType, AuthNotice, AuthPrompt, ProviderConnection }

/**
 * A login in progress.
 *
 * Pi's flows are conversations rather than calls — open this URL, or paste the
 * code; which method; enter the key — so this is what has been said so far and
 * what is currently being asked, not a spinner with a result at the end.
 */
export interface Login {
  providerId: string
  method: AuthMethodType
  /** Everything the flow has said, oldest first. */
  notices: Array<AuthNotice>
  /** The question outstanding right now, if any. */
  asking: { promptId: string; prompt: AuthPrompt } | null
  /** Set once it is over, either way. */
  outcome: { ok: boolean; error: string | null } | null
}

/**
 * The settings page's own connection.
 *
 * It subscribes to nothing: a login belongs to no thread, and the only reason
 * it is a socket at all is that the server has to be able to ask questions
 * back. A dropped connection ends any flow on it — the server cancels what it
 * cannot finish asking about — so this reports the drop rather than papering
 * over it, and only reconnects once there is nothing in flight.
 */
class ProviderSocket {
  #socket: WebSocket | null = null
  #timer: ReturnType<typeof setTimeout> | null = null
  #closed = false
  #counter = 0
  #pending = new Map<
    string,
    { resolve: () => void; reject: (e: Error) => void }
  >()

  readonly #onFrame: (frame: ServerFrame) => void
  readonly #onDrop: () => void

  constructor(onFrame: (frame: ServerFrame) => void, onDrop: () => void) {
    this.#onFrame = onFrame
    this.#onDrop = onDrop
    this.#connect()
  }

  /** Starts a login and resolves with the id its frames will carry. */
  async connect(providerId: string, method: AuthMethodType): Promise<string> {
    const flowId = `web-${++this.#counter}`
    await this.#command(flowId, {
      type: "provider.connect",
      providerId,
      method,
    })
    return flowId
  }

  answer(flowId: string, promptId: string, value: string): Promise<void> {
    return this.#command(`web-${++this.#counter}`, {
      type: "provider.answer",
      flowId,
      promptId,
      value,
    })
  }

  cancel(flowId: string): Promise<void> {
    return this.#command(`web-${++this.#counter}`, {
      type: "provider.cancel",
      flowId,
    })
  }

  disconnect(providerId: string): Promise<void> {
    return this.#command(`web-${++this.#counter}`, {
      type: "provider.disconnect",
      providerId,
    })
  }

  setEnabled(providerId: string, enabled: boolean): Promise<void> {
    return this.#command(`web-${++this.#counter}`, {
      type: "provider.enable",
      providerId,
      enabled,
    })
  }

  setDefaults(choice: ModelChoice): Promise<void> {
    return this.#command(`web-${++this.#counter}`, {
      type: "defaults.set",
      model: choice.modelId,
      reasoning: choice.reasoning,
    })
  }

  close(): void {
    this.#closed = true
    if (this.#timer) clearTimeout(this.#timer)
    this.#socket?.close()
    this.#socket = null
  }

  /** Resolves when the server acknowledges it, rejects when it refuses. */
  #command(commandId: string, command: Record<string, unknown>): Promise<void> {
    return new Promise((resolve, reject) => {
      if (this.#socket?.readyState !== WebSocket.OPEN) {
        reject(new Error("Not connected to the server"))
        return
      }
      this.#pending.set(commandId, { resolve, reject })
      this.#socket.send(JSON.stringify({ ...command, commandId }))
    })
  }

  #connect(): void {
    if (this.#closed) return
    const socket = new WebSocket(socketUrl())
    this.#socket = socket

    socket.onmessage = (event) => {
      const frame = JSON.parse(event.data as string) as ServerFrame

      if (frame.type === "ack") {
        this.#settle(frame.commandId)?.resolve()
        return
      }
      if (frame.type === "command.error") {
        const waiting = frame.commandId ? this.#settle(frame.commandId) : null
        if (waiting) waiting.reject(new Error(frame.message))
        return
      }
      this.#onFrame(frame)
    }

    socket.onclose = () => {
      for (const waiting of this.#pending.values()) {
        waiting.reject(new Error("Lost the connection to the server"))
      }
      this.#pending.clear()
      if (this.#closed) return
      this.#onDrop()
      // Localhost: either it is coming straight back or the server is down, and
      // this page is readable from cache either way.
      this.#timer = setTimeout(() => this.#connect(), 1000)
    }

    socket.onerror = () => socket.close()
  }

  #settle(commandId: string) {
    const waiting = this.#pending.get(commandId)
    this.#pending.delete(commandId)
    return waiting
  }
}

/**
 * Which providers exist, which are connected, and the login in progress.
 *
 * The list is the server's read of Pi's own auth, so every mutation ends in a
 * refetch rather than a local edit: what "connected" means is Pi's answer —
 * a stored token, an environment variable, an AWS profile — and guessing at it
 * here is how a page ends up disagreeing with the thing it configures.
 */
export function useProviders() {
  const [providers, setProviders] = useState<Array<ProviderConnection>>([])
  const [authPath, setAuthPath] = useState<string | null>(null)
  const [loaded, setLoaded] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [login, setLogin] = useState<Login | null>(null)
  /** The provider a disconnect is running for — one at a time is plenty. */
  const [releasing, setReleasing] = useState<string | null>(null)

  const socketRef = useRef<ProviderSocket | null>(null)
  const flowRef = useRef<string | null>(null)

  const reload = useCallback(async () => {
    try {
      const next = await fetchProviders()
      setProviders(next.providers)
      setAuthPath(next.authPath)
      setError(null)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "unknown")
    } finally {
      setLoaded(true)
    }
  }, [])

  useEffect(() => {
    void reload()
  }, [reload])

  useEffect(() => {
    const socket = new ProviderSocket(
      (frame) => {
        // Frames from a flow this page has already walked away from.
        if ("flowId" in frame && frame.flowId !== flowRef.current) return

        setLogin((current) => {
          if (!current) return current
          switch (frame.type) {
            case "auth.notice":
              return { ...current, notices: [...current.notices, frame.notice] }
            case "auth.prompt":
              return {
                ...current,
                asking: { promptId: frame.promptId, prompt: frame.prompt },
              }
            case "auth.prompt.closed":
              return current.asking?.promptId === frame.promptId
                ? { ...current, asking: null }
                : current
            case "auth.done":
              return {
                ...current,
                asking: null,
                outcome: { ok: frame.ok, error: frame.error },
              }
            default:
              return current
          }
        })

        if (frame.type === "auth.done") {
          flowRef.current = null
          // Signing in changes what the model picker can offer, so the list has
          // to come from the server again either way — a failed attempt may
          // still have got as far as storing something.
          void reload()
        }
      },
      () => {
        flowRef.current = null
        setLogin((current) =>
          current && !current.outcome
            ? {
                ...current,
                asking: null,
                outcome: {
                  ok: false,
                  error: "Lost the connection to the server",
                },
              }
            : current
        )
      }
    )
    socketRef.current = socket
    return () => {
      socket.close()
      socketRef.current = null
      flowRef.current = null
    }
  }, [reload])

  const connect = useCallback(
    async (providerId: string, method: AuthMethodType) => {
      const socket = socketRef.current
      if (!socket) return
      setLogin({ providerId, method, notices: [], asking: null, outcome: null })
      try {
        flowRef.current = await socket.connect(providerId, method)
      } catch (cause) {
        setLogin((current) =>
          current
            ? {
                ...current,
                outcome: {
                  ok: false,
                  error: cause instanceof Error ? cause.message : "unknown",
                },
              }
            : current
        )
      }
    },
    []
  )

  const answer = useCallback(async (promptId: string, value: string) => {
    const flowId = flowRef.current
    if (!socketRef.current || !flowId) return
    // Cleared here rather than on the reply: the flow's next step may take
    // seconds, and leaving the question on screen invites answering it twice.
    setLogin((current) =>
      current?.asking?.promptId === promptId
        ? { ...current, asking: null }
        : current
    )
    await socketRef.current.answer(flowId, promptId, value).catch(() => {})
  }, [])

  /** Abandon the login, or dismiss one that has already finished. */
  const dismiss = useCallback(() => {
    const flowId = flowRef.current
    flowRef.current = null
    setLogin(null)
    if (flowId) void socketRef.current?.cancel(flowId).catch(() => {})
  }, [])

  const disconnect = useCallback(
    async (providerId: string) => {
      if (!socketRef.current) return
      setReleasing(providerId)
      try {
        await socketRef.current.disconnect(providerId)
        await reload()
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : "unknown")
      } finally {
        setReleasing(null)
      }
    },
    [reload]
  )

  /**
   * Take a provider out of play, or put it back.
   *
   * Optimistic, unlike everything else here: the switch has to move under the
   * finger, and unlike a login there is no flow to lose — the refetch that
   * follows is what settles it, and a failure puts the switch back.
   */
  const setEnabled = useCallback(
    async (providerId: string, enabled: boolean) => {
      if (!socketRef.current) return
      setProviders((current) =>
        current.map((provider) =>
          provider.id === providerId ? { ...provider, enabled } : provider
        )
      )
      try {
        await socketRef.current.setEnabled(providerId, enabled)
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : "unknown")
      } finally {
        await reload()
      }
    },
    [reload]
  )

  /** What a turn runs on when neither it nor its thread has said. */
  const setDefaults = useCallback(async (choice: ModelChoice) => {
    if (!socketRef.current) return
    try {
      await socketRef.current.setDefaults(choice)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "unknown")
    }
  }, [])

  return {
    providers,
    authPath,
    loaded,
    error,
    login,
    releasing,
    connect,
    answer,
    dismiss,
    disconnect,
    setEnabled,
    setDefaults,
  }
}
