/** Newton's cannonball: add sideways launch speed until falling becomes an orbit. */
import { useEffect, useMemo, useRef, useState } from "react"
import { Canvas, Controls, Figure, Readout, Slider, arrow, tag } from "@kit"

const EARTH_RADIUS_KM = 6371
const START_RADIUS = 1.06
const SURFACE_ORBIT_SPEED = 7.9

type Point = { x: number; y: number }
type Outcome = "impact" | "orbit" | "escape"

function trace(speedKmS: number): { points: Point[]; outcome: Outcome } {
  let x = 0
  let y = -START_RADIUS
  let vx = speedKmS / SURFACE_ORBIT_SPEED
  let vy = 0
  const dt = 0.004
  const points: Point[] = [{ x, y }]

  for (let step = 0; step < 9000; step += 1) {
    const r = Math.hypot(x, y)
    const ax = -x / (r * r * r)
    const ay = -y / (r * r * r)

    vx += ax * dt
    vy += ay * dt
    x += vx * dt
    y += vy * dt

    if (step % 4 === 0) points.push({ x, y })

    const nextR = Math.hypot(x, y)
    if (step > 20 && nextR <= 1) return { points, outcome: "impact" }
    if (nextR > 2.7) return { points, outcome: "escape" }
  }

  return { points, outcome: "orbit" }
}

const outcomeLabel: Record<Outcome, string> = {
  impact: "Hits Earth",
  orbit: "Keeps missing: orbit",
  escape: "Escapes Earth",
}

export default function CannonballOrbit() {
  const [speed, setSpeed] = useState(6.5)
  const progress = useRef(0)
  const path = useMemo(() => trace(speed), [speed])

  useEffect(() => {
    progress.current = 0
  }, [speed])

  return (
    <Figure
      title="How a fall becomes an orbit"
      caption={
        <>
          Gravity pulls downward at every speed. What changes is how far the
          cannonball travels sideways before it falls: eventually Earth curves
          away beneath it as quickly as it drops. Then the fall never ends.
        </>
      }
    >
      <Canvas
        height={310}
        legend={[
          { swatch: "chart1", label: "flight path" },
          { swatch: "muted", label: "sideways launch" },
        ]}
        draw={(ctx, { w, h }, clock, palette) => {
          const cx = w * 0.42
          const cy = h * 0.53
          const scale = Math.min(h * 0.29, w * 0.16)
          const toScreen = (point: Point) => ({
            x: cx + point.x * scale,
            y: cy + point.y * scale,
          })

          // A sparse star field, fixed rather than twinkling so it never
          // competes with the one motion that matters.
          ctx.fillStyle = palette.muted
          for (let i = 0; i < 26; i += 1) {
            const sx = (i * 83 + 29) % Math.max(w, 1)
            const sy = (i * 47 + 17) % h
            ctx.globalAlpha = 0.16 + (i % 3) * 0.08
            ctx.beginPath()
            ctx.arc(sx, sy, i % 4 === 0 ? 1.2 : 0.7, 0, Math.PI * 2)
            ctx.fill()
          }
          ctx.globalAlpha = 1

          // Earth: atmosphere, body, and a small launch mountain at the top.
          const earthR = scale
          const atmosphere = ctx.createRadialGradient(
            cx,
            cy,
            earthR * 0.82,
            cx,
            cy,
            earthR * 1.14
          )
          atmosphere.addColorStop(0, palette.chart2)
          atmosphere.addColorStop(0.82, palette.chart2)
          atmosphere.addColorStop(1, "transparent")
          ctx.globalAlpha = 0.22
          ctx.fillStyle = atmosphere
          ctx.beginPath()
          ctx.arc(cx, cy, earthR * 1.14, 0, Math.PI * 2)
          ctx.fill()
          ctx.globalAlpha = 1

          ctx.fillStyle = palette.chart2
          ctx.beginPath()
          ctx.arc(cx, cy, earthR, 0, Math.PI * 2)
          ctx.fill()
          ctx.strokeStyle = palette.foreground
          ctx.globalAlpha = 0.22
          ctx.lineWidth = 1.5
          ctx.stroke()
          ctx.globalAlpha = 1

          // The complete possible path stays visible; the bright projectile
          // moves over it so impact, orbit, and escape can be compared quickly.
          ctx.strokeStyle = palette.chart1
          ctx.lineWidth = 2.4
          ctx.beginPath()
          path.points.forEach((point, index) => {
            const p = toScreen(point)
            if (index === 0) ctx.moveTo(p.x, p.y)
            else ctx.lineTo(p.x, p.y)
          })
          ctx.stroke()

          progress.current += clock.delta * 150
          const markerIndex = Math.min(
            path.points.length - 1,
            Math.floor(progress.current) % Math.max(path.points.length, 1)
          )
          const marker = toScreen(path.points[markerIndex])
          ctx.fillStyle = palette.foreground
          ctx.beginPath()
          ctx.arc(marker.x, marker.y, 4.5, 0, Math.PI * 2)
          ctx.fill()
          ctx.strokeStyle = palette.card
          ctx.lineWidth = 2
          ctx.stroke()

          const start = toScreen(path.points[0])
          const launchArrow = 34 + speed * 2.5
          arrow(
            ctx,
            start.x,
            start.y,
            start.x + launchArrow,
            start.y,
            palette.muted,
            2
          )
          tag(ctx, "sideways", start.x + launchArrow + 5, start.y - 5, palette.muted)

          tag(ctx, "Earth", cx, cy + 4, palette.card, "center")
          tag(
            ctx,
            outcomeLabel[path.outcome],
            14,
            22,
            path.outcome === "impact" ? palette.muted : palette.chart1
          )
        }}
      />

      <Controls>
        <Slider
          label="Sideways launch speed"
          value={speed}
          min={3}
          max={12.2}
          step={0.1}
          unit="km/s"
          onChange={setSpeed}
        />
        <Readout label="Result" value={outcomeLabel[path.outcome]} />
        <Readout
          label="Launch height"
          value={Math.round((START_RADIUS - 1) * EARTH_RADIUS_KM)}
          unit="km"
        />
      </Controls>
    </Figure>
  )
}
