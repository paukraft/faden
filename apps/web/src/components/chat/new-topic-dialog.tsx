import type { TopicSummary } from "@workspace/contracts"
import { useEffect, useRef, useState } from "react"

import { createTopic } from "@/lib/server"
import { Button } from "@workspace/ui/components/button"
import { Input } from "@workspace/ui/components/input"

/**
 * Starting a topic asks for a subject and nothing else.
 *
 * There is no form for goals, level or pace — the tutor's first job is to ask,
 * and a mission filled in from three text fields is exactly the generic
 * starting point this whole system exists to avoid. It writes a stub
 * MISSION.md, opens the conversation, and the tutor takes it from there.
 */
export function NewTopicDialog({
  open,
  onClose,
  onCreated,
}: {
  open: boolean
  onClose: () => void
  onCreated: (topic: TopicSummary) => void
}) {
  const [title, setTitle] = useState("")
  const [error, setError] = useState<string | null>(null)
  const [pending, setPending] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (!open) return
    setTitle("")
    setError(null)
    inputRef.current?.focus()
  }, [open])

  useEffect(() => {
    if (!open) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose()
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [open, onClose])

  if (!open) return null

  const submit = async () => {
    const trimmed = title.trim()
    if (!trimmed || pending) return

    setPending(true)
    setError(null)
    try {
      onCreated(await createTopic({ title: trimmed }))
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not create it")
    } finally {
      setPending(false)
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-background/60 p-6 backdrop-blur-sm"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <div className="w-full max-w-sm rounded-2xl border border-border bg-card p-5 shadow-[0_1px_2px_rgba(0,0,0,0.05),0_24px_48px_-24px_rgba(0,0,0,0.35)]">
        <h2 className="text-sm font-semibold">What do you want to learn?</h2>
        <p className="mt-1 text-xs text-muted-foreground">
          A subject is enough — the tutor will ask why before it starts.
        </p>

        <Input
          ref={inputRef}
          value={title}
          autoFocus
          placeholder="Physics, Spanish, music theory…"
          onChange={(event) => setTitle(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") void submit()
          }}
          className="mt-4"
        />

        {error ? (
          <p className="mt-2 text-xs text-destructive">{error}</p>
        ) : null}

        <div className="mt-4 flex justify-end gap-2">
          <Button variant="ghost" size="sm" onClick={onClose}>
            Cancel
          </Button>
          <Button
            size="sm"
            disabled={!title.trim() || pending}
            onClick={() => void submit()}
          >
            {pending ? "Starting…" : "Start"}
          </Button>
        </div>
      </div>
    </div>
  )
}
