import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { checkArtifactSource } from "./artifactLint.ts"

const artifact = (body: string) => `
import { useState } from "react"
import { Controls, Figure, Slider } from "@kit"
${body}
`

const check = (body: string) => checkArtifactSource("v1.tsx", artifact(body))

describe("checkArtifactSource", () => {
  it("catches a slider opening on its minimum", async () => {
    const problems = await check(`
export default function Figure1() {
  const [scale, setScale] = useState(1)
  return (
    <Controls>
      <Slider label="Scale factor" value={scale} min={1} max={2.4} onChange={setScale} />
    </Controls>
  )
}`)

    assert.equal(problems.length, 1)
    assert.match(
      problems[0]!.message,
      /"Scale factor" opens at 1, its own minimum/
    )
    assert.equal(problems[0]!.line, 9)
  })

  it("catches a slider opening on its maximum", async () => {
    const problems = await check(`
export default function Figure1() {
  const [years, setYears] = useState(40)
  return <Slider label="Years" value={years} min={1} max={40} onChange={setYears} />
}`)

    assert.equal(problems.length, 1)
    assert.match(problems[0]!.message, /its own maximum/)
  })

  it("passes a slider opening inside its range", async () => {
    const problems = await check(`
export default function Figure1() {
  const [years, setYears] = useState(30)
  return <Slider label="Years" value={years} min={1} max={40} onChange={setYears} />
}`)

    assert.deepEqual(problems, [])
  })

  it("follows bounds held in constants", async () => {
    const problems = await check(`
const MIN_T = 100
const MAX_T = 1000
export default function Figure1() {
  const [hot, setHot] = useState(MAX_T)
  const [cold, setCold] = useState(300)
  return (
    <Controls>
      <Slider label="Hot" value={hot} min={MIN_T} max={MAX_T} onChange={setHot} />
      <Slider label="Cold" value={cold} min={MIN_T} max={MAX_T} onChange={setCold} />
    </Controls>
  )
}`)

    assert.equal(problems.length, 1)
    assert.match(problems[0]!.message, /"Hot" opens at 1000/)
  })

  it("reads negative bounds", async () => {
    const problems = await check(`
export default function Figure1() {
  const [charge, setCharge] = useState(-3)
  return <Slider label="Charge" value={charge} min={-3} max={3} onChange={setCharge} />
}`)

    assert.equal(problems.length, 1)
  })

  it("says nothing about an opening value it cannot read", async () => {
    const problems = await check(`
export default function Figure1({ start }: { start: number }) {
  const [rate, setRate] = useState(start)
  const [drift, setDrift] = useState(Math.min(0, 1))
  return (
    <Controls>
      <Slider label="Rate" value={rate} min={0} max={15} onChange={setRate} />
      <Slider label="Drift" value={drift} min={0} max={9} onChange={setDrift} />
    </Controls>
  )
}`)

    assert.deepEqual(problems, [])
  })

  it("says nothing when a name is bound twice in one file", async () => {
    const problems = await check(`
function Figure1() {
  const [scale, setScale] = useState(1)
  return <Slider label="A" value={scale} min={1} max={4} onChange={setScale} />
}
export default function Figure2() {
  const [scale, setScale] = useState(2)
  return <Slider label="B" value={scale} min={1} max={4} onChange={setScale} />
}`)

    assert.deepEqual(problems, [])
  })
})
