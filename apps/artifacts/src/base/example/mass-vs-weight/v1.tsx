/** Mass vs weight: change gravity and see which quantity refuses to move. */
import { useRef, useState } from "react"
import {
  Canvas,
  Controls,
  Figure,
  Readout,
  SCALE_HEIGHT,
  Slider,
  arrow,
  crate,
  formatNumber,
  ground,
  scale,
  tag,
  useEased,
} from "@kit"

/** The sideways shove, held constant so only mass can change what it does. */
const PUSH = 10

/** Metres of floor drawn, and the beat before the shove starts over. */
const TRACK = 12
const PAUSE = 0.8

const EARTH_G = 9.81

/**
 * Heaviest the crate gets, and so how wide it ever draws.
 *
 * Three rather than a rounder five: the weight arrow is a linear gauge pinned to
 * this number, so a ceiling far above the kilogram the lesson works in would
 * leave the arrow at a fifth of its height and most of the panel empty for the
 * values anybody actually drags to.
 */
const MAX_MASS = 3
const MAX_SIZE = 20 + MAX_MASS * 3

/** The weighing half: the floor the scale stands on, and how wide it draws. */
const SCALE_BASE = 130
const SCALE_WIDTH = MAX_SIZE + 43

/** The platform everything in that half stands on, crate and arrow alike. */
const PLATFORM = SCALE_BASE - SCALE_HEIGHT

/** Clear air kept between the legend and the tallest the weight arrow gets. */
const WEIGHT_HEADROOM = 12

/**
 * The answer to "does a scale lie on the moon?", which is the question the
 * message this sits beside is actually answering.
 *
 * So the scale is in the picture rather than implied: the learner's confusion is
 * that the reading drops, and the resolution is that the reading was never
 * kilograms in the first place. Watching the number fall while the crate keeps
 * its size is the argument. The weight arrow lands on the scale's platform on
 * purpose — "how hard it presses" is exactly what the instrument feels, and
 * exactly what the message says it converts.
 *
 * Sideways gets its own scene because the two halves contradict each other if
 * they share a floor. Real ground fights back with friction, and friction is
 * proportional to weight, so on a floor that grips, lowering gravity really
 * would make the crate easier to shove — and "sideways has no gravity to fight"
 * would be false. The floor says frictionless for that reason.
 */
export default function MassVsWeight() {
  const [mass, setMass] = useState(1)
  const [gravity, setGravity] = useState(EARTH_G)

  // The slide is integrated, not solved. `½at²` would recompute the whole run
  // from the current mass, so dragging the mass slider would drag the crate
  // along the floor with it instead of changing how hard it is to get going.
  const run = useRef({ position: 0, velocity: 0, resting: 0 })

  const weight = mass * gravity
  const sidewaysAcceleration = PUSH / mass

  // "Watch it start lying" is an instruction to watch, so the needle has to
  // fall rather than cut: the printed kilograms, the weight arrow collapsing
  // and the crate holding its size are one event, and all three are drawn from
  // these. The crate's size rides the eased mass for the same reason — the
  // figure's claim is that it never changes, which a box that jumps between
  // sizes cannot make. The panel and the slide's own physics keep the exact
  // numbers.
  const shownMass = useEased(mass)
  const shownGravity = useEased(gravity)
  const shownWeight = shownMass * shownGravity

  return (
    <Figure
      title="Mass vs weight"
      caption={
        <>
          The scale is a newton-meter in a kilogram costume: it feels how hard
          the crate presses, then divides by Earth's gravity and prints that.
          Drag gravity down to the moon (1.6) and watch it start lying — the
          crate has not lost a single atom, and its size never changes. Below,
          that same crate takes the same shove along a frictionless floor, where
          gravity never enters the story at all: easy to lift out there, exactly
          as brutal to get moving.
        </>
      }
    >
      <Canvas
        height={250}
        legend={[
          { swatch: "chart1", label: "weight, pressing down" },
          { swatch: "chartContrast", label: "the shove, same every run" },
        ]}
        draw={(ctx, { w, h, chrome }, clock, palette) => {
          const size = 20 + shownMass * 3

          // ── On the scale: what the instrument actually feels ──
          const scaleX = w * 0.22

          ground(ctx, 12, w - 12, SCALE_BASE, palette)
          scale(
            ctx,
            scaleX,
            SCALE_BASE,
            SCALE_WIDTH,
            `${(shownWeight / EARTH_G).toFixed(2)} kg`,
            palette
          )
          crate(ctx, scaleX, PLATFORM, size, palette)

          tag(
            ctx,
            "feels force, prints kg",
            w - 12,
            chrome.top + 10,
            palette.muted,
            "right"
          )
          tag(
            ctx,
            `${shownMass.toFixed(1)} kg of stuff`,
            scaleX - SCALE_WIDTH / 2,
            SCALE_BASE + 16,
            palette.muted
          )

          // Down onto the platform, because pressing on the platform is the
          // only thing a bathroom scale can measure. Drawn to the crate's side
          // so the crate stays legible underneath it, and carrying its own
          // newtons — the arrow shrinking is the thing to notice, and how far
          // it has shrunk is a number.
          //
          // Wound all the way down there is no arrow left to hang that number
          // on, so the absence gets said in words: an empty patch of canvas
          // reads as a figure that has broken rather than as a weightless
          // crate.
          // One scale for the arrow, pinned to the heaviest crate at Earth's
          // gravity, so it never needs capping — which matters more here than
          // usual: a capped arrow could not collapse, and collapsing is the
          // whole job of the gravity slider. Where the tallest one may reach is
          // measured off the legend rather than assumed, because the legend is
          // twice the height in a phone-width panel and an arrow drawn to a
          // clearance that was right on a laptop ends up inside it.
          const ceiling = chrome.top + WEIGHT_HEADROOM
          const weightLength =
            shownWeight * ((PLATFORM - ceiling) / (MAX_MASS * EARTH_G))
          const weightX = scaleX + size / 2 + 16
          if (weightLength >= 1) {
            arrow(
              ctx,
              weightX,
              PLATFORM - weightLength,
              weightX,
              PLATFORM - 1,
              palette.chart1,
              2.5,
              // Rounded the way its readout rounds, so the arrow and the panel
              // are visibly the same number rather than two measurements that
              // nearly agree.
              `${formatNumber(shownWeight)} N`
            )
          } else {
            tag(
              ctx,
              "nothing to weigh",
              weightX + 7,
              PLATFORM - 10,
              palette.muted
            )
          }

          // ── Pushed sideways: the half gravity has no way into ──
          const floorY = h - 34
          // Far enough in that the push arrow behind the widest crate still
          // starts on the canvas.
          const startX = 48
          const pixelsPerMetre = (w - startX - MAX_SIZE / 2 - 16) / TRACK

          ground(ctx, 12, w - 12, floorY, palette)
          tag(
            ctx,
            "same shove, whatever gravity says",
            w - 12,
            floorY - MAX_SIZE - 14,
            palette.muted,
            "right"
          )

          // Same shove every run, and it waits at the far end before resetting.
          const slide = run.current
          if (slide.position >= TRACK) {
            slide.resting += clock.delta
            if (slide.resting >= PAUSE) {
              slide.position = 0
              slide.velocity = 0
              slide.resting = 0
            }
          } else {
            slide.velocity += sidewaysAcceleration * clock.delta
            slide.position = Math.min(
              TRACK,
              slide.position + slide.velocity * clock.delta
            )
          }

          const travelled = slide.position
          const x = startX + travelled * pixelsPerMetre

          // Where it started, so the distance covered stays legible.
          ctx.strokeStyle = palette.border
          ctx.lineWidth = 1
          ctx.setLineDash([3, 3])
          ctx.strokeRect(startX - size / 2, floorY - size, size, size)
          ctx.setLineDash([])

          crate(ctx, x, floorY, size, palette)

          // The shove, drawn at a fixed length because the force is fixed, and
          // labelled with the newtons that never change — the crate's slide
          // does change, and "same push, different result" is only readable if
          // the sameness is on the arrow rather than taken on trust. It gets an
          // ink of its own rather than the grey: the grey in this figure is
          // what the annotations are written in, and a force that is the same
          // colour as the sentence describing the floor is a force the eye
          // files as commentary.
          arrow(
            ctx,
            x - size / 2 - 26,
            floorY - size / 2,
            x - size / 2 - 5,
            floorY - size / 2,
            palette.chartContrast,
            2,
            `${formatNumber(PUSH, 0)} N`
          )

          // Said out loud, because it is doing real work: on ground that grips,
          // friction climbs with weight and the whole claim would be false.
          tag(
            ctx,
            "frictionless floor — nothing to grip",
            12,
            floorY + 16,
            palette.muted
          )
          tag(
            ctx,
            `${travelled.toFixed(1)} m`,
            w - 12,
            floorY + 16,
            palette.muted,
            "right"
          )
        }}
      />

      <Controls>
        <Slider
          label="Mass"
          symbol="m"
          value={mass}
          min={0.5}
          max={MAX_MASS}
          step={0.1}
          unit="kg"
          onChange={setMass}
        />
        {/* Two decimals, because Earth is 9.81 and the row below multiplies by
            whatever this one says: at one decimal the panel reads 1.0 · 9.8 =
            9.81, and a learner who checks the arithmetic is right to distrust
            the figure rather than the rounding. */}
        <Slider
          label="Gravity"
          symbol="g"
          value={gravity}
          min={0}
          max={EARTH_G}
          step={0.01}
          unit="m/s²"
          onChange={setGravity}
        />
        <Readout
          label="Mass (never changes)"
          symbol="m"
          value={mass}
          unit="kg"
        />
        <Readout
          label="Weight"
          symbol="W"
          tone="chart1"
          formula="= m \cdot g"
          numbers={`= ${formatNumber(mass, 1)} \\cdot ${formatNumber(gravity, 2)}`}
          value={weight}
          unit="N"
        />
        {/* The one row with no letter, because it is not a quantity: it is what
            an instrument says, and the whole figure is about it being wrong.
            The column is still held, so the gap is legible as an absence rather
            than as a row that forgot to line up. */}
        <Readout
          label="What the scale prints"
          symbol=""
          value={weight / EARTH_G}
          unit="kg"
        />
        {/* Filled in, this is the row that settles it: the same F over the same
            m, whatever the gravity slider is doing two rows up. */}
        <Readout
          label="Sideways, from the push"
          symbol="a"
          tone="chartContrast"
          formula="= F/m"
          numbers={`= ${formatNumber(PUSH, 1)}/${formatNumber(mass, 1)}`}
          value={sidewaysAcceleration}
          unit="m/s²"
        />
      </Controls>
    </Figure>
  )
}
