import type {
  Attachment,
  MessagePageResponse,
  PassportResponse,
  PagePreviewResponse,
  ModelListResponse,
  ProfileResponse,
  ProfileUpdateRequest,
  ProviderListResponse,
  ProviderModelsResponse,
  ReasoningLevel,
  TopicArchiveRequest,
  TopicDetailResponse,
  TopicListResponse,
  TopicSummary,
  UsageReportResponse,
} from "@workspace/contracts"

import { originOn } from "@/lib/origin"

/**
 * The Faden server: HTTP for reads, a socket for the live stream.
 *
 * It runs on your own machine, so this is a plain origin rather than anything
 * deployed — at whichever host this page was opened at; see `lib/origin`. Types
 * come from `@workspace/contracts` — the same schemas the server validates
 * against — so a change to the wire format is a compile error here rather than
 * a blank panel at runtime.
 */
export const SERVER_ORIGIN = originOn(4317, import.meta.env.VITE_SERVER_ORIGIN)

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
 * The bill: what was spent, when, and on which model.
 *
 * Not folded into the topic list, which already carries a per-course total.
 * This is the same spend cut the ways a list of courses cannot cut it — by day
 * and by model — and only one screen ever asks for it.
 */
export const fetchUsage = () => api<UsageReportResponse>("/api/usage")

/**
 * The Knowledge Passport: one per install, because it is one per person.
 *
 * Not scoped to a topic — that is the whole point of it. Every course reads it,
 * so it is worth being able to see what they are all being told.
 */
export const fetchPassport = () => api<PassportResponse>("/api/passport")

/** A hand edit. The tutor writes this file too; whoever wrote last wins. */
export const savePassport = (markdown: string) =>
  api<PassportResponse>("/api/passport", {
    method: "PUT",
    body: JSON.stringify({ markdown }),
  })

/**
 * What the learner said about themselves: their name, and how they want the
 * tutor to sound. Beside the Passport rather than in it — the tutor rewrites
 * whole sections of that file, and these two are nobody's to rewrite but theirs.
 */
export const fetchProfile = () => api<ProfileResponse>("/api/profile")

/** Both at once, because the screen holds both. A blank name clears it. */
export const saveProfile = (profile: ProfileUpdateRequest) =>
  api<ProfileResponse>("/api/profile", {
    method: "PUT",
    body: JSON.stringify(profile),
  })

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

/**
 * Starts a topic from what the learner wrote — their words, not a title. The
 * tutor answers them and names the topic; nothing here picks either.
 */
export const createTopic = (input: {
  intro: string
  model?: string
  reasoning?: ReasoningLevel
}) =>
  api<TopicSummary>("/api/topics", {
    method: "POST",
    body: JSON.stringify(input),
  })

/**
 * Puts a topic away, or takes it back out. Nothing is lost either way — the row
 * comes back as the server now has it, which is how the lists learn about it.
 */
export const setTopicArchived = (threadId: string, archived: boolean) =>
  api<TopicSummary>(`/api/topics/${threadId}`, {
    method: "PATCH",
    body: JSON.stringify({ archived } satisfies TopicArchiveRequest),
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

/**
 * A cited host's icon, served from here rather than from the site.
 *
 * The server fetches each one once and keeps it, so reading a lesson does not
 * announce itself to every publication the tutor quoted. 404 when the site has
 * no icon — the pill falls back to a monogram.
 */
export const faviconUrl = (host: string) =>
  `${SERVER_ORIGIN}/api/favicons/${encodeURIComponent(host)}` +
  (TOKEN ? `?token=${encodeURIComponent(TOKEN)}` : "")

/**
 * What a cited page says about itself, read from the page as the card opens.
 *
 * Through the server because a browser cannot read another origin's markup —
 * and because a card that fetched its own picture would tell the publisher
 * which lesson is on screen. Nothing is kept on either side; this is the page
 * as it stands now.
 */
export const fetchPreview = (url: string, signal?: AbortSignal) =>
  api<PagePreviewResponse>(`/api/previews/${encodeURIComponent(url)}`, {
    ...(signal ? { signal } : {}),
  })
