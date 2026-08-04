import type { ProfileResponse, TutorCharacter } from "@workspace/contracts"
import { useCallback, useEffect, useRef, useState } from "react"

import { fetchProfile, saveProfile } from "@/lib/server"
import { Card } from "@workspace/ui/components/card"
import { Input } from "@workspace/ui/components/input"
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@workspace/ui/components/select"
import { Skeleton } from "@workspace/ui/components/skeleton"
import { cn } from "@workspace/ui/lib/utils"

/**
 * The three settings of the voice dial, and one line of the tutor in each.
 *
 * The same moment said three ways — a correct answer, the reason it was
 * correct, the offer to go on. Adjectives are the wrong instrument here:
 * "enthusiastic" on its own promises a tutor that congratulates you for
 * existing, where the line makes the difference plain in a second.
 */
const CHARACTERS: Array<{
  id: TutorCharacter
  label: string
  sample: string
}> = [
  {
    id: "standard",
    label: "Standard",
    sample:
      "Right — and it works because the mass cancels, which is worth holding on to. Ready for the next one?",
  },
  {
    id: "enthusiastic",
    label: "Enthusiastic",
    sample:
      "Yes — and the mass cancels! That's the strange part, and it's the whole reason this works at all.",
  },
  {
    id: "neutral",
    label: "Neutral",
    sample: "Correct. The mass cancels, which is why it holds. Next point.",
  },
]

/** Which setting the last save came from, so the word lands beside it. */
type Touched = "name" | "character"

/**
 * What the learner says about themselves, as against what the tutor works out
 * about them.
 *
 * Two settings and no Save button: the name commits when you leave the field
 * and the character when you pick one, which is how every settings screen here
 * writes. Both end up in the tutor's system prompt — only built when a session
 * starts — so the server replaces the sessions holding the old copy, and a
 * course open in another tab uses the new one on its next reply.
 */
export function PersonalisationSettings() {
  const [profile, setProfile] = useState<ProfileResponse | null>(null)
  const [name, setName] = useState("")
  const [touched, setTouched] = useState<Touched>("name")
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let live = true
    fetchProfile()
      .then((next) => {
        if (!live) return
        setProfile(next)
        setName(next.name ?? "")
      })
      .catch((cause: Error) => live && setError(cause.message))
    return () => {
      live = false
    }
  }, [])

  // Leaving the field and opening the select are one gesture — the press is
  // what blurs the field — so the two writes it can produce have to land in
  // that order. Chained rather than raced, because each carries the whole
  // record and the loser would otherwise put back what the winner just changed.
  const queue = useRef<Promise<void>>(Promise.resolve())

  const commit = useCallback(
    (next: { name: string; character: TutorCharacter }, from: Touched) => {
      setTouched(from)
      setSaving(true)
      setError(null)
      queue.current = queue.current
        .then(async () => {
          const stored = await saveProfile(next)
          setProfile(stored)
          // What the server kept rather than what was typed at it: a name is
          // trimmed and bounded on the way in, and the field should show what
          // actually took effect.
          setName(stored.name ?? "")
          setSaved(true)
        })
        .catch((cause: Error) => setError(cause.message))
        .finally(() => setSaving(false))
    },
    []
  )

  // An acknowledgement rather than a state: it says the keystroke landed, then
  // gets out of the way.
  useEffect(() => {
    if (!saved) return
    const timer = setTimeout(() => setSaved(false), 1800)
    return () => clearTimeout(timer)
  }, [saved])

  const status = saving ? "Saving…" : saved ? "Saved" : null
  const character = CHARACTERS.find((one) => one.id === profile?.character)

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col gap-1">
        <h1 className="text-lg font-semibold tracking-tight">
          Personalisation
        </h1>
        <p className="text-sm text-pretty text-muted-foreground">
          What the tutor knows about you before it knows anything about the
          subject. Every course reads both of these, and only you write them —
          the rest it works out from your lessons and keeps in your Knowledge
          Passport.
        </p>
      </header>

      {error ? (
        <p className="rounded-xl bg-destructive/10 p-3 text-sm text-pretty text-destructive">
          {error}
        </p>
      ) : null}

      {profile ? (
        <>
          <Group label="Your name" status={touched === "name" ? status : null}>
            <Row description="Optional. The tutor uses it the way a person would — now and then, rather than in every paragraph.">
              <Input
                value={name}
                maxLength={60}
                placeholder="Unnamed"
                autoComplete="given-name"
                aria-label="Your name"
                spellCheck={false}
                onChange={(event) => setName(event.target.value)}
                // Enter has nothing to submit, so it means what leaving the
                // field means: done typing. Blurring is how it says so, which
                // keeps one path in.
                onKeyDown={(event) => {
                  if (event.key === "Enter") event.currentTarget.blur()
                }}
                onBlur={() => {
                  if (name.trim() === (profile.name ?? "")) return
                  commit({ name, character: profile.character }, "name")
                }}
              />
            </Row>
          </Group>

          <Group
            label="Character"
            status={touched === "character" ? status : null}
          >
            <Row description="How the tutor sounds, not what it does: it teaches a point at a time and scores you honestly on any of these.">
              <Select
                value={profile.character}
                // Typed from the value it was given, and nothing here clears
                // a selection, so the null branch never fires.
                onValueChange={(next) => {
                  if (next) commit({ name, character: next }, "character")
                }}
              >
                <SelectTrigger className="w-full" aria-label="Character">
                  {/* The stored value is an id; what belongs on the trigger is
                      the word the menu offered. */}
                  <SelectValue>{() => character?.label}</SelectValue>
                </SelectTrigger>

                <SelectContent align="end" className="w-48">
                  <SelectGroup>
                    {CHARACTERS.map((one) => (
                      <SelectItem key={one.id} value={one.id} className="pr-7">
                        <span className="flex-1">{one.label}</span>
                      </SelectItem>
                    ))}
                  </SelectGroup>
                </SelectContent>
              </Select>
            </Row>

            {/* The tutor saying the same thing in whichever voice is on. Under
                the row rather than in the menu: it is what the setting sounds
                like, and it belongs where it can be read twice rather than in a
                list that closes the moment you choose. */}
            {character ? (
              <p className="px-3 text-xs text-pretty text-muted-foreground/70">
                “{character.sample}”
              </p>
            ) : null}
          </Group>
        </>
      ) : (
        <div className="flex flex-col gap-6">
          <Skeleton className="h-14 rounded-xl" />
          <Skeleton className="h-14 rounded-xl" />
        </div>
      )}
    </div>
  )
}

/** A labelled setting, with room beside the label for a word about it. */
function Group({
  label,
  status,
  children,
}: {
  label: string
  status: string | null
  children: React.ReactNode
}) {
  return (
    <section className="flex flex-col gap-2">
      <h2 className="flex items-baseline gap-2 text-xs font-medium text-muted-foreground/70">
        {label}
        <span
          aria-live="polite"
          className={cn(
            "transition-opacity duration-300 ease-out motion-reduce:transition-none",
            status ? "opacity-100" : "opacity-0"
          )}
        >
          {/* Held after it fades, so the row never reflows around it. */}
          {status ?? "Saved"}
        </span>
      </h2>
      {children}
    </section>
  )
}

/**
 * The row every setting on this page is: what it does on the left, the control
 * that changes it on the right — the same shape the default model is set in.
 *
 * Side by side while both can be read that way. Narrower, the pair would split
 * the row between a paragraph one word wide and a control with no room in it,
 * so the control drops under what it is labelled by instead.
 *
 * A fill and nothing else — the same surface the courses are cards on. The row
 * is a different colour from the page it is on, which is the whole of what says
 * it is a row; an edge round it as well would be saying it twice.
 */
function Row({
  description,
  children,
}: {
  description: string
  children: React.ReactNode
}) {
  return (
    <Card
      size="sm"
      className="flex flex-col gap-2 sm:flex-row sm:items-center sm:gap-3"
    >
      <p className="min-w-0 flex-1 text-xs text-pretty text-muted-foreground">
        {description}
      </p>
      <div className="shrink-0 sm:w-48">{children}</div>
    </Card>
  )
}
