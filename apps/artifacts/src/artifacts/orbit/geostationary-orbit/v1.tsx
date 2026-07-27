/** Match a satellite's orbital period to Earth's rotation so it stays above one longitude. */
import { useEffect, useRef, useState } from "react"
import { Canvas, Controls, Figure, Readout, Slider, tag } from "@kit"

const EARTH_RADIUS = 6371 // km
const MU = 398600 // km³/s²
const GEO_ALTITUDE = 35786 // km

function periodHours(altitude: number) {
  const radius = EARTH_RADIUS + altitude
  return (2 * Math.PI * Math.sqrt((radius * radius * radius) / MU)) / 3600
}

function driftLabel(altitude: number) {
  if (Math.abs(altitude - GEO_ALTITUDE) < 150) return "Stays over one longitude"
  if (altitude < GEO_ALTITUDE) return "Runs ahead of the ground"
  return "Falls behind the ground"
}

export default function GeostationaryOrbit() {
  const [altitude, setAltitude] = useState(GEO_ALTITUDE)
  const earthAngle = useRef(-Math.PI / 2)
  const satelliteAngle = useRef(-Math.PI / 2)
  const geoPeriod = periodHours(GEO_ALTITUDE)
  const period = periodHours(altitude)

  useEffect(() => {
    earthAngle.current = -Math.PI / 2
    satelliteAngle.current = -Math.PI / 2
  }, [altitude])

  return (
    <Figure
      title="Keep pace with Earth"
      caption={
        <>
          The ground marker rotates with Earth. At the marked altitude, the
          satellite completes one eastward equatorial orbit in the same time
          Earth takes to turn once, so the two remain lined up. It is moving—not
          hovering—but it appears fixed from the ground.
        </>
      }
    >
      <Canvas
        height={310}
        legend={[
          { swatch: "chart4", label: "ground longitude" },
          { swatch: "chart1", label: "satellite" },
        ]}
        draw={(ctx, { w, h }, clock, palette) => {
          const cx = w / 2
          const cy = h / 2 + 8
          const earthR = 52
          const orbitR = 124
          const earthRate = 0.32
          earthAngle.current += earthRate * clock.delta
          satelliteAngle.current += earthRate * (geoPeriod / period) * clock.delta

          ctx.strokeStyle = palette.border
          ctx.lineWidth = 1.4
          ctx.setLineDash([4, 6])
          ctx.beginPath()
          ctx.arc(cx, cy, orbitR, 0, Math.PI * 2)
          ctx.stroke()
          ctx.setLineDash([])

          ctx.fillStyle = palette.chart2
          ctx.beginPath()
          ctx.arc(cx, cy, earthR, 0, Math.PI * 2)
          ctx.fill()

          // Rotating longitude: a spoke and ground marker make Earth's spin
          // visible without needing a textured globe.
          const gx = cx + Math.cos(earthAngle.current) * earthR
          const gy = cy + Math.sin(earthAngle.current) * earthR
          ctx.strokeStyle = palette.chart4
          ctx.lineWidth = 2
          ctx.beginPath()
          ctx.moveTo(cx, cy)
          ctx.lineTo(gx, gy)
          ctx.stroke()
          ctx.fillStyle = palette.chart4
          ctx.beginPath()
          ctx.arc(gx, gy, 5, 0, Math.PI * 2)
          ctx.fill()

          const sx = cx + Math.cos(satelliteAngle.current) * orbitR
          const sy = cy + Math.sin(satelliteAngle.current) * orbitR
          ctx.strokeStyle = palette.chart1
          ctx.globalAlpha = 0.35
          ctx.lineWidth = 1.5
          ctx.beginPath()
          ctx.moveTo(cx, cy)
          ctx.lineTo(sx, sy)
          ctx.stroke()
          ctx.globalAlpha = 1

          ctx.save()
          ctx.translate(sx, sy)
          ctx.rotate(satelliteAngle.current + Math.PI / 2)
          ctx.fillStyle = palette.chart1
          ctx.fillRect(-10, -6, 20, 12)
          ctx.fillRect(-25, -3, 12, 6)
          ctx.fillRect(13, -3, 12, 6)
          ctx.restore()

          tag(ctx, "Earth rotates", cx, cy + 4, palette.card, "center")
          tag(ctx, driftLabel(altitude), 14, 22, palette.chart1)
        }}
      />

      <Controls>
        <Slider
          label="Orbit altitude"
          value={altitude}
          min={20786}
          max={50786}
          step={250}
          unit="km"
          onChange={setAltitude}
        />
        <Readout label="Time for one orbit" value={period} unit="hours" />
        <Readout label="Seen from the ground" value={driftLabel(altitude)} />
        <p className="px-1 text-xs text-muted-foreground">
          Geostationary altitude: 35,786 km above the equator.
        </p>
      </Controls>
    </Figure>
  )
}
