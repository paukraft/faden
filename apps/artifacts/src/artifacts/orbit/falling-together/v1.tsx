/** The same free fall seen from Earth and from inside an orbiting spacecraft. */
import { useState } from "react"
import { Button } from "@workspace/ui/components/button"
import { Canvas, Controls, Figure, arrow, tag } from "@kit"

type View = "earth" | "cabin"

export default function FallingTogether() {
  const [view, setView] = useState<View>("earth")

  return (
    <Figure
      title="Floating is falling together"
      caption={
        <>
          From Earth, the spacecraft and astronaut are both continually falling
          around the planet. From inside, their shared fall disappears from
          view, so the astronaut seems to hover. Gravity did not switch off.
        </>
      }
    >
      <Canvas
        height={300}
        legend={[
          { swatch: "chart1", label: "spacecraft" },
          { swatch: "chart4", label: "astronaut" },
          { swatch: "muted", label: "gravity" },
        ]}
        draw={(ctx, { w, h }, clock, palette) => {
          if (view === "earth") {
            const cx = w / 2
            const cy = h / 2 + 8
            const earthR = Math.min(w, h) * 0.18
            const orbitR = Math.min(w, h) * 0.37
            const angle = clock.elapsed * 0.42 - Math.PI / 2

            ctx.strokeStyle = palette.border
            ctx.lineWidth = 1.5
            ctx.setLineDash([4, 6])
            ctx.beginPath()
            ctx.arc(cx, cy, orbitR, 0, Math.PI * 2)
            ctx.stroke()
            ctx.setLineDash([])

            ctx.fillStyle = palette.chart2
            ctx.beginPath()
            ctx.arc(cx, cy, earthR, 0, Math.PI * 2)
            ctx.fill()
            tag(ctx, "Earth", cx, cy + 4, palette.card, "center")

            const radialX = Math.cos(angle)
            const radialY = Math.sin(angle)
            const tangentX = -radialY
            const tangentY = radialX
            const shipX = cx + radialX * orbitR
            const shipY = cy + radialY * orbitR
            const personX = shipX + tangentX * 25
            const personY = shipY + tangentY * 25

            ctx.save()
            ctx.translate(shipX, shipY)
            ctx.rotate(angle + Math.PI / 2)
            ctx.fillStyle = palette.chart1
            ctx.fillRect(-18, -9, 36, 18)
            ctx.fillStyle = palette.card
            ctx.fillRect(-8, -5, 10, 7)
            ctx.restore()

            ctx.fillStyle = palette.chart4
            ctx.beginPath()
            ctx.arc(personX, personY, 5, 0, Math.PI * 2)
            ctx.fill()

            arrow(
              ctx,
              shipX,
              shipY,
              shipX - radialX * 31,
              shipY - radialY * 31,
              palette.muted,
              2
            )
            arrow(
              ctx,
              personX,
              personY,
              personX - radialX * 31,
              personY - radialY * 31,
              palette.muted,
              2
            )
            tag(ctx, "both pulled toward Earth", 14, 22, palette.muted)
          } else {
            const cabinW = Math.min(w - 44, 430)
            const cabinH = 178
            const left = (w - cabinW) / 2
            const top = (h - cabinH) / 2 + 8
            const drift = Math.sin(clock.elapsed * 0.8) * 4

            ctx.fillStyle = palette.chart1
            ctx.globalAlpha = 0.11
            ctx.fillRect(left, top, cabinW, cabinH)
            ctx.globalAlpha = 1
            ctx.strokeStyle = palette.chart1
            ctx.lineWidth = 3
            ctx.strokeRect(left, top, cabinW, cabinH)

            // Window and a few fixed stars make clear that this is the cabin's
            // viewpoint, not a claim that the cabin has stopped orbiting.
            ctx.fillStyle = palette.muted
            ctx.globalAlpha = 0.15
            ctx.beginPath()
            ctx.arc(left + cabinW - 50, top + 42, 25, 0, Math.PI * 2)
            ctx.fill()
            ctx.globalAlpha = 1

            const px = left + cabinW / 2 + drift
            const py = top + cabinH / 2
            ctx.strokeStyle = palette.chart4
            ctx.lineWidth = 3
            ctx.beginPath()
            ctx.arc(px, py - 20, 8, 0, Math.PI * 2)
            ctx.moveTo(px, py - 12)
            ctx.lineTo(px, py + 16)
            ctx.moveTo(px, py - 1)
            ctx.lineTo(px - 17, py + 7)
            ctx.moveTo(px, py - 1)
            ctx.lineTo(px + 17, py + 7)
            ctx.moveTo(px, py + 16)
            ctx.lineTo(px - 13, py + 32)
            ctx.moveTo(px, py + 16)
            ctx.lineTo(px + 13, py + 32)
            ctx.stroke()

            tag(ctx, "astronaut", px, py + 50, palette.chart4, "center")
            tag(ctx, "no floor rushing upward", w / 2, top - 15, palette.muted, "center")
          }
        }}
      />

      <Controls>
        <div className="grid grid-cols-2 gap-2">
          <Button
            variant={view === "earth" ? "default" : "outline"}
            onClick={() => setView("earth")}
          >
            View from Earth
          </Button>
          <Button
            variant={view === "cabin" ? "default" : "outline"}
            onClick={() => setView("cabin")}
          >
            View from cabin
          </Button>
        </div>
        <p className="px-1 text-xs text-muted-foreground">
          Same event, different viewpoint. At space-station height, Earth’s
          gravity is still about 90% as strong as it is on the ground.
        </p>
      </Controls>
    </Figure>
  )
}
