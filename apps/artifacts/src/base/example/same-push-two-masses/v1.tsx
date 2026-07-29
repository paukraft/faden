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
  dimension,
  formatNumber,
  ground,
  tag,
  useEased,
} from "@kit"

/** The reference cart. One kilogram, so its acceleration reads back as F. */
const REFERENCE_MASS = 1

/** Length of the race, and the beat between runs. */
const TRACK = 10
const PAUSE = 0.9

/** Heaviest the second cart gets, and so the widest either of them draws. */
const MAX_MASS = 8
const sizeFor = (mass: number) => 16 + mass * 2.5

/**
 * The shove: one length in both lanes, because the force is the same in both
 * lanes — it is a label for "a push happened", not a gauge of how big one is.
 * Long enough that the newtons written above it span the arrow rather than
 * overhanging into the cart.
 */
const SHOVE = 36
const SHOVE_GAP = 5

/** Where the carts line up, which is as far left as the shove lets them. */
const START_X = 12 + SHOVE + SHOVE_GAP + sizeFor(MAX_MASS) / 2

/**
 * The two floors and the measured track under them.
 *
 * Written out rather than taken as fractions of the height: the measurement bar
 * needs a row of its own at the bottom, and a figure whose rows are shares of
 * whatever height it was given has no way to promise it one.
 */
const HEIGHT = 248
const LANE_ONE = 100
const LANE_TWO = 188
const TRACK_BAR = 224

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
      { position: 0, velocity: 0, time: 0 },
      { position: 0, velocity: 0, time: 0 },
    ],
  })

  const referenceAcceleration = force / REFERENCE_MASS
  const acceleration = force / mass

  // Only the drawn cart eases. "Doubling the mass visibly halves the progress"
  // is an argument about one cart getting heavier, and a box that changes size
  // in jumps reads as a second cart swapped in for the first.
  //
  // The acceleration above is deliberately left exact: it is what the carts are
  // integrated by, and this figure's own comment explains why a slider must
  // change how they accelerate *from here* rather than rewriting the run. The
  // force is left alone too — its arrow is one fixed length in both lanes on
  // purpose, so there is no geometry for easing it to smooth, only a printed
  // number that would roll through values nobody set.
  const shownMass = useEased(mass)

  return (
    <Figure
      title="Same push, two masses"
      caption={
        <>
          Both carts get the identical shove at the identical moment. The heavy
          one is not being pushed less — it is resisting more, and that
          resistance is exactly its mass. The two clocks read the same instant
          all the way down the track, so the gap between the carts at any moment
          is <Tex>{"a = F/m"}</Tex> happening; where each clock stops is how
          long that one shove took to carry its mass the same 10 m.
        </>
      }
    >
      <Canvas
        height={HEIGHT}
        legend={[
          { swatch: "foreground", label: "the same push on both" },
          { swatch: "chartContrast", label: "light cart" },
          { swatch: "chart1", label: "heavy cart" },
        ]}
        draw={(ctx, { w }, clock, palette) => {
          // Far enough in that the widest cart still clears the canvas edge
          // when it parks on the line.
          const finishX = w - 32
          const pixelsPerMetre = (finishX - START_X) / TRACK

          ctx.strokeStyle = palette.border
          ctx.lineWidth = 1
          ctx.setLineDash([2, 4])
          ctx.beginPath()
          ctx.moveTo(finishX, 34)
          ctx.lineTo(finishX, TRACK_BAR)
          ctx.stroke()
          ctx.setLineDash([])

          // Three roles, three inks, and no ink doing two jobs: the shove is the
          // theme's own, the carts are the two ends of the chart ramp, and the
          // grey is left to the measurements. A lane drawn in the same grey as
          // the numbers under it — or in the same ink as the arrow pushing it —
          // is a figure whose legend has to be consulted, and a legend that has
          // to be consulted has already lost. The lane the learner drags keeps
          // one colour across both themes; the reference lane takes whichever
          // end of the ramp the current surface can carry.
          const lanes = [
            {
              floorY: LANE_ONE,
              mass: REFERENCE_MASS,
              acceleration: referenceAcceleration,
              color: palette.chartContrast,
            },
            {
              floorY: LANE_TWO,
              // What the lane draws and what it is advanced by are two
              // different readings of the same slider: the box travels to its
              // new size, the physics answers at once.
              mass: shownMass,
              acceleration,
              color: palette.chart1,
            },
          ]

          // Advance both, then hold the finished picture for a beat — the wait
          // is where the gap between the two clocks is actually read.
          const { carts } = race.current
          if (carts.every((body) => body.position >= TRACK)) {
            race.current.resting += clock.delta
            if (race.current.resting >= PAUSE) {
              race.current.resting = 0
              for (const body of carts) {
                body.position = 0
                body.velocity = 0
                body.time = 0
              }
            }
          } else {
            lanes.forEach((lane, index) => {
              const body = carts[index]!
              if (body.position >= TRACK) return

              body.velocity += lane.acceleration * clock.delta
              const step = body.velocity * clock.delta
              const remaining = TRACK - body.position

              // A clock stopped on the frame after the line is a clock that
              // reads a frame slow, and at two decimals that is the last digit
              // wrong. The crossing is placed inside the frame instead.
              if (step >= remaining) {
                body.time += (remaining / step) * clock.delta
                body.position = TRACK
              } else {
                body.time += clock.delta
                body.position += step
              }
            })
          }

          lanes.forEach((lane, index) => {
            ground(ctx, 12, w - 12, lane.floorY, palette)

            const body = carts[index]!
            const x = START_X + body.position * pixelsPerMetre
            const size = sizeFor(lane.mass)
            const roofY = lane.floorY - size - Math.max(3, size * 0.16) * 2
            const middleY = lane.floorY - size / 2 - 6

            // The mass rides above its own cart, but never closer to the shove's
            // label than one line: a one-kilogram cart is short enough that the
            // two would otherwise land on the same row and read as one phrase.
            const massY = Math.min(roofY - 9, middleY - 24)

            cart(ctx, x, lane.floorY, size, lane.color, palette)

            // One colour for both shoves, and neither lane's colour: the force
            // is the thing the two carts have in common, not a property of
            // either of them.
            //
            // The same number over both arrows, written out twice rather than
            // said once in the legend: "the heavy one must be getting pushed
            // less" is the misreading this figure exists to kill, and it dies
            // faster against two identical labels than against a claim of
            // sameness the learner has to take on trust.
            const headX = x - size / 2 - SHOVE_GAP
            arrow(
              ctx,
              headX - SHOVE,
              middleY,
              headX,
              middleY,
              palette.foreground,
              2,
              `${formatNumber(force, 1)} N`
            )

            // Parked at the left it looked like the label on the arrow, which
            // is the one reading that ruins the figure.
            tag(
              ctx,
              `${lane.mass.toFixed(1)} kg`,
              x,
              massY,
              lane.color,
              "center"
            )
            // The clocks are the comparison. Both tick the same number while
            // the race is on — which is the equal-time reading the whole figure
            // rests on — and each stops as its own cart crosses, so what is
            // left standing is how long one shove took to move each mass the
            // same 10 m. Running, a clock is a measurement and takes the grey
            // every other measurement here takes; stopped, it is that lane's
            // result and takes that lane's colour.
            const finished = body.position >= TRACK
            tag(
              ctx,
              `${formatNumber(body.time, 2)} s`,
              finishX,
              lane.floorY + 12,
              finished ? lane.color : palette.muted,
              "right"
            )
          })

          // Said once, under both lanes, because both carts run the same track.
          dimension(
            ctx,
            START_X,
            finishX,
            TRACK_BAR,
            `${formatNumber(TRACK, 0)} m`,
            palette.muted
          )
        }}
      />

      {/* Read down the symbol column and the panel is the equation: the two
          letters you can drag, then the letter that falls out of them, twice.
          Each row is tinted the colour its quantity is drawn in, so which cart a
          number belongs to is answered by looking rather than by reading. */}
      <Controls>
        <Slider
          label="Force on both"
          symbol="F"
          tone="foreground"
          value={force}
          min={2}
          max={20}
          step={0.5}
          unit="N"
          onChange={setForce}
        />
        <Slider
          label="Heavy cart's mass"
          symbol="m"
          tone="chart1"
          value={mass}
          min={1}
          max={MAX_MASS}
          step={0.1}
          unit="kg"
          onChange={setMass}
        />
        {/* Tap either formula and both fill in, which is where the figure is
            won: F/m and F/m say nothing side by side, and 10.0/1.0 next to
            10.0/3.0 is the same force meeting two different masses. */}
        <Readout
          label="Light cart"
          symbol="a"
          tone="chartContrast"
          formula="= F/m"
          numbers={`= ${formatNumber(force, 1)}/${formatNumber(REFERENCE_MASS, 1)}`}
          value={referenceAcceleration}
          unit="m/s²"
        />
        <Readout
          label="Heavy cart"
          symbol="a"
          tone="chart1"
          formula="= F/m"
          numbers={`= ${formatNumber(force, 1)}/${formatNumber(mass, 1)}`}
          value={acceleration}
          unit="m/s²"
        />
      </Controls>
    </Figure>
  )
}
