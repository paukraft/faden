import {
  ArrowsOutSimpleIcon,
  CornersInIcon,
  CornersOutIcon,
} from "@phosphor-icons/react"
import { useEffect, useRef, useState } from "react"

import { useThemeMode } from "@/hooks/use-theme-mode"
import type { ArtifactThemeMessage } from "@/lib/artifacts"
import { ARTIFACTS_ORIGIN, artifactUrl } from "@/lib/artifacts"
import { hitArea } from "@/lib/layout"
import type { MessageArtifact } from "@/lib/learning"
import { ArtifactLoader } from "@workspace/ui/components/artifact-loader"
import { Button } from "@workspace/ui/components/button"
import { Reveal } from "@workspace/ui/components/reveal"
import { cn } from "@workspace/ui/lib/utils"

/**
 * Width of the docked panel — a share of the window rather than a fixed slab.
 *
 * A figure and the conversation are read together, so neither can be given a
 * size the other has to live with: at the width docking starts this is the
 * smaller of the two, and it stops growing once the prose has all the column it
 * can use. The grid track tweens between this and zero, and the panel's docked
 * inset is written from the same value, so the two cannot drift apart.
 */
export const SIDECAR_WIDTH = "clamp(24rem, 30vw, 32rem)"

/** Long enough to rule out a slow first compile before blaming the dev server. */
const STALL_AFTER = 6000

/**
 * The places the panel can be, as insets on the window.
 *
 * All of them are written as offsets from the same four edges, and never as a
 * width or an auto margin, because that is what lets the browser tween one into
 * the other: the panel travels from its dock into the middle of the window
 * instead of being torn down there and rebuilt. Docked lands exactly on the
 * track the grid holds open for it, which is flush with the window's right
 * edge; expanded reads as "at most this big, centred, and never closer than
 * 2rem to an edge" — large enough to work in, still plainly a thing laid over
 * the app.
 *
 * On a phone there is no "laid over the app" to read: the app is one column
 * wide, and a figure given anything less than the screen is a figure nobody can
 * work in. So it takes the window, less the hardware's own margins.
 */
const DOCKED = {
  top: 0,
  right: 0,
  bottom: 0,
  left: `calc(100% - ${SIDECAR_WIDTH})`,
}

const EXPANDED = {
  top: "max(2rem, (100% - 48rem) / 2)",
  right: "max(2rem, (100% - 72rem) / 2)",
  bottom: "max(2rem, (100% - 48rem) / 2)",
  left: "max(2rem, (100% - 72rem) / 2)",
}

const FULL = {
  top: "calc(env(safe-area-inset-top) + 0.5rem)",
  right: "calc(env(safe-area-inset-right) + 0.5rem)",
  bottom: "calc(env(safe-area-inset-bottom) + 0.5rem)",
  left: "calc(env(safe-area-inset-left) + 0.5rem)",
}

/** One curve for the whole lift, so the panel, its shadow and its corners agree. */
const lift =
  "transition-[opacity,filter,translate,inset,border-radius,box-shadow] duration-[280ms] ease-[cubic-bezier(0.32,0.72,0,1)] motion-reduce:transition-none"

/**
 * Shared by the loader and the frame so the two sides of every swap — loading
 * to loaded, and one artifact to the next — move as a single crossing.
 */
const reveal =
  "transition-[opacity,filter] duration-300 ease-out motion-reduce:transition-none"

/**
 * The docked panel's stand-in, on a window with no room to dock one.
 *
 * It is the same readout: what sits here is whatever figure belongs to the turn
 * being read, and it changes as the reader moves, exactly as the dock's contents
 * do. What it cannot do is show the figure, so it says which one it is and hands
 * over the whole window when asked — on a screen this size that is the only
 * size at which a figure is worth anything anyway.
 *
 * It rides above the composer rather than in the transcript so it stays put
 * while the conversation moves under it, which is what keeps it readable as a
 * readout rather than as something that was said.
 */
export function ArtifactPeek({
  artifact,
  isShort,
  onOpen,
}: {
  artifact: MessageArtifact | undefined
  /** No height to spend on a second line: the title alone says which figure. */
  isShort: boolean
  onOpen: () => void
}) {
  return (
    <Reveal
      open={Boolean(artifact)}
      // Its height leaves with it, so the quick replies below do not step down
      // the page every time a turn happens to have a figure.
      className="duration-[280ms] ease-[cubic-bezier(0.32,0.72,0,1)]"
    >
      <button
        type="button"
        tabIndex={artifact ? undefined : -1}
        onClick={onOpen}
        className={cn(
          "mb-2 flex w-full items-center gap-3 rounded-2xl bg-card px-3 text-left shadow-xs ring-1 ring-border transition-[background-color,box-shadow] duration-200 ease-out hover:bg-accent/40 active:scale-[0.995]",
          isShort ? "py-1.5" : "py-2.5"
        )}
      >
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium">{artifact?.title}</p>
          {/* Two lines, not one: this bar rides over the conversation, so the
              hint cannot have the room it gets in the panel — but a single line
              cuts most of them mid-thought, which says less than nothing. */}
          {isShort ? null : (
            <p className="line-clamp-2 text-xs text-pretty text-muted-foreground">
              {artifact?.hint}
            </p>
          )}
        </div>
        <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-secondary text-secondary-foreground">
          <ArrowsOutSimpleIcon weight="bold" className="size-3.5" />
        </span>
      </button>
    </Reveal>
  )
}

function Stalled() {
  return (
    <div className="flex h-full flex-col justify-center gap-1 p-6 text-xs text-pretty text-muted-foreground">
      <p className="text-sm font-medium text-foreground">
        No answer from the artifacts app
      </p>
      <p>
        It serves this panel from{" "}
        <span className="font-medium">{ARTIFACTS_ORIGIN}</span>. Start it with{" "}
        <code className="rounded bg-muted px-1 py-0.5">bun dev</code>.
      </p>
    </div>
  )
}

/**
 * The artifact belonging to wherever the reader is, docked beside the stream.
 *
 * There is nothing to open and nothing to close: the panel is a readout of
 * scroll position, the same way the sidebar's lesson list unfolds around
 * wherever you are. It is docked only while the assistant turn showing it is the
 * one being read — and the stream lifts whichever turn that is — so the artifact
 * reads as belonging to a turn rather than to the thread. A turn that shows none
 * closes the panel, which is most of them.
 *
 * Every artifact that has been shown keeps its iframe mounted and cross-fades
 * out of the way, so scrolling back to an earlier one is instant and returns it
 * exactly as it was left — sliders and all. That is only affordable because a
 * conversation has a handful of artifacts, not hundreds.
 *
 * Frames are identified by route, not by turn: several turns can teach with the
 * same figure, and they should return the one the learner left, not a fresh
 * copy each. A revision is a different route, so it is correctly a new frame.
 *
 * Expanding is the same panel, moved. A figure that wants the room gets it
 * without the artifact reloading into a second frame somewhere else — which
 * would hand back a fresh copy of the very state the dock exists to keep.
 *
 * Where there is no room to dock, the panel is the same panel still: it is the
 * reading position that stops driving whether it is on screen, and the peek bar
 * below the conversation that takes over saying which figure the turn has. Open
 * it and it is the expanded panel, at the size the window can actually give it.
 */
export function ArtifactSidecar({
  artifact,
  isOpen,
  isExpanded,
  isCompact,
  canDock,
  onExpandedChange,
}: {
  artifact: MessageArtifact | undefined
  isOpen: boolean
  isExpanded: boolean
  /** No app left to lay the panel over — it takes the window instead. */
  isCompact: boolean
  /** Whether shrinking has a dock to return to, or is simply putting it away. */
  canDock: boolean
  onExpandedChange: (expanded: boolean) => void
}) {
  const theme = useThemeMode()
  const frames = useRef(new Map<string, HTMLIFrameElement | null>())

  // The src is fixed at mount and never recomputed: it carries the theme, and a
  // changed src is a reload, which would throw away whatever the learner set up.
  const [warm, setWarm] = useState<Array<MessageArtifact & { src: string }>>([])
  const [loaded, setLoaded] = useState<Record<string, boolean>>({})
  const [stalled, setStalled] = useState(false)

  const activePath = artifact?.path
  const isLoaded = activePath ? loaded[activePath] === true : false

  useEffect(() => {
    if (!isOpen || !artifact) return
    setWarm((previous) =>
      previous.some((entry) => entry.path === artifact.path)
        ? previous
        : [...previous, { ...artifact, src: artifactUrl(artifact.path, theme) }]
    )
  }, [isOpen, artifact, theme])

  // A reload would lose the learner's state, so the flip is pushed in instead.
  useEffect(() => {
    const message: ArtifactThemeMessage = { type: "theme", theme }
    for (const frame of frames.current.values()) {
      frame?.contentWindow?.postMessage(message, ARTIFACTS_ORIGIN)
    }
  }, [theme, warm])

  useEffect(() => {
    setStalled(false)
    if (!isOpen || !activePath || isLoaded) return

    const timer = setTimeout(() => setStalled(true), STALL_AFTER)
    return () => clearTimeout(timer)
  }, [isOpen, activePath, isLoaded])

  useEffect(() => {
    if (!isExpanded) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onExpandedChange(false)
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [isExpanded, onExpandedChange])

  return (
    <>
      {/* Puts the whole app out of reach while the panel is over it — sidebar
          included, or the veil would stop at an edge nothing else stops at. */}
      <div
        aria-hidden
        onClick={() => onExpandedChange(false)}
        className={cn(
          "fixed inset-0 z-30 bg-overlay transition-opacity duration-[280ms] ease-out supports-backdrop-filter:backdrop-blur-xs motion-reduce:transition-none",
          isExpanded ? "opacity-100" : "pointer-events-none opacity-0"
        )}
      />

      <aside
        aria-hidden={!isOpen}
        aria-label="Artifact"
        style={isExpanded ? (isCompact ? FULL : EXPANDED) : DOCKED}
        className={cn(
          "fixed z-40 flex flex-col overflow-hidden bg-card ring-1 ring-inset",
          lift,
          isExpanded
            ? "rounded-xl shadow-[0_32px_64px_-24px_var(--overlay)] ring-foreground/10"
            : "rounded-none shadow-[0_32px_64px_-24px_transparent] ring-transparent",
          isOpen
            ? "translate-x-0 opacity-100 blur-none delay-100"
            : "pointer-events-none translate-x-2 opacity-0 blur-[3px] duration-150"
        )}
      >
        {/* Aligned to the top, not the middle: the hint runs as long as it needs
            to, and the control belongs to the title line however many lines that
            leaves under it. */}
        <header className="flex shrink-0 items-start gap-3 px-4 py-3">
          {/* keyed so a swap re-runs the rise instead of snapping to new words */}
          <div
            key={activePath}
            className="min-w-0 flex-1 animate-in duration-200 ease-out fade-in slide-in-from-bottom-1"
          >
            <p className="text-base font-medium text-balance">
              {artifact?.title}
            </p>
            {/* The hint is what the figure is for, and it is nearly always longer
                than one line of a docked panel — clipping it drops the half that
                says why the learner is looking at this. */}
            <p className="text-sm text-pretty text-muted-foreground">
              {artifact?.hint}
            </p>
          </div>

          {/* Shrinking is going back to the dock, and where there is no dock to
              go back to it is putting the figure away — same control, and the
              word for what it does has to follow the room available. */}
          <Button
            variant="ghost"
            size="icon-lg"
            aria-label={
              !isExpanded
                ? "Expand the artifact"
                : canDock
                  ? "Shrink the artifact"
                  : "Close the artifact"
            }
            aria-expanded={isExpanded}
            onClick={() => onExpandedChange(!isExpanded)}
            className={cn(hitArea, "shrink-0")}
          >
            {/* keyed so the corners turn over rather than swap in place */}
            <span
              key={String(isExpanded)}
              className="animate-in duration-200 ease-out zoom-in-75 fade-in"
            >
              {isExpanded ? <CornersInIcon /> : <CornersOutIcon />}
            </span>
          </Button>
        </header>

        {/* no frame of its own: the artifact document paints nothing, so it and
            the loader sit directly on the panel's surface, continuing the header.
            The inset is the document's, not this element's — a card's edge is a
            ring, drawn outside its box, and padding out here would put that ring
            past the frame's viewport, where it is clipped away. */}
        <div className="min-h-0 flex-1">
          <div className="relative h-full">
            {warm.map((entry) => (
              <iframe
                key={entry.path}
                ref={(node) => {
                  frames.current.set(entry.path, node)
                }}
                src={entry.src}
                title={entry.title}
                onLoad={(event) => {
                  // The URL carried the theme as of mount. If it flipped while
                  // the frame was still connecting, that broadcast reached a
                  // document with no listener yet — so restate it on arrival.
                  const message: ArtifactThemeMessage = { type: "theme", theme }
                  event.currentTarget.contentWindow?.postMessage(
                    message,
                    ARTIFACTS_ORIGIN
                  )
                  setLoaded((previous) => ({
                    ...previous,
                    [entry.path]: true,
                  }))
                }}
                className={cn(
                  "absolute inset-0 size-full",
                  reveal,
                  entry.path === activePath && loaded[entry.path]
                    ? "opacity-100 blur-none"
                    : "pointer-events-none opacity-0 blur-[4px]"
                )}
              />
            ))}

            {/* the loader and the frame cross-blur over the same surface, which
              is what makes the swap read as one move */}
            <div
              className={cn(
                "absolute inset-0",
                reveal,
                isLoaded
                  ? "pointer-events-none opacity-0 blur-[4px]"
                  : "opacity-100 blur-none"
              )}
            >
              {stalled ? <Stalled /> : <ArtifactLoader />}
            </div>
          </div>
        </div>
      </aside>
    </>
  )
}
