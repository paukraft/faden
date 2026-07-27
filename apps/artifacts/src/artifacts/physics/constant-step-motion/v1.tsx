import { useState } from "react"
import { ArrowCounterClockwise, ArrowRight } from "@phosphor-icons/react"
import { Button } from "@workspace/ui/components/button"
import { Card } from "@workspace/ui/components/card"
import { Controls, Figure, Slider } from "@kit"

const MIN_X = -8
const MAX_X = 8
const START_X = 0

function format(value: number) {
  const clean = Math.abs(value) < 0.005 ? 0 : value
  return `${clean > 0 ? "+" : ""}${clean.toFixed(1)} m`
}

function positionPercent(x: number) {
  return ((x - MIN_X) / (MAX_X - MIN_X)) * 100
}

export default function ConstantStepMotion() {
  const [x, setX] = useState(START_X)
  const [step, setStep] = useState(1)
  const [tick, setTick] = useState(0)
  const [lastUpdate, setLastUpdate] = useState<{
    old: number
    step: number
    next: number
  } | null>(null)

  const next = x + step
  const canStep = next >= MIN_X && next <= MAX_X

  const takeStep = () => {
    if (!canStep) return
    setLastUpdate({ old: x, step, next })
    setX(next)
    setTick((value) => value + 1)
  }

  const reset = () => {
    setX(START_X)
    setTick(0)
    setLastUpdate(null)
  }

  return (
    <Figure
      title="One tick at a time"
      caption={
        <>
          Each press runs the same assignment once: the new position becomes
          the old position for the following tick. The step has units of metres
          per tick—not metres per second—because we have not specified how long
          a tick lasts.
        </>
      }
    >
      <Card className="overflow-hidden p-0" size="sm">
        <div className="flex items-center justify-between border-b px-4 py-3">
          <div>
            <p className="text-sm font-medium">Constant-step update</p>
            <p className="text-xs text-muted-foreground">Tick {tick}</p>
          </div>
          <Button variant="ghost" size="sm" onClick={reset} disabled={tick === 0}>
            <ArrowCounterClockwise aria-hidden />
            Reset
          </Button>
        </div>

        <div className="px-5 pb-5 pt-7">
          <div className="relative h-28">
            <div className="absolute inset-x-0 top-12 h-1 rounded-full bg-foreground/15" />
            {Array.from({ length: 9 }, (_, index) => {
              const value = MIN_X + index * 2
              return (
                <div
                  key={value}
                  className="absolute top-9 -translate-x-1/2 text-center"
                  style={{ left: `${positionPercent(value)}%` }}
                >
                  <div className="mx-auto h-7 w-px bg-foreground/25" />
                  <span className="mt-1 block text-[10px] tabular-nums text-muted-foreground">
                    {value} m
                  </span>
                </div>
              )
            })}

            <div
              className="absolute top-0 -translate-x-1/2 transition-[left] duration-300 ease-out"
              style={{ left: `${positionPercent(x)}%` }}
            >
              <div className="rounded-md bg-chart-1 px-2 py-1 text-xs font-semibold tabular-nums text-background shadow-sm">
                x = {format(x)}
              </div>
              <div className="mx-auto h-5 w-px bg-chart-1" />
              <div className="mx-auto size-5 rounded-full border-4 border-card bg-chart-1 shadow-sm" />
            </div>
          </div>

          <div className="rounded-xl border bg-muted/20 px-3 py-4">
            {lastUpdate ? (
              <div className="flex flex-wrap items-center justify-center gap-2 font-mono text-sm tabular-nums sm:text-base">
                <span className="rounded-md bg-card px-2 py-1 ring-1 ring-border">{format(lastUpdate.old)}</span>
                <span className="text-muted-foreground">+</span>
                <span className="rounded-md bg-card px-2 py-1 ring-1 ring-border">{format(lastUpdate.step)}</span>
                <span className="text-muted-foreground">=</span>
                <strong className="rounded-md bg-chart-1/15 px-2 py-1 text-chart-1 ring-1 ring-chart-1/25">
                  {format(lastUpdate.next)}
                </strong>
              </div>
            ) : (
              <p className="text-center font-mono text-sm text-muted-foreground">
                x_new = x_old + step
              </p>
            )}
          </div>
        </div>
      </Card>

      <Controls>
        <Slider
          label="Displacement each tick"
          value={step}
          min={-2}
          max={2}
          step={0.5}
          unit="m/tick"
          onChange={setStep}
        />
        <div className="flex items-center gap-2 px-1 pt-1">
          <Button className="flex-1" onClick={takeStep} disabled={!canStep || step === 0}>
            Run one tick
            <ArrowRight aria-hidden />
          </Button>
          <div className="min-w-[7rem] text-right">
            <p className="text-[10px] uppercase tracking-wide text-muted-foreground">Next position</p>
            <p className="text-sm font-semibold tabular-nums">{format(next)}</p>
          </div>
        </div>
        {!canStep ? (
          <p className="px-2 pb-1 pt-1 text-xs text-destructive">
            The next update leaves this small viewing window—reset or reverse the step.
          </p>
        ) : null}
      </Controls>

      <p className="mt-3 rounded-lg border border-dashed px-3 py-2 text-xs text-muted-foreground">
        <strong className="text-foreground">Not a velocity yet:</strong> we still
        need the duration of one tick before “m/tick” can become “m/s”.
      </p>
    </Figure>
  )
}
