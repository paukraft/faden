import {
  ArrowSquareOutIcon,
  CheckCircleIcon,
  WarningCircleIcon,
} from "@phosphor-icons/react"
import { useEffect, useRef, useState } from "react"

import { ProviderAvatar } from "@/components/provider-logos"
import type { AuthNotice, Login } from "@/lib/providers"
import { Button } from "@workspace/ui/components/button"
import { Input } from "@workspace/ui/components/input"
import { cn } from "@workspace/ui/lib/utils"

/**
 * The last thing the flow said that is worth a headline.
 *
 * A login is a stack of steps — "opening browser", then a URL, then "exchanging
 * code" — and showing all of them turns a two-click sign-in into a log. Only
 * the URL and the device code have to persist, because they are what the
 * learner is meant to act on; everything else is just where it got to.
 */
function lastOf<TKind extends AuthNotice["kind"]>(
  notices: Array<AuthNotice>,
  kind: TKind
): Extract<AuthNotice, { kind: TKind }> | undefined {
  for (let index = notices.length - 1; index >= 0; index -= 1) {
    const notice = notices[index]
    if (notice.kind === kind) {
      return notice as Extract<AuthNotice, { kind: TKind }>
    }
  }
  return undefined
}

/** Where to send someone, big enough to be the obvious next move. */
function OpenLink({
  url,
  children,
}: {
  url: string
  children: React.ReactNode
}) {
  return (
    <a
      href={url}
      target="_blank"
      rel="noreferrer noopener"
      className="flex items-center justify-center gap-1.5 rounded-lg bg-primary px-3 py-2 text-xs font-medium text-primary-foreground transition-colors hover:bg-primary/80"
    >
      {children}
      <ArrowSquareOutIcon weight="bold" className="size-3.5" />
    </a>
  )
}

/** The question currently outstanding, and the box to answer it in. */
function Ask({
  asking,
  onAnswer,
}: {
  asking: NonNullable<Login["asking"]>
  onAnswer: (promptId: string, value: string) => void
}) {
  const [value, setValue] = useState("")
  const inputRef = useRef<HTMLInputElement>(null)

  // A flow asks several things in turn, and each is a different question in the
  // same box — so the draft resets with the prompt rather than with the dialog.
  useEffect(() => {
    setValue("")
    inputRef.current?.focus()
  }, [asking.promptId])

  const { prompt } = asking

  if (prompt.kind === "select") {
    return (
      <div className="flex flex-col gap-2">
        <p className="text-xs text-muted-foreground">{prompt.message}</p>
        <div className="flex flex-col gap-1">
          {prompt.options.map((option) => (
            <button
              key={option.id}
              type="button"
              onClick={() => onAnswer(asking.promptId, option.id)}
              className="flex flex-col rounded-lg border border-border px-3 py-2 text-left transition-colors hover:bg-accent"
            >
              <span className="text-xs font-medium">{option.label}</span>
              {option.description ? (
                <span className="text-[0.6875rem] text-muted-foreground">
                  {option.description}
                </span>
              ) : null}
            </button>
          ))}
        </div>
      </div>
    )
  }

  const submit = () => {
    if (!value.trim()) return
    onAnswer(asking.promptId, value.trim())
  }

  return (
    <div className="flex flex-col gap-2">
      <p className="text-xs text-pretty text-muted-foreground">
        {prompt.message}
      </p>
      <div className="flex gap-2">
        <Input
          ref={inputRef}
          value={value}
          autoFocus
          // Keys and pasted redirect URLs are both secrets in the sense that
          // matters here: neither belongs in a screen recording.
          type={prompt.kind === "text" ? "text" : "password"}
          placeholder={prompt.placeholder ?? undefined}
          onChange={(event) => setValue(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") submit()
          }}
        />
        {/* default size, so it sits level with the field rather than over it */}
        <Button disabled={!value.trim()} onClick={submit}>
          Continue
        </Button>
      </div>
    </div>
  )
}

/**
 * A login, as it happens.
 *
 * Pi's flows are conversations, not calls — which method, open this URL, paste
 * the code if the callback cannot land, enter the key — so this shows where the
 * flow has got to and whatever it is currently asking. Nothing is stored by the
 * app either way: Pi writes its own `auth.json`, exactly as `/login` would.
 */
export function LoginDialog({
  login,
  providerName,
  onAnswer,
  onDismiss,
}: {
  login: Login | null
  providerName: string
  onAnswer: (promptId: string, value: string) => void
  onDismiss: () => void
}) {
  const opened = useRef<string | null>(null)

  const url = login ? lastOf(login.notices, "auth_url") : undefined
  const device = login ? lastOf(login.notices, "device_code") : undefined
  const progress = login ? lastOf(login.notices, "progress") : undefined
  const info = login ? lastOf(login.notices, "info") : undefined

  // Pi's own flows open the browser for you, and a sign-in that waits for a
  // second click on a link it just printed is a sign-in with an extra step. The
  // link stays on screen regardless, which is what covers a blocked popup.
  useEffect(() => {
    if (!url || opened.current === url.url) return
    opened.current = url.url
    window.open(url.url, "_blank", "noopener,noreferrer")
  }, [url])

  useEffect(() => {
    if (!login) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onDismiss()
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [login, onDismiss])

  if (!login) return null

  const { outcome } = login

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-background/60 p-6 backdrop-blur-sm">
      <div className="flex w-full max-w-sm flex-col gap-4 rounded-2xl border border-border bg-card p-5 shadow-[0_1px_2px_rgba(0,0,0,0.05),0_24px_48px_-24px_rgba(0,0,0,0.35)]">
        <div className="flex items-center gap-2.5">
          <ProviderAvatar providerId={login.providerId} name={providerName} />
          <div className="flex min-w-0 flex-col">
            <h2 className="truncate text-sm font-semibold">{providerName}</h2>
            <p className="text-xs text-muted-foreground">
              {login.method === "oauth" ? "Signing in" : "Storing a key"}
            </p>
          </div>
        </div>

        {outcome ? (
          <div
            className={cn(
              "flex items-start gap-2 rounded-lg border px-3 py-2 text-xs text-pretty",
              outcome.ok
                ? "border-border bg-muted/40"
                : "border-destructive/30 bg-destructive/5 text-destructive"
            )}
          >
            {outcome.ok ? (
              <CheckCircleIcon
                weight="fill"
                className="mt-px size-3.5 shrink-0"
              />
            ) : (
              <WarningCircleIcon
                weight="fill"
                className="mt-px size-3.5 shrink-0"
              />
            )}
            <span>
              {outcome.ok
                ? "Connected. Its models are in the picker now."
                : (outcome.error ?? "It did not go through.")}
            </span>
          </div>
        ) : (
          <div className="flex flex-col gap-3">
            {device ? (
              <div className="flex flex-col gap-2">
                <p className="text-xs text-muted-foreground">
                  Enter this code on the sign-in page:
                </p>
                <div className="rounded-lg border border-border bg-muted/40 py-3 text-center font-mono text-lg font-semibold tracking-[0.2em] tabular-nums">
                  {device.userCode}
                </div>
                <OpenLink url={device.verificationUri}>
                  Open the sign-in page
                </OpenLink>
              </div>
            ) : url ? (
              <div className="flex flex-col gap-2">
                {url.instructions ? (
                  <p className="text-xs text-pretty text-muted-foreground">
                    {url.instructions}
                  </p>
                ) : null}
                <OpenLink url={url.url}>Open the sign-in page</OpenLink>
              </div>
            ) : null}

            {info ? (
              <p className="text-xs text-pretty text-muted-foreground">
                {info.message}
                {info.links.map((link) => (
                  <a
                    key={link.url}
                    href={link.url}
                    target="_blank"
                    rel="noreferrer noopener"
                    className="ml-1 text-primary underline underline-offset-4"
                  >
                    {link.label ?? link.url}
                  </a>
                ))}
              </p>
            ) : null}

            {login.asking ? (
              <Ask asking={login.asking} onAnswer={onAnswer} />
            ) : (
              <p className="text-xs text-muted-foreground">
                {progress?.message ?? "Waiting on the provider…"}
              </p>
            )}
          </div>
        )}

        <div className="flex justify-end">
          <Button
            variant={outcome ? "default" : "ghost"}
            size="lg"
            onClick={onDismiss}
          >
            {outcome ? "Done" : "Cancel"}
          </Button>
        </div>
      </div>
    </div>
  )
}
