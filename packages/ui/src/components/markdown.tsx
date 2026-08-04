import { code } from "@streamdown/code"
import { createMathPlugin } from "@streamdown/math"
import { Streamdown } from "streamdown"
import type { StreamdownProps } from "streamdown"

import { MarkdownImage } from "@workspace/ui/components/image-lightbox"
import { normalizeDisplayMath } from "@workspace/ui/lib/math"
import { cn } from "@workspace/ui/lib/utils"

// $...$ inline math — lesson content is formula-heavy, so single-dollar is worth
// it, and it is off by default. Without this every inline formula in a physics
// lesson renders as literal `\text{m}`.
const math = createMathPlugin({ singleDollarTextMath: true })

const plugins = { code, math }

const components: StreamdownProps["components"] = {
  h1: ({ children }) => (
    <h1 className="mt-6 mb-3 text-lg font-semibold tracking-tight first:mt-0">
      {children}
    </h1>
  ),
  h2: ({ children }) => (
    <h2 className="mt-6 mb-2 text-base font-semibold tracking-tight first:mt-0">
      {children}
    </h2>
  ),
  h3: ({ children }) => (
    <h3 className="mt-5 mb-2 text-sm font-semibold first:mt-0">{children}</h3>
  ),
  p: ({ children }) => <p className="my-3 first:mt-0 last:mb-0">{children}</p>,
  ul: ({ children }) => (
    <ul className="my-3 list-disc space-y-1.5 pl-5 first:mt-0 last:mb-0">
      {children}
    </ul>
  ),
  ol: ({ children }) => (
    <ol className="my-3 list-decimal space-y-1.5 pl-5 first:mt-0 last:mb-0">
      {children}
    </ol>
  ),
  li: ({ children }) => <li className="pl-1">{children}</li>,
  strong: ({ children }) => (
    <strong className="font-semibold">{children}</strong>
  ),
  blockquote: ({ children }) => (
    <blockquote className="my-4 border-l-2 border-foreground/20 py-0.5 pl-4 font-medium first:mt-0 last:mb-0">
      {children}
    </blockquote>
  ),
  inlineCode: ({ children }) => (
    <code className="rounded bg-foreground/[0.07] px-1.5 py-0.5 font-mono text-[0.9em]">
      {children}
    </code>
  ),
  a: ({ children, href }) => (
    <a
      href={href}
      target="_blank"
      rel="noreferrer"
      className="underline underline-offset-2"
    >
      {children}
    </a>
  ),
  img: ({ src, alt, title }) =>
    typeof src === "string" ? (
      <MarkdownImage src={src} alt={alt} title={title} />
    ) : null,
  hr: () => <hr className="my-5 border-border" />,
}

export function Markdown({ className, children, ...props }: StreamdownProps) {
  return (
    <Streamdown
      className={cn(
        "text-[0.9375rem] leading-7",
        // display equations: own line, centered, a touch larger, scrollable when wide
        "[&_.katex-display]:my-5 [&_.katex-display]:overflow-x-auto [&_.katex-display]:overflow-y-hidden [&_.katex-display]:py-1 [&_.katex-display]:text-center [&_.katex-display]:text-[1.15em]",
        // Streamdown emits one span per code line with no newline between them,
        // and only makes them blocks when line numbers are on. Without this every
        // block runs together on a single line — ASCII diagrams become unreadable.
        "[&_[data-streamdown=code-block-body]_code>span]:block",
        className
      )}
      plugins={plugins}
      components={components}
      lineNumbers={false}
      controls={{ code: { copy: false, download: false } }}
      {...props}
    >
      {children === undefined ? children : normalizeDisplayMath(children)}
    </Streamdown>
  )
}
