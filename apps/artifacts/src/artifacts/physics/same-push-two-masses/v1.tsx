/** Same push, two masses: race them and read the acceleration off. */
import { useRef, useState } from "react"
import {
  Canvas,
  Controls,
  Figure,
  Readout,
  Slider,
  Tex,
  arrow,
  cart,
  ground,
  tag,
} from "@kit"

/** The reference cart. One kilogram, so its acceleration reads back as F. */
const REFERENCE_MASS = 1

/** Length of the race, and the beat between runs. */
const TRACK = 10
const PAUSE = 0.9

/**
 * <Tex>F = m·a</Tex> as a race that the heavy cart always loses by the same
 * ratio.
 *
 * Two carts and one shared force, because the equation is only surprising in
 * comparison: alone, a cart accelerating is just a cart moving. Side by side,
 * doubling the mass visibly halves the progress, and the equation stops being
 * three letters.
 */
export default function SamePushTwoMasses() {
  const [force, setForce] = useState(10)
  const [mass, setMass] = useState(3)

  // Both carts are integrated rather than solved, so nudging a slider mid-race
  // changes how they accelerate from here instead of teleporting them to where
  // they "should" have been had the new value applied from the start.
  const race = useRef({
    resting: 0,
    carts: [
      { position: 0, velocity: 0 },
      { position: 0, velocity: 0 },
    ],
  })

  const referenceAcceleration = force / REFERENCE_MASS
  const acceleration = force / mass

  return (
    <Figure
      title="Same push, two masses"
      caption={
        <>
          Both carts get the identical shove at the identical moment. The heavy
          one is not being pushed less — it is resisting more, and that
          resistance is exactly its mass. Double the mass and watch it reach half
          as far in the same time; raise the force and both speed up together,
          keeping the gap between them in proportion.
        </>
      }
    >
      <Canvas
        height={220}
        legend={[
          { swatch: "foreground", label: "the same push on both" },
          { swatch: "muted", label: "light cart" },
          { swatch: "chart1", label: "heavy cart" },
        ]}
        draw={(ctx, { w, h }, clock, palette) => {
          const startX = 44
          // Far enough in that the widest cart still clears the canvas edge
          // when it parks on the line.
          const finishX = w - 32
          const pixelsPerMetre = (finishX - startX) / TRACK

          ctx.strokeStyle = palette.border
          ctx.lineWidth = 1
          ctx.setLineDash([2, 4])
          ctx.beginPath()
          ctx.moveTo(finishX, 34)
          ctx.lineTo(finishX, h - 24)
          ctx.stroke()
          ctx.setLineDash([])

          const lanes = [
            {
              floorY: h * 0.44,
              mass: REFERENCE_MASS,
              acceleration: referenceAcceleration,
              color: palette.muted,
            },
            { floorY: h * 0.84, mass, acceleration, color: palette.chart1 },
          ]

          // Advance both, then hold the finished picture for a beat — the wait
          // is where the gap between the two carts is actually read.
          const { carts } = race.current
          if (carts.every((body) => body.position >= TRACK)) {
            race.current.resting += clock.delta
            if (race.current.resting >= PAUSE) {
              race.current.resting = 0
              for (const body of carts) {
                body.position = 0
                body.velocity = 0
              }
            }
          } else {
            lanes.forEach((lane, index) => {
              const body = carts[index]!
              body.velocity += lane.acceleration * clock.delta
              body.position = Math.min(
                TRACK,
                body.position + body.velocity * clock.delta
              )
            })
          }

          lanes.forEach((lane, index) => {
            ground(ctx, 12, w - 12, lane.floorY, palette)

            const travelled = carts[index]!.position
            const x = startX + travelled * pixelsPerMetre
            const size = 16 + lane.mass * 2.5
            const roofY = lane.floorY - size - Math.max(3, size * 0.16) * 2
            const middleY = lane.floorY - size / 2 - 6

            cart(ctx, x, lane.floorY, size, lane.color, palette)

            // One colour for both shoves, and neither lane's colour: the force
            // is the thing the two carts have in common, not a property of
            // either of them.
            arrow(
              ctx,
              x - size / 2 - 26,
              middleY,
              x - size / 2 - 5,
              middleY,
              palette.foreground
            )

            // Rides above its own cart. Parked at the left it looked like the
            // label on the arrow, which is the one reading that ruins the figure.
            tag(
              ctx,
              `${lane.mass.toFixed(1)} kg`,
              x,
              roofY - 9,
              lane.color,
              "center"
            )
            tag(
              ctx,
              travelled >= TRACK ? "done" : `${travelled.toFixed(1)} m`,
              finishX,
              lane.floorY + 12,
              palette.muted,
              "right"
            )
          })
        }}
      />

      <Controls>
        <Slider
          label="Force on both"
          value={force}
          min={2}
          max={20}
          step={0.5}
          unit="N"
          onChange={setForce}
        />
        <Slider
          label="Heavy cart's mass"
          value={mass}
          min={1}
          max={8}
          step={0.1}
          unit="kg"
          onChange={setMass}
        />
        <Readout
          label={
            <>
              Light cart <Tex>{"a = F/m"}</Tex>
            </>
          }
          value={referenceAcceleration}
          unit="m/s²"
        />
        <Readout
          label={
            <>
              Heavy cart <Tex>{"a = F/m"}</Tex>
            </>
          }
          value={acceleration}
          unit="m/s²"
        />
      </Controls>
    </Figure>
  )
}
