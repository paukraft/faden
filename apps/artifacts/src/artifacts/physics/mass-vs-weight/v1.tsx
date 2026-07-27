/** Mass vs weight: change gravity and see which quantity refuses to move. */
import { useRef, useState } from "react"
import {
  Canvas,
  Controls,
  Figure,
  Readout,
  SCALE_HEIGHT,
  Slider,
  Tex,
  arrow,
  crate,
  ground,
  scale,
  tag,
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

/** Highest the weight arrow's tail may reach, clear of the legend chip. */
const WEIGHT_CEILING = 32

/**
 * One scale for the weight arrow, pinned to the heaviest crate at Earth's
 * gravity. Sized from the worst case it never needs capping, which matters more
 * here than usual: a capped arrow could not collapse, and collapsing is the
 * whole job of the gravity slider.
 */
const PIXELS_PER_NEWTON =
  (PLATFORM - WEIGHT_CEILING) / (MAX_MASS * EARTH_G)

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
        height={230}
        legend={[
          { swatch: "chart1", label: "weight, pressing down" },
          { swatch: "muted", label: `${PUSH} N push, every run` },
        ]}
        draw={(ctx, { w, h }, clock, palette) => {
          const size = 20 + mass * 3

          // ── On the scale: what the instrument actually feels ──
          const scaleX = w * 0.22

          ground(ctx, 12, w - 12, SCALE_BASE, palette)
          scale(
            ctx,
            scaleX,
            SCALE_BASE,
            SCALE_WIDTH,
            `${(weight / EARTH_G).toFixed(2)} kg`,
            palette
          )
          crate(ctx, scaleX, PLATFORM, size, palette)

          tag(
            ctx,
            "feels force, prints kg",
            w - 12,
            40,
            palette.muted,
            "right"
          )
          tag(
            ctx,
            `${mass.toFixed(1)} kg of stuff`,
            scaleX - SCALE_WIDTH / 2,
            SCALE_BASE + 16,
            palette.muted
          )

          // Down onto the platform, because pressing on the platform is the
          // only thing a bathroom scale can measure. Drawn to the crate's side
          // so the crate stays legible underneath it.
          const weightLength = weight * PIXELS_PER_NEWTON
          const weightX = scaleX + size / 2 + 16
          if (weightLength >= 1) {
            arrow(
              ctx,
              weightX,
              PLATFORM - weightLength,
              weightX,
              PLATFORM - 1,
              palette.chart1,
              2.5
            )
          }
          // Beside the shaft rather than above its tail: above, the label is the
          // first thing to collide with the legend once the crate gets heavy.
          tag(
            ctx,
            weight > 0.01 ? `${weight.toFixed(1)} N` : "nothing to weigh",
            weightX + 8,
            PLATFORM - weightLength / 2 - 6,
            weight > 0.01 ? palette.chart1 : palette.muted
          )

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

          // The shove, drawn at a fixed length because the force is fixed.
          arrow(
            ctx,
            x - size / 2 - 26,
            floorY - size / 2,
            x - size / 2 - 5,
            floorY - size / 2,
            palette.muted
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
          value={mass}
          min={0.5}
          max={MAX_MASS}
          step={0.1}
          unit="kg"
          onChange={setMass}
        />
        <Slider
          label="Gravity"
          value={gravity}
          min={0}
          max={EARTH_G}
          step={0.1}
          unit="m/s²"
          onChange={setGravity}
        />
        <Readout label="Mass (never changes)" value={mass} unit="kg" />
        <Readout
          label={
            <>
              Weight <Tex>{"= m \\cdot g"}</Tex>
            </>
          }
          value={weight}
          unit="N"
        />
        <Readout
          label="What the scale prints"
          value={weight / EARTH_G}
          unit="kg"
        />
        <Readout
          label="Sideways acceleration from the push"
          value={sidewaysAcceleration}
          unit="m/s²"
        />
      </Controls>
    </Figure>
  )
}
