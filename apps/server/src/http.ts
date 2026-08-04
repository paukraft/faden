import type { IncomingMessage, ServerResponse } from "node:http"
import type {
  ModelListResponse,
  ReasoningLevel,
  TutorCharacter,
} from "@workspace/contracts"
import { TUTOR_CHARACTERS } from "@workspace/contracts"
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
import { faviconFor, previewFor } from "./pageMeta.ts"
import {
  getPreferences,
  setCharacter,
  setLearnerName,
} from "./store/preferences.ts"
import { normalizeUrl } from "./store/sources.ts"
import { listLessons, getLesson } from "./store/lessons.ts"
import { listMessages } from "./store/messages.ts"
import { listCheckResults, listWatchItems } from "./store/teaching.ts"
import {
  createTopic,
  deleteTopic,
  getTopic,
  listTopics,
  setTopicArchived,
} from "./store/topics.ts"
import { createThread, getThread, listThreads } from "./store/threads.ts"
import { usageReport } from "./store/usage.ts"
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
import { readPassport, writePassport } from "./workspace/passport.ts"

export const SERVER_VERSION = "0.0.0"

/** Supplied by whatever knows about models — the Pi driver, when there is one. */
export interface HttpDeps {
  listModels?: () => Promise<ModelListResponse>
  /** Who Pi can talk to, what it is signed in to, and what each one offers. */
  providers?: ProviderHost
  workspacesDir: string
  /**
   * Starts the tutor's opening turn on a topic that was just created, from
   * what the learner typed to start it. Not awaited by the request that
   * triggers it: the turn streams over the socket the client is about to open,
   * and takes far longer than a response should.
   */
  beginTopic?: (
    threadId: string,
    intro: string,
    choice: { model?: string; reasoning?: ReasoningLevel }
  ) => void
  /**
   * Stops the tutor on a topic about to be deleted and drops what is held for
   * it. Awaited, unlike `beginTopic`: a session still writing into the
   * workspace would put back the directory being removed.
   */
  endTopic?: (threadId: string) => Promise<void>
  /**
   * Something every course reads has changed, so the sessions holding the old
   * copy should be replaced before their next turn. Nothing is interrupted:
   * a briefing is rebuilt from durable state, so a roll costs the learner
   * nothing but the tokens to re-read it.
   */
  settingsChanged?: () => void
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

const isCharacter = (value: unknown): value is TutorCharacter =>
  typeof value === "string" &&
  TUTOR_CHARACTERS.includes(value as TutorCharacter)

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
  // PUT included because the two singletons the learner owns — their Passport
  // and their profile — are written that way, and PATCH because putting a topic
  // away changes one field of one. A method missing from here is a save the
  // browser refuses before the server ever sees it.
  res.setHeader(
    "access-control-allow-methods",
    "GET, POST, PUT, PATCH, DELETE, OPTIONS"
  )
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

  // An `<img src>` cannot carry a header, so image bytes take the token as a
  // query parameter — the same concession the WebSocket handshake makes, and
  // for the same reason.
  return (
    !!url && isImageBytes(url) && url.searchParams.get("token") === config.token
  )
}

const isImageBytes = (url: URL): boolean =>
  /^\/api\/attachments\/[^/]+\/content$/.test(url.pathname) ||
  /^\/api\/favicons\/[^/]+$/.test(url.pathname)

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

  // A singleton, because it is one per person and this install is one person's.
  // Editable here rather than only by the tutor: it is a claim about the learner
  // that every future course will act on, so they get to strike a line out.
  if (resource === "passport") {
    if (method === "GET") {
      json(res, 200, { markdown: readPassport(deps.workspacesDir) })
      return
    }
    if (method === "PUT") {
      const body = (await readJson(req)) as { markdown?: unknown }
      if (typeof body.markdown !== "string") {
        throw new HttpError(400, `Missing or invalid "markdown"`)
      }
      json(res, 200, {
        markdown: writePassport(deps.workspacesDir, body.markdown).trim(),
      })
      return
    }
  }

  // Beside the Passport and over the same transport, because they are the same
  // kind of thing: one per person, no stream to join, and nothing a socket
  // would add. What separates them is who writes — the tutor rewrites the
  // Passport, and only this screen writes these.
  if (resource === "profile") {
    if (method === "GET") {
      const { learnerName, character } = getPreferences(db)
      json(res, 200, { name: learnerName, character })
      return
    }
    if (method === "PUT") {
      const body = (await readJson(req)) as {
        name?: unknown
        character?: unknown
      }
      if (typeof body.name !== "string") {
        throw new HttpError(400, `Missing or invalid "name"`)
      }
      if (!isCharacter(body.character)) {
        throw new HttpError(400, `Missing or invalid "character"`)
      }
      setCharacter(db, body.character)
      // Both of these live in the system prompt, which is only built when a
      // session starts — so without this, a course mid-session would go on
      // using the old name until it happened to roll.
      deps.settingsChanged?.()
      json(res, 200, {
        // What was stored rather than what was sent: the name is trimmed and
        // bounded on the way in, and the field should show what took effect.
        name: setLearnerName(db, body.name),
        character: body.character,
      })
      return
    }
  }

  // The bill, whole. Read-only and asked for by one screen, so it goes over
  // HTTP like the rest of the reads rather than being pushed down the socket at
  // a page that is usually not open.
  if (resource === "usage" && method === "GET") {
    json(res, 200, usageReport(db))
    return
  }

  if (resource === "topics") {
    if (!id && method === "GET") {
      json(res, 200, { topics: listTopics(db) })
      return
    }
    if (!id && method === "POST") {
      const body = (await readJson(req)) as {
        intro?: unknown
        model?: unknown
        reasoning?: unknown
      }
      const intro = str(body.intro, "intro").trim()
      const topic = createTopic(db, {
        intro,
        workspacesDir: deps.workspacesDir,
      })
      json(res, 201, topic)
      // What they wrote is the first message of the conversation, answered
      // straight away — a new topic is a reply to them rather than a blank page.
      deps.beginTopic?.(topic.id, intro, {
        ...(typeof body.model === "string" ? { model: body.model } : {}),
        ...(typeof body.reasoning === "string"
          ? { reasoning: body.reasoning as ReasoningLevel }
          : {}),
      })
      return
    }
    if (id && method === "GET") {
      const topic = getTopic(db, id)
      if (!topic) throw new HttpError(404, "Topic not found")
      json(res, 200, topic)
      return
    }
    // Putting it away and taking it back out are the same request with a
    // different boolean, and neither touches a file: the topic keeps its
    // directory, its conversation and its records, and only stops being
    // volunteered by the lists that are about what you are working on.
    if (id && method === "PATCH") {
      const body = (await readJson(req)) as { archived?: unknown }
      if (typeof body.archived !== "boolean") {
        throw new HttpError(400, `Missing or invalid "archived"`)
      }
      const topic = setTopicArchived(db, id, body.archived)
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

  // A citation pill and the card it opens. All three go through this server so
  // the learner's browser never announces to a publisher which lesson is on
  // screen — and none of it is stored, so what is shown is what the site says
  // now. See pageMeta.ts.
  if (resource === "favicons" && id && method === "GET") {
    await sendFavicon(res, id)
    return
  }

  if (resource === "previews" && id && method === "GET") {
    const preview = await previewFor(pageUrl(id))
    if (!preview) throw new HttpError(404, "Nothing to preview")
    // Short-lived: long enough that moving along a row of pills is not a row of
    // requests, short enough that a card is never yesterday's.
    res.setHeader("cache-control", "private, max-age=300")
    json(res, 200, preview)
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

/**
 * A page url arriving as a path segment.
 *
 * Normalized rather than trusted: this becomes an outbound request, and the
 * only thing worth reaching from here is a web page. Anything else — a `file:`
 * path, a `gopher:` url — is refused before it is fetched.
 */
function pageUrl(encoded: string): string {
  let raw: string
  try {
    raw = decodeURIComponent(encoded)
  } catch {
    throw new HttpError(400, "Not a url")
  }
  const parsed = normalizeUrl(raw)
  if (!parsed) throw new HttpError(400, "Not a web url")
  return parsed.url
}

/**
 * A host's icon, for the pill under a cited turn.
 *
 * 404 when the site has none: the pill draws a monogram instead, which is a
 * better answer than a broken image and needs nothing from the client but an
 * `onError`.
 */
async function sendFavicon(res: ServerResponse, host: string): Promise<void> {
  // Only ever a hostname — this ends up in an outbound request, and a path or a
  // port smuggled through the route would make it somebody else's.
  if (!/^[a-z0-9.-]{1,253}$/.test(host) || host.includes("..")) {
    throw new HttpError(400, "Not a hostname")
  }

  const icon = await faviconFor(host)
  if (!icon) throw new HttpError(404, "No icon for that host")

  res.writeHead(200, {
    "content-type": icon.mimeType,
    "content-length": icon.bytes.length,
    // A day, because an icon is the slowest thing on the web to change and this
    // is the only thing standing between a scrolled conversation and one
    // request per pill per paint. The browser holds it; nothing here does.
    "cache-control": "private, max-age=86400",
  })
  res.end(icon.bytes)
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
