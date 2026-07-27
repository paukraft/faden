import { Type, type Static } from "typebox"

/**
 * Providers, and what this machine is signed in to.
 *
 * Nothing here is Hekastos's to store. Pi owns the credentials — its
 * `auth.json`, the environment, an AWS profile — so this is a view onto Pi's
 * own auth plus enough of its login protocol to run one from a browser instead
 * of from `pi` at a terminal. The model picker lists what these produce.
 */

/** A subscription sign-in, or a key. */
export const AuthMethodType = Type.Union([
  Type.Literal("oauth"),
  Type.Literal("api_key"),
])
export type AuthMethodType = Static<typeof AuthMethodType>

export const AuthMethod = Type.Object({
  type: AuthMethodType,
  /** Pi's own name for it — "Anthropic (Claude Pro/Max)", "Anthropic API key". */
  name: Type.String(),
  /**
   * Whether Pi can run this login itself.
   *
   * False for ambient credentials — an AWS profile, application default
   * credentials, a bare environment variable — which are configured outside Pi
   * and can be reported from here but never set.
   */
  interactive: Type.Boolean(),
})
export type AuthMethod = Static<typeof AuthMethod>

/** Where a working credential came from. Pi's vocabulary, not ours. */
export const CredentialSource = Type.Union([
  Type.Literal("stored"),
  Type.Literal("runtime"),
  Type.Literal("environment"),
  Type.Literal("fallback"),
  Type.Literal("models_json_key"),
  Type.Literal("models_json_command"),
])
export type CredentialSource = Static<typeof CredentialSource>

/** One provider Pi knows how to talk to, connected or not. */
export const ProviderConnection = Type.Object({
  id: Type.String(),
  name: Type.String(),
  /** Ways in. Empty is possible in principle; such a provider is inert. */
  methods: Type.Array(AuthMethod),
  /** Models in Pi's catalogue for it, whether or not you can reach them. */
  modelCount: Type.Integer(),
  connected: Type.Boolean(),
  /** Which kind of credential is working, or null when none is. */
  via: Type.Union([AuthMethodType, Type.Null()]),
  source: Type.Union([CredentialSource, Type.Null()]),
  /** What the source is called — an environment variable name, usually. */
  label: Type.Union([Type.String(), Type.Null()]),
  /**
   * Whether Pi holds this credential itself, which is the only case where it
   * can be revoked from here. An environment variable is the shell's to unset.
   */
  revocable: Type.Boolean(),
  /**
   * Whether this app will use it. Ours, not Pi's: a provider switched off stays
   * signed in — nothing is forgotten and turning it back on costs no login —
   * but its models leave the picker and no turn may name one. That is the
   * difference between "I am done with this account" and "not this month".
   */
  enabled: Type.Boolean(),
})
export type ProviderConnection = Static<typeof ProviderConnection>

export const ProviderListResponse = Type.Object({
  providers: Type.Array(ProviderConnection),
  /** The file Pi writes credentials to, worth naming on screen. */
  authPath: Type.String(),
})
export type ProviderListResponse = Static<typeof ProviderListResponse>

/* ------------------------------------------------------------- login flows */

export const AuthPromptOption = Type.Object({
  id: Type.String(),
  label: Type.String(),
  description: Type.Union([Type.String(), Type.Null()]),
})
export type AuthPromptOption = Static<typeof AuthPromptOption>

/**
 * Something the login flow needs answered.
 *
 * Flat rather than a union per kind: the arms differ only by which two fields
 * they use, and every client has to handle all four anyway.
 */
export const AuthPrompt = Type.Object({
  /**
   * `secret` masks what is typed. `manual_code` is the fallback offered
   * alongside a browser redirect — paste the URL you were sent to.
   */
  kind: Type.Union([
    Type.Literal("text"),
    Type.Literal("secret"),
    Type.Literal("select"),
    Type.Literal("manual_code"),
  ]),
  message: Type.String(),
  placeholder: Type.Union([Type.String(), Type.Null()]),
  /** `select` only; empty otherwise. */
  options: Type.Array(AuthPromptOption),
})
export type AuthPrompt = Static<typeof AuthPrompt>

/** Something the login flow wants shown, needing no answer. */
export const AuthNotice = Type.Union([
  Type.Object({
    kind: Type.Literal("info"),
    message: Type.String(),
    links: Type.Array(
      Type.Object({
        url: Type.String(),
        label: Type.Union([Type.String(), Type.Null()]),
      })
    ),
  }),
  Type.Object({
    kind: Type.Literal("auth_url"),
    url: Type.String(),
    instructions: Type.Union([Type.String(), Type.Null()]),
  }),
  Type.Object({
    kind: Type.Literal("device_code"),
    userCode: Type.String(),
    verificationUri: Type.String(),
    intervalSeconds: Type.Union([Type.Integer(), Type.Null()]),
    expiresInSeconds: Type.Union([Type.Integer(), Type.Null()]),
  }),
  Type.Object({
    kind: Type.Literal("progress"),
    message: Type.String(),
  }),
])
export type AuthNotice = Static<typeof AuthNotice>
