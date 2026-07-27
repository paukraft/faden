/** Magnetic push on a wire: reverse current or field and watch the force reverse. */
import { useState } from "react"
import { Button } from "@workspace/ui/components/button"
import { Canvas, Controls, Figure, arrow, tag } from "@kit"

export default function MagneticWireForce() {
  const [current, setCurrent] = useState<1 | -1>(1)
  const [field, setField] = useState<1 | -1>(1)
  const force = current * field

  return (
    <Figure
      title="A sideways magnetic push"
      caption={
        <>
          Current and magnetic field jointly set the push. Reverse either one
          and the force flips; reverse both and it points the original way.
          The wire is shown end-on: a dot means current toward you, a cross means
          current away from you.
        </>
      }
    >
      <Canvas
        height={260}
        legend={[
          { swatch: "chart2", label: "magnetic field" },
          { swatch: "chart1", label: "force on wire" },
        ]}
        draw={(ctx, { w, h }, _clock, palette) => {
          const cx = w / 2
          const cy = h / 2 + 10
          const left = 48
          const right = w - 48
          const fieldLeft = field === 1 ? left : right
          const fieldRight = field === 1 ? right : left

          tag(ctx, field === 1 ? "N" : "S", left, cy - 48, palette.chart2, "center")
          tag(ctx, field === 1 ? "S" : "N", right, cy - 48, palette.chart2, "center")
          arrow(ctx, fieldLeft, cy, fieldRight, cy, palette.chart2, 2)

          const wireRadius = 25
          ctx.beginPath()
          ctx.arc(cx, cy, wireRadius, 0, Math.PI * 2)
          ctx.fillStyle = palette.background
          ctx.fill()
          ctx.strokeStyle = palette.foreground
          ctx.lineWidth = 3
          ctx.stroke()

          ctx.fillStyle = palette.foreground
          ctx.strokeStyle = palette.foreground
          ctx.lineWidth = 4
          ctx.lineCap = "round"
          if (current === 1) {
            ctx.beginPath()
            ctx.arc(cx, cy, 5, 0, Math.PI * 2)
            ctx.fill()
          } else {
            ctx.beginPath()
            ctx.moveTo(cx - 7, cy - 7)
            ctx.lineTo(cx + 7, cy + 7)
            ctx.moveTo(cx + 7, cy - 7)
            ctx.lineTo(cx - 7, cy + 7)
            ctx.stroke()
          }

          const forceEnd = cy + (force === 1 ? -78 : 78)
          arrow(ctx, cx, cy + (force === 1 ? -wireRadius - 4 : wireRadius + 4), cx, forceEnd, palette.chart1, 3)
          tag(
            ctx,
            force === 1 ? "force: up" : "force: down",
            cx + 14,
            force === 1 ? forceEnd - 6 : forceEnd + 10,
            palette.chart1
          )
          tag(
            ctx,
            current === 1 ? "current toward you  •" : "current away  ×",
            cx,
            h - 18,
            palette.foreground,
            "center"
          )
        }}
      />

      <Controls>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={() => setCurrent(current === 1 ? -1 : 1)}>
            Reverse current
          </Button>
          <Button variant="outline" onClick={() => setField(field === 1 ? -1 : 1)}>
            Reverse magnetic field
          </Button>
        </div>
        <div className="text-sm text-muted-foreground">
          Try reversing one, then both.
        </div>
      </Controls>
    </Figure>
  )
}
