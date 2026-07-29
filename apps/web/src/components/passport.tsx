import type { TopicSummary } from "@workspace/contracts"
import { XIcon } from "@phosphor-icons/react"
import { useCallback, useEffect, useMemo, useRef, useState } from "react"

import { PassportMark } from "@/components/passport-mark"
import { Stamp } from "@/components/passport-stamp"
import { useTopics } from "@/hooks/use-topics"
import { fetchPassport, savePassport } from "@/lib/server"
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogTitle,
  DialogTrigger,
} from "@workspace/ui/components/dialog"
import { Markdown } from "@workspace/ui/components/markdown"
import { Skeleton } from "@workspace/ui/components/skeleton"
import { cn } from "@workspace/ui/lib/utils"

/** A `## ` heading and everything under it, in the order the file has them. */
interface Entry {
  title: string
  body: string
}

/**
 * Splits the file the way it is written rather than the way it is schema'd.
 *
 * The tutor writes three known sections and the learner can add a fourth, so
 * this reads whatever headings are actually there. The file's own `# ` title is
 * dropped — the cover already says it.
 */
function readEntries(markdown: string): { preamble: string; entries: Entry[] } {
  const preamble: string[] = []
  const entries: Entry[] = []

  for (const line of markdown.split("\n")) {
    const heading = /^##\s+(.+)$/.exec(line)
    if (heading?.[1]) {
      entries.push({ title: heading[1].trim(), body: "" })
      continue
    }
    if (/^#\s/.test(line)) continue

    const open = entries.at(-1)
    if (open) open.body += `${line}\n`
    else preamble.push(line)
  }

  return {
    preamble: preamble.join("\n").trim(),
    entries: entries.map((entry) => ({ ...entry, body: entry.body.trim() })),
  }
}

/** Bullets across the whole file — what the Passport actually claims about you. */
const countClaims = (markdown: string) =>
  markdown.split("\n").filter((line) => /^\s*[-*]\s+\S/.test(line)).length

const code = (text: string) => text.toUpperCase().replace(/[^A-Z0-9]+/g, "<")

const pad = (value: number, width: number) =>
  String(value).padStart(width, "0").slice(-width)

/**
 * The two lines along the bottom of every data page.
 *
 * Built to the real shape — fixed width, filler chevrons, the fields running
 * together — from this install's own numbers. It is the detail that decides
 * whether the thing on screen reads as a document or as a box with a heading.
 */
function machineReadable(
  topics: Array<TopicSummary>,
  points: number,
  claims: number
): [string, string] {
  const subjects = topics.map((topic) => code(topic.title)).join("<<")
  const latest = topics
    .map((topic) => topic.updatedAt.slice(2, 10).replace(/-/g, ""))
    .sort()
    .at(-1)

  return [
    `KP<FDN<${subjects}`.padEnd(44, "<").slice(0, 44),
    `${pad(topics.length, 2)}${pad(points, 4)}${pad(claims, 3)}<FDN<${latest ?? "000000"}`
      .padEnd(44, "<")
      .slice(0, 44),
  ]
}

/**
 * The lamp.
 *
 * A document is only ever half-lit, and which half changes as you tilt it —
 * which is the whole reason a real one does not look like a picture of itself.
 * So the pointer becomes the lamp.
 *
 * One lamp for the whole book rather than one per panel: a single listener on
 * the object walks every lit surface inside it and gives each one the pointer in
 * *its own* coordinates. Which is the difference that matters — a sheet three
 * pages down gets a position far outside its own box and so is simply not lit,
 * exactly as it would not be. Six independent highlights all centred under the
 * cursor is the thing that reads as six cards.
 *
 * Written to CSS custom properties rather than to state, and batched into a
 * frame: this fires on every mouse move, and re-rendering the page sixty times a
 * second to move a highlight would be absurd.
 */
function useLamp<T extends HTMLElement>() {
  const ref = useRef<T>(null)
  const pending = useRef<{ x: number; y: number } | null>(null)
  const frame = useRef(0)

  const paint = useCallback(() => {
    frame.current = 0
    const root = ref.current
    if (!root) return

    // With no pointer the lamp does not switch off, it goes back overhead — one
    // point above the book, not one per surface. Resting it at 50% of *each*
    // sheet would give every sheet its own identical highlight, which is the
    // giveaway that they are six separate panels rather than one object under
    // one light.
    const book = root.getBoundingClientRect()
    const at = pending.current ?? {
      x: book.left + book.width * 0.5,
      y: book.top + book.height * 0.14,
    }

    for (const surface of root.querySelectorAll<HTMLElement>("[data-lit]")) {
      const box = surface.getBoundingClientRect()
      const x = ((at.x - box.left) / box.width) * 100
      const y = ((at.y - box.top) / box.height) * 100
      surface.style.setProperty("--glare-x", `${x.toFixed(2)}%`)
      surface.style.setProperty("--glare-y", `${y.toFixed(2)}%`)
      surface.style.setProperty("--pointer-x", `${x.toFixed(2)}%`)
    }
  }, [])

  const schedule = useCallback(
    (at: { x: number; y: number } | null) => {
      pending.current = at
      if (frame.current) return
      frame.current = requestAnimationFrame(paint)
    },
    [paint]
  )

  useEffect(() => () => cancelAnimationFrame(frame.current), [])

  return {
    ref,
    onPointerMove: (event: React.PointerEvent<T>) =>
      schedule({ x: event.clientX, y: event.clientY }),
    onPointerLeave: () => schedule(null),
  }
}

/**
 * The press: the two ways type gets into a document, as filters.
 *
 * Mounted once at the top of the page and referenced by `filter: url()` from
 * CSS, because both of these are properties of a *material* rather than of any
 * one element that happens to be made of it.
 */
function Press() {
  return (
    <svg aria-hidden className="absolute h-0 w-0 overflow-hidden">
      {/*
       * Blocking presses gold into board through a hot metal die, so the letters
       * end up *below* the surface with a lit edge on one side and a shaded one
       * on the other. That is a lighting model, not a shadow, and SVG has had
       * the lighting model since 2001: blur the glyph's alpha into a height
       * field, light it twice from opposite sides, and multiply one pass in
       * while screening the other.
       *
       * The blur radius is what reads as how deep the die went, so it is small —
       * a passport is stamped, not moulded. The light is raking: at 22° above
       * the board it grazes the relief and the edges announce themselves, where
       * an overhead lamp would flatten the whole thing back into coloured text.
       */}
      <filter
        id="passport-relief"
        x="-25%"
        y="-25%"
        width="150%"
        height="150%"
        colorInterpolationFilters="sRGB"
      >
        <feGaussianBlur in="SourceAlpha" stdDeviation="0.85" result="height" />

        <feSpecularLighting
          in="height"
          surfaceScale="2.6"
          specularConstant="0.9"
          specularExponent="18"
          lightingColor="#fffdf0"
          result="lit"
        >
          <feDistantLight azimuth="253" elevation="22" />
        </feSpecularLighting>
        <feComposite
          in="lit"
          in2="SourceAlpha"
          operator="in"
          result="litEdge"
        />

        <feSpecularLighting
          in="height"
          surfaceScale="2.6"
          specularConstant="0.85"
          specularExponent="18"
          lightingColor="#3a2708"
          result="shade"
        >
          <feDistantLight azimuth="73" elevation="22" />
        </feSpecularLighting>
        <feComposite
          in="shade"
          in2="SourceAlpha"
          operator="in"
          result="shadeEdge"
        />

        <feBlend
          mode="multiply"
          in="shadeEdge"
          in2="SourceGraphic"
          result="pressed"
        />
        <feBlend mode="screen" in="litEdge" in2="pressed" />
      </filter>

      {/*
       * Ink, which does the opposite: it goes *into* the paper rather than being
       * pressed into it, and the difference is entirely at the edges.
       *
       * Two things happen when ink meets uncoated stock. It wicks — it runs a
       * fraction of a millimetre along whichever fibres it lands on, so the edge
       * of a printed letter is never the edge of the letter that was set. And it
       * gains — spreading makes the stroke fractionally heavier than the plate,
       * which is why printers have compensated for dot gain since Gutenberg.
       *
       * A turbulence displacing the glyph gives the first. A hair of blur pulled
       * back by a gamma on alpha gives the second: the blur spreads the edge, the
       * gamma re-darkens what it spread, and the result is a letter very slightly
       * fatter and very slightly rougher than the one the browser drew.
       *
       * Both are deliberately under a pixel. The moment this is visible as an
       * effect it has stopped being print and started being a filter.
       */}
      <filter
        id="passport-ink"
        x="-4%"
        y="-4%"
        width="108%"
        height="108%"
        colorInterpolationFilters="sRGB"
      >
        <feTurbulence
          type="fractalNoise"
          baseFrequency="0.78"
          numOctaves="2"
          seed="9"
          result="fibre"
        />
        <feDisplacementMap
          in="SourceGraphic"
          in2="fibre"
          scale="1.15"
          xChannelSelector="R"
          yChannelSelector="G"
          result="wicked"
        />
        <feGaussianBlur in="wicked" stdDeviation="0.2" result="spread" />
        <feComponentTransfer in="spread">
          <feFuncA type="gamma" exponent="0.78" />
        </feComponentTransfer>
      </filter>
    </svg>
  )
}

/** The chip symbol printed on the cover of anything biometric. */
function ChipMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 16" fill="none" className={className} aria-hidden>
      <rect
        x="0.75"
        y="0.75"
        width="22.5"
        height="14.5"
        rx="2.25"
        stroke="currentColor"
        strokeWidth="1.2"
      />
      <circle cx="12" cy="8" r="1.6" fill="currentColor" />
      <path
        d="M15 4.6a5 5 0 0 1 0 6.8M17.6 2.4a8.5 8.5 0 0 1 0 11.2M9 4.6a5 5 0 0 0 0 6.8M6.4 2.4a8.5 8.5 0 0 0 0 11.2"
        stroke="currentColor"
        strokeWidth="1.2"
        strokeLinecap="round"
      />
    </svg>
  )
}

/**
 * The Knowledge Passport, opened.
 *
 * A document is something you take out and put back, not somewhere you go. It
 * is read in a minute, it is the same object from every screen, and leaving it
 * should put you back exactly where you were — which is a dialog and is not a
 * page. The caller brings its own row to press; everything above it belongs
 * here.
 *
 * Mounted only while open, so the fetch inside happens when someone actually
 * asks for the file rather than on every screen that offers it.
 */
export function PassportDialog({ trigger }: { trigger: React.ReactElement }) {
  const [open, setOpen] = useState(false)

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger render={trigger} />

      {/*
       * No panel. A card behind the passport would be a second object with a
       * second edge and a second shadow, and the passport already has both — so
       * the dialog is nothing but the veil and the document lying on it.
       *
       * Which leaves the popup with one job: be the room. It takes the whole
       * viewport and scrolls, rather than being a box the document is posted
       * into — a box the size of the document clips it, and the first thing a
       * scrolling box cuts off is the shadow that made it an object. So the
       * document sits in the middle of the room with space all round it, and
       * nothing of it is ever trimmed.
       *
       * The cost of filling the screen is that there is no longer a backdrop to
       * press: every click is inside the popup. So the room itself is the way
       * out — but only when the press landed on the room and not on anything
       * lying in it.
       */}
      <DialogContent
        showCloseButton={false}
        onClick={(event) => {
          if (event.target === event.currentTarget) setOpen(false)
        }}
        className="inset-0 flex max-h-none w-full max-w-none translate-x-0 translate-y-0 items-center overflow-y-auto overscroll-contain bg-transparent p-4 shadow-none ring-0 sm:p-10"
      >
        <DialogTitle className="sr-only">Knowledge Passport</DialogTitle>

        {/* `my-auto` rather than centred alignment: a document taller than the
            room has to start at the top of it, and centring would put its first
            page above the ceiling where no scroll can reach. */}
        <div className="my-auto w-full max-w-2xl">
          <Passport />
        </div>
      </DialogContent>
    </Dialog>
  )
}

/**
 * The document itself.
 *
 * Every other screen here is about a subject. This one is about the person, and
 * it is the only thing the tutor writes that outlives the course it was written
 * in — so it is not a settings pane with a text field in it. It is the document:
 * a navy board with gold blocked into it, a laminated data page printed over
 * guilloché, a stamp for every subject taken, and then the claims themselves,
 * one page at a time.
 *
 * All of it is real. The stamps are the courses on this install, the figures are
 * counted off the file, and the file is exactly what every course reads before
 * it teaches you anything — which is the reason to be able to open it at all,
 * and the reason `Edit` hands back plain markdown rather than a form.
 */
function Passport() {
  const { topics } = useTopics()
  const [markdown, setMarkdown] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [draft, setDraft] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const editor = useRef<HTMLTextAreaElement>(null)

  useEffect(() => {
    let live = true
    fetchPassport()
      .then((response) => {
        if (live) setMarkdown(response.markdown)
      })
      .catch((cause: Error) => {
        if (live) setError(cause.message)
      })
      .finally(() => {
        if (live) setLoading(false)
      })
    return () => {
      live = false
    }
  }, [])

  const save = useCallback(async () => {
    if (draft === null) return
    setSaving(true)
    setError(null)
    try {
      const response = await savePassport(draft)
      setMarkdown(response.markdown)
      setDraft(null)
    } catch (cause) {
      setError((cause as Error).message)
    } finally {
      setSaving(false)
    }
  }, [draft])

  // Focus lands at the end of the text rather than the top: the common edit is
  // correcting a line the tutor got wrong, not writing a Passport from scratch.
  useEffect(() => {
    if (draft === null) return
    const field = editor.current
    if (!field) return
    field.focus()
    field.setSelectionRange(field.value.length, field.value.length)
  }, [draft])

  const { preamble, entries } = useMemo(
    () => readEntries(markdown ?? ""),
    [markdown]
  )
  const claims = markdown ? countClaims(markdown) : 0

  const lamp = useLamp<HTMLDivElement>()

  return (
    <>
      <Press />

      {/* One object. The board, the block it is bound to, and the sheets nobody
          has turned to yet — under one shadow and one lamp, because the moment
          any of them has its own the whole thing goes back to being cards. */}
      <div
        ref={lamp.ref}
        onPointerMove={lamp.onPointerMove}
        onPointerLeave={lamp.onPointerLeave}
        className="passport-book"
      >
        {/* Put away, not closed: the corner of the board, in the foil the rest
            of the cover is blocked in, so the one control on the object is
            still part of the object. */}
        <DialogClose
          className="absolute top-2.5 right-2.5 z-30 flex size-7 items-center justify-center rounded-md text-[color:var(--passport-gold)] opacity-60 transition-opacity duration-150 outline-none hover:opacity-100 focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-[color:var(--passport-gold)]/40"
          aria-label="Close"
        >
          <XIcon weight="bold" className="size-3.5" />
        </DialogClose>

        <Cover />

        <div className="passport-block">
          <DataPage topics={topics} claims={claims} />

          {loading ? (
            <Sheet className="space-y-2 p-5">
              <Skeleton className="h-4 w-1/3" />
              <Skeleton className="h-4 w-full" />
              <Skeleton className="h-4 w-2/3" />
            </Sheet>
          ) : draft !== null ? (
            <Sheet className="p-4 sm:p-5">
              <textarea
                ref={editor}
                value={draft}
                onChange={(event) => setDraft(event.target.value)}
                spellCheck={false}
                className="passport-rule relative z-10 min-h-[26rem] w-full resize-y rounded-lg border border-dashed bg-transparent p-3 font-mono text-xs leading-6 text-[color:var(--passport-ink)] outline-none"
              />
            </Sheet>
          ) : markdown ? (
            <>
              {/* The note on the inside cover: not an entry, no heading and
                    no page number, and part of the document all the same. */}
              {preamble ? (
                <Sheet className="p-4 sm:px-6 sm:py-5">
                  <div className="passport-ink max-w-prose [&_em]:not-italic [&_p]:text-xs [&_p]:leading-5">
                    <Markdown>{preamble}</Markdown>
                  </div>
                </Sheet>
              ) : null}

              {entries.map((entry, index) => (
                <Page key={entry.title} number={index + 2} title={entry.title}>
                  {entry.body ? (
                    <Markdown>{entry.body}</Markdown>
                  ) : (
                    <p className="text-sm">Nothing recorded here.</p>
                  )}
                </Page>
              ))}
            </>
          ) : (
            // Not an error and not a setup step: a Passport before the first
            // course is simply blank, and says so without asking for anything.
            <Page number={2} title="Entries">
              <p className="text-sm">
                Blank so far. It fills in as the tutor works out how you learn —
                a lesson or two in, and a line at a time.
              </p>
            </Page>
          )}
          {/* The last leaf, which on a real one is where anything written after
              issue goes. Here that is the only thing you can write — so the
              controls are set in the document's own ink rather than dropped on
              it as buttons, and the line beside them says whose file it is. */}
          <Sheet className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 px-4 py-3.5 sm:px-6">
            {/* The sheet prints every `p` in ink, whatever a class says, so a
                refusal has to be said in something the press does not own. */}
            <p className="max-w-xs text-[0.6875rem] leading-4">
              {error ? (
                <span className="text-[color:oklch(0.47_0.18_27)]">
                  {error}
                </span>
              ) : (
                "Read by every course before it starts — and yours to correct."
              )}
            </p>

            <div className="relative z-10 flex shrink-0 items-center gap-5">
              {draft === null ? (
                <button
                  type="button"
                  className={action}
                  onClick={() => {
                    setDraft(markdown ?? "")
                    setError(null)
                  }}
                  disabled={loading}
                >
                  Edit
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    className={action}
                    onClick={() => setDraft(null)}
                    disabled={saving}
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    className={cn(action, "text-[color:var(--passport-ink)]")}
                    onClick={() => void save()}
                    disabled={saving}
                  >
                    {saving ? "Saving…" : "Save"}
                  </button>
                </>
              )}
            </div>
          </Sheet>
        </div>

        <Foredge />
      </div>
    </>
  )
}

/**
 * A control set in ink: the document's own lettering, not a button on it.
 *
 * The colour is written here rather than borrowed from `.passport-label`,
 * because that rule is unlayered and would outrank the utility that makes Save
 * the darker of the two.
 */
const action =
  "text-[0.5625rem] font-medium tracking-[0.16em] text-[color:var(--passport-ink-soft)] uppercase underline decoration-dotted underline-offset-4 outline-none transition-opacity duration-150 hover:opacity-60 focus-visible:opacity-60 disabled:pointer-events-none disabled:opacity-40"

/**
 * One sheet of the block.
 *
 * `data-lit` is how the lamp finds it, and the glare is the only child every
 * sheet has in common: the light has to be a layer of its own because it is the
 * one thing on the page that belongs to the room rather than to the paper.
 */
function Sheet({
  className,
  glare = "passport-glare-paper",
  children,
}: {
  className?: string
  glare?: string
  children: React.ReactNode
}) {
  return (
    <div data-lit className={cn("passport-sheet passport-lit", className)}>
      {children}
      <div className={cn("passport-glare", glare)} />
    </div>
  )
}

/** The sheets you have not turned to: narrower and darker the further down. */
function Foredge() {
  return (
    <div aria-hidden className="passport-foredge">
      {[0, 1, 2].map((depth) => (
        <span key={depth} style={{ "--depth": depth } as React.CSSProperties} />
      ))}
    </div>
  )
}

/**
 * The cover.
 *
 * Nothing on it is information: a passport cover carries the issuer, the word,
 * and the chip, and everything you would actually look up is inside. Copying
 * that restraint is most of what makes it read as a document — and it leaves
 * the foil somewhere to be the only colour on the screen.
 */
function Cover() {
  return (
    <div
      data-lit
      className="passport-cover passport-lit px-4 py-5 sm:px-6 sm:py-7"
    >
      <div className="passport-foil-sweep" />
      <div className="passport-glare" />
      <div className="passport-cover-rule relative z-10 flex flex-col items-center gap-5 rounded-lg px-6 py-8 text-center sm:py-10">
        <p className="passport-blocked text-[0.625rem] font-medium tracking-[0.4em] uppercase">
          Faden
        </p>

        <PassportMark className="size-11" />

        <div>
          <h1 className="passport-blocked text-sm font-semibold tracking-[0.3em] uppercase sm:text-base">
            Knowledge Passport
          </h1>
          <p className="mt-1.5 text-[0.5625rem] tracking-[0.22em] uppercase opacity-70">
            One learner · every subject
          </p>
        </div>

        <ChipMark className="h-3.5 w-auto opacity-70" />
      </div>
    </div>
  )
}

/** Where a subject stands, in the four words a stamp has room for. */
function stampCaption(topic: TopicSummary): string {
  if (topic.lessonCount < 1) return `${topic.pointsDone} POINTS`
  if (topic.lessonNumber) {
    return `LESSON ${topic.lessonNumber} OF ${topic.lessonCount}`
  }
  // A course with every record written is the one thing a passport is for.
  if (topic.lessonsDone >= topic.lessonCount) return "COMPLETE"
  return `${topic.lessonsDone} OF ${topic.lessonCount} DONE`
}

/**
 * The data page.
 *
 * The figures are counted rather than invented — subjects on this install,
 * points actually taught, claims actually on file — because a document that
 * made its numbers up would be exactly the wrong object to have built.
 */
function DataPage({
  topics,
  claims,
}: {
  topics: Array<TopicSummary>
  claims: number
}) {
  const points = topics.reduce((total, topic) => total + topic.pointsDone, 0)
  const [mrzTop, mrzBottom] = machineReadable(topics, points, claims)

  const fields: Array<[string, string]> = [
    ["Type", "KP"],
    ["Issuing system", "Faden"],
    ["No.", `KP-${pad(topics.length, 2)}-${pad(claims, 3)}`],
    ["Subjects", String(topics.length)],
    ["Points taught", String(points)],
    ["Claims on file", String(claims)],
  ]

  return (
    <Sheet glare="passport-glare-film">
      {/* The film, edge to edge: the data page is one laminated card, so the
          plastic reaches the same edge the paper does. */}
      <div className="passport-film" />

      <div className="flex gap-4 p-4 sm:gap-6 sm:p-6">
        {/* The portrait window, under its optically variable patch. There is no
            photograph of a learner and there should not be, so the window holds
            the mark — and the kinegram goes over it exactly where a real data
            page puts it, which is the part of the page you cannot lift. */}
        <div className="passport-portrait flex size-20 shrink-0 items-center justify-center rounded-md sm:size-24">
          <PassportMark className="relative z-0 size-10 opacity-35" />
          <div className="passport-ovd" />
          <div className="passport-ovd-film" />
          <div className="passport-ovd-rule" />
        </div>

        <dl className="passport-ink grid min-w-0 flex-1 grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-3">
          {fields.map(([label, value]) => (
            <div key={label} className="min-w-0">
              <dt className="passport-label text-[0.5625rem] font-medium tracking-[0.16em] uppercase">
                {label}
              </dt>
              <dd className="mt-0.5 truncate text-[0.8125rem] font-medium tracking-wide tabular-nums">
                {value}
              </dd>
            </div>
          ))}
        </dl>
      </div>

      {topics.length > 0 ? (
        <div className="passport-rule border-t px-4 pt-4 pb-5 sm:px-6">
          <p className="passport-ink passport-label text-[0.5625rem] font-medium tracking-[0.16em] uppercase">
            Stamps
          </p>
          {/* Overlapping and off-square, because a visa page is a page things
              were pressed onto in whatever order they happened. */}
          <div className="mt-2 flex flex-wrap items-start pl-3">
            {topics.map((topic, index) => (
              <Stamp
                key={topic.id}
                index={index}
                title={topic.title}
                caption={stampCaption(topic)}
              />
            ))}
          </div>
        </div>
      ) : null}

      <div className="passport-mrz no-scrollbar overflow-x-auto px-4 py-3 sm:px-6">
        <p className="passport-ink font-mono text-[0.625rem] leading-5 tracking-[0.14em] whitespace-pre">
          {mrzTop}
          {"\n"}
          {mrzBottom}
        </p>
      </div>
    </Sheet>
  )
}

/** An inner page: one heading, its claims, and a page number in the corner. */
function Page({
  number,
  title,
  children,
}: {
  number: number
  title: string
  children: React.ReactNode
}) {
  return (
    <Sheet className="p-4 sm:p-6">
      {/* One ink region for the whole page rather than one per line: the wicking
          and the gain are properties of the printing, and printing happens to a
          page all at once. */}
      <div className="passport-ink">
        <div className="flex items-baseline justify-between gap-4">
          <h2 className="passport-label text-[0.5625rem] font-medium tracking-[0.2em] uppercase">
            {title}
          </h2>
          <span className="passport-label font-mono text-[0.625rem] tabular-nums">
            {pad(number, 2)}
          </span>
        </div>
        <div className="passport-rule mt-3 border-t pt-3">{children}</div>
      </div>
    </Sheet>
  )
}
