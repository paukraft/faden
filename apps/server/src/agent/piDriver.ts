import { mkdirSync } from "node:fs"
import { resolve } from "node:path"
import {
  createAgentSession,
  DefaultResourceLoader,
  getAgentDir,
  ModelRuntime,
  resolveCliModel,
  SessionManager,
  type AgentSession,
  type AgentSessionEvent,
  type ToolDefinition,
} from "@earendil-works/pi-coding-agent"
import type {
  Attachment,
  MessageKind,
  ReasoningLevel,
} from "@workspace/contracts"
import { isImageAttachment } from "@workspace/contracts"
import type { Db } from "../db/index.ts"
import { newId } from "../ids.ts"
import { getPreferences, isDisabled } from "../store/preferences.ts"
import { normalizeUrl } from "../store/sources.ts"
import {
  getThread,
  setPiSessionPath,
  setThreadModel,
} from "../store/threads.ts"
import {
  NO_USAGE,
  recordUsage,
  usageSince,
  type UsageDelta,
} from "../store/usage.ts"
import { getWorkspace } from "../store/workspaces.ts"
import type { ThreadHub } from "../threads/hub.ts"
import { isStalled, lastTurnPrompt } from "../threads/recovery.ts"
import { AssistantTurn, appendUserMessage } from "../threads/turn.ts"
import { readAttachment } from "../workspace/attachments.ts"
import type {
  ModelChoice,
  RollReason,
  SendOptions,
  TurnDriver,
} from "./driver.ts"
import {
  ASSUMED_CONTEXT_WINDOW,
  describeRefusal,
  sessionBudget,
  sessionRollAt,
  tokenCeiling,
} from "./limits.ts"

/**
 * What a brand new topic opens on.
 *
 * Also the fallback when a stalled thread has no recorded prompt to re-run,
 * which only happens to a topic whose very first turn died before it said
 * anything — so opening the conversation is exactly what is still owed.
 */
const OPENING_PROMPT =
  "[the learner just started this topic] Open the conversation: name it with " +
  "`name_topic`, then greet them briefly and ask what they are after — why " +
  "this, what they already have, how far they want to go. Ask, then stop. " +
  "Teach nothing yet."

/** The same, carrying the words they started the topic with. */
const openingPrompt = (intro: string) =>
  `${OPENING_PROMPT}\n\nWhat they typed to start it:\n\n${intro}`

/**
 * What Next actually asks for.
 *
 * Sent as an instruction rather than a bare nudge so the tutor knows to deliver
 * the next queue item and nothing more — while the transcript records the word
 * the learner actually clicked.
 */
const ADVANCE_PROMPT =
  "[the learner pressed Next] Deliver the next point in the queue. " +
  "One point only, then stop."

/**
 * How long the catalogue may go without asking pi.dev what it has missed.
 *
 * Pi throttles the fetch itself — four hours between real requests, and an
 * ETag on the one that follows — so this is a ceiling on staleness rather than
 * a poll interval: a server left running for a week still learns about models
 * released during it, at the cost of a handful of conditional GETs.
 */
const CATALOGUE_REFRESH_MS = 6 * 60 * 60 * 1000

/**
 * Turns a session serves before the token target may replace it.
 *
 * Purely a guard against rolling on the briefing's own weight — see
 * `#checkBudget`. In normal running a session is well past this before it is
 * anywhere near the target.
 */
const MIN_TURNS_PER_SESSION = 3

/** Long enough for a cold catalogue fetch, short enough to not stall a boot. */
const CATALOGUE_FETCH_TIMEOUT_MS = 5_000

/**
 * Pi's inline image block, structurally. Its own `ImageContent` lives in
 * `@earendil-works/pi-ai`, which is not a direct dependency here.
 */
interface ImageContent {
  type: "image"
  data: string
  mimeType: string
}

export interface PiDriverOptions {
  db: Db
  hub: ThreadHub
  /** Root for per-thread Pi session storage. */
  dataDir: string
  /** Built-in tools to enable. Full set by default — this is a local machine. */
  tools?: string[]
  /** Extra tools, supplied per thread so they can close over thread state. */
  customTools?: (context: ToolContext) => ToolDefinition[]
  /** Reasoning budget for threads that have not chosen one. */
  thinkingLevel?: ReasoningLevel
  /**
   * Model as `provider/id`, e.g. `anthropic/claude-opus-5`.
   *
   * Worth setting explicitly: Pi's own default provider is `google`, so leaving
   * this unset makes the model depend on whatever is in `~/.pi/agent/settings.json`
   * rather than on anything this app decided.
   */
  model?: string
  /**
   * Composes the system prompt for a fresh session. Called on every session
   * start and rollover, so the briefing is always rebuilt from current state.
   *
   * `budgetTokens` is what this model affords the whole session, so the
   * briefing can be scaled to it rather than assuming everyone has room.
   */
  buildSystemPrompt?: (threadId: string, budgetTokens: number) => string
  /**
   * Roll to a fresh Pi session once a session has run this many turns.
   *
   * A backstop behind the token target, for the stretch after a roll where Pi
   * reports no usage yet — not the main trigger. Set near the number of turns
   * the target itself works out to, so that a session which somehow never
   * reports usage still costs what one is meant to.
   */
  maxTurnsPerSession?: number
}

export interface TurnTag {
  kind: MessageKind
  pointId?: string | null
  label?: string | null
  /** Filled in by the driver from the thread, not by the tool. */
  lessonId?: string | null
}

/** What a custom tool needs in order to act on the thread it was called from. */
export interface ToolContext {
  threadId: string
  /**
   * The assistant message currently streaming, if any.
   *
   * A box rather than a value because tools are constructed once per session,
   * before any turn exists, but must reach whichever turn is live when they run.
   */
  getTurn: () => AssistantTurn | null
  /**
   * Declare what this turn is: its kind, the point it serves, and its name.
   *
   * Applies to the current assistant message and to any further ones produced by
   * the same prompt. That matters because a tool call and the prose around it
   * are separate assistant messages in Pi: `advance` necessarily runs during a
   * tool-call message, while the tag belongs on the one the learner reads —
   * which is the next message when the tools come first, and one that has
   * already closed when the prose does.
   */
  tagTurn: (tag: TurnTag) => void
  /**
   * Id grouping every message of the current prompt, or null between turns.
   *
   * Artifacts bind to this rather than to a single message, so the artifact
   * resolves from the prose the learner reads as well as from the tool-call
   * message the tool actually ran in.
   */
  getTurnId: () => string | null
  /**
   * Every url this turn's tools actually returned, normalized.
   *
   * What makes a citation checkable. The driver sees every tool result, so it
   * knows which pages were really retrieved — and a model naming one it only
   * remembers is telling the learner to go and read something that may not
   * exist. Collected from all tools rather than the web ones by name: a url in
   * a file the tutor read is as real as one a search returned, and a list of
   * tool names to keep in step with an extension is a list that falls out of
   * step.
   */
  fetchedUrls: () => ReadonlySet<string>
}

interface ThreadSession {
  session: AgentSession
  unsubscribe: () => void
  /** The assistant message currently streaming, if any. */
  turnRef: { current: AssistantTurn | null }
  /**
   * The last message of this turn that actually said something, once closed.
   *
   * Where a tag goes when nothing is streaming — which is every tool call made
   * after the prose was written. Empty tool-call messages are never candidates:
   * they are filtered out of the transcript, so a tag landing there is lost.
   */
  spokenRef: { current: AssistantTurn | null }
  turnId: string | null
  running: boolean
  /** Set when a provider error was reported on the message itself. */
  failed: boolean
  /**
   * Set when this turn was stopped on purpose.
   *
   * An aborted prompt rejects like any other failure, and from the rejection
   * alone the two are indistinguishable — so the one thing that tells them
   * apart is knowing the stop was asked for.
   */
  interrupted: boolean
  /** Tag declared this prompt, carried onto later messages of the same turn. */
  tagRef: { current: TurnTag | null }
  /** Urls this turn's tool results carried — what `cite` is checked against. */
  fetched: Set<string>
  /** Model this session is currently set to, as `provider/id`. */
  model: string | undefined
  reasoning: ReasoningLevel | undefined
  /** What the current model can hold at once, from the catalogue. */
  contextWindow: number
  /** What this model affords the briefing — see `sessionBudget`. */
  budget: number
  /** Tokens this session may reach before it is replaced. */
  rollAt: number
  /**
   * Whether that model reads images.
   *
   * Providers quietly strip image blocks a model cannot take, so without this
   * an attached photo would leave no trace anywhere. Knowing it means the tutor
   * can be told to open the file itself instead.
   */
  acceptsImages: boolean
  /** Turns this Pi session has served. */
  turns: number
  /**
   * Usage as of the end of the last turn.
   *
   * Pi reports a session's totals cumulatively, so what one turn cost is the
   * change across it. Held per session because a roll starts the counters over.
   */
  spent: UsageDelta
  /** Set when something decided this session should be replaced before the next
   * turn. Rolling happens between turns, never mid-stream. */
  pendingRoll: RollReason | null
}

/**
 * Extracts a provider failure recorded on a finished assistant message.
 *
 * Pi surfaces transport and API errors here rather than by throwing, so this is
 * the only place a 400 or rate-limit is observable.
 */
export function providerError(message: unknown): string | null {
  if (!message || typeof message !== "object") return null
  const { stopReason, errorMessage } = message as {
    stopReason?: unknown
    errorMessage?: unknown
  }
  if (stopReason !== "error" && !errorMessage) return null
  return typeof errorMessage === "string" && errorMessage
    ? errorMessage
    : "The model provider returned an error."
}

/**
 * Hosts one Pi `AgentSession` per thread and projects its events onto the
 * thread's durable event log.
 *
 * Sessions are created lazily on first use and kept warm afterwards. Pi persists
 * its own conversation to JSONL, which stays the authoritative model-side
 * transcript; our event log is the UI-facing projection of the same turn.
 */
export class PiDriver implements TurnDriver {
  #sessions = new Map<string, ThreadSession>()
  /** Threads that have accepted a turn but do not have a session for it yet. */
  #pending = new Set<string>()
  readonly #db: Db
  readonly #hub: ThreadHub
  readonly #dataDir: string
  readonly #tools: string[] | undefined
  readonly #customTools:
    ((context: ToolContext) => ToolDefinition[]) | undefined
  readonly #thinkingLevel: PiDriverOptions["thinkingLevel"]
  readonly #model: string | undefined
  readonly #buildSystemPrompt:
    ((threadId: string, budgetTokens: number) => string) | undefined
  readonly #maxTurnsPerSession: number
  /** Shared across threads: it owns credentials and the model catalogue. */
  #modelRuntime: Promise<ModelRuntime> | null = null
  /** Keeps that catalogue current while the process stays up. */
  #catalogueTimer: ReturnType<typeof setInterval> | null = null
  /**
   * Per-request ceilings a provider has actually enforced, by `provider/id`.
   *
   * Learned rather than configured, because there is nowhere to look it up: a
   * plan's rate limit is not in the model catalogue and the first refusal is
   * the only place the number appears. Held in memory on purpose — it belongs
   * to the plan rather than to the thread, and re-learning it costs one turn.
   */
  #ceilings = new Map<string, number>()

  constructor(options: PiDriverOptions) {
    this.#db = options.db
    this.#hub = options.hub
    this.#dataDir = options.dataDir
    this.#tools = options.tools
    this.#customTools = options.customTools
    this.#thinkingLevel = options.thinkingLevel
    this.#model = options.model
    this.#buildSystemPrompt = options.buildSystemPrompt
    this.#maxTurnsPerSession = options.maxTurnsPerSession ?? 20
  }

  /** Shared with the HTTP layer, which lists what the learner can pick from. */
  runtime(): Promise<ModelRuntime> {
    this.#modelRuntime ??= this.#startRuntime()
    return this.#modelRuntime
  }

  /**
   * The catalogue, brought up to date and kept there.
   *
   * Pi ships a catalogue baked in at its own release and overlays whatever
   * pi.dev has learned since, but only when asked over the network — left to
   * its defaults it reads the overlay it cached last time and no further, so a
   * model released after the last `pi` upgrade would need one from us to
   * appear. Asking is the whole point: the picker should show the models that
   * exist, not the ones that existed when this was installed.
   */
  async #startRuntime(): Promise<ModelRuntime> {
    const runtime = await ModelRuntime.create({
      allowModelNetwork: true,
      modelRefreshTimeoutMs: CATALOGUE_FETCH_TIMEOUT_MS,
    })

    this.#catalogueTimer = setInterval(() => {
      void this.#refreshCatalogue(runtime)
    }, CATALOGUE_REFRESH_MS)
    // Nothing here is worth holding the process open for.
    this.#catalogueTimer.unref()

    return runtime
  }

  /**
   * A refresh nobody is waiting on: it runs between requests and the next
   * `/api/models` picks up whatever it found. A failure is silent on purpose —
   * pi.dev being unreachable costs the overlay, not the catalogue.
   */
  async #refreshCatalogue(runtime: ModelRuntime): Promise<void> {
    const abort = new AbortController()
    const timeout = setTimeout(() => abort.abort(), CATALOGUE_FETCH_TIMEOUT_MS)
    try {
      await runtime.refresh({ allowNetwork: true, signal: abort.signal })
    } catch {
      // Kept as-is until the next tick.
    } finally {
      clearTimeout(timeout)
    }
  }

  /**
   * The model used when neither the caller nor the thread has an opinion.
   *
   * Read per call rather than captured: the settings screen writes it, and a
   * default that only took effect on restart would look broken.
   */
  get defaultModel(): string | undefined {
    return getPreferences(this.#db).defaultModel ?? this.#model
  }

  /** The effort used on the same terms. */
  get defaultReasoning(): ReasoningLevel | undefined {
    return getPreferences(this.#db).defaultReasoning ?? this.#thinkingLevel
  }

  /** Resolves `provider/id` against the catalogue, failing loudly if unknown. */
  async #resolveModel(spec: string | undefined) {
    const modelRuntime = await this.runtime()
    if (!spec) return { modelRuntime, model: undefined }

    const [provider, ...rest] = spec.split("/")
    const resolved = resolveCliModel({
      cliProvider: rest.length > 0 ? provider : undefined,
      cliModel: rest.length > 0 ? rest.join("/") : spec,
      modelRuntime,
    })

    if (resolved.error || !resolved.model) {
      throw new Error(
        `Model "${spec}" is unavailable: ${
          resolved.error ?? "no match in the catalogue"
        }`
      )
    }
    if (resolved.warning) console.warn(`[pi] ${resolved.warning}`)

    return { modelRuntime, model: resolved.model }
  }

  /** This model's limits, against whatever ceiling it has taught us so far. */
  #limitsFor(
    spec: string | undefined,
    contextWindow: number
  ): { budget: number; rollAt: number } {
    const ceiling = spec ? this.#ceilings.get(spec) : undefined
    const input = {
      contextWindow,
      ...(ceiling === undefined ? {} : { ceiling }),
    }
    return { budget: sessionBudget(input), rollAt: sessionRollAt(input) }
  }

  /**
   * Marks the session for replacement once it has grown past its budget.
   *
   * Read after the turn rather than before: Pi estimates from the messages it
   * actually holds, so this is what the next request would really cost — and
   * scheduling rather than rolling means the learner's answer is never
   * truncated to make room.
   */
  #checkBudget(entry: ThreadSession): void {
    if (entry.pendingRoll) return
    // A session that trips the target on its opening turn would roll into a
    // fresh session that trips it again — a roll before every turn, which is
    // the one way this can cost more than it saves. It takes a briefing nearly
    // the size of the target to happen, which is a misconfiguration rather than
    // a state to handle gracefully, so this floor is what stops it becoming a
    // loop rather than what makes it work.
    if (entry.turns < MIN_TURNS_PER_SESSION) return
    // Null while Pi has nothing to estimate from, which is exactly the stretch
    // the turn counter covers.
    const tokens = entry.session.getContextUsage()?.tokens
    if (typeof tokens === "number" && tokens >= entry.rollAt) {
      entry.pendingRoll = "budget"
    }
  }

  isBusy(threadId: string): boolean {
    // `#pending` covers the gap before a session exists. Starting one is async
    // and can take seconds, and a thread that has accepted a turn but has
    // nowhere to record it yet would otherwise read as idle — which is exactly
    // the state `isStalled` describes, so a resume could run it a second time.
    return (
      this.#pending.has(threadId) ||
      (this.#sessions.get(threadId)?.running ?? false)
    )
  }

  /**
   * The topic was just created, and what the learner typed to start it is the
   * first thing said in it.
   *
   * Recorded as their message, because that is what it is: they wrote a
   * sentence in the same box they will answer every question in, not a title
   * in a form. The tutor names the topic from it and opens with the intake
   * conversation the doctrine asks for.
   */
  async begin(
    threadId: string,
    intro: string,
    choice?: ModelChoice
  ): Promise<void> {
    await this.#startTurn(threadId, openingPrompt(intro), {
      choice,
      recordUser: intro,
    })
  }

  async send(
    threadId: string,
    text: string,
    options?: SendOptions
  ): Promise<void> {
    await this.#startTurn(threadId, text, {
      choice: options,
      recordUser: text,
      ...(options?.attachments ? { attachments: options.attachments } : {}),
    })
  }

  /**
   * Re-run the turn that never produced a reply.
   *
   * Deliberately not a re-send: the learner's message is already in the
   * transcript with a turn id, and appending it again would show their question
   * twice. Pi's own session may or may not have got as far as recording the
   * prompt before the process died, so the worst case is the model seeing the
   * question twice in its context — harmless next to the alternative, which is a
   * thread that can never be moved again.
   */
  async resume(threadId: string, choice?: ModelChoice): Promise<void> {
    if (this.isBusy(threadId)) throw new Error("Turn already in progress")
    if (!isStalled(this.#db, threadId)) {
      throw new Error("This thread is not waiting on a reply")
    }
    const prompt = lastTurnPrompt(this.#db, threadId) ?? OPENING_PROMPT
    await this.#startTurn(threadId, prompt, { choice })
  }

  /**
   * The one path a turn starts on: claim the thread, get a session, run.
   *
   * The claim is taken before anything is awaited, so two commands arriving
   * together cannot both get past it.
   */
  async #startTurn(
    threadId: string,
    prompt: string,
    options: {
      choice?: ModelChoice | undefined
      recordUser?: string
      attachments?: readonly Attachment[]
    } = {}
  ): Promise<void> {
    if (this.isBusy(threadId)) throw new Error("Turn already in progress")
    this.#pending.add(threadId)
    try {
      const entry = await this.#readySession(threadId, options.choice)
      await this.#runTurn(threadId, entry, prompt, {
        ...(options.recordUser !== undefined
          ? { recordUser: options.recordUser }
          : {}),
        ...(options.attachments ? { attachments: options.attachments } : {}),
      })
    } finally {
      this.#pending.delete(threadId)
    }
  }

  /**
   * The session to run the next turn on, rolling first if one is due.
   *
   * The thread transcript is continuous across a roll — only Pi's window is
   * replaced — so the learner sees no seam.
   */
  async #readySession(
    threadId: string,
    choice?: ModelChoice
  ): Promise<ThreadSession> {
    const existing = this.#sessions.get(threadId)
    const due =
      existing?.pendingRoll ??
      (existing && existing.turns >= this.#maxTurnsPerSession ? "budget" : null)

    if (existing && due) {
      await this.roll(threadId, due)
    }

    const entry = await this.#ensureSession(threadId, choice)
    await this.#applyChoice(threadId, entry, choice)
    return entry
  }

  /**
   * Points the session at the model this turn asked for.
   *
   * Pi swaps the model on a live session without touching its context, which is
   * what lets the picker sit in the composer: dropping to a cheap model for one
   * tangent costs nothing and does not restart the conversation.
   */
  async #applyChoice(
    threadId: string,
    entry: ThreadSession,
    choice: ModelChoice | undefined
  ): Promise<void> {
    const wanted = choice?.model ?? entry.model
    if (wanted && wanted !== entry.model) {
      const { model } = await this.#resolveModel(wanted)
      if (model) {
        await entry.session.setModel(model)
        entry.model = wanted
        entry.acceptsImages = acceptsImages(model)
        // Switching to a smaller model can leave the session already over what
        // the new one will take. Re-checking here is what turns "it refused the
        // moment I picked it" into one roll and a briefing that fits.
        entry.contextWindow = model.contextWindow || ASSUMED_CONTEXT_WINDOW
        Object.assign(entry, this.#limitsFor(wanted, entry.contextWindow))
        this.#checkBudget(entry)
      }
    }

    const level = choice?.reasoning ?? entry.reasoning
    if (level && level !== entry.reasoning) {
      // Not every model offers every rung; Pi clamps rather than refusing, so
      // asking for `max` on a model without it quietly lands on its ceiling.
      entry.session.setThinkingLevel(level)
      entry.reasoning = level
    }

    if (choice?.model || choice?.reasoning) {
      setThreadModel(this.#db, threadId, {
        model: choice.model,
        reasoning: choice.reasoning,
      })
    }
  }

  /** The learner pressed Next; `label` is the word they clicked. */
  async advance(
    threadId: string,
    label: string,
    choice?: ModelChoice
  ): Promise<void> {
    await this.#startTurn(threadId, ADVANCE_PROMPT, {
      choice,
      recordUser: label,
    })
  }

  async interrupt(threadId: string): Promise<void> {
    const entry = this.#sessions.get(threadId)
    if (!entry?.running) return
    await stop(entry)
  }

  /**
   * Replaces the Pi session backing this thread while the thread itself carries
   * on. Phase 5 drives this from context pressure; for now it is a manual
   * escape hatch.
   *
   * A new session *file*, not a re-open of the current one: the point of a roll
   * is that the next turn starts from the rebuilt briefing rather than from
   * whatever the spent window remembered. Resuming the same conversation would
   * carry the very context this is meant to replace — and after a rewind that
   * context includes an exchange the transcript no longer has.
   */
  async roll(threadId: string, reason: RollReason = "manual"): Promise<void> {
    const previous = this.#sessions.get(threadId)
    const fromPath = getThread(this.#db, threadId)?.piSessionPath ?? null

    if (previous) {
      await stop(previous).catch(() => {})
      previous.unsubscribe()
      previous.session.dispose()
      this.#sessions.delete(threadId)
    }

    const dir = this.#sessionDir(threadId)
    await this.#ensureSession(threadId, undefined, { fresh: true })

    this.#hub.emit(threadId, {
      type: "session.rolled",
      fromPath,
      toPath: dir,
      reason,
    })
  }

  /**
   * Marks a session for replacement before the next turn.
   *
   * Never rolls mid-turn: the learner is reading a streaming answer, and
   * swapping the session underneath it would truncate their sentence.
   */
  scheduleRoll(threadId: string, reason: RollReason): void {
    const entry = this.#sessions.get(threadId)
    if (entry) entry.pendingRoll = reason
  }

  /**
   * The same, for every session in memory.
   *
   * For a change that is not about any one thread: the system prompt is built
   * at session start, so a setting every course reads — what to call the
   * learner, how the tutor sounds — would otherwise reach the courses not
   * currently loaded and no others. Threads with no live session need nothing;
   * they build their prompt from current state when they next start one.
   */
  scheduleRollAll(reason: RollReason): void {
    for (const entry of this.#sessions.values()) entry.pendingRoll = reason
  }

  async release(threadId: string): Promise<void> {
    const entry = this.#sessions.get(threadId)
    if (!entry) return
    if (entry.running) await stop(entry).catch(() => {})
    entry.unsubscribe()
    entry.session.dispose()
    this.#sessions.delete(threadId)
  }

  async shutdown(): Promise<void> {
    if (this.#catalogueTimer) clearInterval(this.#catalogueTimer)
    this.#catalogueTimer = null
    await Promise.all(
      [...this.#sessions.keys()].map((threadId) =>
        this.release(threadId).catch(() => {})
      )
    )
  }

  #sessionDir(threadId: string): string {
    return resolve(this.#dataDir, "pi-sessions", threadId)
  }

  #currentLesson(threadId: string): string | null {
    return getThread(this.#db, threadId)?.currentLessonId ?? null
  }

  #workspaceDir(threadId: string): string | null {
    const thread = getThread(this.#db, threadId)
    if (!thread) return null
    return getWorkspace(this.#db, thread.workspaceId)?.dir ?? null
  }

  /**
   * Images as inline content, read from the workspace.
   *
   * A file that has gone missing is skipped rather than failing the turn: the
   * learner's words are still worth answering, and its path is in the prompt
   * either way, so the tutor finds out by trying to open it.
   */
  #loadImages(
    threadId: string,
    attachments: readonly Attachment[]
  ): ImageContent[] {
    const dir = this.#workspaceDir(threadId)
    if (!dir) return []

    return attachments.filter(isImageAttachment).flatMap((attachment) => {
      try {
        return [
          {
            type: "image" as const,
            data: readAttachment(dir, attachment.path).toString("base64"),
            mimeType: attachment.mimeType,
          },
        ]
      } catch (error) {
        console.warn(`[pi] could not read ${attachment.path}:`, error)
        return []
      }
    })
  }

  async #ensureSession(
    threadId: string,
    choice?: ModelChoice,
    /** `fresh` starts a new conversation instead of resuming this thread's. */
    options: { fresh?: boolean } = {}
  ): Promise<ThreadSession> {
    const existing = this.#sessions.get(threadId)
    if (existing) return existing

    const thread = getThread(this.#db, threadId)
    if (!thread) throw new Error(`Unknown thread: ${threadId}`)
    const workspace = getWorkspace(this.#db, thread.workspaceId)
    if (!workspace) throw new Error(`Unknown workspace: ${thread.workspaceId}`)

    const sessionDir = this.#sessionDir(threadId)
    mkdirSync(sessionDir, { recursive: true })
    mkdirSync(workspace.dir, { recursive: true })

    // Built before the session, because the session needs the tools; the tools
    // reach the live turn through this box.
    const turnRef: { current: AssistantTurn | null } = { current: null }
    const spokenRef: { current: AssistantTurn | null } = { current: null }
    const tagRef: { current: TurnTag | null } = { current: null }

    // What this turn asked for, else what the thread last used, else the
    // default. Starting the session already on the right model avoids a swap on
    // the very first prompt.
    //
    // The thread's own choice is only honoured while its provider is still in
    // play: a topic taught on a subscription since switched off falls back to
    // the default rather than reaching for something we were told not to use.
    const remembered =
      thread.model && !isDisabled(getPreferences(this.#db), thread.model)
        ? thread.model
        : undefined
    const modelSpec = choice?.model ?? remembered ?? this.defaultModel
    const reasoning =
      choice?.reasoning ?? thread.reasoning ?? this.defaultReasoning

    let created
    let readsImages = true
    let contextWindow = ASSUMED_CONTEXT_WINDOW
    let limits = this.#limitsFor(modelSpec, contextWindow)
    try {
      const { modelRuntime, model } = await this.#resolveModel(modelSpec)
      readsImages = acceptsImages(model)
      contextWindow = model?.contextWindow || ASSUMED_CONTEXT_WINDOW
      limits = this.#limitsFor(modelSpec, contextWindow)

      // Rebuilt on every session start, so a rolled session begins knowing the
      // mission, the watch-list and the exact queue position — at whatever
      // length this model can afford to read.
      const resourceLoader = this.#buildSystemPrompt
        ? new DefaultResourceLoader({
            cwd: workspace.dir,
            agentDir: getAgentDir(),
            systemPromptOverride: () =>
              this.#buildSystemPrompt!(threadId, limits.budget),
          })
        : undefined
      if (resourceLoader) await resourceLoader.reload()

      created = await createAgentSession({
        cwd: workspace.dir,
        modelRuntime,
        ...(resourceLoader ? { resourceLoader } : {}),
        ...(model ? { model } : {}),
        // Per-thread session dir, so a restart resumes this thread's own
        // conversation rather than whatever ran most recently in the workspace.
        sessionManager: options.fresh
          ? SessionManager.create(workspace.dir, sessionDir)
          : SessionManager.continueRecent(workspace.dir, sessionDir),
        ...(this.#tools ? { tools: this.#tools } : {}),
        ...(this.#customTools
          ? {
              customTools: this.#customTools({
                threadId,
                getTurn: () => turnRef.current,
                tagTurn: (tag) => {
                  // Which lesson a turn belongs to is the thread's business,
                  // not the tool's, and it is only settled once the tutor has
                  // declared the turn — `start_lesson` may have run moments
                  // earlier in this very prompt.
                  const stamped = {
                    ...tag,
                    lessonId: this.#currentLesson(threadId),
                  }
                  tagRef.current = stamped
                  // Live message if there is one, else the prose this turn has
                  // already delivered. Held either way, because more messages
                  // usually follow and they carry the same tag.
                  ;(turnRef.current ?? spokenRef.current)?.tag(stamped)
                },
                getTurnId: () => this.#sessions.get(threadId)?.turnId ?? null,
                fetchedUrls: () =>
                  this.#sessions.get(threadId)?.fetched ?? new Set<string>(),
              }),
            }
          : {}),
        ...(reasoning ? { thinkingLevel: reasoning } : {}),
      })
    } catch (error) {
      throw new Error(
        `Could not start a Pi session. If this is an auth problem, run ` +
          `\`pi\` once and use /login. Cause: ${
            error instanceof Error ? error.message : String(error)
          }`
      )
    }

    const entry: ThreadSession = {
      session: created.session,
      unsubscribe: () => {},
      turnRef,
      spokenRef,
      tagRef,
      fetched: new Set(),
      model: modelSpec,
      reasoning,
      contextWindow,
      ...limits,
      acceptsImages: readsImages,
      turnId: null,
      running: false,
      failed: false,
      interrupted: false,
      turns: 0,
      spent: NO_USAGE,
      pendingRoll: null,
    }

    entry.unsubscribe = created.session.subscribe((event) =>
      this.#onPiEvent(threadId, entry, event)
    )

    this.#sessions.set(threadId, entry)
    if (thread.piSessionPath !== sessionDir) {
      setPiSessionPath(this.#db, threadId, sessionDir)
    }

    return entry
  }

  async #runTurn(
    threadId: string,
    entry: ThreadSession,
    prompt: string,
    options: { recordUser?: string; attachments?: readonly Attachment[] } = {}
  ): Promise<void> {
    if (entry.running) throw new Error("Turn already in progress")

    entry.running = true
    entry.failed = false
    entry.interrupted = false
    entry.tagRef.current = null
    entry.spokenRef.current = null
    // Per turn, not per session: a citation says this turn read the page, and
    // one carried over from an hour ago would let a later turn claim a source
    // it never opened.
    entry.fetched.clear()
    entry.turnId = newId("turn")

    const attachments = options.attachments ?? []

    // Recorded inside the turn so the learner's message and the reply it
    // produced share a turn id. For `advance` this is the button they pressed
    // rather than what the tutor is actually told.
    if (options.recordUser !== undefined) {
      appendUserMessage(this.#db, this.#hub, {
        threadId,
        text: options.recordUser,
        turnId: entry.turnId,
        lessonId: this.#currentLesson(threadId),
        attachments,
      })
    }

    // Two routes into the model, because a file is either something it can look
    // at or something it has to open. Images ride along as content; everything
    // else is a path in the prompt, which the tutor reads with its file tools.
    // Both are named in the text, so the paths survive into `turn.start` and a
    // resumed turn can still find them.
    const briefed = attachments.length
      ? withAttachmentBrief(prompt, attachments, entry.acceptsImages)
      : prompt
    const images = entry.acceptsImages
      ? this.#loadImages(threadId, attachments)
      : []

    // The prompt rides along so a turn that dies before it answers can be
    // re-run exactly as asked — including the ones whose wording is the
    // driver's rather than the learner's.
    this.#hub.emit(threadId, {
      type: "turn.start",
      turnId: entry.turnId,
      prompt: briefed,
    })

    let failure: unknown = null
    try {
      await entry.session.prompt(
        briefed,
        images.length > 0 ? { images } : undefined
      )
    } catch (error) {
      failure = error
    }

    const outcome = turnOutcome({
      failure,
      interrupted: entry.interrupted,
      failed: entry.failed,
    })

    // Pi may end a prompt without a message_end if it was aborted or errored, so
    // never leave a message streaming forever.
    if (entry.turnRef.current) {
      entry.turnRef.current.finish(outcome.status)
      entry.turnRef.current = null
    }

    if (outcome.error !== null) {
      this.#hub.emit(threadId, {
        type: "error",
        message: outcome.error,
        code: null,
      })
    }

    this.#hub.emit(threadId, {
      type: "turn.end",
      turnId: entry.turnId,
      reason: outcome.reason,
    })

    // Before `turnId` is cleared, so the spend lands on the turn that incurred
    // it. Failures are recorded too: a turn that died to a provider error still
    // paid for the tokens it sent, and a bill that only counts successes is the
    // kind of accounting that hides the expensive problem.
    this.#recordSpend(threadId, entry)

    entry.running = false
    entry.turnId = null
    entry.turns += 1

    // Last, so it sees what the turn actually cost — a turn that wrote an
    // artifact can add more context than the ten before it.
    this.#checkBudget(entry)
  }

  /** What this turn added to the session's running total. */
  #recordSpend(threadId: string, entry: ThreadSession): void {
    let stats
    try {
      stats = entry.session.getSessionStats()
    } catch {
      return
    }

    const total: UsageDelta = {
      input: stats.tokens.input,
      output: stats.tokens.output,
      cacheRead: stats.tokens.cacheRead,
      cacheWrite: stats.tokens.cacheWrite,
      cost: stats.cost,
    }

    recordUsage(this.#db, {
      threadId,
      turnId: entry.turnId,
      agent: "tutor",
      // What this session is set to, not what the thread remembers: a switch
      // in the composer takes effect here first, and the bill should say which
      // model actually answered.
      model: entry.model ?? null,
      usage: usageSince(entry.spent, total),
    })
    entry.spent = total
  }

  /**
   * A refusal for size, taken as information rather than just displayed.
   *
   * The number in it is the only place a plan's per-request ceiling exists —
   * it is not in the catalogue, and asking for it is what caused the refusal.
   * So it is remembered against the model, the session is marked for
   * replacement, and the raw JSON is replaced by a sentence. The next attempt
   * therefore starts from a briefing built to fit, which is what makes "Try
   * again" worth pressing rather than a way to fail identically.
   *
   * Returns null for any other failure, which is left to speak for itself.
   */
  #refusal(entry: ThreadSession, failure: string): string | null {
    const ceiling = tokenCeiling(failure)
    if (!ceiling) return null

    if (entry.model) {
      const known = this.#ceilings.get(entry.model)
      // Lowest wins: a tighter refusal is the one that will bite next.
      if (known === undefined || ceiling.limit < known) {
        this.#ceilings.set(entry.model, ceiling.limit)
      }
      Object.assign(entry, this.#limitsFor(entry.model, entry.contextWindow))
    }
    entry.pendingRoll = "budget"

    return describeRefusal(ceiling)
  }

  /** Projects a Pi session event onto the thread's event log. */
  #onPiEvent(
    threadId: string,
    entry: ThreadSession,
    event: AgentSessionEvent
  ): void {
    switch (event.type) {
      case "message_start": {
        // The learner's message is recorded by `send`; tool-result messages are
        // represented by their tool events instead.
        if (event.message.role !== "assistant") return
        entry.turnRef.current = new AssistantTurn(this.#db, this.#hub, {
          threadId,
          turnId: entry.turnId,
          // Which lesson the transcript groups this under. `advance` restates
          // it later, which is what covers a lesson that starts mid-turn.
          lessonId: this.#currentLesson(threadId),
        })
        // A tag declared during an earlier tool-call message applies here too,
        // so the prose the learner reads carries it rather than the empty
        // message that only held the tool call.
        const pending = entry.tagRef.current
        if (pending) entry.turnRef.current.tag(pending)
        return
      }

      case "message_update": {
        const delta = event.assistantMessageEvent
        if (!entry.turnRef.current) return
        if (delta.type === "text_delta")
          entry.turnRef.current.delta("text", delta.delta)
        else if (delta.type === "thinking_delta")
          entry.turnRef.current.delta("thinking", delta.delta)
        return
      }

      case "message_end": {
        if (event.message.role !== "assistant" || !entry.turnRef.current) return

        // A provider failure does not reject `prompt()`. Pi records it on the
        // message as `stopReason: "error"` with an `errorMessage`, so without
        // this check a 400 (billing, rate limit, bad request) would land as a
        // silently empty assistant reply that looks like the model said nothing.
        const failure = providerError(event.message)
        if (failure) {
          // An abort is recorded here the same way, worded "Request was
          // aborted" — so a stop the learner pressed reaches this line looking
          // exactly like a provider giving out, and only the flag says it was
          // asked for. The half-written answer stays either way; what changes
          // is whether they are told something went wrong about it.
          const stopped = entry.interrupted
          entry.turnRef.current.finish(stopped ? "interrupted" : "error")
          entry.turnRef.current = null
          if (stopped) return

          entry.failed = true
          this.#hub.emit(threadId, {
            type: "error",
            message: this.#refusal(entry, failure) ?? failure,
            code: "provider_error",
          })
          return
        }

        const finished = entry.turnRef.current
        finished.finish("complete")
        // Only a message with words in it: this is where a later `advance`
        // puts its tag, and the tool-call messages around it never reach the
        // screen.
        if (finished.text.trim()) entry.spokenRef.current = finished
        entry.turnRef.current = null
        return
      }

      case "compaction_start": {
        // Pi knows the model's real context limit, so treat its compaction as
        // the authoritative "you are near the edge" signal — but rebuild from
        // structured state next turn rather than relying on its summary.
        entry.pendingRoll = "compaction-signal"
        return
      }

      case "tool_execution_start": {
        this.#hub.emit(threadId, {
          type: "tool.start",
          callId: event.toolCallId,
          messageId: entry.turnRef.current?.id ?? null,
          name: event.toolName,
          argsJson: safeJson(event.args),
        })
        return
      }

      case "tool_execution_update": {
        this.#hub.emit(threadId, {
          type: "tool.update",
          callId: event.toolCallId,
          patchJson: safeJson(event.partialResult),
        })
        return
      }

      case "tool_execution_end": {
        const result = safeJson(event.result)
        if (!event.isError) collectUrls(entry.fetched, result)
        this.#hub.emit(threadId, {
          type: "tool.end",
          callId: event.toolCallId,
          ok: !event.isError,
          resultJson: event.isError ? null : result,
          error: event.isError ? result : null,
        })
        return
      }

      default:
        return
    }
  }
}

/**
 * How a finished prompt is reported: what the message is marked, what the turn
 * ended as, and whether the learner is told anything went wrong.
 *
 * The distinction the rest of this cannot make on its own is between a prompt
 * that rejected because the provider gave out and one that rejected because
 * something here aborted it. They arrive as the same rejection — Pi's is worded
 * "Request was aborted" — so only the flag says which, and without it a stop the
 * learner pressed themselves is shown back to them as an error.
 */
export function turnOutcome({
  failure,
  interrupted,
  failed,
}: {
  /** What `prompt()` rejected with, if it did. */
  failure: unknown
  /** Whether the abort was ours. */
  interrupted: boolean
  /** Whether a provider error was recorded on the message itself. */
  failed: boolean
}): {
  status: "error" | "interrupted"
  reason: "complete" | "aborted" | "error"
  /** What to tell the learner, or null when there is nothing to apologise for. */
  error: string | null
} {
  if (interrupted) {
    return { status: "interrupted", reason: "aborted", error: null }
  }
  if (failure !== null && failure !== undefined) {
    return {
      status: "error",
      reason: "error",
      error: failure instanceof Error ? failure.message : String(failure),
    }
  }
  return {
    status: "interrupted",
    reason: failed ? "error" : "complete",
    error: null,
  }
}

/**
 * Ends the running prompt on purpose.
 *
 * Aborting is the only way to stop Pi mid-answer, and it surfaces as the prompt
 * rejecting — indistinguishable, at the catch, from a provider giving out. The
 * flag is what tells the turn which one it was, so a stop nobody should be
 * apologised to for is not reported as a failure. Every abort in this file goes
 * through here for that reason.
 */
async function stop(entry: ThreadSession): Promise<void> {
  entry.interrupted = true
  await entry.session.abort()
}

/**
 * Whether a model reads images.
 *
 * A catalogue that says nothing is taken as yes: every model this app is likely
 * to run does, and the providers drop image blocks rather than rejecting the
 * request when one does not.
 */
function acceptsImages(model: { input?: readonly string[] } | undefined) {
  return model?.input ? model.input.includes("image") : true
}

/**
 * Tells the tutor what arrived with the message and how to get at it.
 *
 * Every file is named by its workspace-relative path, images included: the path
 * is what makes an attachment usable a month later, when this prompt is
 * scrollback and the figure is being referred to again.
 */
function withAttachmentBrief(
  prompt: string,
  attachments: readonly Attachment[],
  acceptsImages: boolean
): string {
  const lines = attachments.map((attachment) => {
    const how = !isImageAttachment(attachment)
      ? "open it with your file tools"
      : acceptsImages
        ? "attached to this message, so you can see it"
        : "the model you are running on cannot see images — say so rather " +
          "than guessing at it"
    return `- \`${attachment.path}\` (${attachment.mimeType}) — ${how}`
  })

  const brief = [
    `[the learner attached ${attachments.length === 1 ? "a file" : `${attachments.length} files`}, saved in your working directory]`,
    ...lines,
  ].join("\n")

  return prompt.trim() ? `${prompt}\n\n${brief}` : brief
}

/** Tool payloads are arbitrary; never let a serialisation failure kill a turn. */
function safeJson(value: unknown): string {
  try {
    return JSON.stringify(value) ?? "null"
  } catch {
    return JSON.stringify(String(value))
  }
}

/** Nothing that could end a url in prose, JSON or markdown. */
const URL_PATTERN = /https?:\/\/[^\s"'<>)\]}\\]+/g
/** Enough for the longest search this turn could plausibly have run. */
const MAX_FETCHED_URLS = 500

/**
 * Harvests the pages a tool result mentions, so a citation can be checked
 * against them.
 *
 * Read out of the serialized result rather than out of a known field: search
 * providers, fetchers and plain file reads all put urls in different places,
 * and a citation only needs to know the page was really there. Trailing
 * punctuation is trimmed because a url at the end of a sentence keeps the full
 * stop, and `normalizeUrl` settles the rest.
 */
export function collectUrls(into: Set<string>, resultJson: string): void {
  for (const [match] of resultJson.matchAll(URL_PATTERN)) {
    if (into.size >= MAX_FETCHED_URLS) return
    const parsed = normalizeUrl(match.replace(/[.,;:!?]+$/, ""))
    if (parsed) into.add(parsed.key)
  }
}
