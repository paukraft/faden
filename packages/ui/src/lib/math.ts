/**
 * remark-math only closes a multi-line `$$…$$` when the closing fence sits
 * alone on its line. A model breaking a long formula across lines does not
 * know that — it ends the last line with `$$`, the block never closes, and the
 * LaTeX spills onto the page as source.
 *
 * So put the fences of a multi-line block on their own lines before parsing.
 * A `$$…$$` written on one line is left exactly as it is: that renders inline,
 * which is usually what was wanted where it sits.
 */

/** ``` or ~~~ opening a code block — everything inside is left alone. */
const CODE_FENCE = /^ {0,3}(`{3,}|~{3,})/

/** `$$` opening a line, at an indent markdown still counts as prose. */
const MATH_OPEN = /^ {0,3}\$\$/

export function normalizeDisplayMath(markdown: string): string {
  if (!markdown.includes("$$")) return markdown

  const lines = markdown.split("\n")
  const out: string[] = []
  let fence: string | undefined

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    const fenceMatch = CODE_FENCE.exec(line)

    if (fence !== undefined) {
      out.push(line)
      if (fenceMatch?.[1]!.startsWith(fence)) fence = undefined
      continue
    }
    if (fenceMatch) {
      fence = fenceMatch[1]!
      out.push(line)
      continue
    }

    const block = readBlock(lines, i)
    if (!block) {
      out.push(line)
      continue
    }
    out.push("$$", ...block.body, "$$")
    i = block.end
  }

  return out.join("\n")
}

type Block = { body: string[]; end: number }

/**
 * The multi-line `$$…$$` block opening at `start`, or nothing if the lines are
 * not one.
 *
 * Nothing covers the cases a rewrite would damage as much as help: a block
 * that already parses — one line, or fences already alone — math used
 * mid-sentence, an empty pair, and, because content still streaming in is
 * indistinguishable from content the model never closed, a block with no
 * closing fence yet.
 */
function readBlock(lines: string[], start: number): Block | undefined {
  if (!MATH_OPEN.test(lines[start])) return undefined

  const body: string[] = []
  let rest = lines[start].slice(lines[start].indexOf("$$") + 2)

  for (let i = start; i < lines.length; i++) {
    if (i > start) {
      rest = lines[i]!
      // A blank line ends the paragraph; a `$$` past it closes something else.
      if (rest.trim() === "") return undefined
    }

    const close = rest.indexOf("$$")
    if (close === -1) {
      body.push(rest)
      continue
    }
    // One line, opened and closed: inline math, and fine as it is.
    if (i === start) return undefined
    // Text after the closing fence means the math was part of a sentence.
    if (rest.slice(close + 2).trim() !== "") return undefined

    body.push(rest.slice(0, close))
    const trimmed = trimBlankEdges(body)
    return trimmed.length > 0 ? { body: trimmed, end: i } : undefined
  }

  return undefined
}

function trimBlankEdges(body: string[]): string[] {
  let first = 0
  let last = body.length - 1
  while (first <= last && body[first].trim() === "") first++
  while (last >= first && body[last].trim() === "") last--
  return body.slice(first, last + 1)
}
