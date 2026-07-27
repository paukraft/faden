import { useState, type KeyboardEvent, type PointerEvent } from "react"
import { Figure } from "@kit"
import { Card } from "@workspace/ui/components/card"

const WORLD_MIN = -6
const WORLD_MAX = 6
const TRACK_LEFT = 44
const TRACK_RIGHT = 756
const TREE_POSITION = -2
const OBJECT_POSITION = 3

function screenX(position: number) {
  return (
    TRACK_LEFT +
    ((position - WORLD_MIN) / (WORLD_MAX - WORLD_MIN)) *
      (TRACK_RIGHT - TRACK_LEFT)
  )
}

function coordinateOf(worldPosition: number, origin: number) {
  return worldPosition - origin
}

function formatMetres(value: number) {
  const clean = Math.abs(value) < 0.05 ? 0 : value
  const number = Number.isInteger(clean) ? clean.toFixed(0) : clean.toFixed(1)
  return `${clean > 0 ? "+" : ""}${number} m`
}

function clampOrigin(value: number) {
  return Math.min(WORLD_MAX, Math.max(WORLD_MIN, value))
}

export default function DraggableCoordinateOrigin() {
  const [origin, setOrigin] = useState(0)
  const [dragging, setDragging] = useState(false)

  const objectCoordinate = coordinateOf(OBJECT_POSITION, origin)
  const treeCoordinate = coordinateOf(TREE_POSITION, origin)
  const separation = objectCoordinate - treeCoordinate

  const updateFromPointer = (event: PointerEvent<SVGGElement>) => {
    const svg = event.currentTarget.ownerSVGElement
    if (!svg) return
    const rect = svg.getBoundingClientRect()
    const viewX = ((event.clientX - rect.left) / rect.width) * 800
    const fraction = (viewX - TRACK_LEFT) / (TRACK_RIGHT - TRACK_LEFT)
    const raw = WORLD_MIN + fraction * (WORLD_MAX - WORLD_MIN)
    setOrigin(Math.round(clampOrigin(raw) * 10) / 10)
  }

  const onPointerDown = (event: PointerEvent<SVGGElement>) => {
    event.preventDefault()
    event.currentTarget.setPointerCapture(event.pointerId)
    setDragging(true)
    updateFromPointer(event)
  }

  const onKeyDown = (event: KeyboardEvent<SVGGElement>) => {
    let next = origin
    if (event.key === "ArrowLeft" || event.key === "ArrowDown") next -= 0.1
    else if (event.key === "ArrowRight" || event.key === "ArrowUp") next += 0.1
    else if (event.key === "Home") next = WORLD_MIN
    else if (event.key === "End") next = WORLD_MAX
    else return
    event.preventDefault()
    setOrigin(Math.round(clampOrigin(next) * 10) / 10)
  }

  return (
    <Figure
      title="Move the origin"
      caption={
        <>
          The tree and object never move. Only the location called <strong>x = 0</strong>{" "}
          changes, so both coordinates change together. Their 5 m physical
          separation does not.
        </>
      }
    >
      <Card className="overflow-hidden p-0" size="sm">
        <div className="border-b px-4 py-3">
          <p className="text-sm font-medium">Same world, different zero</p>
          <p className="text-xs text-muted-foreground">
            Grab the blue origin marker and slide it along the track.
          </p>
        </div>

        <svg
          viewBox="0 0 800 280"
          className="block h-auto w-full touch-none select-none bg-card"
          aria-label="A fixed tree and object on a track with a draggable coordinate origin"
        >
          <defs>
            <filter id="origin-shadow" x="-50%" y="-50%" width="200%" height="200%">
              <feDropShadow dx="0" dy="3" stdDeviation="4" floodColor="currentColor" floodOpacity="0.2" />
            </filter>
          </defs>

          <rect x="0" y="0" width="800" height="280" className="fill-muted/20" />

          {/* The physical track and its fixed metre marks. */}
          <line
            x1={TRACK_LEFT}
            y1="172"
            x2={TRACK_RIGHT}
            y2="172"
            className="stroke-foreground/60"
            strokeWidth="3"
            strokeLinecap="round"
          />
          {Array.from({ length: 13 }, (_, index) => {
            const position = WORLD_MIN + index
            return (
              <line
                key={position}
                x1={screenX(position)}
                y1="164"
                x2={screenX(position)}
                y2="180"
                className="stroke-foreground/25"
                strokeWidth="2"
              />
            )
          })}

          {/* A fixed landmark. */}
          <g transform={`translate(${screenX(TREE_POSITION)} 0)`}>
            <line y1="92" y2="157" className="stroke-chart-2" strokeWidth="8" strokeLinecap="round" />
            <circle cy="75" r="27" className="fill-chart-2/20 stroke-chart-2" strokeWidth="3" />
            <circle cx="-20" cy="88" r="19" className="fill-chart-2/20 stroke-chart-2" strokeWidth="3" />
            <circle cx="20" cy="88" r="19" className="fill-chart-2/20 stroke-chart-2" strokeWidth="3" />
            <text y="32" textAnchor="middle" className="fill-muted-foreground text-[16px] font-medium">
              TREE
            </text>
            <text y="55" textAnchor="middle" className="fill-foreground text-[18px] font-semibold tabular-nums">
              x = {formatMetres(treeCoordinate)}
            </text>
          </g>

          {/* The fixed object whose coordinate we are reading. */}
          <g transform={`translate(${screenX(OBJECT_POSITION)} 0)`}>
            <line y1="111" y2="158" className="stroke-chart-3/35" strokeWidth="2" strokeDasharray="4 5" />
            <circle cy="100" r="13" className="fill-chart-3 stroke-card" strokeWidth="4" />
            <text y="32" textAnchor="middle" className="fill-muted-foreground text-[16px] font-medium">
              OBJECT
            </text>
            <text y="58" textAnchor="middle" className="fill-foreground text-[22px] font-semibold tabular-nums">
              x = {formatMetres(objectCoordinate)}
            </text>
          </g>

          {/* The coordinate-system origin: this is the only draggable thing. */}
          <g
            transform={`translate(${screenX(origin)} 0)`}
            role="slider"
            tabIndex={0}
            aria-label="Coordinate origin"
            aria-valuemin={WORLD_MIN}
            aria-valuemax={WORLD_MAX}
            aria-valuenow={origin}
            aria-valuetext={`Origin at ${origin.toFixed(1)} metres on the drawing`}
            onKeyDown={onKeyDown}
            onPointerDown={onPointerDown}
            onPointerMove={(event) => dragging && updateFromPointer(event)}
            onPointerUp={(event) => {
              setDragging(false)
              event.currentTarget.releasePointerCapture(event.pointerId)
            }}
            onPointerCancel={() => setDragging(false)}
            className={dragging ? "cursor-grabbing outline-none" : "cursor-grab outline-none"}
          >
            <line y1="132" y2="213" className="stroke-chart-1" strokeWidth="4" />
            <path d="M -9 144 L 0 132 L 9 144 Z" className="fill-chart-1" />
            <rect
              x="-48"
              y="210"
              width="96"
              height="38"
              rx="10"
              className="fill-chart-1"
              filter="url(#origin-shadow)"
            />
            <text y="235" textAnchor="middle" className="pointer-events-none fill-background text-[17px] font-bold">
              x = 0
            </text>
            <rect
              x="-20"
              y="150"
              width="40"
              height="45"
              rx="18"
              className="fill-chart-1/10 stroke-chart-1/40"
              strokeWidth="2"
            />
            <line x1="-8" y1="172" x2="8" y2="172" className="stroke-chart-1" strokeWidth="2" />
          </g>
        </svg>

        <div className="grid grid-cols-3 border-t bg-card">
          <div className="px-3 py-3 text-center">
            <p className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">Tree coordinate</p>
            <p className="mt-1 font-semibold tabular-nums">{formatMetres(treeCoordinate)}</p>
          </div>
          <div className="border-x px-3 py-3 text-center">
            <p className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">Object coordinate</p>
            <p className="mt-1 font-semibold tabular-nums">{formatMetres(objectCoordinate)}</p>
          </div>
          <div className="px-3 py-3 text-center">
            <p className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">Object − tree</p>
            <p className="mt-1 font-semibold tabular-nums text-chart-3">{formatMetres(separation)}</p>
          </div>
        </div>
      </Card>
    </Figure>
  )
}
