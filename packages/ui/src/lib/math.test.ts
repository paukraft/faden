import assert from "node:assert/strict"
import { describe, it } from "node:test"

import { normalizeDisplayMath } from "./math.ts"

/**
 * Everything here is markdown a model actually wrote. The failure it guards
 * against is silent and ugly: a formula broken across lines that lands on the
 * page as raw LaTeX.
 */

describe("normalizeDisplayMath", () => {
  it("leaves a one-line block alone, so it stays inline", () => {
    const oneLine = "$$p\\propto\\frac{1}{a},$$"
    assert.equal(normalizeDisplayMath(oneLine), oneLine)
  })

  it("closes a block whose closing fence trails the last line", () => {
    assert.equal(
      normalizeDisplayMath(
        "For photons:\n\n$$E=pc\n\\quad\\Rightarrow\\quad\nT\\propto\\frac{1}{a}.$$\n\nSo…"
      ),
      "For photons:\n\n$$\nE=pc\n\\quad\\Rightarrow\\quad\nT\\propto\\frac{1}{a}.\n$$\n\nSo…"
    )
  })

  it("leaves a block that was already written properly", () => {
    const already = "$$\na = \\frac{\\Delta v}{t}\n$$"
    assert.equal(normalizeDisplayMath(already), already)
  })

  it("keeps its hands off math inside a sentence", () => {
    const inline = "where $a$ is the scale factor\n\n$$x$$ is the other one"
    assert.equal(normalizeDisplayMath(inline), inline)
  })

  it("leaves an unclosed block alone, since it may still be streaming", () => {
    const partial = "$$E=pc\n\\quad\\Right"
    assert.equal(normalizeDisplayMath(partial), partial)
  })

  it("does not pair fences across a paragraph break", () => {
    const apart = "$$E=pc\n\nand later $$x = 1$$"
    assert.equal(normalizeDisplayMath(apart), apart)
  })

  it("leaves code blocks as written", () => {
    const code = "```md\n$$x=1\ny=2$$\n```\n\ntext"
    assert.equal(normalizeDisplayMath(code), code)
  })

  it("passes through markdown with no display math", () => {
    const prose = "Momentum is $p$, and **that** is all."
    assert.equal(normalizeDisplayMath(prose), prose)
  })
})
