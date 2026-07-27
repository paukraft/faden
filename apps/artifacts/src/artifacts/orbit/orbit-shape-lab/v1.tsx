/** One launch point, with sideways speed deciding whether the path dips inward, stays circular, or stretches outward. */
import { useEffect, useMemo, useRef, useState } from "react"
import { Canvas, Controls, Figure, Readout, Slider, arrow, tag } from "@kit"

type Point = { x: number; y: number }

const START_RADIUS = 2

function makeOrbit(speedPercent: number): Point[] {
  let x = START_RADIUS
  let y = 0
  let vx = 0
  let vy = Math.sqrt(1 / START_RADIUS) * (speedPercent / 100)
  const dt = 0.005
  const points: Point[] = [{ x, y }]

  for (let step = 0; step < 10000; step += 1) {
    const r = Math.hypot(x, y)
    const ax = -x / (r * r * r)
    const ay = -y / (r * r * r)
    vx += ax * dt
    vy += ay * dt
    x += vx * dt
    y += vy * dt

    if (step % 4 === 0) points.push({ x, y })
    if (
      step > 600 &&
      Math.hypot(x - START_RADIUS, y) < 0.018 &&
      y < 0
    ) {
      break
    }
  }
  return points
}

function shapeLabel(speed: number) {
  if (speed >= 99 && speed <= 101) return "Circle"
  if (speed < 99) return "Ellipse dipping inward"
  return "Ellipse stretching outward"
}

export default function OrbitShapeLab() {
  const [speed, setSpeed] = useState(100)
  const progress = useRef(0)
  const orbit = useMemo(() => makeOrbit(speed), [speed])

  useEffect(() => {
    progress.current = 0
  }, [speed])

  return (
    <Figure
      title="A circle is one exact balance"
      caption={
        <>
          Start from the same place every time. Too little sideways speed lets
          gravity pull the path inward; too much carries it outward. Only the
          marked speed matches the planet’s curvature all the way around.
        </>
      }
    >
      <Canvas
        height={310}
        legend={[
          { swatch: "chart1", label: "new path" },
          { swatch: "muted", label: "circular reference" },
        ]}
        draw={(ctx, { w, h }, clock, palette) => {
          const cx = w * 0.52
          const cy = h * 0.51
          const scale = Math.min(37, (h / 2 - 12) / 3.9)
          const pointToScreen = (point: Point) => ({
            x: cx + point.x * scale,
            y: cy + point.y * scale,
          })

          // Reference circle through the unchanged launch point.
          ctx.strokeStyle = palette.muted
          ctx.globalAlpha = 0.45
          ctx.lineWidth = 1.3
          ctx.setLineDash([4, 6])
          ctx.beginPath()
          ctx.arc(cx, cy, START_RADIUS * scale, 0, Math.PI * 2)
          ctx.stroke()
          ctx.setLineDash([])
          ctx.globalAlpha = 1

          // Earth sits at the force centre. On an ellipse this is a focus, not
          // the geometric centre of the drawn path.
          const earthR = scale
          ctx.fillStyle = palette.chart2
          ctx.beginPath()
          ctx.arc(cx, cy, earthR, 0, Math.PI * 2)
          ctx.fill()
          ctx.strokeStyle = palette.foreground
          ctx.globalAlpha = 0.2
          ctx.lineWidth = 1.5
          ctx.stroke()
          ctx.globalAlpha = 1
          tag(ctx, "Earth", cx, cy + 4, palette.card, "center")

          ctx.strokeStyle = palette.chart1
          ctx.lineWidth = 2.7
          ctx.beginPath()
          orbit.forEach((point, index) => {
            const p = pointToScreen(point)
            if (index === 0) ctx.moveTo(p.x, p.y)
            else ctx.lineTo(p.x, p.y)
          })
          ctx.stroke()

          const start = pointToScreen({ x: START_RADIUS, y: 0 })
          ctx.fillStyle = palette.foreground
          ctx.beginPath()
          ctx.arc(start.x, start.y, 4, 0, Math.PI * 2)
          ctx.fill()
          tag(ctx, "same starting point", start.x + 8, start.y + 16, palette.muted)

          const launchArrow = 34 + (speed - 84) * 1.45
          arrow(
            ctx,
            start.x,
            start.y,
            start.x,
            start.y + launchArrow,
            palette.muted,
            2
          )

          progress.current += clock.delta * 95
          const index = Math.floor(progress.current) % Math.max(orbit.length, 1)
          const craft = pointToScreen(orbit[index])
          ctx.fillStyle = palette.chart1
          ctx.beginPath()
          ctx.arc(craft.x, craft.y, 5, 0, Math.PI * 2)
          ctx.fill()
          ctx.strokeStyle = palette.card
          ctx.lineWidth = 2
          ctx.stroke()

          tag(ctx, shapeLabel(speed), 14, 22, palette.chart1)
        }}
      />

      <Controls>
        <Slider
          label="Sideways speed"
          value={speed}
          min={84}
          max={115}
          step={1}
          unit="% of circular speed"
          onChange={setSpeed}
        />
        <Readout label="Path" value={shapeLabel(speed)} />
        <p className="px-1 text-xs text-muted-foreground">
          The exact speed in km/s depends on altitude; here, 100% means the one
          circular speed for this starting height.
        </p>
      </Controls>
    </Figure>
  )
}
