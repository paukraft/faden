/** Raise a circular orbit and watch its longer route and lower speed combine into a much longer lap. */
import { useRef, useState } from "react"
import { Canvas, Controls, Figure, Readout, Slider, arrow, tag } from "@kit"

const EARTH_RADIUS = 6371 // km
const MU = 398600 // km³/s²
const LOW_REFERENCE = 400 // km
const MAX_ALTITUDE = 36000 // km

function circularSpeed(altitude: number) {
  return Math.sqrt(MU / (EARTH_RADIUS + altitude))
}

function periodSeconds(altitude: number) {
  const radius = EARTH_RADIUS + altitude
  return 2 * Math.PI * Math.sqrt((radius * radius * radius) / MU)
}

function gravityPercent(altitude: number) {
  return 100 * (EARTH_RADIUS / (EARTH_RADIUS + altitude)) ** 2
}

function formatPeriod(seconds: number) {
  const hours = seconds / 3600
  return hours < 2 ? `${Math.round(seconds / 60)} min` : `${hours.toFixed(1)} hr`
}

export default function AltitudeSpeedPeriod() {
  const [altitude, setAltitude] = useState(400)
  const lowAngle = useRef(-Math.PI / 2)
  const selectedAngle = useRef(Math.PI / 2)

  const speed = circularSpeed(altitude)
  const referencePeriod = periodSeconds(LOW_REFERENCE)
  const selectedPeriod = periodSeconds(altitude)
  const distancePerLap = 2 * Math.PI * (EARTH_RADIUS + altitude)

  return (
    <Figure
      title="Higher means slower—and longer"
      caption={
        <>
          Raise the bright satellite. Its route around Earth becomes longer
          while its speed becomes lower, so both changes make one lap take more
          time. The faint satellite stays in a low 400 km orbit for comparison.
          Orbit spacing is compressed so very high paths still fit.
        </>
      }
    >
      <Canvas
        height={310}
        legend={[
          { swatch: "muted", label: "400 km reference" },
          { swatch: "chart1", label: "your circular orbit" },
        ]}
        draw={(ctx, { w, h }, clock, palette) => {
          const cx = w / 2
          const cy = h / 2 + 6
          const earthR = 34
          const lowR = 62
          const fraction =
            Math.log((altitude + 1600) / (LOW_REFERENCE + 1600)) /
            Math.log((MAX_ALTITUDE + 1600) / (LOW_REFERENCE + 1600))
          const selectedR = lowR + Math.max(0, fraction) * 70

          lowAngle.current += 1.25 * clock.delta
          selectedAngle.current +=
            1.25 * (referencePeriod / selectedPeriod) * clock.delta

          ctx.strokeStyle = palette.muted
          ctx.globalAlpha = 0.45
          ctx.lineWidth = 1.4
          ctx.setLineDash([4, 6])
          ctx.beginPath()
          ctx.arc(cx, cy, lowR, 0, Math.PI * 2)
          ctx.stroke()
          ctx.setLineDash([])
          ctx.globalAlpha = 1

          ctx.strokeStyle = palette.chart1
          ctx.lineWidth = 2.2
          ctx.beginPath()
          ctx.arc(cx, cy, selectedR, 0, Math.PI * 2)
          ctx.stroke()

          ctx.fillStyle = palette.chart2
          ctx.beginPath()
          ctx.arc(cx, cy, earthR, 0, Math.PI * 2)
          ctx.fill()
          tag(ctx, "Earth", cx, cy + 4, palette.card, "center")

          const lx = cx + Math.cos(lowAngle.current) * lowR
          const ly = cy + Math.sin(lowAngle.current) * lowR
          ctx.fillStyle = palette.muted
          ctx.beginPath()
          ctx.arc(lx, ly, 4, 0, Math.PI * 2)
          ctx.fill()

          const sx = cx + Math.cos(selectedAngle.current) * selectedR
          const sy = cy + Math.sin(selectedAngle.current) * selectedR
          ctx.fillStyle = palette.chart1
          ctx.beginPath()
          ctx.arc(sx, sy, 6, 0, Math.PI * 2)
          ctx.fill()
          ctx.strokeStyle = palette.card
          ctx.lineWidth = 2
          ctx.stroke()

          const inwardX = (cx - sx) / selectedR
          const inwardY = (cy - sy) / selectedR
          const gravityLength = 10 + 28 * Math.sqrt(gravityPercent(altitude) / 100)
          arrow(
            ctx,
            sx,
            sy,
            sx + inwardX * gravityLength,
            sy + inwardY * gravityLength,
            palette.chart1,
            2
          )

          tag(ctx, `${Math.round(altitude).toLocaleString()} km`, 14, 22, palette.chart1)
          tag(ctx, "gravity", sx + inwardX * (gravityLength + 8), sy + inwardY * (gravityLength + 8), palette.muted, "center")
        }}
      />

      <Controls>
        <Slider
          label="Orbit altitude"
          value={altitude}
          min={400}
          max={MAX_ALTITUDE}
          step={100}
          unit="km"
          onChange={setAltitude}
        />
        <Readout label="Circular speed" value={speed} unit="km/s" />
        <Readout
          label="Distance around one lap"
          value={Math.round(distancePerLap).toLocaleString()}
          unit="km"
        />
        <Readout label="Time for one lap" value={formatPeriod(selectedPeriod)} />
      </Controls>
    </Figure>
  )
}
