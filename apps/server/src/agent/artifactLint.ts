import type TypeScript from "typescript"

/**
 * Publish-time checks on artifact source.
 *
 * The guide is prose, and prose is advisory: an agent that has read all five
 * hundred lines of it still ships a slider opening on its own minimum, because
 * nothing between writing the file and publishing it disagrees. `tsc` is the
 * only gate an artifact passes today and it has no opinion about starting
 * values. The rules that can be decided by reading the file are decided here
 * instead, at registration — the one point every version goes through.
 *
 * Only rules a reader can settle from the source belong here. "Is every claim
 * true" cannot be checked this way and is not attempted; a check that guesses
 * would cost more in false alarms than the rule it enforces is worth. For the
 * same reason every resolution below fails open: a bound this file cannot
 * evaluate is not a violation, it is a value we do not know.
 */

export interface ArtifactProblem {
  line: number
  message: string
}

/** Loaded lazily — the compiler is large and most turns never register. */
const compiler = async (): Promise<typeof TypeScript> =>
  (await import("typescript")).default

export async function checkArtifactSource(
  fileName: string,
  source: string
): Promise<ArtifactProblem[]> {
  const ts = await compiler()
  const file = ts.createSourceFile(
    fileName,
    source,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX
  )

  /**
   * File-wide name tables. A name bound twice — two components in one file,
   * an inner shadow — resolves to `null`, which reads as "unknown" everywhere
   * below and so silences the check rather than guessing which binding a JSX
   * attribute meant.
   */
  const constants = new Map<string, TypeScript.Expression | null>()
  const stateInits = new Map<string, TypeScript.Expression | null>()

  const bind = (
    table: Map<string, TypeScript.Expression | null>,
    name: string,
    value: TypeScript.Expression | undefined
  ) => {
    table.set(name, table.has(name) || !value ? null : value)
  }

  const isUseState = (node: TypeScript.Expression): boolean => {
    if (!ts.isCallExpression(node)) return false
    const callee = node.expression
    return (
      (ts.isIdentifier(callee) && callee.text === "useState") ||
      (ts.isPropertyAccessExpression(callee) && callee.name.text === "useState")
    )
  }

  const collect = (node: TypeScript.Node): void => {
    if (ts.isVariableDeclaration(node) && node.initializer) {
      if (ts.isIdentifier(node.name)) {
        bind(constants, node.name.text, node.initializer)
      } else if (
        ts.isArrayBindingPattern(node.name) &&
        isUseState(node.initializer)
      ) {
        const held = node.name.elements[0]
        const initial = (node.initializer as TypeScript.CallExpression)
          .arguments[0]
        if (held && ts.isBindingElement(held) && ts.isIdentifier(held.name)) {
          bind(stateInits, held.name.text, initial)
        }
      }
    }
    ts.forEachChild(node, collect)
  }
  collect(file)

  /** A number the source states outright, following `const` names one hop. */
  const numberOf = (
    node: TypeScript.Expression | undefined,
    seen: Set<string> = new Set()
  ): number | null => {
    if (!node) return null
    if (ts.isParenthesizedExpression(node))
      return numberOf(node.expression, seen)
    if (ts.isNumericLiteral(node)) return Number(node.text)
    if (
      ts.isPrefixUnaryExpression(node) &&
      node.operator === ts.SyntaxKind.MinusToken
    ) {
      const inner = numberOf(node.operand, seen)
      return inner === null ? null : -inner
    }
    if (ts.isIdentifier(node)) {
      if (seen.has(node.text)) return null
      seen.add(node.text)
      return numberOf(constants.get(node.text) ?? undefined, seen)
    }
    return null
  }

  /** What the control holds on first render. */
  const openingValue = (
    node: TypeScript.Expression | undefined
  ): number | null => {
    if (node && ts.isIdentifier(node) && stateInits.has(node.text)) {
      return numberOf(stateInits.get(node.text) ?? undefined)
    }
    return numberOf(node)
  }

  const problems: ArtifactProblem[] = []

  const attributes = (
    node: TypeScript.JsxOpeningElement | TypeScript.JsxSelfClosingElement
  ) => {
    const found = new Map<string, TypeScript.JsxAttributeValue>()
    for (const property of node.attributes.properties) {
      if (!ts.isJsxAttribute(property) || !ts.isIdentifier(property.name)) {
        continue
      }
      if (property.initializer)
        found.set(property.name.text, property.initializer)
    }
    return found
  }

  const expressionOf = (
    value: TypeScript.JsxAttributeValue | undefined
  ): TypeScript.Expression | undefined =>
    value && ts.isJsxExpression(value) ? value.expression : undefined

  const check = (node: TypeScript.Node): void => {
    if (
      (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) &&
      node.tagName.getText(file) === "Slider"
    ) {
      const attrs = attributes(node)
      const value = openingValue(expressionOf(attrs.get("value")))
      const min = numberOf(expressionOf(attrs.get("min")))
      const max = numberOf(expressionOf(attrs.get("max")))

      const end =
        value === null || value === undefined
          ? null
          : value === min
            ? "minimum"
            : value === max
              ? "maximum"
              : null

      if (end) {
        const label = attrs.get("label")
        const named =
          label && ts.isStringLiteral(label)
            ? ` "${label.text}"`
            : label &&
                ts.isJsxExpression(label) &&
                label.expression &&
                ts.isStringLiteral(label.expression)
              ? ` "${label.expression.text}"`
              : ""
        problems.push({
          line:
            file.getLineAndCharacterOfPosition(node.getStart(file)).line + 1,
          message:
            `Slider${named} opens at ${value}, its own ${end} — the one ` +
            `starting value with nothing to drag towards. Open it inside its ` +
            `range: the middle, or the case the caption discusses when that ` +
            `case is not itself an end. See "Open somewhere worth looking ` +
            `at" in the guide.`,
        })
      }
    }
    ts.forEachChild(node, check)
  }
  check(file)

  return problems
}
