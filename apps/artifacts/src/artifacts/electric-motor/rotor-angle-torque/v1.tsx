/** Rotor angle changes leverage: an unswitched loop loses torque at alignment, then torque reverses. */
import { useState } from "react"
import { Canvas, Controls, Figure, Readout, Slider, arrow, tag } from "@kit"

export default function RotorAngleTorque() {
  const [angle, setAngle] = useState(20)
  const radians = (angle * Math.PI) / 180
  const signedTorque = Math.abs(Math.cos(radians)) < 0.001 ? 0 : Math.cos(radians)
  const torquePercent = Math.abs(signedTorque) * 100
  const direction =
    signedTorque > 0 ? "clockwise" : signedTorque < 0 ? "counterclockwise" : "none"

  return (
    <Figure
      title="The push loses leverage"
      caption={
        <>
          The magnetic forces keep their size and direction, but their horizontal
          distance from the axle shrinks as the rotor turns. At 90° both force
          lines pass through the axle, so torque is zero. Move beyond 90° and
          notice that the torque reverses, pushing the loop back toward alignment.
        </>
      }
    >
      <Canvas
        height={300}
        legend={[
          { swatch: "chart2", label: "magnetic field, N → S" },
          { swatch: "chart1", label: "unchanged magnetic forces" },
        ]}
        draw={(ctx, { w, h }, _clock, palette) => {
          const cx = w / 2
          const cy = h / 2 + 10
          const radius = Math.min(88, w * 0.25)
          const dx = radius * Math.cos(radians)
          const dy = radius * Math.sin(radians)
          const a = { x: cx - dx, y: cy - dy }
          const b = { x: cx + dx, y: cy + dy }

          tag(ctx, "N", 22, 48, palette.chart2)
          tag(ctx, "S", w - 22, 48, palette.chart2, "right")
          arrow(ctx, 42, 62, w - 42, 62, palette.chart2, 2)

          ctx.strokeStyle = palette.border
          ctx.lineWidth = 1.5
          ctx.setLineDash([5, 5])
          ctx.beginPath()
          ctx.moveTo(cx, cy - radius - 18)
          ctx.lineTo(cx, cy + radius + 18)
          ctx.stroke()
          ctx.setLineDash([])
          tag(ctx, "zero-torque alignment", cx + 8, cy - radius - 8, palette.muted)

          ctx.strokeStyle = palette.muted
          ctx.lineWidth = 13
          ctx.lineCap = "round"
          ctx.beginPath()
          ctx.moveTo(a.x, a.y)
          ctx.lineTo(b.x, b.y)
          ctx.stroke()

          ctx.beginPath()
          ctx.arc(cx, cy, 10, 0, Math.PI * 2)
          ctx.fillStyle = palette.background
          ctx.fill()
          ctx.strokeStyle = palette.foreground
          ctx.lineWidth = 3
          ctx.stroke()

          const wires = [
            { ...a, current: 1, forceY: -1 },
            { ...b, current: -1, forceY: 1 },
          ]

          for (const wire of wires) {
            ctx.beginPath()
            ctx.arc(wire.x, wire.y, 20, 0, Math.PI * 2)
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
              ctx.arc(wire.x, wire.y, 4.5, 0, Math.PI * 2)
              ctx.fill()
            } else {
              ctx.beginPath()
              ctx.moveTo(wire.x - 6, wire.y - 6)
              ctx.lineTo(wire.x + 6, wire.y + 6)
              ctx.moveTo(wire.x + 6, wire.y - 6)
              ctx.lineTo(wire.x - 6, wire.y + 6)
              ctx.stroke()
            }

            arrow(
              ctx,
              wire.x,
              wire.y + wire.forceY * 24,
              wire.x,
              wire.y + wire.forceY * 62,
              palette.chart1,
              3
            )
          }

          if (Math.abs(dx) > 3) {
            const measureY = h - 37
            ctx.strokeStyle = palette.chart3
            ctx.lineWidth = 2
            ctx.beginPath()
            ctx.moveTo(Math.min(a.x, b.x), measureY)
            ctx.lineTo(Math.max(a.x, b.x), measureY)
            ctx.moveTo(a.x, measureY - 5)
            ctx.lineTo(a.x, measureY + 5)
            ctx.moveTo(b.x, measureY - 5)
            ctx.lineTo(b.x, measureY + 5)
            ctx.stroke()
            tag(ctx, "lever-arm distance", cx, measureY + 17, palette.chart3, "center")
          } else {
            tag(ctx, "lever-arm distance = 0", cx, h - 20, palette.chart3, "center")
          }
        }}
      />

      <Controls>
        <Slider
          label="Rotor angle"
          value={angle}
          min={0}
          max={180}
          step={1}
          unit="°"
          onChange={setAngle}
        />
        <Readout label="Torque magnitude" value={torquePercent} unit="% of maximum" />
        <div className="text-sm text-muted-foreground">
          Turning direction: <span className="font-medium text-foreground">{direction}</span>
        </div>
      </Controls>
    </Figure>
  )
}
