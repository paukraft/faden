import { join } from "node:path"
import { getAgentDir } from "@earendil-works/pi-coding-agent"
import type {
  AuthMethod,
  AuthMethodType,
  AuthNotice,
  AuthPrompt,
  CredentialSource,
  ModelInfo,
  ProviderConnection,
  ProviderListResponse,
} from "@workspace/contracts"
import type { Db } from "../db/index.ts"
import { getPreferences, setProviderEnabled } from "../store/preferences.ts"
import { toModelInfo } from "./models.ts"
import type { PiDriver } from "./piDriver.ts"

/**
 * Pi's login interaction, structurally.
 *
 * The types belong to `@earendil-works/pi-ai`, which is not a direct dependency
 * here — the same reason the driver restates Pi's inline image block. Only the
 * shapes that cross this boundary are restated, and they are checked against
 * `ModelRuntime.login` by the call below.
 */
interface PiAuthPrompt {
  type: "text" | "secret" | "select" | "manual_code"
  message: string
  placeholder?: string
  options?: readonly { id: string; label: string; description?: string }[]
  /** Aborted when the flow resolves the step some other way. */
  signal?: AbortSignal
}

type PiAuthEvent =
  | {
      type: "info"
      message: string
      links?: readonly { url: string; label?: string }[]
    }
  | { type: "auth_url"; url: string; instructions?: string }
  | {
      type: "device_code"
      userCode: string
      verificationUri: string
      intervalSeconds?: number
      expiresInSeconds?: number
    }
  | { type: "progress"; message: string }

/** How a login talks to whoever is running it. */
export interface LoginTransport {
  /** Something to show. */
  notify(notice: AuthNotice): void
  /**
   * Something to ask. Rejects when the flow withdraws the question — `signal`
   * — or when whoever was asked goes away.
   */
  ask(prompt: AuthPrompt, signal?: AbortSignal): Promise<string>
}

/**
 * Providers, as far as this app is concerned.
 *
 * Mostly a projection of Pi's own auth state: connecting and disconnecting are
 * `/login` and `/logout` driven from somewhere other than a terminal. Whether a
 * provider is *in play* is the one thing here that is ours rather than Pi's —
 * it changes nothing about the credential, only whether we reach for it.
 */
export interface ProviderHost {
  list(): Promise<ProviderListResponse>
  connect(
    providerId: string,
    method: AuthMethodType,
    transport: LoginTransport,
    signal: AbortSignal
  ): Promise<void>
  disconnect(providerId: string): Promise<void>
  setEnabled(providerId: string, enabled: boolean): void
  /** Everything one provider offers, whether or not it can be reached. */
  models(providerId: string): Promise<ModelInfo[]>
}

export function providerHost(driver: PiDriver, db: Db): ProviderHost {
  return {
    async list() {
      const runtime = await driver.runtime()
      // Settles the availability snapshot the status reads from; without it a
      // page loaded seconds after boot reports everything as disconnected.
      await runtime.getAvailable()

      // What Pi holds itself, which is what can be revoked from here.
      const stored = new Set(
        (await runtime.listCredentials()).map(({ providerId }) => providerId)
      )
      const disabled = new Set(getPreferences(db).disabledProviders)

      const providers = runtime.getProviders().map((provider) => {
        const status = runtime.getProviderAuthStatus(provider.id)
        const connection: ProviderConnection = {
          id: provider.id,
          name: provider.name,
          methods: methodsOf(provider),
          modelCount: runtime.getModels(provider.id).length,
          connected: status.configured,
          via: status.configured
            ? runtime.isUsingOAuth(provider.id)
              ? "oauth"
              : "api_key"
            : null,
          source: (status.source as CredentialSource | undefined) ?? null,
          label: status.label ?? null,
          revocable: stored.has(provider.id),
          enabled: !disabled.has(provider.id),
        }
        return connection
      })

      return {
        providers: providers.sort((a, b) => a.name.localeCompare(b.name)),
        authPath: join(getAgentDir(), "auth.json"),
      }
    },

    async connect(providerId, method, transport, signal) {
      const runtime = await driver.runtime()
      // Pi refreshes its catalogue and availability as part of this, so the
      // model list is current by the time it returns.
      await runtime.login(providerId, method, {
        signal,
        prompt: (prompt: PiAuthPrompt) =>
          transport.ask(toContractPrompt(prompt), prompt.signal),
        notify: (event: PiAuthEvent) =>
          transport.notify(toContractNotice(event)),
      })
    },

    async disconnect(providerId) {
      const runtime = await driver.runtime()
      await runtime.logout(providerId)
    },

    // Ours alone: Pi is not told, because nothing about the credential changes.
    setEnabled(providerId, enabled) {
      setProviderEnabled(db, providerId, enabled)
    },

    // The whole catalogue for one provider, which is what the count beside it
    // counts — unlike `/api/models`, this answers "what would this give me?"
    // rather than "what can I run right now", so a provider you are not signed
    // in to still has something to show.
    async models(providerId) {
      const runtime = await driver.runtime()
      return runtime
        .getModels(providerId)
        .map((model) => toModelInfo(providerId, model))
    },
  }
}

/**
 * The ways into a provider.
 *
 * An api-key method without a `login` is ambient — an AWS profile, application
 * default credentials, a bare environment variable — so Pi can report it but
 * has nothing to run. Saying which is what stops the UI offering a button that
 * would only ever open an empty dialog.
 */
function methodsOf(provider: {
  auth: {
    oauth?: { name: string }
    apiKey?: { name: string; login?: unknown }
  }
}): AuthMethod[] {
  const methods: AuthMethod[] = []
  const { oauth, apiKey } = provider.auth

  if (oauth) {
    methods.push({ type: "oauth", name: oauth.name, interactive: true })
  }
  if (apiKey) {
    methods.push({
      type: "api_key",
      name: apiKey.name,
      interactive: !!apiKey.login,
    })
  }
  return methods
}

function toContractPrompt(prompt: PiAuthPrompt): AuthPrompt {
  return {
    kind: prompt.type,
    message: prompt.message,
    placeholder: prompt.placeholder ?? null,
    options: (prompt.options ?? []).map((option) => ({
      id: option.id,
      label: option.label,
      description: option.description ?? null,
    })),
  }
}

function toContractNotice(event: PiAuthEvent): AuthNotice {
  switch (event.type) {
    case "info":
      return {
        kind: "info",
        message: event.message,
        links: (event.links ?? []).map((link) => ({
          url: link.url,
          label: link.label ?? null,
        })),
      }
    case "auth_url":
      return {
        kind: "auth_url",
        url: event.url,
        instructions: event.instructions ?? null,
      }
    case "device_code":
      return {
        kind: "device_code",
        userCode: event.userCode,
        verificationUri: event.verificationUri,
        intervalSeconds: event.intervalSeconds ?? null,
        expiresInSeconds: event.expiresInSeconds ?? null,
      }
    case "progress":
      return { kind: "progress", message: event.message }
  }
}
