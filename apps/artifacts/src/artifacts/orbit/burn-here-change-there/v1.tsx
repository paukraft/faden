/** A brief speed change at one point leaves that point fixed and moves the opposite side of the orbit. */
import { useEffect, useMemo, useRef, useState } from "react"
import { Button } from "@workspace/ui/components/button"
import { Canvas, Controls, Figure, Readout, arrow, tag } from "@kit"

type Burn = "backward" | "none" | "forward"
type Point = { x: number; y: number }

const START_RADIUS = 2
const SPEED_FACTOR: Record<Burn, number> = {
  backward: 0.88,
  none: 1,
  forward: 1.12,
}

const RESULT: Record<Burn, string> = {
  backward: "Opposite side lowers",
  none: "Orbit stays circular",
  forward: "Opposite side rises",
}

function makePath(burn: Burn): Point[] {
  let x = START_RADIUS
  let y = 0
  let vx = 0
  let vy = Math.sqrt(1 / START_RADIUS) * SPEED_FACTOR[burn]
  const dt = 0.005
  const points: Point[] = [{ x, y }]

  for (let step = 0; step < 11000; step += 1) {
    const r = Math.hypot(x, y)
    vx += (-x / (r * r * r)) * dt
    vy += (-y / (r * r * r)) * dt
    x += vx * dt
    y += vy * dt
    if (step % 4 === 0) points.push({ x, y })
    if (step > 600 && Math.hypot(x - START_RADIUS, y) < 0.018 && y < 0) break
  }
  return points
}

export default function BurnHereChangeThere() {
  const [burn, setBurn] = useState<Burn>("none")
  const progress = useRef(0)
  const path = useMemo(() => makePath(burn), [burn])

  useEffect(() => {
    progress.current = 0
  }, [burn])

  return (
    <Figure
      title="Burn here, move the far side"
      caption={
        <>
          The burn happens only at the marked point. That location is shared by
          the old and new paths, so it cannot jump immediately. Instead, adding
          speed raises the opposite side; removing speed lowers it. After the
          brief burn, gravity shapes the rest of the coast.
        </>
      }
    >
      <Canvas
        height={310}
        legend={[
          { swatch: "muted", label: "original circle" },
          { swatch: "chart1", label: "orbit after burn" },
        ]}
        draw={(ctx, { w, h }, clock, palette) => {
          const cx = w * 0.54
          const cy = h * 0.51
          const scale = Math.min(40, (h / 2 - 10) / 3.4)
          const screen = (p: Point) => ({ x: cx + p.x * scale, y: cy + p.y * scale })

          ctx.strokeStyle = palette.muted
          ctx.globalAlpha = 0.5
          ctx.lineWidth = 1.4
          ctx.setLineDash([4, 6])
          ctx.beginPath()
          ctx.arc(cx, cy, START_RADIUS * scale, 0, Math.PI * 2)
          ctx.stroke()
          ctx.setLineDash([])
          ctx.globalAlpha = 1

          ctx.fillStyle = palette.chart2
          ctx.beginPath()
          ctx.arc(cx, cy, scale, 0, Math.PI * 2)
          ctx.fill()
          tag(ctx, "Earth", cx, cy + 4, palette.card, "center")

          ctx.strokeStyle = palette.chart1
          ctx.lineWidth = 2.7
          ctx.beginPath()
          path.forEach((point, index) => {
            const p = screen(point)
            if (index === 0) ctx.moveTo(p.x, p.y)
            else ctx.lineTo(p.x, p.y)
          })
          ctx.stroke()

          const burnPoint = screen({ x: START_RADIUS, y: 0 })
          ctx.fillStyle = palette.foreground
          ctx.beginPath()
          ctx.arc(burnPoint.x, burnPoint.y, 5, 0, Math.PI * 2)
          ctx.fill()
          tag(ctx, "burn here", burnPoint.x + 8, burnPoint.y - 10, palette.foreground)

          // Clockwise motion at the right-hand point is downward on canvas.
          // The arrow flips for a retrograde burn and disappears for coasting.
          if (burn !== "none") {
            const direction = burn === "forward" ? 1 : -1
            arrow(
              ctx,
              burnPoint.x,
              burnPoint.y,
              burnPoint.x,
              burnPoint.y + direction * 42,
              burn === "forward" ? palette.chart1 : palette.chart4,
              2.5
            )
            tag(
              ctx,
              burn === "forward" ? "add speed" : "remove speed",
              burnPoint.x + 10,
              burnPoint.y + direction * 50,
              burn === "forward" ? palette.chart1 : palette.chart4
            )
          }

          progress.current += clock.delta * 95
          const index = Math.floor(progress.current) % Math.max(path.length, 1)
          const craft = screen(path[index])
          ctx.fillStyle = palette.chart1
          ctx.beginPath()
          ctx.arc(craft.x, craft.y, 5, 0, Math.PI * 2)
          ctx.fill()
          ctx.strokeStyle = palette.card
          ctx.lineWidth = 2
          ctx.stroke()

          tag(ctx, "opposite side", cx - START_RADIUS * scale - 10, cy + 18, palette.muted, "right")
          tag(ctx, RESULT[burn], 14, 22, palette.chart1)
        }}
      />

      <Controls>
        <div className="grid grid-cols-3 gap-2">
          {(["backward", "none", "forward"] as Burn[]).map((option) => (
            <Button
              key={option}
              variant={burn === option ? "default" : "outline"}
              onClick={() => setBurn(option)}
            >
              {option === "backward"
                ? "Burn backward"
                : option === "forward"
                  ? "Burn forward"
                  : "No burn"}
            </Button>
          ))}
        </div>
        <Readout label="Result" value={RESULT[burn]} />
      </Controls>
    </Figure>
  )
}
