import assert from "node:assert/strict"
import { createServer, type Server } from "node:http"
import { mkdtempSync, readFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { after, describe, it } from "node:test"
import { WebSocket } from "ws"
import type { Attachment, EventFrame, ServerFrame } from "@workspace/contracts"
import type { TurnDriver } from "./agent/driver.ts"
import { EchoDriver } from "./agent/echoDriver.ts"
import type { ProviderHost } from "./agent/providers.ts"
import type { Config } from "./config.ts"
import { openDb, type Db } from "./db/index.ts"
import { createRequestHandler } from "./http.ts"
import { listMessages } from "./store/messages.ts"
import { getPreferences, setProviderEnabled } from "./store/preferences.ts"
import { createThread } from "./store/threads.ts"
import { createWorkspace } from "./store/workspaces.ts"
import { ThreadHub } from "./threads/hub.ts"
import { appendUserMessage } from "./threads/turn.ts"
import { attachWebSocket } from "./ws.ts"

const tmp = mkdtempSync(join(tmpdir(), "faden-ws-"))
after(() => rmSync(tmp, { recursive: true, force: true }))

let counter = 0

interface Harness {
  url: string
  /** `http://…`, for the read and upload routes. */
  origin: string
  threadId: string
  /** Where this thread's files land. */
  workspaceDir: string
  /** Exposed so a test can strand a turn the way a crash would. */
  db: Db
  hub: ThreadHub
  close: () => Promise<void>
}

async function harness(
  options: {
    token?: string
    tokenDelayMs?: number
    driver?: (db: Db, hub: ThreadHub) => TurnDriver
    providers?: ProviderHost
  } = {}
): Promise<Harness> {
  const db = openDb(":memory:")
  const hub = new ThreadHub(db)
  const workspace = createWorkspace(db, { dir: join(tmp, `ws-${++counter}`) })
  const thread = createThread(db, {
    workspaceId: workspace.id,
    title: "Physics",
  })

  const config: Config = {
    dataDir: tmp,
    port: 0,
    artifactPort: 0,
    artifactsSrcDir: join(tmp, "artifacts-src"),
    artifactsBaseDir: join(tmp, "artifacts-base"),
    host: "127.0.0.1",
    token: options.token ?? null,
  }

  // Slow enough that a turn can reliably be interrupted mid-stream.
  const driver =
    options.driver?.(db, hub) ??
    new EchoDriver(db, hub, { tokenDelayMs: options.tokenDelayMs ?? 15 })
  const server: Server = createServer(
    createRequestHandler(db, config, {
      workspacesDir: tmp,
      endTopic: (threadId) => driver.release(threadId),
    })
  )
  const wss = attachWebSocket(server, {
    db,
    hub,
    driver,
    config,
    ...(options.providers ? { providers: options.providers } : {}),
  })

  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve))
  const address = server.address()
  if (!address || typeof address === "string") throw new Error("no address")

  return {
    url: `ws://127.0.0.1:${address.port}/ws`,
    origin: `http://127.0.0.1:${address.port}`,
    threadId: thread.id,
    workspaceDir: workspace.dir,
    db,
    hub,
    close: async () => {
      // Order matters: stop turns before closing the database, or a turn that is
      // still streaming writes into a closed connection.
      await driver.shutdown()
      // `server.close()` waits for open connections to drain, and a WebSocket
      // never drains on its own — so tear the sockets down explicitly first.
      for (const socket of wss.clients) socket.terminate()
      wss.close()
      server.closeAllConnections()
      await new Promise<void>((resolve) => server.close(() => resolve()))
      db.close()
    },
  }
}

/** A socket that records every frame and can await specific conditions. */
class Client {
  readonly frames: ServerFrame[] = []
  #socket: WebSocket
  #waiters: { test: () => boolean; resolve: () => void }[] = []
  #commandId = 0

  private constructor(socket: WebSocket) {
    this.#socket = socket
    socket.on("message", (raw) => {
      this.frames.push(JSON.parse(raw.toString()) as ServerFrame)
      for (const waiter of [...this.#waiters]) {
        if (!waiter.test()) continue
        this.#waiters = this.#waiters.filter((w) => w !== waiter)
        waiter.resolve()
      }
    })
  }

  static async connect(url: string): Promise<Client> {
    const socket = new WebSocket(url)
    // The server sends `hello` the moment it accepts the connection, so the
    // handler has to be attached before `open` resolves or the frame is lost.
    // Real clients need the same discipline.
    const client = new Client(socket)
    await new Promise<void>((resolve, reject) => {
      socket.once("open", () => resolve())
      socket.once("error", reject)
    })
    return client
  }

  get events(): EventFrame[] {
    return this.frames.filter((f): f is EventFrame => f.type === "event")
  }

  eventsOfType(type: string): EventFrame[] {
    return this.events.filter((f) => f.event.type === type)
  }

  send(command: Record<string, unknown>): void {
    this.#socket.send(
      JSON.stringify({ commandId: `c${++this.#commandId}`, ...command })
    )
  }

  waitFor(test: () => boolean, label: string, timeoutMs = 5000): Promise<void> {
    if (test()) return Promise.resolve()
    return new Promise((resolve, reject) => {
      const timer = setTimeout(
        () => reject(new Error(`timed out waiting for ${label}`)),
        timeoutMs
      )
      this.#waiters.push({
        test,
        resolve: () => {
          clearTimeout(timer)
          resolve()
        },
      })
    })
  }

  waitForEvent(type: string, label = type): Promise<void> {
    return this.waitFor(() => this.eventsOfType(type).length > 0, label)
  }

  close(): void {
    this.#socket.close()
  }
}

const subscribedBusy = (client: Client): boolean | undefined =>
  client.frames.find((f) => f.type === "subscribed")?.busy

describe("websocket protocol", () => {
  it("greets with hello and answers ping", async () => {
    const h = await harness()
    const client = await Client.connect(h.url)

    await client.waitFor(
      () => client.frames.some((f) => f.type === "hello"),
      "hello"
    )
    client.send({ type: "ping" })
    await client.waitFor(
      () => client.frames.some((f) => f.type === "pong"),
      "pong"
    )

    client.close()
    await h.close()
  })

  it("rejects malformed commands without dropping the connection", async () => {
    const h = await harness()
    const client = await Client.connect(h.url)

    // Missing `text`.
    client.send({ type: "send", threadId: h.threadId })
    await client.waitFor(
      () => client.frames.some((f) => f.type === "command.error"),
      "command.error"
    )

    const error = client.frames.find((f) => f.type === "command.error")
    assert.equal(
      error?.type === "command.error" ? error.code : null,
      "invalid_command"
    )

    // Connection survives, so the client can recover.
    client.send({ type: "ping" })
    await client.waitFor(
      () => client.frames.some((f) => f.type === "pong"),
      "pong after error"
    )

    client.close()
    await h.close()
  })

  it("rejects commands for unknown threads", async () => {
    const h = await harness()
    const client = await Client.connect(h.url)

    client.send({ type: "subscribe", threadId: "thr_nope", afterSeq: 0 })
    await client.waitFor(
      () => client.frames.some((f) => f.type === "command.error"),
      "unknown thread error"
    )

    client.close()
    await h.close()
  })

  it("streams a turn and signals when the client is live", async () => {
    const h = await harness()
    const client = await Client.connect(h.url)

    client.send({ type: "subscribe", threadId: h.threadId, afterSeq: 0 })
    await client.waitFor(
      () => client.frames.some((f) => f.type === "subscribed"),
      "subscribed"
    )

    client.send({ type: "send", threadId: h.threadId, text: "ok" })
    await client.waitForEvent("turn.end")

    const kinds = client.events.map((f) => f.event.type)
    assert.deepEqual(
      [...new Set(kinds)].sort(),
      [
        "message.delta",
        "message.end",
        "message.start",
        "turn.end",
        "turn.start",
      ].sort()
    )

    // The user turn and the assistant turn both land as messages.
    assert.equal(client.eventsOfType("message.start").length, 2)

    client.close()
    await h.close()
  })

  it("refuses a second turn while one is running", async () => {
    // The echo reply is one token per word, so the prompt has to be long enough
    // that the turn is still streaming when the second command arrives.
    const h = await harness({ tokenDelayMs: 60 })
    const client = await Client.connect(h.url)

    client.send({ type: "subscribe", threadId: h.threadId, afterSeq: 0 })
    await client.waitFor(
      () => client.frames.some((f) => f.type === "subscribed"),
      "subscribed"
    )

    client.send({
      type: "send",
      threadId: h.threadId,
      text: "one two three four five six seven eight nine ten",
    })
    await client.waitForEvent("message.delta")
    client.send({ type: "send", threadId: h.threadId, text: "second" })

    await client.waitFor(
      () => client.frames.some((f) => f.type === "command.error"),
      "busy rejection"
    )

    client.close()
    await h.close()
  })

  it("tells a client joining mid-turn that a turn is running", async () => {
    // Otherwise the composer is live under a streaming answer: the client's
    // own `turn.start` may be older than the events it asked for, and a turn
    // that has not produced a token yet leaves no trace in the backlog at all.
    const h = await harness({ tokenDelayMs: 60 })
    const first = await Client.connect(h.url)

    first.send({ type: "subscribe", threadId: h.threadId, afterSeq: 0 })
    await first.waitFor(
      () => first.frames.some((f) => f.type === "subscribed"),
      "subscribed"
    )

    first.send({
      type: "send",
      threadId: h.threadId,
      text: "one two three four five six seven eight nine ten",
    })
    await first.waitForEvent("message.delta")

    const late = await Client.connect(h.url)
    late.send({ type: "subscribe", threadId: h.threadId, afterSeq: 99 })
    await late.waitFor(
      () => late.frames.some((f) => f.type === "subscribed"),
      "subscribed"
    )
    assert.equal(subscribedBusy(late), true)

    await first.waitForEvent("turn.end")

    const after = await Client.connect(h.url)
    after.send({ type: "subscribe", threadId: h.threadId, afterSeq: 99 })
    await after.waitFor(
      () => after.frames.some((f) => f.type === "subscribed"),
      "subscribed"
    )
    assert.equal(subscribedBusy(after), false)

    first.close()
    late.close()
    after.close()
    await h.close()
  })

  it("resumes mid-turn from afterSeq without gap or duplication", async () => {
    const h = await harness()
    const first = await Client.connect(h.url)

    first.send({ type: "subscribe", threadId: h.threadId, afterSeq: 0 })
    await first.waitFor(
      () => first.frames.some((f) => f.type === "subscribed"),
      "subscribed"
    )

    first.send({
      type: "send",
      threadId: h.threadId,
      text: "a longer sentence to stream",
    })

    // Drop the connection partway through, as a browser refresh would.
    await first.waitFor(
      () => first.eventsOfType("message.delta").length >= 1,
      "first delta"
    )
    const seenSeqs = first.events.map((f) => f.seq)
    const lastSeen = seenSeqs.at(-1)!
    first.close()

    const second = await Client.connect(h.url)
    second.send({ type: "subscribe", threadId: h.threadId, afterSeq: lastSeen })
    await second.waitForEvent("turn.end")

    const resumedSeqs = second.events.map((f) => f.seq)
    assert.ok(resumedSeqs.length > 0, "resumed client received the remainder")
    assert.ok(
      resumedSeqs.every((seq) => seq > lastSeen),
      "no event already seen is replayed"
    )
    assert.deepEqual(
      resumedSeqs,
      [...resumedSeqs].sort((a, b) => a - b),
      "resumed events stay ordered"
    )

    // Stitching both halves must reconstruct one unbroken sequence.
    const stitched = [...seenSeqs, ...resumedSeqs]
    assert.deepEqual(
      stitched,
      [...new Set(stitched)],
      "no duplicates across the reconnect"
    )

    const ended = second.eventsOfType("message.end").at(-1)
    assert.ok(ended && ended.event.type === "message.end")
    assert.equal(ended.event.status, "complete")

    second.close()
    await h.close()
  })

  it("replays a completed thread identically to the live stream", async () => {
    const h = await harness()
    const live = await Client.connect(h.url)

    live.send({ type: "subscribe", threadId: h.threadId, afterSeq: 0 })
    await live.waitFor(
      () => live.frames.some((f) => f.type === "subscribed"),
      "subscribed"
    )
    live.send({ type: "send", threadId: h.threadId, text: "hello there" })
    await live.waitForEvent("turn.end")
    const liveEvents = live.events
    live.close()

    const replay = await Client.connect(h.url)
    replay.send({ type: "subscribe", threadId: h.threadId, afterSeq: 0 })
    await replay.waitFor(
      () => replay.eventsOfType("turn.end").length > 0,
      "replayed turn.end"
    )

    // This is the guarantee that makes reconnection safe: a client that was
    // never present sees exactly what a live client saw.
    assert.deepEqual(replay.events, liveEvents)

    replay.close()
    await h.close()
  })

  it("marks an interrupted turn and stops streaming", async () => {
    const h = await harness()
    const client = await Client.connect(h.url)

    client.send({ type: "subscribe", threadId: h.threadId, afterSeq: 0 })
    await client.waitFor(
      () => client.frames.some((f) => f.type === "subscribed"),
      "subscribed"
    )

    client.send({
      type: "send",
      threadId: h.threadId,
      text: "a much longer sentence that keeps on streaming for a while",
    })
    await client.waitForEvent("message.delta")
    client.send({ type: "interrupt", threadId: h.threadId })

    await client.waitForEvent("turn.end")
    const ended = client.eventsOfType("turn.end").at(-1)
    assert.ok(ended && ended.event.type === "turn.end")
    assert.equal(ended.event.reason, "aborted")

    const message = client.eventsOfType("message.end").at(-1)
    assert.ok(message && message.event.type === "message.end")
    assert.equal(message.event.status, "interrupted")

    client.close()
    await h.close()
  })

  it("stops sending after unsubscribe", async () => {
    const h = await harness()
    const client = await Client.connect(h.url)

    client.send({ type: "subscribe", threadId: h.threadId, afterSeq: 0 })
    await client.waitFor(
      () => client.frames.some((f) => f.type === "subscribed"),
      "subscribed"
    )
    client.send({ type: "unsubscribe", threadId: h.threadId })
    await client.waitFor(
      () => client.frames.some((f) => f.type === "ack"),
      "unsubscribe ack"
    )

    const before = client.events.length
    client.send({ type: "send", threadId: h.threadId, text: "quiet please" })
    await new Promise((done) => setTimeout(done, 300))
    assert.equal(client.events.length, before, "no events after unsubscribe")

    client.close()
    await h.close()
  })
})

describe("resuming a stalled turn", () => {
  /**
   * The state a crash between recording the question and answering it leaves:
   * the learner's message and an open turn, with nothing behind either.
   */
  const strand = (h: Harness, text: string) => {
    appendUserMessage(h.db, h.hub, { threadId: h.threadId, text })
    h.hub.emit(h.threadId, {
      type: "turn.start",
      turnId: "trn_dead",
      prompt: text,
    })
  }

  it("answers the stranded question without recording it twice", async () => {
    const h = await harness()
    const client = await Client.connect(h.url)

    strand(h, "manifolds")
    client.send({ type: "subscribe", threadId: h.threadId, afterSeq: 0 })
    await client.waitFor(
      () => client.frames.some((f) => f.type === "subscribed"),
      "subscribed"
    )

    client.send({ type: "resume", threadId: h.threadId })
    await client.waitForEvent("turn.end")

    const ended = client.eventsOfType("message.end").at(-1)
    assert.ok(ended && ended.event.type === "message.end")
    assert.equal(
      ended.event.content,
      "You said: manifolds",
      "re-runs the prompt the stalled turn recorded"
    )

    const users = client
      .eventsOfType("message.start")
      .filter(
        (f) => f.event.type === "message.start" && f.event.role === "user"
      )
    assert.equal(users.length, 1, "the question is not appended a second time")

    client.close()
    await h.close()
  })

  it("refuses to resume a thread that is not waiting on a reply", async () => {
    const h = await harness()
    const client = await Client.connect(h.url)

    client.send({ type: "subscribe", threadId: h.threadId, afterSeq: 0 })
    await client.waitFor(
      () => client.frames.some((f) => f.type === "subscribed"),
      "subscribed"
    )

    client.send({ type: "send", threadId: h.threadId, text: "ok" })
    await client.waitForEvent("turn.end")

    // Answered, so there is nothing owed — this must not re-roll the reply.
    client.send({ type: "resume", threadId: h.threadId })
    await client.waitFor(
      () => client.frames.some((f) => f.type === "command.error"),
      "resume rejected"
    )
    assert.equal(
      client.eventsOfType("turn.start").length,
      1,
      "no second turn was started"
    )

    client.close()
    await h.close()
  })
})

describe("editing a message", () => {
  it("cuts the thread back to it and answers the new one", async () => {
    const h = await harness()
    const client = await Client.connect(h.url)

    client.send({ type: "subscribe", threadId: h.threadId, afterSeq: 0 })
    await client.waitFor(
      () => client.frames.some((f) => f.type === "subscribed"),
      "subscribed"
    )

    client.send({ type: "send", threadId: h.threadId, text: "first" })
    await client.waitForEvent("turn.end")
    const edited = client
      .eventsOfType("message.start")
      .find((f) => f.event.type === "message.start" && f.event.role === "user")
    assert.ok(edited && edited.event.type === "message.start")

    client.send({
      type: "edit",
      threadId: h.threadId,
      messageId: edited.event.messageId,
      text: "second",
    })
    await client.waitFor(
      () => client.eventsOfType("turn.end").length === 2,
      "the edited turn finished"
    )

    const rewound = client.eventsOfType("thread.rewound").at(-1)
    assert.ok(rewound && rewound.event.type === "thread.rewound")
    assert.equal(rewound.event.fromOrdinal, 0)

    // The transcript is the edit and its reply, and nothing of the original.
    assert.deepEqual(
      listMessages(h.db, h.threadId).messages.map((message) => message.content),
      ["second", "You said: second"]
    )

    // And the tutor is no longer holding the version it was asked about.
    assert.equal(client.eventsOfType("session.rolled").length, 1)

    client.close()
    await h.close()
  })

  it("refuses to edit the tutor's messages, leaving the thread alone", async () => {
    const h = await harness()
    const client = await Client.connect(h.url)

    client.send({ type: "subscribe", threadId: h.threadId, afterSeq: 0 })
    await client.waitFor(
      () => client.frames.some((f) => f.type === "subscribed"),
      "subscribed"
    )
    client.send({ type: "send", threadId: h.threadId, text: "first" })
    await client.waitForEvent("turn.end")

    const reply = client
      .eventsOfType("message.start")
      .find(
        (f) => f.event.type === "message.start" && f.event.role === "assistant"
      )
    assert.ok(reply && reply.event.type === "message.start")

    client.send({
      type: "edit",
      threadId: h.threadId,
      messageId: reply.event.messageId,
      text: "nice try",
    })
    await client.waitFor(
      () => client.frames.some((f) => f.type === "command.error"),
      "edit rejected"
    )
    assert.equal(client.eventsOfType("thread.rewound").length, 0)
    assert.equal(client.eventsOfType("turn.start").length, 1)

    client.close()
    await h.close()
  })
})

describe("turn failures", () => {
  it("persists an error event when the turn cannot even start", async () => {
    // Stands in for a Pi session that fails to authenticate: the throw happens
    // before any turn.start, so without persistence the client would be acked
    // and then hear nothing at all.
    const failing: TurnDriver = {
      isBusy: () => false,
      begin: async () => {},
      send: async () => {
        throw new Error("Could not start a Pi session. Run `pi` and /login.")
      },
      advance: async () => {},
      resume: async () => {},
      interrupt: async () => {},
      roll: async () => {},
      release: async () => {},
      shutdown: async () => {},
    }

    const h = await harness({ driver: () => failing })
    const client = await Client.connect(h.url)

    client.send({ type: "subscribe", threadId: h.threadId, afterSeq: 0 })
    await client.waitFor(
      () => client.frames.some((f) => f.type === "subscribed"),
      "subscribed"
    )
    client.send({ type: "send", threadId: h.threadId, text: "teach me" })

    await client.waitForEvent("error")
    const error = client.eventsOfType("error").at(-1)
    assert.ok(error && error.event.type === "error")
    assert.match(error.event.message, /\/login/)
    assert.equal(error.event.code, "turn_failed")

    // And a client that arrives later still learns the turn failed.
    const late = await Client.connect(h.url)
    late.send({ type: "subscribe", threadId: h.threadId, afterSeq: 0 })
    await late.waitForEvent("error", "replayed error")

    client.close()
    late.close()
    await h.close()
  })
})

/**
 * Files ride in over HTTP and are claimed by the send that follows, so the two
 * halves are only correct together: what the upload wrote, what the send let
 * through, and what the transcript ends up carrying.
 */
describe("attachments", () => {
  const upload = async (
    h: Harness,
    name: string,
    body: string,
    mimeType = "image/png"
  ): Promise<Attachment> => {
    const response = await fetch(
      `${h.origin}/api/threads/${h.threadId}/attachments`,
      {
        method: "POST",
        headers: {
          "content-type": mimeType,
          "x-attachment-name": encodeURIComponent(name),
        },
        body,
      }
    )
    assert.equal(response.status, 201)
    return (await response.json()) as Attachment
  }

  it("writes an upload into the workspace and hands back its path", async () => {
    const h = await harness()
    const attachment = await upload(h, "IMG 4021.PNG", "pretend-png-bytes")

    assert.equal(attachment.messageId, null, "unclaimed until a send names it")
    assert.equal(attachment.mimeType, "image/png")
    assert.equal(attachment.name, "IMG 4021.PNG")
    // Named after the id, so two photos with the same filename cannot collide,
    // and relative, because that is what the tutor is given.
    assert.equal(attachment.path, `attachments/${attachment.id}-img-4021.png`)
    assert.equal(
      readFileSync(join(h.workspaceDir, attachment.path), "utf8"),
      "pretend-png-bytes"
    )

    await h.close()
  })

  it("carries them into the learner's message and spends them", async () => {
    const h = await harness()
    const attachment = await upload(h, "working.png", "bytes")
    const client = await Client.connect(h.url)

    client.send({ type: "subscribe", threadId: h.threadId, afterSeq: 0 })
    await client.waitFor(
      () => client.frames.some((f) => f.type === "subscribed"),
      "subscribed"
    )

    client.send({
      type: "send",
      threadId: h.threadId,
      text: "mark this",
      attachmentIds: [attachment.id],
    })
    await client.waitForEvent("turn.end")

    const started = client
      .eventsOfType("message.start")
      .map((frame) => frame.event)
      .find((event) => event.type === "message.start" && event.role === "user")
    assert.ok(started?.type === "message.start")
    assert.deepEqual(
      started.attachments?.map((one) => one.id),
      [attachment.id]
    )

    // History says the same thing after a cold load, which is the half a
    // reconnect depends on.
    const page = listMessages(h.db, h.threadId)
    const user = page.messages.find((message) => message.role === "user")
    assert.equal(user?.attachments.length, 1)
    assert.equal(user?.attachments[0]?.messageId, user?.id)

    // Spent: the same file cannot be smuggled onto a second message.
    client.send({
      type: "send",
      threadId: h.threadId,
      text: "again",
      attachmentIds: [attachment.id],
    })
    await client.waitFor(
      () => client.frames.some((f) => f.type === "command.error"),
      "already-sent error"
    )

    client.close()
    await h.close()
  })

  it("lets an edit send the same file again", async () => {
    // The edit is a fresh send, so it has to name its files — and the ones the
    // rewound message was carrying have to be nameable again, or fixing a typo
    // under a photo would cost the photo.
    const h = await harness()
    const attachment = await upload(h, "working.png", "bytes")
    const client = await Client.connect(h.url)

    client.send({ type: "subscribe", threadId: h.threadId, afterSeq: 0 })
    await client.waitFor(
      () => client.frames.some((f) => f.type === "subscribed"),
      "subscribed"
    )

    client.send({
      type: "send",
      threadId: h.threadId,
      text: "is this right",
      attachmentIds: [attachment.id],
    })
    await client.waitForEvent("turn.end")

    const original = listMessages(h.db, h.threadId).messages.find(
      (message) => message.role === "user"
    )
    assert.ok(original)

    client.send({
      type: "edit",
      threadId: h.threadId,
      messageId: original.id,
      text: "is this right? the second line especially",
      attachmentIds: [attachment.id],
    })
    await client.waitFor(
      () => client.eventsOfType("turn.end").length === 2,
      "the edited turn finished"
    )

    const user = listMessages(h.db, h.threadId).messages.find(
      (message) => message.role === "user"
    )
    assert.ok(user)
    assert.notEqual(user.id, original.id, "a new message, not the old one")
    assert.deepEqual(
      user.attachments.map((one) => one.id),
      [attachment.id],
      "the file came with it"
    )
    assert.equal(user.attachments[0]?.messageId, user.id)

    client.close()
    await h.close()
  })

  it("refuses a send naming an attachment from another thread", async () => {
    const h = await harness()
    const other = await harness()
    const attachment = await upload(other, "elsewhere.png", "bytes")
    const client = await Client.connect(h.url)

    client.send({ type: "subscribe", threadId: h.threadId, afterSeq: 0 })
    await client.waitFor(
      () => client.frames.some((f) => f.type === "subscribed"),
      "subscribed"
    )

    client.send({
      type: "send",
      threadId: h.threadId,
      text: "hello",
      attachmentIds: [attachment.id],
    })
    await client.waitFor(
      () => client.frames.some((f) => f.type === "command.error"),
      "unknown attachment error"
    )
    // Refused before the turn began, rather than landing on the thread.
    assert.equal(client.eventsOfType("turn.start").length, 0)

    client.close()
    await h.close()
    await other.close()
  })

  it("serves the bytes back for the transcript", async () => {
    const h = await harness()
    const attachment = await upload(h, "diagram.png", "bytes")

    const response = await fetch(
      `${h.origin}/api/attachments/${attachment.id}/content`
    )
    assert.equal(response.status, 200)
    assert.equal(response.headers.get("content-type"), "image/png")
    assert.equal(await response.text(), "bytes")

    await h.close()
  })

  it("takes the token in the query for bytes, since an img tag cannot", async () => {
    const h = await harness({ token: "secret" })
    const created = await fetch(
      `${h.origin}/api/threads/${h.threadId}/attachments`,
      {
        method: "POST",
        headers: {
          authorization: "Bearer secret",
          "content-type": "image/png",
          "x-attachment-name": "shot.png",
        },
        body: "bytes",
      }
    )
    assert.equal(created.status, 201)
    const attachment = (await created.json()) as Attachment

    const url = `${h.origin}/api/attachments/${attachment.id}/content`
    assert.equal((await fetch(url)).status, 401)
    assert.equal((await fetch(`${url}?token=secret`)).status, 200)
    // Only these bytes: everything else still needs the header.
    assert.equal(
      (await fetch(`${h.origin}/api/topics?token=secret`)).status,
      401
    )

    await h.close()
  })
})

/**
 * Deleting is the one read-surface route that destroys something, and the only
 * one that has to reach across to the driver first: the tutor may be mid-answer
 * on the very topic being removed.
 */
describe("deleting a topic", () => {
  const del = (h: Harness, threadId: string) =>
    fetch(`${h.origin}/api/topics/${threadId}`, { method: "DELETE" })

  it("takes the thread with it and leaves the list empty", async () => {
    const h = await harness()

    assert.equal((await del(h, h.threadId)).status, 204)

    const list = (await (await fetch(`${h.origin}/api/topics`)).json()) as {
      topics: unknown[]
    }
    assert.deepEqual(list.topics, [])
    assert.equal(
      (await fetch(`${h.origin}/api/topics/${h.threadId}`)).status,
      404
    )
    // Gone is gone, rather than a second delete reporting success.
    assert.equal((await del(h, h.threadId)).status, 404)

    await h.close()
  })

  it("stops a turn that is still streaming, without taking the server down", async () => {
    const h = await harness({ tokenDelayMs: 50 })
    const client = await Client.connect(h.url)

    client.send({ type: "subscribe", threadId: h.threadId, afterSeq: 0 })
    await client.waitFor(
      () => client.frames.some((f) => f.type === "subscribed"),
      "subscribed"
    )
    client.send({ type: "send", threadId: h.threadId, text: "a long answer" })
    // Mid-answer on purpose: the turn is what would otherwise keep writing into
    // rows and a directory that are being removed underneath it.
    await client.waitForEvent("message.start")

    assert.equal((await del(h, h.threadId)).status, 204)

    // A turn unwinding after its thread is gone must not become an unhandled
    // rejection, so the server is still answering afterwards.
    assert.equal((await fetch(`${h.origin}/api/health`)).status, 200)

    client.close()
    await h.close()
  })
})

describe("websocket auth", () => {
  it("closes connections without the configured token", async () => {
    const h = await harness({ token: "secret" })
    const socket = new WebSocket(h.url)

    const code = await new Promise<number>((resolve, reject) => {
      socket.once("close", (c) => resolve(c))
      socket.once("error", reject)
    })
    assert.equal(code, 4401)

    await h.close()
  })

  it("accepts the token as a query parameter", async () => {
    const h = await harness({ token: "secret" })
    const client = await Client.connect(`${h.url}?token=secret`)

    await client.waitFor(
      () => client.frames.some((f) => f.type === "hello"),
      "hello"
    )

    client.close()
    await h.close()
  })
})

/**
 * A provider host that asks one question and reports what it was told.
 *
 * Standing in for Pi is the point: what is worth testing here is the shape of
 * the conversation — a question goes out, an answer comes back to the flow that
 * asked it, and cancelling ends it — not whether an OAuth exchange succeeds.
 */
function fakeProviders(): ProviderHost & {
  answers: string[]
  disconnected: string[]
  switched: Array<{ providerId: string; enabled: boolean }>
} {
  const answers: string[] = []
  const disconnected: string[] = []
  const switched: Array<{ providerId: string; enabled: boolean }> = []

  return {
    answers,
    disconnected,
    switched,
    setEnabled: (providerId, enabled) => {
      switched.push({ providerId, enabled })
    },
    list: async () => ({ providers: [], authPath: "/tmp/auth.json" }),
    models: async () => [],
    connect: async (providerId, _method, transport, signal) => {
      transport.notify({ kind: "progress", message: `starting ${providerId}` })
      const value = await transport.ask(
        {
          kind: "secret",
          message: "Enter the key",
          placeholder: null,
          options: [],
        },
        signal
      )
      answers.push(value)
    },
    disconnect: async (providerId) => {
      disconnected.push(providerId)
    },
  }
}

const flowFrames = (client: Client, type: string) =>
  client.frames.filter((f) => f.type === type)

describe("provider logins", () => {
  it("carries a question out and an answer back", async () => {
    const providers = fakeProviders()
    const h = await harness({ providers })
    const client = await Client.connect(h.url)

    client.send({
      type: "provider.connect",
      providerId: "groq",
      method: "api_key",
    })
    await client.waitFor(
      () => flowFrames(client, "auth.prompt").length > 0,
      "auth.prompt"
    )

    const notice = client.frames.find((f) => f.type === "auth.notice")
    assert.equal(notice?.notice.kind, "progress")

    const prompt = client.frames.find((f) => f.type === "auth.prompt")
    assert.ok(prompt && prompt.type === "auth.prompt")
    client.send({
      type: "provider.answer",
      flowId: prompt.flowId,
      promptId: prompt.promptId,
      value: "sk-test",
    })

    await client.waitFor(
      () => client.frames.some((f) => f.type === "auth.done"),
      "auth.done"
    )
    const done = client.frames.find((f) => f.type === "auth.done")
    assert.ok(done && done.type === "auth.done")
    assert.equal(done.ok, true)
    assert.deepEqual(providers.answers, ["sk-test"])

    client.close()
    await h.close()
  })

  it("reports a cancelled login rather than leaving it open", async () => {
    const providers = fakeProviders()
    const h = await harness({ providers })
    const client = await Client.connect(h.url)

    client.send({
      type: "provider.connect",
      providerId: "groq",
      method: "api_key",
    })
    await client.waitFor(
      () => flowFrames(client, "auth.prompt").length > 0,
      "auth.prompt"
    )

    const prompt = client.frames.find((f) => f.type === "auth.prompt")
    assert.ok(prompt && prompt.type === "auth.prompt")
    client.send({ type: "provider.cancel", flowId: prompt.flowId })

    await client.waitFor(
      () => client.frames.some((f) => f.type === "auth.done"),
      "auth.done"
    )
    const done = client.frames.find((f) => f.type === "auth.done")
    assert.ok(done && done.type === "auth.done")
    assert.equal(done.ok, false)
    assert.match(done.error ?? "", /cancelled/i)
    assert.deepEqual(providers.answers, [])

    client.close()
    await h.close()
  })

  it("refuses a second login for the same provider", async () => {
    const providers = fakeProviders()
    const h = await harness({ providers })
    const client = await Client.connect(h.url)

    client.send({
      type: "provider.connect",
      providerId: "groq",
      method: "api_key",
    })
    await client.waitFor(
      () => flowFrames(client, "auth.prompt").length > 0,
      "auth.prompt"
    )
    client.send({
      type: "provider.connect",
      providerId: "groq",
      method: "api_key",
    })

    await client.waitFor(
      () => client.frames.some((f) => f.type === "command.error"),
      "command.error"
    )

    client.close()
    await h.close()
  })

  it("forgets the credential a disconnect names", async () => {
    const providers = fakeProviders()
    const h = await harness({ providers })
    const client = await Client.connect(h.url)

    client.send({ type: "provider.disconnect", providerId: "anthropic" })
    await client.waitFor(
      () => client.frames.some((f) => f.type === "ack"),
      "ack"
    )
    assert.deepEqual(providers.disconnected, ["anthropic"])

    client.close()
    await h.close()
  })

  it("switches a provider out of play without touching its credential", async () => {
    const providers = fakeProviders()
    const h = await harness({ providers })
    const client = await Client.connect(h.url)

    client.send({
      type: "provider.enable",
      providerId: "anthropic",
      enabled: false,
    })
    await client.waitFor(
      () => client.frames.some((f) => f.type === "ack"),
      "ack"
    )
    assert.deepEqual(providers.switched, [
      { providerId: "anthropic", enabled: false },
    ])
    assert.deepEqual(providers.disconnected, [])

    client.close()
    await h.close()
  })

  it("refuses a turn naming a provider that is switched off", async () => {
    const h = await harness()
    setProviderEnabled(h.db, "anthropic", false)
    const client = await Client.connect(h.url)

    client.send({
      type: "send",
      threadId: h.threadId,
      text: "hello",
      model: "anthropic/claude-opus-5",
    })
    await client.waitFor(
      () => client.frames.some((f) => f.type === "command.error"),
      "command.error"
    )

    client.close()
    await h.close()
  })

  it("remembers a default model and effort", async () => {
    const h = await harness()
    const client = await Client.connect(h.url)

    client.send({
      type: "defaults.set",
      model: "openai-codex/gpt-5.6-sol",
      reasoning: "high",
    })
    await client.waitFor(
      () => client.frames.some((f) => f.type === "ack"),
      "ack"
    )
    assert.deepEqual(getPreferences(h.db), {
      disabledProviders: [],
      defaultModel: "openai-codex/gpt-5.6-sol",
      defaultReasoning: "high",
      // Untouched by this command, and the whole record is compared so that a
      // setting quietly changed by another one shows up here.
      learnerName: null,
      character: "standard",
    })

    client.close()
    await h.close()
  })

  it("refuses provider commands on a driver that has no credentials", async () => {
    const h = await harness()
    const client = await Client.connect(h.url)

    client.send({ type: "provider.disconnect", providerId: "anthropic" })
    await client.waitFor(
      () => client.frames.some((f) => f.type === "command.error"),
      "command.error"
    )

    client.close()
    await h.close()
  })
})
