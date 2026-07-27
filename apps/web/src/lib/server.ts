import type {
  Attachment,
  MessagePageResponse,
  ModelListResponse,
  ProviderListResponse,
  ProviderModelsResponse,
  TopicDetailResponse,
  TopicListResponse,
  TopicSummary,
} from "@workspace/contracts"

/**
 * The Hekastos server: HTTP for reads, a socket for the live stream.
 *
 * It runs on your own machine, so this is a plain origin rather than anything
 * deployed. Types come from `@workspace/contracts` — the same schemas the server
 * validates against — so a change to the wire format is a compile error here
 * rather than a blank panel at runtime.
 */
export const SERVER_ORIGIN =
  import.meta.env.VITE_SERVER_ORIGIN ?? "http://127.0.0.1:4317"

/** Only needed when the server is bound off loopback. */
const TOKEN = import.meta.env.VITE_SERVER_TOKEN ?? ""

export const socketUrl = () => {
  const base = `${SERVER_ORIGIN.replace(/^http/, "ws")}/ws`
  return TOKEN ? `${base}?token=${encodeURIComponent(TOKEN)}` : base
}

export class ServerError extends Error {
  readonly status: number

  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${SERVER_ORIGIN}${path}`, {
    ...init,
    headers: {
      "content-type": "application/json",
      ...(TOKEN ? { authorization: `Bearer ${TOKEN}` } : {}),
      ...init?.headers,
    },
  })

  const text = await response.text()
  const body: unknown = text ? JSON.parse(text) : null

  if (!response.ok) {
    const message =
      (body as { error?: string } | null)?.error ?? response.statusText
    throw new ServerError(response.status, message)
  }
  return body as T
}

export const fetchTopics = () => api<TopicListResponse>("/api/topics")

export const fetchTopic = (threadId: string) =>
  api<TopicDetailResponse>(`/api/topics/${threadId}`)

export const fetchModels = () => api<ModelListResponse>("/api/models")

/**
 * Everything Pi can talk to, signed in or not — unlike `/api/models`, which is
 * only what this machine can actually run. Connecting one is a conversation, so
 * that goes over the socket.
 */
export const fetchProviders = () => api<ProviderListResponse>("/api/providers")

/** What one provider offers, reachable or not. Fetched when it is opened. */
export const fetchProviderModels = (providerId: string) =>
  api<ProviderModelsResponse>(`/api/providers/${providerId}/models`)

/**
 * The tail of the conversation. A topic thread runs for months, so a cold load
 * takes the recent window and pages backwards from there rather than pulling
 * everything ever said.
 */
export const fetchMessages = (threadId: string, before?: number) =>
  api<MessagePageResponse>(
    `/api/threads/${threadId}/messages?limit=100` +
      (before === undefined ? "" : `&before=${before}`)
  )

export const createTopic = (input: { title: string; goal?: string }) =>
  api<TopicSummary>("/api/topics", {
    method: "POST",
    body: JSON.stringify(input),
  })

/**
 * Ends a topic for good: the conversation, the notes it was built from and the
 * artifacts written for it. Nothing to undo it with — the server keeps no copy.
 */
export const deleteTopic = (threadId: string) =>
  api<null>(`/api/topics/${threadId}`, { method: "DELETE" })

/**
 * Sends one file up, ahead of the message that carries it.
 *
 * Raw body rather than multipart: one request per file means a slow photo does
 * not hold up the rest, and the upload is already done by the time they press
 * send. The name travels as a header, percent-encoded — headers are latin-1 and
 * filenames are not.
 */
export const uploadAttachment = (
  threadId: string,
  file: File,
  signal?: AbortSignal
) =>
  api<Attachment>(`/api/threads/${threadId}/attachments`, {
    method: "POST",
    headers: {
      "content-type": file.type || "application/octet-stream",
      "x-attachment-name": encodeURIComponent(file.name),
    },
    body: file,
    ...(signal ? { signal } : {}),
  })

/** Where the bytes come back from — the `src` of a thumbnail in the transcript. */
export const attachmentUrl = (attachmentId: string) =>
  `${SERVER_ORIGIN}/api/attachments/${attachmentId}/content` +
  (TOKEN ? `?token=${encodeURIComponent(TOKEN)}` : "")
