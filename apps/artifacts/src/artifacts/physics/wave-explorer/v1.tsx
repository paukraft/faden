/** Wavelength and frequency against wave speed, as v = fλ. */
import { useRef, useState } from "react"
import { Canvas, Controls, Figure, Readout, Slider, Tex, tag } from "@kit"

/** Small enough that six metres of wavelength still fits the panel's width. */
const PIXELS_PER_METRE = 52

/**
 * Reference artifact: v = λf, made draggable.
 *
 * The point it has to land is the one that is genuinely counter-intuitive —
 * speed is set by the medium, so raising the frequency shortens the wavelength
 * instead of making the wave travel faster. Locking v and letting the learner
 * fight against it is more convincing than saying so.
 *
 * The marked point is there for the second misconception, the one that usually
 * goes unchallenged: the wave moves right, but nothing does. Watching one piece
 * of the medium ride straight up and down while crests stream past it is the
 * whole difference between a wave and a thing travelling.
 */
export default function WaveExplorer() {
  const [wavelength, setWavelength] = useState(2)
  const [frequency, setFrequency] = useState(1.5)

  // How far through its cycle the wave is, in whole cycles. Multiplying the
  // frequency by the clock instead would make the frequency slider scrub the
  // wave: drag it down and the crests would run backwards.
  const cycles = useRef(0)

  const speed = wavelength * frequency

  return (
    <Figure
      title="Wave explorer"
      caption={
        <>
          Drag the frequency up and watch the crests bunch together. In a real
          medium the speed is fixed, so <Tex>{"f"}</Tex> and <Tex>{"\\lambda"}</Tex>{" "}
          trade off against each other — you cannot buy a faster wave by shaking
          harder. Keep an eye on the marked point while you do it: it never
          travels anywhere, it only goes up and down.
        </>
      }
    >
      <Canvas
        height={220}
        legend={[
          { swatch: "chart1", label: "the wave, travelling right" },
          { swatch: "foreground", label: "one point of the medium" },
        ]}
        draw={(ctx, { w, h }, clock, palette) => {
          const midline = h / 2 + 8
          const amplitude = h * 0.19

          cycles.current += frequency * clock.delta

          const height = (x: number) => {
            const metres = x / PIXELS_PER_METRE
            const phase =
              2 * Math.PI * (metres / wavelength - cycles.current)
            return midline - Math.sin(phase) * amplitude
          }

          ctx.strokeStyle = palette.border
          ctx.lineWidth = 1
          ctx.beginPath()
          ctx.moveTo(0, midline)
          ctx.lineTo(w, midline)
          ctx.stroke()

          ctx.strokeStyle = palette.chart1
          ctx.lineWidth = 2
          ctx.beginPath()
          for (let x = 0; x <= w; x++) {
            const y = height(x)
            if (x === 0) ctx.moveTo(x, y)
            else ctx.lineTo(x, y)
          }
          ctx.stroke()

          // One piece of the medium, pinned to its column. The rails are what
          // make "it only ever moves along this line" visible at a glance.
          const riderX = Math.round(w * 0.24)
          ctx.strokeStyle = palette.border
          ctx.lineWidth = 1
          ctx.setLineDash([3, 4])
          ctx.beginPath()
          ctx.moveTo(riderX, midline - amplitude)
          ctx.lineTo(riderX, midline + amplitude)
          ctx.stroke()
          ctx.setLineDash([])

          ctx.fillStyle = palette.foreground
          ctx.beginPath()
          ctx.arc(riderX, height(riderX), 4.5, 0, Math.PI * 2)
          ctx.fill()

          // One wavelength as a measured distance rather than a number in a row.
          const spanPx = wavelength * PIXELS_PER_METRE
          const bracketY = midline + amplitude + 24
          ctx.strokeStyle = palette.chart2
          ctx.lineWidth = 1.5
          ctx.beginPath()
          ctx.moveTo(14, bracketY - 4)
          ctx.lineTo(14, bracketY + 4)
          ctx.moveTo(14, bracketY)
          ctx.lineTo(14 + spanPx, bracketY)
          ctx.moveTo(14 + spanPx, bracketY - 4)
          ctx.lineTo(14 + spanPx, bracketY + 4)
          ctx.stroke()

          tag(
            ctx,
            `one wavelength — ${wavelength.toFixed(1)} m`,
            14,
            bracketY + 16,
            palette.chart2
          )
        }}
      />

      <Controls>
        <Slider
          label="Wavelength λ"
          value={wavelength}
          min={0.5}
          max={6}
          step={0.1}
          unit="m"
          onChange={setWavelength}
        />
        <Slider
          label="Frequency f"
          value={frequency}
          min={0.2}
          max={4}
          step={0.1}
          unit="Hz"
          onChange={setFrequency}
        />
        <Readout label="Speed v = λf" value={speed} unit="m/s" />
      </Controls>
    </Figure>
  )
}
