import type { IncomingMessage, ServerResponse } from "node:http"
import type { ModelListResponse } from "@workspace/contracts"
import type { ProviderHost } from "./agent/providers.ts"
import type { Config } from "./config.ts"
import type { Db } from "./db/index.ts"
import { newId } from "./ids.ts"
import {
  getArtifact,
  listArtifactVersions,
  listArtifacts,
} from "./store/artifacts.ts"
import { createAttachment, getAttachment } from "./store/attachments.ts"
import { listLessons, getLesson } from "./store/lessons.ts"
import { listMessages } from "./store/messages.ts"
import { listCheckResults, listWatchItems } from "./store/teaching.ts"
import {
  createTopic,
  deleteTopic,
  getTopic,
  listTopics,
} from "./store/topics.ts"
import { createThread, getThread, listThreads } from "./store/threads.ts"
import {
  createWorkspace,
  getWorkspace,
  listWorkspaces,
} from "./store/workspaces.ts"
import {
  MAX_ATTACHMENT_BYTES,
  readAttachment,
  writeAttachment,
} from "./workspace/attachments.ts"

export const SERVER_VERSION = "0.0.0"

/** Supplied by whatever knows about models — the Pi driver, when there is one. */
export interface HttpDeps {
  listModels?: () => Promise<ModelListResponse>
  /** Who Pi can talk to, what it is signed in to, and what each one offers. */
  providers?: ProviderHost
  workspacesDir: string
  /**
   * Starts the tutor's opening turn on a topic that was just created. Not
   * awaited by the request that triggers it: the turn streams over the socket
   * the client is about to open, and takes far longer than a response should.
   */
  beginTopic?: (threadId: string) => void
  /**
   * Stops the tutor on a topic about to be deleted and drops what is held for
   * it. Awaited, unlike `beginTopic`: a session still writing into the
   * workspace would put back the directory being removed.
   */
  endTopic?: (threadId: string) => Promise<void>
}

class HttpError extends Error {
  readonly status: number
  readonly code: string | undefined

  constructor(status: number, message: string, code?: string) {
    super(message)
    this.status = status
    this.code = code
  }
}

const json = (res: ServerResponse, status: number, body: unknown) => {
  const payload = JSON.stringify(body)
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "content-length": Buffer.byteLength(payload),
  })
  res.end(payload)
}

async function readBody(req: IncomingMessage, limit: number): Promise<Buffer> {
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of req) {
    size += (chunk as Buffer).length
    if (size > limit) throw new HttpError(413, "Request body too large")
    chunks.push(chunk as Buffer)
  }
  return Buffer.concat(chunks)
}

async function readJson(req: IncomingMessage): Promise<unknown> {
  // Artifact HTML arrives via tools, not HTTP, so this can stay small.
  const body = await readBody(req, 1_000_000)
  if (body.length === 0) return {}
  try {
    return JSON.parse(body.toString("utf8"))
  } catch {
    throw new HttpError(400, "Body is not valid JSON")
  }
}

const str = (value: unknown, field: string): string => {
  if (typeof value !== "string" || !value.trim()) {
    throw new HttpError(400, `Missing or invalid "${field}"`)
  }
  return value
}

/**
 * Reads go over HTTP; the socket carries streaming and mutation. Splitting them
 * keeps history and lists curl-able, which matters a great deal while there is
 * no UI to drive the system.
 */
export function createRequestHandler(db: Db, config: Config, deps: HttpDeps) {
  return async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    try {
      cors(req, res, config)
      if (req.method === "OPTIONS") {
        res.writeHead(204)
        res.end()
        return
      }

      const url = new URL(req.url ?? "/", "http://localhost")
      const segments = url.pathname.split("/").filter(Boolean)
      const method = req.method ?? "GET"

      if (!authorized(req, config, url)) {
        throw new HttpError(
          401,
          "Missing or invalid bearer token",
          "unauthorized"
        )
      }

      if (segments[0] !== "api") throw new HttpError(404, "Not found")
      await route(db, config, deps, req, res, method, segments.slice(1), url)
    } catch (error) {
      if (error instanceof HttpError) {
        json(res, error.status, { error: error.message, code: error.code })
        return
      }
      console.error("[http] unhandled:", error)
      json(res, 500, { error: "Internal error" })
    }
  }
}

/**
 * The web app is served by its own Vite dev server on another port, so every
 * call it makes here is cross-origin. Not a boundary worth defending: the token
 * is what guards a non-loopback bind, and on loopback the agent already has a
 * shell on this machine.
 */
function cors(req: IncomingMessage, res: ServerResponse, config: Config): void {
  res.setHeader("access-control-allow-origin", req.headers.origin ?? "*")
  res.setHeader("access-control-allow-methods", "GET, POST, DELETE, OPTIONS")
  res.setHeader(
    "access-control-allow-headers",
    "authorization, content-type, x-attachment-name"
  )
  if (config.token) res.setHeader("access-control-allow-credentials", "true")
}

export function authorized(
  req: IncomingMessage,
  config: Config,
  url?: URL
): boolean {
  if (!config.token) return true
  const header = req.headers.authorization
  const [scheme, value] = (header ?? "").split(" ")
  if (scheme?.toLowerCase() === "bearer" && value === config.token) return true

  // An `<img src>` cannot carry a header, so attachment bytes take the token as
  // a query parameter — the same concession the WebSocket handshake makes, and
  // for the same reason.
  return (
    !!url &&
    isAttachmentContent(url) &&
    url.searchParams.get("token") === config.token
  )
}

const isAttachmentContent = (url: URL): boolean =>
  /^\/api\/attachments\/[^/]+\/content$/.test(url.pathname)

async function route(
  db: Db,
  config: Config,
  deps: HttpDeps,
  req: IncomingMessage,
  res: ServerResponse,
  method: string,
  segments: string[],
  url: URL
): Promise<void> {
  const [resource, id, sub] = segments

  if (resource === "health" && method === "GET") {
    json(res, 200, { ok: true, version: SERVER_VERSION })
    return
  }

  if (resource === "models" && method === "GET") {
    if (!deps.listModels) {
      throw new HttpError(503, "No model catalogue on this driver", "no_models")
    }
    json(res, 200, await deps.listModels())
    return
  }

  // Every provider Pi knows how to talk to, connected or not — unlike
  // `/api/models`, which is only what this machine can actually run. Connecting
  // one is a conversation, so it goes over the socket instead.
  if (resource === "providers" && method === "GET") {
    if (!deps.providers) {
      throw new HttpError(
        503,
        "No provider catalogue on this driver",
        "no_models"
      )
    }
    if (!id) {
      json(res, 200, await deps.providers.list())
      return
    }
    // Per provider and on demand: the list above carries every provider Pi
    // knows, and folding a hundred models into each of them would make opening
    // settings cost more than reading one ever does.
    if (sub === "models") {
      json(res, 200, { models: await deps.providers.models(id) })
      return
    }
  }

  if (resource === "topics") {
    if (!id && method === "GET") {
      json(res, 200, { topics: listTopics(db) })
      return
    }
    if (!id && method === "POST") {
      const body = (await readJson(req)) as { title?: unknown; goal?: unknown }
      const topic = createTopic(db, {
        title: str(body.title, "title"),
        goal: typeof body.goal === "string" ? body.goal : undefined,
        workspacesDir: deps.workspacesDir,
      })
      json(res, 201, topic)
      // A topic that opens on an empty conversation is one the learner has to
      // prod before anything happens; the tutor speaks first instead.
      deps.beginTopic?.(topic.id)
      return
    }
    if (id && method === "GET") {
      const topic = getTopic(db, id)
      if (!topic) throw new HttpError(404, "Topic not found")
      json(res, 200, topic)
      return
    }
    // Takes the workspace with it — see deleteTopic. The tutor is stopped
    // first, because a live session would keep writing into a directory that is
    // being removed.
    if (id && method === "DELETE") {
      if (!getThread(db, id)) throw new HttpError(404, "Topic not found")
      await deps.endTopic?.(id)
      deleteTopic(db, id, { artifactsSrcDir: config.artifactsSrcDir })
      res.writeHead(204)
      res.end()
      return
    }
  }

  if (resource === "workspaces") {
    if (!id && method === "GET") {
      json(res, 200, { workspaces: listWorkspaces(db) })
      return
    }
    if (!id && method === "POST") {
      const body = (await readJson(req)) as { dir?: unknown; title?: unknown }
      const workspace = createWorkspace(db, {
        dir: str(body.dir, "dir"),
        title: typeof body.title === "string" ? body.title : undefined,
      })
      json(res, 201, workspace)
      return
    }
    if (id && method === "GET") {
      const workspace = getWorkspace(db, id)
      if (!workspace) throw new HttpError(404, "Workspace not found")
      json(res, 200, {
        workspace,
        threads: listThreads(db, id),
        lessons: listLessons(db, id),
        watchItems: listWatchItems(db, id),
      })
      return
    }
  }

  if (resource === "threads") {
    if (!id && method === "POST") {
      const body = (await readJson(req)) as {
        workspaceId?: unknown
        title?: unknown
      }
      const workspaceId = str(body.workspaceId, "workspaceId")
      if (!getWorkspace(db, workspaceId)) {
        throw new HttpError(404, "Workspace not found")
      }
      json(
        res,
        201,
        createThread(db, {
          workspaceId,
          title: typeof body.title === "string" ? body.title : undefined,
        })
      )
      return
    }

    if (id && method === "GET") {
      const thread = getThread(db, id)
      if (!thread) throw new HttpError(404, "Thread not found")

      if (!sub) {
        json(res, 200, {
          thread,
          lesson: thread.currentLessonId
            ? getLesson(db, thread.currentLessonId)
            : null,
          artifacts: listArtifacts(db, id),
        })
        return
      }

      if (sub === "messages") {
        const beforeParam = url.searchParams.get("before")
        const limitParam = url.searchParams.get("limit")
        const page = listMessages(db, id, {
          before: beforeParam ? Number.parseInt(beforeParam, 10) : null,
          limit: limitParam ? Number.parseInt(limitParam, 10) : undefined,
        })
        json(res, 200, { ...page, lastSeq: thread.lastSeq })
        return
      }

      if (sub === "checks") {
        json(res, 200, { results: listCheckResults(db, id) })
        return
      }
    }

    // One file per request, body raw. Multipart would buy nothing here: the
    // composer uploads each pick as it happens, so a slow photo does not hold
    // up the fast ones and removing one before sending cancels a single call.
    if (id && sub === "attachments" && method === "POST") {
      json(res, 201, await uploadAttachment(db, req, id))
      return
    }
  }

  if (
    resource === "attachments" &&
    id &&
    sub === "content" &&
    method === "GET"
  ) {
    sendAttachment(db, res, id)
    return
  }

  if (resource === "artifacts" && id && method === "GET") {
    const artifact = getArtifact(db, id)
    if (!artifact) throw new HttpError(404, "Artifact not found")
    json(res, 200, { artifact, versions: listArtifactVersions(db, artifact) })
    return
  }

  throw new HttpError(404, "Not found")
}

/** The directory a thread's files live in — its workspace. */
function threadWorkspaceDir(db: Db, threadId: string): string {
  const thread = getThread(db, threadId)
  if (!thread) throw new HttpError(404, "Thread not found")
  const workspace = getWorkspace(db, thread.workspaceId)
  if (!workspace) throw new HttpError(404, "Workspace not found")
  return workspace.dir
}

/**
 * Takes one uploaded file, writes it into the workspace and records it.
 *
 * Unclaimed on purpose: the send that follows names the ids it is carrying, so
 * a file picked and then removed in the composer never reaches the tutor. The
 * name is a header rather than a path — headers are latin-1, so the client
 * percent-encodes it — and only ever used for display and for the filename.
 */
async function uploadAttachment(
  db: Db,
  req: IncomingMessage,
  threadId: string
) {
  const dir = threadWorkspaceDir(db, threadId)

  const header = req.headers["x-attachment-name"]
  const raw = Array.isArray(header) ? header[0] : header
  if (!raw) throw new HttpError(400, `Missing "x-attachment-name"`)
  let name: string
  try {
    name = decodeURIComponent(raw).trim()
  } catch {
    throw new HttpError(400, `"x-attachment-name" is not percent-encoded`)
  }
  if (!name) throw new HttpError(400, `Missing or invalid "x-attachment-name"`)

  const declared = (req.headers["content-type"] ?? "").split(";")[0]?.trim()
  const mimeType = /^[\w.+-]+\/[\w.+-]+$/.test(declared ?? "")
    ? declared!
    : "application/octet-stream"

  const bytes = await readBody(req, MAX_ATTACHMENT_BYTES)
  if (bytes.length === 0) throw new HttpError(400, "Attachment is empty")

  // The id names the file, so it is minted before the bytes are written. Bytes
  // first, then the row: a file with no row is invisible, a row with no file is
  // a broken thumbnail.
  const id = newId("attachment")
  const path = writeAttachment(dir, { id, name, bytes })

  return createAttachment(db, {
    id,
    threadId,
    name,
    mimeType,
    size: bytes.length,
    path,
  })
}

/** The bytes back, for the thumbnail in the transcript. */
function sendAttachment(db: Db, res: ServerResponse, id: string): void {
  const attachment = getAttachment(db, id)
  if (!attachment) throw new HttpError(404, "Attachment not found")

  let bytes: Buffer
  try {
    bytes = readAttachment(
      threadWorkspaceDir(db, attachment.threadId),
      attachment.path
    )
  } catch {
    // The workspace is the learner's own directory and they may well tidy it.
    throw new HttpError(404, "Attachment file is gone")
  }

  res.writeHead(200, {
    "content-type": attachment.mimeType,
    "content-length": bytes.length,
    // Never as an attachment download: this is a thumbnail in a conversation.
    "content-disposition": `inline; filename*=UTF-8''${encodeURIComponent(attachment.name)}`,
    // Immutable once written, and the id is unique per upload.
    "cache-control": "private, max-age=31536000, immutable",
  })
  res.end(bytes)
}
