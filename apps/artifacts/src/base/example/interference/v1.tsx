/** Two-source interference: drag the slit spacing and watch the fringes tighten. */
import { useRef, useState } from "react"
import {
  Canvas,
  Controls,
  Figure,
  Readout,
  Slider,
  Tex,
  useEased,
  type Palette,
} from "@kit"

const WAVELENGTH = 0.6
const SAMPLE_SCALE = 0.5

type PatternCache = {
  key: string
  canvas: HTMLCanvasElement
}

function makePattern(
  width: number,
  height: number,
  sourceAX: number,
  sourceBX: number,
  sourceY: number,
  pixelsPerMetre: number,
  palette: Palette
) {
  const canvas = document.createElement("canvas")
  canvas.width = Math.max(1, Math.round(width * SAMPLE_SCALE))
  canvas.height = Math.max(1, Math.round(height * SAMPLE_SCALE))
  const context = canvas.getContext("2d")
  if (!context) return canvas

  const image = context.createImageData(canvas.width, canvas.height)
  for (let y = 0; y < canvas.height; y++) {
    const viewY = y / SAMPLE_SCALE
    for (let x = 0; x < canvas.width; x++) {
      const viewX = x / SAMPLE_SCALE
      const rA = Math.hypot(viewX - sourceAX, viewY - sourceY) / pixelsPerMetre
      const rB = Math.hypot(viewX - sourceBX, viewY - sourceY) / pixelsPerMetre
      const pathDifference = Math.abs(rA - rB)
      const intensity = Math.cos((Math.PI * pathDifference) / WAVELENGTH) ** 2
      const edgeFade = Math.min(
        1,
        Math.min(viewX, width - viewX, viewY, height - viewY) / 28
      )
      const alpha = Math.round((0.08 + 0.84 * intensity) * edgeFade * 255)
      const index = (y * canvas.width + x) * 4
      image.data[index] = 255
      image.data[index + 1] = 255
      image.data[index + 2] = 255
      image.data[index + 3] = alpha
    }
  }

  context.putImageData(image, 0, 0)
  context.globalCompositeOperation = "source-in"
  context.fillStyle = palette.chart1
  context.fillRect(0, 0, canvas.width, canvas.height)
  context.globalCompositeOperation = "source-over"
  return canvas
}

export default function Interference() {
  const [separation, setSeparation] = useState(2.4)
  const patternRef = useRef<PatternCache | null>(null)
  const wavelengthCount = separation / WAVELENGTH

  // "More nodal bands fit into the same field" is a claim about the fringes
  // sweeping through each other as the sources part, and a pattern that cuts
  // from one spacing to the next shows every band in a new place with no
  // account of how it got there. The field is recomputed per pixel, so this is
  // also the most expensive thing in the app to ease — see the cache below.
  const shownSeparation = useEased(separation)

  return (
    <Figure
      title="Two-source interference"
      caption={
        <>
          Bright bands are places where the two waves arrive in phase; the dark
          bands are where crest meets trough. Increase the separation and notice
          how more nodal bands fit into the same field: the path difference
          changes faster from place to place.
        </>
      }
    >
      <Canvas
        height={340}
        legend={[
          { swatch: "chart1", label: "in phase — bright" },
          { swatch: "muted", label: "crest meets trough — dark" },
        ]}
        draw={(ctx, { w, h }, clock, palette) => {
          const pixelsPerMetre = Math.min(82, w / 7)
          const sourceY = h * 0.5
          const sourceAX = w / 2 - (shownSeparation * pixelsPerMetre) / 2
          const sourceBX = w / 2 + (shownSeparation * pixelsPerMetre) / 2
          // Keyed on the sources' drawn positions rather than on the separation
          // itself, and to the half-pixel: while the ease is running the value
          // changes every frame, and most of those changes do not move a source
          // far enough to alter a single pixel of the field. Rebuilding for
          // them would be a per-pixel pass thrown away.
          const cacheKey = [
            Math.round(w),
            Math.round(h),
            Math.round(sourceAX * 2),
            Math.round(sourceBX * 2),
            palette.chart1,
          ].join(":")

          if (patternRef.current?.key !== cacheKey) {
            patternRef.current = {
              key: cacheKey,
              canvas: makePattern(
                w,
                h,
                sourceAX,
                sourceBX,
                sourceY,
                pixelsPerMetre,
                palette
              ),
            }
          }

          ctx.drawImage(patternRef.current.canvas, 0, 0, w, h)

          // The perpendicular bisector is always constructive because rA = rB.
          ctx.save()
          ctx.strokeStyle = palette.foreground
          ctx.globalAlpha = 0.36
          ctx.setLineDash([4, 6])
          ctx.beginPath()
          ctx.moveTo(w / 2, 22)
          ctx.lineTo(w / 2, h - 22)
          ctx.stroke()
          ctx.restore()

          // Equal-frequency sources pulse together to make their phase
          // relationship visible. Fixed period, nothing the learner steers, so
          // reading it straight off the clock is the right call here.
          const pulse = 7 + 2.5 * Math.sin(clock.elapsed * Math.PI * 2)
          for (const [x, label] of [
            [sourceAX, "A"],
            [sourceBX, "B"],
          ] as const) {
            ctx.fillStyle = palette.card
            ctx.strokeStyle = palette.foreground
            ctx.lineWidth = 2
            ctx.beginPath()
            ctx.arc(x, sourceY, pulse, 0, Math.PI * 2)
            ctx.fill()
            ctx.stroke()
            ctx.fillStyle = palette.foreground
            ctx.font = "600 12px ui-sans-serif, system-ui, sans-serif"
            ctx.textAlign = "center"
            ctx.fillText(label, x, sourceY - 18)
          }

          // Separation bracket and a physical scale keep the geometry grounded in units.
          const bracketY = sourceY + 34
          ctx.strokeStyle = palette.foreground
          ctx.lineWidth = 1.25
          ctx.beginPath()
          ctx.moveTo(sourceAX, bracketY - 5)
          ctx.lineTo(sourceAX, bracketY + 5)
          ctx.moveTo(sourceAX, bracketY)
          ctx.lineTo(sourceBX, bracketY)
          ctx.moveTo(sourceBX, bracketY - 5)
          ctx.lineTo(sourceBX, bracketY + 5)
          ctx.stroke()
          ctx.fillStyle = palette.foreground
          ctx.font = "12px ui-sans-serif, system-ui, sans-serif"
          ctx.textAlign = "center"
          ctx.fillText(`d = ${shownSeparation.toFixed(1)} m`, w / 2, bracketY + 18)

          const scaleX = 20
          const scaleY = h - 22
          ctx.beginPath()
          ctx.moveTo(scaleX, scaleY)
          ctx.lineTo(scaleX + pixelsPerMetre, scaleY)
          ctx.stroke()
          ctx.textAlign = "left"
          ctx.fillText("1 m", scaleX, scaleY - 7)
        }}
      />

      <Controls>
        <Slider
          label="Source separation"
          symbol="d"
          value={separation}
          min={0.6}
          max={4.8}
          step={0.1}
          unit="m"
          onChange={setSeparation}
        />
        {/* The same d the slider carries, over the λ named below: the ratio is
            what the fringes actually answer to, and saying so in the symbol
            column is what makes the slider's d and the caption's λ one story. */}
        <Readout
          label="Separation"
          symbol={"d/\\lambda"}
          value={wavelengthCount}
          unit="wavelengths"
        />
      </Controls>
      <p className="mt-2 text-xs text-muted-foreground">
        Both sources are in phase; wavelength <Tex>{"\\lambda"}</Tex> ={" "}
        {WAVELENGTH.toFixed(2)} m.
      </p>
    </Figure>
  )
}
