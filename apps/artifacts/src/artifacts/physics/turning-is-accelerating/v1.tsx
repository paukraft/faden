/** Constant speed around a bend, with the velocity vector turning the whole way. */
import { useRef, useState } from "react"
import {
  Canvas,
  Controls,
  Figure,
  Readout,
  Slider,
  Tex,
  arrow,
  car,
  tag,
} from "@kit"

/** Both sliders' ends. The drawing scale is derived from them. */
const MIN_SPEED = 2
const MAX_SPEED = 20
const MIN_RADIUS = 10
const MAX_RADIUS = 35

/** The most the sliders can ask for: the fastest lap of the tightest circle. */
const PEAK_ACCELERATION = (MAX_SPEED * MAX_SPEED) / MIN_RADIUS

/**
 * How long the inward arrow gets at that peak, as a share of the panel's radius,
 * and the clear space kept between its head and the middle of the roundabout.
 */
const PEAK_ARROW = 0.42
const HUB = 6

/** Shortest the inward arrow ever draws, so a barely-turning car still has one. */
const MIN_ARROW = 6

/** Width of the tarmac band. Wide enough that the car sits in a lane on it. */
const ROAD = 30

/** Long enough that the cabin, and so which way it is pointing, is legible. */
const CAR = 42

/**
 * Half the car's width plus a hair. The inward arrow leaves from here rather
 * than from the car's centre: it points across the car's short axis, so a short
 * one drawn from the middle is hidden under the bodywork — which is exactly the
 * gentle-turn case where the figure most needs it to still be visible.
 */
const FLANK = CAR * 0.23 + 3

/**
 * "Turning is accelerating" — the claim that sounds like a definitional trick
 * until you watch it.
 *
 * The speed readout is deliberately a readout and not a slider output that
 * moves: the learner has to see it sitting perfectly still while the inward
 * arrow refuses to go away. Everything else is theirs to break.
 *
 * The dial in the corner is the argument in one picture. It replays the
 * velocity with its tail pinned, so the two halves of the word come apart —
 * the arrow's *length* is the speed and never changes, its *direction* is what
 * the roundabout is quietly rewriting the whole way round.
 */
export default function TurningIsAccelerating() {
  const [speed, setSpeed] = useState(12)
  const [radius, setRadius] = useState(20)

  // Where the car is, kept as its own state and advanced each frame. Deriving
  // it from the clock instead would make the speed slider a time machine: every
  // nudge would re-place the car for the whole run, so dragging the slider back
  // and forth drives it backwards round the roundabout.
  const heading = useRef(0)

  const acceleration = (speed * speed) / radius

  return (
    <Figure
      title="Turning is accelerating"
      caption={
        <>
          The car never changes speed — that number is locked to your slider. Yet
          the blue arrow never disappears, because velocity carries a direction
          and the direction is changing every instant. Watch the dial: same
          length every time round, never the same way twice. Tighten the circle
          or go faster and the inward arrow grows — that growth is the sideways
          push you feel thrown against the door.
        </>
      }
    >
      <Canvas
        height={280}
        legend={[
          { swatch: "muted", label: "velocity — always tangent" },
          { swatch: "chart1", label: "acceleration — always inward" },
        ]}
        draw={(ctx, { w, h }, clock, palette) => {
          const cx = w / 2
          const cy = h / 2 + 6

          // Room the roundabout may use, less what the car's body and the
          // velocity arrow hanging off it need beyond the tarmac.
          const outer = Math.min(w, h) / 2 - 30

          // Acceleration is v²/r, so it is largest exactly where the circle is
          // smallest: the tightest turn is where the longest arrow has to fit.
          // So the tightest circle is sized from that arrow rather than drawn to
          // the same scale as the widest one — which costs nothing, because the
          // roundabout is already not to scale (the tarmac and the car are fixed
          // widths, and the true radius is on the slider and the readout).
          const longestArrow = outer * PEAK_ARROW
          const tightestTrack = FLANK + longestArrow + HUB
          const trackRadius =
            tightestTrack +
            (outer - tightestTrack) *
              ((radius - MIN_RADIUS) / (MAX_RADIUS - MIN_RADIUS))

          // Constant speed on a circle: the angle advances at v/r rad/s. Moving
          // a slider changes that rate and nothing else — the car carries on
          // from wherever it had got to.
          heading.current += (speed / radius) * clock.delta
          const angle = heading.current
          const x = cx + Math.cos(angle) * trackRadius
          const y = cy + Math.sin(angle) * trackRadius

          // Tarmac, then the dashed line down the middle of it.
          ctx.strokeStyle = palette.border
          ctx.lineWidth = ROAD
          ctx.beginPath()
          ctx.arc(cx, cy, trackRadius, 0, Math.PI * 2)
          ctx.stroke()

          ctx.strokeStyle = palette.card
          ctx.lineWidth = 1.5
          ctx.setLineDash([5, 7])
          ctx.beginPath()
          ctx.arc(cx, cy, trackRadius, 0, Math.PI * 2)
          ctx.stroke()
          ctx.setLineDash([])

          // The tangent: d/dθ of (cos θ, sin θ) is (−sin θ, cos θ), so the car
          // is turned a quarter turn on from wherever it currently sits.
          car(ctx, x, y, angle + Math.PI / 2, palette, CAR)

          const velocityLength = 14 + speed * 2.2
          arrow(
            ctx,
            x,
            y,
            x - Math.sin(angle) * velocityLength,
            y + Math.cos(angle) * velocityLength,
            palette.muted
          )

          // Acceleration points at the centre, on one scale pinned to the worst
          // case the sliders can produce. Sized that way it is never clipped, so
          // it answers every nudge of either slider the whole way to the end
          // instead of flattening off partway and looking broken.
          //
          // Square-rooted for the arrow only: a spans 350× across the sliders and
          // no panel does. That keeps the growth and the ordering — bigger is
          // always more — and gives up only on reading lengths as ratios.
          const accelerationLength =
            MIN_ARROW +
            Math.sqrt(acceleration) *
              ((longestArrow - MIN_ARROW) / Math.sqrt(PEAK_ACCELERATION))
          arrow(
            ctx,
            x - Math.cos(angle) * FLANK,
            y - Math.sin(angle) * FLANK,
            x - Math.cos(angle) * (FLANK + accelerationLength),
            y - Math.sin(angle) * (FLANK + accelerationLength),
            palette.chart1,
            2.5
          )

          // The same velocity, tail pinned. Length is the speed, so it holds
          // still; direction is what the corner is changing.
          const dialRadius = 22
          const dialX = w - dialRadius - 16
          const dialY = h - dialRadius - 26

          ctx.strokeStyle = palette.border
          ctx.lineWidth = 1
          ctx.setLineDash([2, 3])
          ctx.beginPath()
          ctx.arc(dialX, dialY, dialRadius, 0, Math.PI * 2)
          ctx.stroke()
          ctx.setLineDash([])

          arrow(
            ctx,
            dialX,
            dialY,
            dialX - Math.sin(angle) * dialRadius,
            dialY + Math.cos(angle) * dialRadius,
            palette.muted
          )
          tag(
            ctx,
            "same length, new direction",
            w - 12,
            dialY + dialRadius + 12,
            palette.muted,
            "right"
          )
        }}
      />

      <Controls>
        <Slider
          label="Speed"
          value={speed}
          min={MIN_SPEED}
          max={MAX_SPEED}
          step={0.5}
          unit="m/s"
          onChange={setSpeed}
        />
        <Slider
          label="Circle radius"
          value={radius}
          min={MIN_RADIUS}
          max={MAX_RADIUS}
          step={1}
          unit="m"
          onChange={setRadius}
        />
        <Readout label="Speed (never changes)" value={speed} unit="m/s" />
        <Readout
          label={
            <>
              Acceleration <Tex>{"a = v^2/r"}</Tex>
            </>
          }
          value={acceleration}
          unit="m/s²"
        />
      </Controls>
    </Figure>
  )
}
