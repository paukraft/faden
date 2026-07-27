import { Type, type Static, type TProperties } from "typebox"
import { ReasoningLevel } from "./entities.ts"
import { ThreadEvent } from "./events.ts"
import { AuthMethodType, AuthNotice, AuthPrompt } from "./providers.ts"

/**
 * WebSocket protocol.
 *
 * Reads (lists, history, artifacts) go over plain HTTP — easier to poke with
 * curl and cacheable. The socket carries only the live stream and commands.
 */

export const PROTOCOL_VERSION = 1

/* ---------------------------------------------------------------- commands */

const cmd = <T extends string, P extends TProperties>(type: T, payload: P) =>
  Type.Object({
    type: Type.Literal(type),
    /** Echoed back in `ack` / `command.error` so callers can correlate. */
    commandId: Type.String(),
    ...payload,
  })

/**
 * Begin streaming a thread. `afterSeq` replays everything the client missed;
 * `0` replays the thread from the beginning.
 */
export const SubscribeCommand = cmd("subscribe", {
  threadId: Type.String(),
  afterSeq: Type.Integer({ minimum: 0 }),
})

export const UnsubscribeCommand = cmd("unsubscribe", {
  threadId: Type.String(),
})

/**
 * Model choice travels with the turn that uses it.
 *
 * Pi can swap the model on a live session, so switching costs nothing and does
 * not replace the context window — which means the choice can sit in the
 * composer, next to the message it applies to, rather than in a settings screen.
 * The thread remembers the last one, so omitting these continues with it.
 */
const modelChoice = {
  model: Type.Optional(
    Type.String({
      description: "`provider/id`, e.g. `openai-codex/gpt-5.6-sol`",
    })
  ),
  reasoning: Type.Optional(ReasoningLevel),
}

export const SendCommand = cmd("send", {
  threadId: Type.String(),
  text: Type.String(),
  /**
   * Files uploaded ahead of this message, in the order they should be read.
   *
   * The bytes go over HTTP — a socket frame is the wrong place for a photo —
   * and this is the send claiming them. An id already spent, or belonging to
   * another thread, is rejected rather than ignored.
   */
  attachmentIds: Type.Optional(Type.Array(Type.String())),
  ...modelChoice,
})

/**
 * Rewrite one of the learner's own messages and take the conversation from
 * there again.
 *
 * Destructive by design: the edited message and everything after it is deleted,
 * because a thread is a conversation rather than a document — an answer to a
 * question that was never asked is not something to keep. The tutor's context
 * window is replaced too, so it does not remember the version it is no longer
 * looking at. The client must confirm before sending this.
 *
 * Attachments are not carried implicitly: the ones to keep are named again,
 * which is also how one is dropped.
 */
export const EditCommand = cmd("edit", {
  threadId: Type.String(),
  /** Must be a `user` message on this thread. */
  messageId: Type.String(),
  text: Type.String(),
  /** Files to send with it — the message's own, minus any removed. */
  attachmentIds: Type.Optional(Type.Array(Type.String())),
  ...modelChoice,
})

/** The learner pressed "Next" — nudge the tutor to deliver the next point. */
export const AdvanceCommand = cmd("advance", {
  threadId: Type.String(),
  /**
   * What the learner clicked — "ok", "next". Recorded as their message, so the
   * transcript reads as a conversation rather than answers appearing unprompted.
   */
  label: Type.String(),
  ...modelChoice,
})

/**
 * Re-run the turn the tutor owes.
 *
 * The rescue hatch for a thread that ends on the learner's message with no
 * reply behind it: the process died between recording the question and
 * answering it, or the provider refused. Nothing is re-sent — the question is
 * already in the transcript — so this asks for the missing answer rather than
 * asking again. Rejected unless the thread is actually stalled, which is what
 * stops it from being a way to re-roll an answer already given.
 */
export const ResumeCommand = cmd("resume", {
  threadId: Type.String(),
  ...modelChoice,
})

export const InterruptCommand = cmd("interrupt", {
  threadId: Type.String(),
})

/** Force a Pi session rollover. Diagnostic escape hatch. */
export const RollSessionCommand = cmd("roll-session", {
  threadId: Type.String(),
})

export const PingCommand = cmd("ping", {})

/* -------------------------------------------------------------- providers */

/**
 * Sign in to a provider, or store a key for one.
 *
 * A conversation rather than a call: Pi's flows open a browser, poll a device
 * code, ask which method to use, and offer a paste-the-URL fallback when the
 * callback cannot land. So this command's `commandId` becomes the flow's id,
 * and everything the flow says arrives as `auth.*` frames carrying it until
 * `auth.done`. Nothing is stored by us either way — Pi writes its own
 * `auth.json`, exactly as `/login` would.
 */
export const ProviderConnectCommand = cmd("provider.connect", {
  providerId: Type.String(),
  method: AuthMethodType,
})

/** An answer to one `auth.prompt`. */
export const ProviderAnswerCommand = cmd("provider.answer", {
  /** The `commandId` of the `provider.connect` this belongs to. */
  flowId: Type.String(),
  promptId: Type.String(),
  value: Type.String(),
})

/** Abandon a login. Also happens implicitly when the socket closes. */
export const ProviderCancelCommand = cmd("provider.cancel", {
  flowId: Type.String(),
})

/**
 * Forget the credential Pi holds for a provider.
 *
 * Only ever Pi's own stored credential: an environment variable or an AWS
 * profile is the shell's, and stays working afterwards.
 */
export const ProviderDisconnectCommand = cmd("provider.disconnect", {
  providerId: Type.String(),
})

/**
 * Take a provider out of play, or put it back.
 *
 * Unlike disconnecting, nothing is forgotten: the credential stays where it is
 * and turning it back on costs no login. What changes is that its models leave
 * the catalogue and a turn naming one is refused — which is what makes this the
 * way to park an account rather than close it.
 */
export const ProviderEnableCommand = cmd("provider.enable", {
  providerId: Type.String(),
  enabled: Type.Boolean(),
})

/**
 * What a turn runs on when nobody has said otherwise — a new topic's first
 * message, and any thread that has never been switched off its opening choice.
 *
 * Model and effort together, because the second only means anything against the
 * first: the rungs a model offers are its own.
 */
export const DefaultsSetCommand = cmd("defaults.set", {
  model: Type.String({ description: "`provider/id`" }),
  reasoning: ReasoningLevel,
})

export const ClientCommand = Type.Union([
  SubscribeCommand,
  UnsubscribeCommand,
  SendCommand,
  EditCommand,
  AdvanceCommand,
  ResumeCommand,
  InterruptCommand,
  RollSessionCommand,
  ProviderConnectCommand,
  ProviderAnswerCommand,
  ProviderCancelCommand,
  ProviderDisconnectCommand,
  ProviderEnableCommand,
  DefaultsSetCommand,
  PingCommand,
])
export type ClientCommand = Static<typeof ClientCommand>
export type ClientCommandType = ClientCommand["type"]
export type ClientCommandOf<T extends ClientCommandType> = Extract<
  ClientCommand,
  { type: T }
>

/* ------------------------------------------------------------ server frames */

/** A persisted thread event. `seq` is assigned by the database on append. */
export const EventFrame = Type.Object({
  type: Type.Literal("event"),
  seq: Type.Integer(),
  threadId: Type.String(),
  at: Type.String(),
  event: ThreadEvent,
})

export const HelloFrame = Type.Object({
  type: Type.Literal("hello"),
  protocolVersion: Type.Integer(),
  serverVersion: Type.String(),
})

/**
 * Replay for this subscription is complete and the client is now live.
 * Sent after the backlog so the UI can distinguish "catching up" from "live"
 * and avoid animating a hundred replayed messages.
 */
export const SubscribedFrame = Type.Object({
  type: Type.Literal("subscribed"),
  commandId: Type.String(),
  threadId: Type.String(),
  lastSeq: Type.Integer(),
  /**
   * Whether a turn is running right now.
   *
   * A client that joins mid-turn cannot tell from the backlog alone: the
   * `turn.start` it would need may be older than the events it asked for, and
   * a turn started before the first token has no message to give it away. The
   * server knows, so it says.
   */
  busy: Type.Boolean(),
})

export const AckFrame = Type.Object({
  type: Type.Literal("ack"),
  commandId: Type.String(),
})

export const CommandErrorFrame = Type.Object({
  type: Type.Literal("command.error"),
  commandId: Type.Union([Type.String(), Type.Null()]),
  message: Type.String(),
  code: Type.Union([Type.String(), Type.Null()]),
})

export const PongFrame = Type.Object({
  type: Type.Literal("pong"),
  commandId: Type.String(),
})

/** A login flow is talking: a URL to open, a device code, a step it reached. */
export const AuthNoticeFrame = Type.Object({
  type: Type.Literal("auth.notice"),
  flowId: Type.String(),
  notice: AuthNotice,
})

export const AuthPromptFrame = Type.Object({
  type: Type.Literal("auth.prompt"),
  flowId: Type.String(),
  /** Named in the `provider.answer` that satisfies it. */
  promptId: Type.String(),
  prompt: AuthPrompt,
})

/**
 * A prompt the flow stopped waiting on.
 *
 * The paste-the-code fallback races the browser callback, and the callback
 * usually wins — so the question has to be able to withdraw itself rather than
 * sit on screen after it has been answered by other means.
 */
export const AuthPromptClosedFrame = Type.Object({
  type: Type.Literal("auth.prompt.closed"),
  flowId: Type.String(),
  promptId: Type.String(),
})

export const AuthDoneFrame = Type.Object({
  type: Type.Literal("auth.done"),
  flowId: Type.String(),
  ok: Type.Boolean(),
  error: Type.Union([Type.String(), Type.Null()]),
})

export const ServerFrame = Type.Union([
  EventFrame,
  HelloFrame,
  SubscribedFrame,
  AckFrame,
  CommandErrorFrame,
  PongFrame,
  AuthNoticeFrame,
  AuthPromptFrame,
  AuthPromptClosedFrame,
  AuthDoneFrame,
])
export type ServerFrame = Static<typeof ServerFrame>
export type EventFrame = Static<typeof EventFrame>
export type ServerFrameType = ServerFrame["type"]
