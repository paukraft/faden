import { CornersInIcon, CornersOutIcon } from "@phosphor-icons/react"
import { useEffect, useRef, useState } from "react"

import { useThemeMode } from "@/hooks/use-theme-mode"
import type { ArtifactThemeMessage } from "@/lib/artifacts"
import { ARTIFACTS_ORIGIN, artifactUrl } from "@/lib/artifacts"
import type { MessageArtifact } from "@/lib/learning"
import { ArtifactLoader } from "@workspace/ui/components/artifact-loader"
import { Button } from "@workspace/ui/components/button"
import { cn } from "@workspace/ui/lib/utils"

/** Width of the docked panel. The grid track tweens between this and zero. */
export const SIDECAR_WIDTH = "31rem"

/** Below this the conversation has no width to spare, so the panel never docks. */
export const SIDECAR_DOCK_QUERY = "(min-width: 64rem)"

/** Long enough to rule out a slow first compile before blaming the dev server. */
const STALL_AFTER = 6000

/**
 * The two places the panel can be, as insets on the window.
 *
 * Both are written as offsets from the same four edges, and never as a width or
 * an auto margin, because that is what lets the browser tween one into the
 * other: the panel travels from its dock into the middle of the window instead
 * of being torn down there and rebuilt. Docked lands exactly on the track the
 * grid holds open for it, which is flush with the window's right edge; expanded
 * reads as "at most this big, centred, and never closer than 2rem to an edge" —
 * large enough to work in, still plainly a thing laid over the app.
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

/** One curve for the whole lift, so the panel, its shadow and its corners agree. */
const lift =
  "transition-[opacity,filter,translate,inset,border-radius,box-shadow] duration-[280ms] ease-[cubic-bezier(0.32,0.72,0,1)] motion-reduce:transition-none"

/** The 32px control sits in a 44px target. */
const hitArea = "relative after:absolute after:-inset-1.5 after:content-['']"

/**
 * Shared by the loader and the frame so the two sides of every swap — loading
 * to loaded, and one artifact to the next — move as a single crossing.
 */
const reveal =
  "transition-[opacity,filter] duration-300 ease-out motion-reduce:transition-none"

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
 */
export function ArtifactSidecar({
  artifact,
  isOpen,
  isExpanded,
  onExpandedChange,
}: {
  artifact: MessageArtifact | undefined
  isOpen: boolean
  isExpanded: boolean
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
        style={isExpanded ? EXPANDED : DOCKED}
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
        <header className="flex shrink-0 items-center gap-3 px-4 py-3">
          {/* keyed so a swap re-runs the rise instead of snapping to new words */}
          <div
            key={activePath}
            className="min-w-0 flex-1 animate-in duration-200 ease-out fade-in slide-in-from-bottom-1"
          >
            <p className="truncate text-base font-medium">{artifact?.title}</p>
            <p className="truncate text-sm text-muted-foreground">
              {artifact?.hint}
            </p>
          </div>

          <Button
            variant="ghost"
            size="icon-lg"
            aria-label={
              isExpanded ? "Shrink the artifact" : "Expand the artifact"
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
