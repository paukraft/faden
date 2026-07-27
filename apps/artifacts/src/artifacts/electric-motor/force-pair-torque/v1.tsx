/** Two separated, opposite forces have zero net force but create a turning effect. */
import { useState } from "react"
import { Button } from "@workspace/ui/components/button"
import { Canvas, Controls, Figure, Readout, Slider, arrow, tag } from "@kit"

export default function ForcePairTorque() {
  const [separation, setSeparation] = useState(10)
  const [direction, setDirection] = useState<1 | -1>(1)
  const force = 1
  const torque = force * separation

  return (
    <Figure
      title="Equal forces can still turn"
      caption={
        <>
          Each circle is one long side of the same wire loop, seen end-on. The
          forces are equal and opposite, so the rotor is not shoved across the
          motor. But because they act on opposite sides of the axle, both twist
          it the same way.
        </>
      }
    >
      <Canvas
        height={280}
        legend={[
          { swatch: "chart2", label: "magnetic field, N → S" },
          { swatch: "chart1", label: "force on each wire" },
        ]}
        draw={(ctx, { w, h }, _clock, palette) => {
          const cx = w / 2
          const cy = h / 2 + 6
          const halfGap = 12 + (separation / 14) * Math.min(105, w * 0.28)
          const leftX = cx - halfGap
          const rightX = cx + halfGap
          const forceLength = 62

          tag(ctx, "N", 24, cy - 68, palette.chart2)
          tag(ctx, "S", w - 24, cy - 68, palette.chart2, "right")
          arrow(ctx, 42, cy - 50, w - 42, cy - 50, palette.chart2, 2)

          ctx.strokeStyle = palette.muted
          ctx.lineWidth = 12
          ctx.lineCap = "round"
          ctx.beginPath()
          ctx.moveTo(leftX, cy)
          ctx.lineTo(rightX, cy)
          ctx.stroke()

          ctx.beginPath()
          ctx.arc(cx, cy, 10, 0, Math.PI * 2)
          ctx.fillStyle = palette.background
          ctx.fill()
          ctx.strokeStyle = palette.foreground
          ctx.lineWidth = 3
          ctx.stroke()
          tag(ctx, "axle", cx, cy + 28, palette.muted, "center")

          const wires = [
            { x: leftX, current: direction, fy: -direction },
            { x: rightX, current: -direction, fy: direction },
          ]

          for (const wire of wires) {
            ctx.beginPath()
            ctx.arc(wire.x, cy, 21, 0, Math.PI * 2)
            ctx.fillStyle = palette.background
            ctx.fill()
            ctx.strokeStyle = palette.foreground
            ctx.lineWidth = 3
            ctx.stroke()

            ctx.fillStyle = palette.foreground
            ctx.strokeStyle = palette.foreground
            ctx.lineWidth = 4
            ctx.lineCap = "round"
            if (wire.current === 1) {
              ctx.beginPath()
              ctx.arc(wire.x, cy, 4.5, 0, Math.PI * 2)
              ctx.fill()
            } else {
              ctx.beginPath()
              ctx.moveTo(wire.x - 6, cy - 6)
              ctx.lineTo(wire.x + 6, cy + 6)
              ctx.moveTo(wire.x + 6, cy - 6)
              ctx.lineTo(wire.x - 6, cy + 6)
              ctx.stroke()
            }

            const startY = cy + wire.fy * 25
            const endY = cy + wire.fy * forceLength
            arrow(ctx, wire.x, startY, wire.x, endY, palette.chart1, 3)
            tag(
              ctx,
              "1 N",
              wire.x + 10,
              endY + (wire.fy < 0 ? -5 : 12),
              palette.chart1
            )
          }

          const clockwise = direction === 1
          const radius = 43
          ctx.strokeStyle = palette.foreground
          ctx.lineWidth = 2.5
          ctx.beginPath()
          if (clockwise) ctx.arc(cx, cy, radius, -2.5, 1.0)
          else ctx.arc(cx, cy, radius, 2.5, -1.0, true)
          ctx.stroke()
          tag(
            ctx,
            clockwise ? "clockwise torque" : "counterclockwise torque",
            cx,
            h - 18,
            palette.foreground,
            "center"
          )
        }}
      />

      <Controls>
        <Slider
          label="Distance between forces"
          value={separation}
          min={0}
          max={14}
          step={0.5}
          unit="cm"
          onChange={setSeparation}
        />
        <Readout label="Turning effect (torque)" value={torque} unit="N·cm" />
        <div className="flex flex-wrap items-center gap-3">
          <Button variant="outline" onClick={() => setDirection(direction === 1 ? -1 : 1)}>
            Reverse both currents
          </Button>
          <span className="text-sm text-muted-foreground">Net force = 0 N</span>
        </div>
      </Controls>
    </Figure>
  )
}
