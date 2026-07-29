/** Constant speed around a bend, with the velocity vector turning the whole way. */
import { useRef, useState } from "react"
import {
  Canvas,
  Controls,
  Figure,
  Readout,
  Slider,
  arrow,
  car,
  formatNumber,
  keepClear,
  tag,
  useEased,
} from "@kit"

/** Both sliders' ends. The drawing scale is derived from them. */
const MIN_SPEED = 2
const MAX_SPEED = 20
const MIN_RADIUS = 10
const MAX_RADIUS = 35

/** The most the sliders can ask for: the fastest lap of the tightest circle. */
const PEAK_ACCELERATION = (MAX_SPEED * MAX_SPEED) / MIN_RADIUS

/**
 * How long the inward arrow gets at that peak, as a share of the roundabout's
 * radius, and the clear space kept between its head and the middle of it.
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
 * Same idea along the car's own axis: the velocity points where the car points,
 * so an arrow drawn from the middle spends its first half under the roof and
 * hangs its label there too. It leaves from the nose instead.
 */
const NOSE = CAR / 2 + 3

/** The velocity arrow at full speed, from the nose it leaves to its tip. */
const PEAK_VELOCITY = 8 + MAX_SPEED * 1.9

/**
 * How far past the tarmac the fastest car ever reaches, along the tangent.
 *
 * The velocity arrow points where the car points, which is along the tangent
 * rather than out from the middle — so what it costs the picture is not its
 * length but the hypotenuse: a car on a circle of radius r with an arrow t long
 * in front of it ends up √(r² + t²) from the middle. Sizing the roundabout by
 * that is the difference between a figure that fits at every setting and one
 * that fits at the setting it was drawn at.
 */
const TANGENT_REACH = NOSE + PEAK_VELOCITY

/** Clear ground kept past a tip for the number that rides out there. */
const LABEL_ROOM = 16

/** Air between the picture and the edge of the panel. */
const EDGE = 4

/**
 * The dial in the corner: how big it draws, and how far off the corner it and
 * its caption sit.
 *
 * Pushed right into it, because the car's arrow and its number sweep a ring of
 * the picture over one lap and only the corners are outside that ring. Any
 * further in and the two would meet every time round.
 */
const DIAL = 22
const DIAL_INSET = 12
const DIAL_CAPTION = 10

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

  // The corner itself travels. A roundabout that jumps between radii is a cut
  // to a different roundabout, and this figure's argument is that one car on
  // one bend is accelerating the whole way round — so the tarmac has to widen
  // under the car rather than be replaced beneath it.
  //
  // The angular rate is taken from these too, not from the exact pair: the car
  // is driving on the circle that is drawn, so v/r has to be the v and the r
  // the picture is currently showing or it briefly runs at a speed its own
  // arrow denies. It stays integrated either way — the rate changes what
  // happens next and never rewrites the lap already driven.
  const shownSpeed = useEased(speed)
  const shownRadius = useEased(radius)
  const shownAcceleration = (shownSpeed * shownSpeed) / shownRadius

  return (
    <Figure
      title="Turning is accelerating"
      caption={
        <>
          The car never changes speed — that number is locked to your slider.
          Yet the inward arrow never disappears, because velocity carries a
          direction and the direction is changing every instant. Watch the dial:
          same length every time round, never the same way twice. Tighten the
          circle or go faster and the inward arrow grows — that growth is the
          sideways push you feel thrown against the door.
        </>
      }
    >
      <Canvas
        // Tall for a figure in a side panel, and it has to be: what the picture
        // needs is not the roundabout but the roundabout plus a car's length
        // plus the arrow in front of it plus the number on the arrow, and all
        // of that at the narrowest the panel ever gets.
        height={320}
        legend={[
          { swatch: "muted", label: "velocity — always tangent" },
          { swatch: "chart1", label: "acceleration — always inward" },
        ]}
        draw={(ctx, { w, h, chrome }, clock, palette) => {
          // The roundabout is centred in what the legend has left of the panel,
          // not in the panel: the top of the circle passes right under the
          // legend, and the speed written above the car goes through it.
          const cx = w / 2
          const cy = (chrome.top + h - chrome.bottom) / 2

          // Everything the figure draws lives inside this radius of the middle,
          // arrows and their numbers included — so it is the one number the
          // rest of the layout comes out of.
          const room = Math.min(w / 2, (h - chrome.bottom - chrome.top) / 2) - EDGE
          const clearance = Math.max(0, room - LABEL_ROOM)
          const widestTrack = Math.sqrt(
            Math.max(0, clearance * clearance - TANGENT_REACH * TANGENT_REACH)
          )

          // Acceleration is v²/r, so it is largest exactly where the circle is
          // smallest: the tightest turn is where the longest arrow has to fit.
          // So the tightest circle is sized from that arrow rather than drawn to
          // the same scale as the widest one — which costs nothing, because the
          // roundabout is already not to scale (the tarmac and the car are fixed
          // widths, and the true radius is on the slider and the readout).
          const longestArrow = widestTrack * PEAK_ARROW
          const tightestTrack = FLANK + longestArrow + HUB
          const trackRadius =
            tightestTrack +
            Math.max(0, widestTrack - tightestTrack) *
              ((shownRadius - MIN_RADIUS) / (MAX_RADIUS - MIN_RADIUS))

          // Constant speed on a circle: the angle advances at v/r rad/s. Moving
          // a slider changes that rate and nothing else — the car carries on
          // from wherever it had got to.
          heading.current += (shownSpeed / shownRadius) * clock.delta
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

          // The dial goes down before the car does, because the car's numbers
          // travel: they sweep a whole ring of the picture over one lap and the
          // corner is on it. Drawn first, the corner is spoken for, and it is
          // the label that has somewhere else to be that gives way.
          const dialX = w - DIAL - DIAL_INSET
          const dialY =
            h - chrome.bottom - DIAL - DIAL_CAPTION - LABEL_ROOM - EDGE
          keepClear(ctx, dialX - DIAL, dialY - DIAL, w, dialY + DIAL)

          ctx.strokeStyle = palette.border
          ctx.lineWidth = 1
          ctx.setLineDash([2, 3])
          ctx.beginPath()
          ctx.arc(dialX, dialY, DIAL, 0, Math.PI * 2)
          ctx.stroke()
          ctx.setLineDash([])

          // The same velocity, tail pinned. Length is the speed, so it holds
          // still; direction is what the corner is changing.
          arrow(
            ctx,
            dialX,
            dialY,
            dialX - Math.sin(angle) * DIAL,
            dialY + Math.cos(angle) * DIAL,
            palette.muted
          )
          tag(
            ctx,
            "same length, new direction",
            w - DIAL_INSET,
            dialY + DIAL + DIAL_CAPTION,
            palette.muted,
            "right"
          )

          // The tangent: d/dθ of (cos θ, sin θ) is (−sin θ, cos θ), so the car
          // is turned a quarter turn on from wherever it currently sits.
          car(ctx, x, y, angle + Math.PI / 2, palette, CAR)

          // The speed rides on the arrow as well as in the panel: it is the
          // number the figure is asking the learner to watch not move, and a
          // number they have to look away from the car to check is a number
          // they will assume moved with everything else.
          const velocityLength = 8 + shownSpeed * 1.9
          arrow(
            ctx,
            x - Math.sin(angle) * NOSE,
            y + Math.cos(angle) * NOSE,
            x - Math.sin(angle) * (NOSE + velocityLength),
            y + Math.cos(angle) * (NOSE + velocityLength),
            palette.muted,
            2,
            `${formatNumber(shownSpeed, 1)} m/s`,
            // Both of the car's arrows label out past their tips: they leave
            // the car rather than arrive at it, so the shaft has bodywork under
            // half of it and the clear ground is beyond the head.
            "ahead"
          )

          // Acceleration points at the centre, on one scale pinned to the worst
          // case the sliders can produce. Sized that way it is never clipped, so
          // it answers every nudge of either slider the whole way to the end
          // instead of flattening off partway and looking broken.
          //
          // Square-rooted for the arrow only: a spans 350× across the sliders and
          // no panel does. That keeps the growth and the ordering — bigger is
          // always more — and gives up only on reading lengths as ratios. The
          // number on the shaft is what buys that back: the lengths lie about
          // how much bigger, and the label does not.
          const accelerationLength =
            MIN_ARROW +
            Math.sqrt(shownAcceleration) *
              ((longestArrow - MIN_ARROW) / Math.sqrt(PEAK_ACCELERATION))
          arrow(
            ctx,
            x - Math.cos(angle) * FLANK,
            y - Math.sin(angle) * FLANK,
            x - Math.cos(angle) * (FLANK + accelerationLength),
            y - Math.sin(angle) * (FLANK + accelerationLength),
            palette.chart1,
            2.5,
            // Its readout's own rounding, so the two are one number in two
            // places and not two numbers that nearly agree.
            `${formatNumber(shownAcceleration)} m/s²`,
            "ahead"
          )
        }}
      />

      <Controls>
        <Slider
          label="Speed"
          symbol="v"
          value={speed}
          min={MIN_SPEED}
          max={MAX_SPEED}
          step={0.5}
          unit="m/s"
          onChange={setSpeed}
        />
        <Slider
          label="Circle radius"
          symbol="r"
          value={radius}
          min={MIN_RADIUS}
          max={MAX_RADIUS}
          step={1}
          unit="m"
          onChange={setRadius}
        />
        {/* The same v as the slider, on purpose: the readout exists to be seen
            holding still, and it can only be seen holding still if it is
            recognisably the same quantity the learner just dragged. */}
        <Readout
          label="Speed (never changes)"
          symbol="v"
          value={speed}
          unit="m/s"
        />
        <Readout
          label="Acceleration"
          symbol="a"
          tone="chart1"
          formula="= v^2/r"
          numbers={`= ${formatNumber(speed, 1)}^2/${formatNumber(radius, 0)}`}
          value={acceleration}
          unit="m/s²"
        />
      </Controls>
    </Figure>
  )
}
