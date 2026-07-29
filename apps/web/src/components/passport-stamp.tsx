import { useId } from "react"

/**
 * Inks a stamp gets pressed in. Not brand colours — the four an immigration desk
 * actually has on it.
 */
const INKS = [
  "oklch(0.44 0.15 295)",
  "oklch(0.44 0.12 240)",
  "oklch(0.47 0.16 28)",
  "oklch(0.42 0.11 158)",
]

/** Nobody lines a stamp up with the page. */
const ANGLES = [-7, 4.5, -2.5, 8, -5]

/** And nobody presses it in a straight row either. */
const DROPS = [0, 10, 3, 14, 6]

/**
 * Two lines at most, broken where a hand-cut die would break it.
 *
 * A stamp has a fixed face and the name has to fit it, so long names get set
 * smaller and split rather than clipped — which is what the real ones do, and
 * why half the stamps in a passport are slightly squashed.
 */
function faceLines(title: string): { lines: string[]; size: number } {
  const words = title.toUpperCase().split(/\s+/).filter(Boolean)
  if (title.length <= 11) return { lines: [title.toUpperCase()], size: 11 }

  const lines: string[] = []
  for (const word of words) {
    const open = lines.at(-1)
    if (open && `${open} ${word}`.length <= 13)
      lines[lines.length - 1] = `${open} ${word}`
    else lines.push(word)
  }

  // Three lines will not fit the band, so anything past two is folded back in
  // and left to the glyph squeeze.
  const folded =
    lines.length > 2 ? [lines[0] ?? "", lines.slice(1).join(" ")] : lines
  const longest = Math.max(...folded.map((line) => line.length))
  return { lines: folded, size: longest > 13 ? 6.6 : longest > 10 ? 8 : 9.2 }
}

/**
 * One entry stamp, pressed.
 *
 * Rubber on an ink pad on paper: the die never lands flat, so the edge is
 * ragged and the coverage is patchy. Both come from the same filter — a fine
 * turbulence displacing the geometry for the ragged edge, and a coarse one
 * knocked out of it for the places the pad had no ink left. Which is the whole
 * difference between a stamp and a rounded rectangle with a border on it.
 *
 * Then `multiply`, because ink soaks into paper rather than sitting on it, and
 * the guilloché underneath has to keep showing through.
 */
export function Stamp({
  title,
  caption,
  index,
}: {
  title: string
  caption: string
  index: number
}) {
  const id = useId()
  const ink = `stamp-ink-${id}`
  const top = `stamp-top-${id}`
  const bottom = `stamp-bottom-${id}`
  const seed = index * 13 + 3

  const { lines, size } = faceLines(title)

  return (
    <svg
      viewBox="0 0 120 120"
      role="img"
      aria-label={`${title}, ${caption}`}
      className="passport-stamp -ml-3 size-24 shrink-0 first:ml-0 sm:size-28"
      style={{
        color: INKS[index % INKS.length],
        rotate: `${ANGLES[index % ANGLES.length]}deg`,
        marginTop: DROPS[index % DROPS.length],
      }}
    >
      <defs>
        <filter
          id={ink}
          x="-18%"
          y="-18%"
          width="136%"
          height="136%"
          colorInterpolationFilters="sRGB"
        >
          {/* The die does not land flat. */}
          <feTurbulence
            type="fractalNoise"
            baseFrequency="0.7"
            numOctaves="3"
            seed={seed}
            result="fuzz"
          />
          <feDisplacementMap
            in="SourceGraphic"
            in2="fuzz"
            scale="1.35"
            xChannelSelector="R"
            yChannelSelector="G"
            result="ragged"
          />
          {/* And the pad does not ink it evenly. */}
          <feTurbulence
            type="fractalNoise"
            baseFrequency="0.065"
            numOctaves="2"
            seed={seed + 11}
            result="pad"
          />
          <feColorMatrix
            in="pad"
            type="matrix"
            values="0 0 0 0 0
                    0 0 0 0 0
                    0 0 0 0 0
                    0 0 0 1.9 -0.34"
            result="coverage"
          />
          <feComposite in="ragged" in2="coverage" operator="in" />
        </filter>

        <path id={top} d="M 17 62 A 43 43 0 0 1 103 62" fill="none" />
        <path id={bottom} d="M 26 62 A 34 34 0 0 0 94 62" fill="none" />
      </defs>

      <g filter={`url(#${ink})`}>
        <g fill="none" stroke="currentColor">
          <circle cx="60" cy="60" r="54" strokeWidth="2.8" />
          <circle cx="60" cy="60" r="46.5" strokeWidth="1" />
          <path d="M16 47.5 H104 M16 76.5 H104" strokeWidth="1" />
        </g>

        <g fill="currentColor" fontWeight="700">
          <text fontSize="8.4" letterSpacing="2.4">
            <textPath href={`#${top}`} startOffset="50%" textAnchor="middle">
              FADEN
            </textPath>
          </text>

          {lines.map((line, row) => (
            <text
              key={line}
              x="60"
              y={lines.length === 1 ? 65 : 59.5 + row * 11}
              textAnchor="middle"
              fontSize={size}
              letterSpacing="0.6"
            >
              {line}
            </text>
          ))}

          <text fontSize="7.2" letterSpacing="1.6">
            <textPath href={`#${bottom}`} startOffset="50%" textAnchor="middle">
              {caption}
            </textPath>
          </text>
        </g>
      </g>
    </svg>
  )
}
