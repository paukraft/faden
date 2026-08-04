import { CaretDownIcon, MagnifyingGlassIcon } from "@phosphor-icons/react"
import { useCallback, useEffect, useMemo, useState } from "react"

import { ModelPicker } from "@/components/chat/model-picker"
import { ProviderAvatar } from "@/components/provider-logos"
import { LoginDialog } from "@/components/settings/login-dialog"
import type { ModelChoice, ModelInfo, ModelListResponse } from "@/lib/models"
import { initialChoice, useModels } from "@/lib/models"
import type { AuthMethodType, ProviderConnection } from "@/lib/providers"
import { useProviders } from "@/lib/providers"
import { fetchProviderModels } from "@/lib/server"
import {
  AlertDialog,
  AlertDialogClose,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@workspace/ui/components/alert-dialog"
import { Button } from "@workspace/ui/components/button"
import { Card } from "@workspace/ui/components/card"
import { Input } from "@workspace/ui/components/input"
import { Skeleton } from "@workspace/ui/components/skeleton"
import { Switch } from "@workspace/ui/components/switch"
import { cn } from "@workspace/ui/lib/utils"

/**
 * How a connected provider got that way, in words.
 *
 * Worth spelling out rather than showing a green dot: "connected" covers a
 * token Pi is holding and an environment variable it merely found, and only one
 * of those can be undone from here. Said without naming either — the difference
 * that reaches the reader is whether this screen can undo it.
 */
function connectionLabel(provider: ProviderConnection): string {
  if (provider.source === "runtime") return "Signed in for this session"
  if (provider.source === "stored") {
    return provider.via === "oauth" ? "Signed in" : "Key saved"
  }
  return "Set up on this device"
}

function modelsLabel(count: number): string {
  if (count === 0) return "No models listed"
  return count === 1 ? "1 model" : `${count} models`
}

/** 272000 → "272k", 1000000 → "1M". The exact figure is noise at a glance. */
function contextLabel(tokens: number): string | null {
  if (!tokens) return null
  if (tokens >= 1_000_000) {
    const millions = tokens / 1_000_000
    return `${millions % 1 ? millions.toFixed(1) : millions}M context`
  }
  return tokens >= 1000
    ? `${Math.round(tokens / 1000)}k context`
    : `${tokens} context`
}

/**
 * What one provider offers, under the row that names it.
 *
 * The whole catalogue, not just what is reachable: this is the answer to "what
 * would signing in get me?", which is a question worth being able to ask before
 * signing in. Fetched the first time it is opened and kept thereafter — the
 * catalogue only moves when Pi is upgraded.
 */
function ModelList({
  providerId,
  open,
}: {
  providerId: string
  open: boolean
}) {
  const [models, setModels] = useState<Array<ModelInfo> | null>(null)
  const [failed, setFailed] = useState<string | null>(null)

  useEffect(() => {
    if (!open || models) return
    let live = true
    fetchProviderModels(providerId)
      .then((next) => live && setModels(next.models))
      .catch((cause: unknown) => {
        if (live) setFailed(cause instanceof Error ? cause.message : "unknown")
      })
    return () => {
      live = false
    }
  }, [open, models, providerId])

  return (
    // 0fr → 1fr rather than a measured height: the list arrives after the open,
    // and a height in pixels would have to be re-measured the moment it does.
    <div
      aria-hidden={!open}
      className="grid transition-[grid-template-rows] duration-200 ease-[cubic-bezier(0.23,1,0.32,1)] motion-reduce:transition-none"
      style={{ gridTemplateRows: open ? "1fr" : "0fr" }}
    >
      <div className="overflow-hidden">
        <div
          className={cn(
            // The page's own colour rather than a rule across the card: a
            // hairline would be the only drawn line on the screen, where a
            // panel set into the card says the same thing in fill alone.
            "mx-3 mb-3 max-h-56 overflow-y-auto rounded-lg bg-background px-2.5 py-1.5",
            // Lags the reveal slightly on the way in and leads it on the way
            // out, so the text is never legible against a half-open panel.
            "transition-opacity duration-150 ease-out motion-reduce:transition-none",
            open ? "opacity-100 delay-75" : "opacity-0"
          )}
        >
          {failed ? (
            <p className="px-0.5 py-1 text-xs text-destructive">{failed}</p>
          ) : models ? (
            models.map((model) => (
              <div
                key={model.id}
                className="flex items-baseline justify-between gap-3 py-1"
              >
                <span className="truncate text-xs text-foreground/80">
                  {model.name}
                </span>
                <span className="shrink-0 text-[0.6875rem] text-muted-foreground/60 tabular-nums">
                  {[
                    contextLabel(model.contextWindow),
                    model.acceptsImages ? "images" : null,
                    model.reasoningLevels.length > 1 ? "reasoning" : null,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </span>
              </div>
            ))
          ) : (
            [0, 1, 2].map((row) => (
              <Skeleton key={row} className="my-1.5 h-3 rounded-sm" />
            ))
          )}
        </div>
      </div>
    </div>
  )
}

function ProviderRow({
  provider,
  releasing,
  onConnect,
  onDisconnect,
  onEnabledChange,
}: {
  provider: ProviderConnection
  releasing: boolean
  onConnect: (method: AuthMethodType) => void
  onDisconnect: () => void
  onEnabledChange: (enabled: boolean) => void
}) {
  const [confirming, setConfirming] = useState(false)
  const [open, setOpen] = useState(false)
  const oauth = provider.methods.find((method) => method.type === "oauth")
  const apiKey = provider.methods.find((method) => method.type === "api_key")
  const canLogin = provider.methods.some((method) => method.interactive)
  const off = provider.connected && !provider.enabled
  const openable = provider.modelCount > 0

  return (
    <Card size="sm" className="p-0">
      {/* Name and buttons share a line while the buttons still leave the name
          somewhere to be read. Below that they take a line each — the same row,
          folded, rather than a name cropped to three letters so that a
          "Disconnect" nobody can reach the name of stays on the end of it. */}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 p-3">
        {/* The name and what it offers open the list; the buttons beside them
            do their own thing. Splitting it this way is what lets the whole
            left half be the target without nesting controls. */}
        <button
          type="button"
          disabled={!openable}
          aria-expanded={open}
          onClick={() => setOpen((current) => !current)}
          className="group -m-1 flex min-w-0 flex-1 basis-full items-center gap-3 rounded-lg p-1 text-left outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:cursor-default sm:basis-auto"
        >
          <ProviderAvatar
            providerId={provider.id}
            name={provider.name}
            className={off ? "opacity-40 grayscale" : undefined}
          />

          <div className="flex min-w-0 flex-1 flex-col">
            <span className="flex min-w-0 items-center gap-1">
              <span
                className={cn(
                  "truncate text-sm font-medium",
                  off && "text-muted-foreground"
                )}
              >
                {provider.name}
              </span>
              {openable ? (
                <CaretDownIcon
                  weight="bold"
                  aria-hidden
                  className="size-2.5 shrink-0 text-muted-foreground/50 transition-transform duration-200 ease-[cubic-bezier(0.23,1,0.32,1)] group-hover:text-muted-foreground/80 group-aria-expanded:rotate-180 motion-reduce:transition-none"
                />
              ) : null}
            </span>
            <span className="truncate text-xs text-muted-foreground/70 tabular-nums">
              {provider.connected
                ? // "Off" first: it is the thing that changes what happens, and
                  // the sign-in behind it is still worth naming — nothing was
                  // forgotten.
                  `${off ? "Off · " : ""}${connectionLabel(provider)} · ${modelsLabel(provider.modelCount)}`
                : // Nothing to say about an unconnected provider except what it
                  // would give you, which is the only reason to connect it.
                  modelsLabel(provider.modelCount)}
            </span>
          </div>
        </button>

        <div className="ml-auto flex shrink-0 items-center gap-1.5">
          {provider.connected ? (
            provider.revocable ? (
              <Button
                variant="ghost"
                size="lg"
                disabled={releasing}
                onClick={() => setConfirming(true)}
              >
                {releasing ? "Disconnecting…" : "Disconnect"}
              </Button>
            ) : (
              // An environment variable or an AWS profile is the shell's, and
              // pretending otherwise would be a button that does nothing.
              <span className="px-2 text-xs text-muted-foreground/70">
                Can’t disconnect here
              </span>
            )
          ) : canLogin ? (
            <>
              {oauth?.interactive ? (
                <Button size="lg" onClick={() => onConnect("oauth")}>
                  Sign in
                </Button>
              ) : null}
              {apiKey?.interactive ? (
                <Button
                  variant={oauth?.interactive ? "ghost" : "outline"}
                  size="lg"
                  onClick={() => onConnect("api_key")}
                >
                  Add key
                </Button>
              ) : null}
            </>
          ) : (
            // No way in that this screen can run — it is set up on the machine
            // or not at all, so there is nothing here to offer.
            <span className="px-2 text-xs text-muted-foreground/70">
              Can’t connect here
            </span>
          )}

          {/* Only for a provider there is something to switch off. An
            unconnected one is already out of play, and a switch on it would
            promise a setting that changes nothing. */}
          {provider.connected ? (
            <Switch
              checked={provider.enabled}
              onCheckedChange={onEnabledChange}
              aria-label={`Use ${provider.name}`}
              className="ml-1.5"
            />
          ) : null}
        </div>
      </div>

      <ModelList providerId={provider.id} open={open} />

      <AlertDialog open={confirming} onOpenChange={setConfirming}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Disconnect {provider.name}?</AlertDialogTitle>
            <AlertDialogDescription>
              {provider.via === "oauth"
                ? "You’ll be signed out and its models leave the picker. Any topic using one of them switches to another model on its next reply."
                : "The saved key is deleted and its models leave the picker. If this provider is also set up on this device, it stays connected."}
            </AlertDialogDescription>
          </AlertDialogHeader>

          <AlertDialogFooter>
            <AlertDialogClose render={<Button variant="ghost" size="sm" />}>
              Cancel
            </AlertDialogClose>
            <Button
              variant="destructive"
              size="sm"
              onClick={() => {
                setConfirming(false)
                onDisconnect()
              }}
            >
              Disconnect
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Card>
  )
}

/**
 * What a turn runs on when nothing else says.
 *
 * The same control the composer carries, because it is the same choice: model
 * and effort together, since the rungs on offer are the model's own. A topic
 * opens on this and can then be moved anywhere for a single message; what is
 * set here is only where every topic starts.
 */
function Defaults({
  catalogue,
  onChange,
}: {
  catalogue: ModelListResponse
  onChange: (choice: ModelChoice) => void
}) {
  // Seeded from the server, and re-seeded whenever the catalogue changes —
  // switching a provider off can take the default's own model away, and the
  // server picks the replacement.
  const [choice, setChoice] = useState<ModelChoice | null>(null)
  useEffect(() => {
    setChoice(initialChoice(catalogue, { model: null, reasoning: null }))
  }, [catalogue])

  return (
    // The sentence and the control sit side by side while both can be read
    // that way. Narrower, the pair would split the row between a paragraph one
    // word wide and a picker with no room for a model's name, so the control
    // drops under what it is labelled by instead.
    <Card
      size="sm"
      render={<section />}
      className="flex flex-col gap-2 sm:flex-row sm:items-center sm:gap-3"
    >
      <div className="flex min-w-0 flex-1 flex-col">
        <span className="text-sm font-medium">Default model</span>
        <span className="text-xs text-pretty text-muted-foreground/70">
          What a new topic opens on. The composer can still move any single
          message elsewhere.
        </span>
      </div>

      {choice ? (
        <div className="-mx-1 min-w-0 sm:mx-0 sm:shrink-0">
          <ModelPicker
            catalogue={catalogue}
            value={choice}
            onChange={(next) => {
              setChoice(next)
              onChange(next)
            }}
          />
        </div>
      ) : (
        <span className="px-2 text-xs text-muted-foreground/70">
          Nothing to run yet
        </span>
      )}
    </Card>
  )
}

function Group({
  label,
  count,
  children,
}: {
  label: string
  count: number
  children: React.ReactNode
}) {
  return (
    <section className="flex flex-col gap-2">
      <h2 className="flex items-baseline gap-2 text-xs font-medium text-muted-foreground/70">
        {label}
        <span className="tabular-nums">{count}</span>
      </h2>
      <div className="flex flex-col gap-2">{children}</div>
    </section>
  )
}

/**
 * Everything Pi can talk to, what this machine is signed in to, and which of it
 * this app will use.
 *
 * The list is Pi's own auth state rather than anything the app keeps: a
 * subscription, a key in `auth.json`, an environment variable it found. So this
 * screen is the same act as running `pi` and typing `/login`, and a provider
 * connected either way shows up in both. The switch beside each one is the
 * exception — ours alone, and the reason it exists is that signing out of an
 * account you mean to come back to is a worse way to stop using it.
 */
export function ProviderSettings() {
  const {
    providers,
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
  } = useProviders()
  const { catalogue, reload: reloadModels } = useModels()
  const [query, setQuery] = useState("")

  const { connected, available } = useMemo(() => {
    const needle = query.trim().toLowerCase()
    const matching = needle
      ? providers.filter(
          (provider) =>
            provider.name.toLowerCase().includes(needle) ||
            provider.id.toLowerCase().includes(needle)
        )
      : providers

    return {
      connected: matching.filter((provider) => provider.connected),
      available: matching.filter((provider) => !provider.connected),
    }
  }, [providers, query])

  const loggingInto = providers.find(
    (provider) => provider.id === login?.providerId
  )

  // The catalogue is the other half of this switch: a provider taken out of
  // play loses its models, and the default above may have been standing on one
  // of them. Refetched rather than pruned here, because which model replaces it
  // is the server's answer.
  const switchProvider = useCallback(
    async (providerId: string, enabled: boolean) => {
      await setEnabled(providerId, enabled)
      await reloadModels()
    },
    [setEnabled, reloadModels]
  )

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col gap-1">
        <h1 className="text-lg font-semibold tracking-tight">Providers</h1>
        <p className="text-sm text-pretty text-muted-foreground">
          Sign in to the services your tutor can think with. Each one brings its
          own models — the more you connect, the more you can choose from.
          Switching one off just sets it aside; you stay signed in.
        </p>
      </header>

      {error ? (
        <p className="rounded-xl bg-destructive/10 p-3 text-sm text-pretty text-destructive">
          {error}
        </p>
      ) : null}

      {catalogue ? (
        <Defaults
          catalogue={catalogue}
          onChange={(choice) => void setDefaults(choice)}
        />
      ) : null}

      <div className="relative">
        <MagnifyingGlassIcon className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground/70" />
        <Input
          value={query}
          placeholder="Search providers"
          onChange={(event) => setQuery(event.target.value)}
          className="pl-8"
        />
      </div>

      {!loaded ? (
        <div className="flex flex-col gap-2">
          {[0, 1, 2, 3].map((row) => (
            <Skeleton key={row} className="h-14 rounded-xl" />
          ))}
        </div>
      ) : (
        <>
          {connected.length > 0 ? (
            <Group label="Connected" count={connected.length}>
              {connected.map((provider) => (
                <ProviderRow
                  key={provider.id}
                  provider={provider}
                  releasing={releasing === provider.id}
                  onConnect={(method) => void connect(provider.id, method)}
                  onDisconnect={() => void disconnect(provider.id)}
                  onEnabledChange={(enabled) =>
                    void switchProvider(provider.id, enabled)
                  }
                />
              ))}
            </Group>
          ) : null}

          {available.length > 0 ? (
            <Group label="Available" count={available.length}>
              {available.map((provider) => (
                <ProviderRow
                  key={provider.id}
                  provider={provider}
                  releasing={false}
                  onConnect={(method) => void connect(provider.id, method)}
                  onDisconnect={() => void disconnect(provider.id)}
                  onEnabledChange={(enabled) =>
                    void switchProvider(provider.id, enabled)
                  }
                />
              ))}
            </Group>
          ) : null}

          {connected.length === 0 && available.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              Nothing matches “{query}”.
            </p>
          ) : null}
        </>
      )}

      <LoginDialog
        login={login}
        providerName={loggingInto?.name ?? login?.providerId ?? ""}
        onAnswer={(promptId, value) => void answer(promptId, value)}
        onDismiss={dismiss}
      />
    </div>
  )
}
