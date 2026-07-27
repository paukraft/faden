import katex from "katex"
// The stylesheet comes from @workspace/ui/globals.css.
import { useMemo } from "react"

/**
 * Rendered TeX. Formulas are the whole point in most of these topics, so they
 * should look like formulas rather than like monospaced ASCII.
 */
export function Tex({
  children,
  block = false,
}: {
  children: string
  block?: boolean
}) {
  const html = useMemo(() => {
    try {
      return katex.renderToString(children, {
        displayMode: block,
        // Render what it can rather than blanking the artifact on a typo.
        throwOnError: false,
      })
    } catch {
      return children
    }
  }, [children, block])

  return (
    <span
      className={block ? "my-2 block" : undefined}
      dangerouslySetInnerHTML={{ __html: html }}
    />
  )
}
