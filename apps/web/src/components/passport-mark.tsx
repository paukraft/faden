import { useId } from "react"

import { cn } from "@workspace/ui/lib/utils"

/** The Faden thread, cropped to its artwork — see `logo.tsx`. */
const THREAD =
  "M807.386 416.582C772.493 356.438 705.556 290 594.47 290C469.141 290 362.327 383.013 362.327 510.994C362.327 562.745 382.266 606.804 409.325 650.863C369.448 679.536 328.858 706.811 269.042 706.811C240.559 706.811 219.196 701.216 190 691.425L209.227 748.771C227.029 752.967 247.68 757.164 268.33 757.164C326.01 757.164 372.296 738.98 434.248 688.628C469.853 734.784 518.276 783.039 584.5 790.732C650.725 794.928 706.269 749.471 706.269 678.837C706.269 621.49 658.558 575.333 598.742 570.438C549.608 567.641 508.306 586.523 451.339 621.49C434.248 593.516 406.477 552.954 410.037 498.405C414.31 417.281 476.974 341.752 577.379 336.856C655.71 334.059 716.95 371.824 759.676 430.569L763.948 437.562C752.555 446.654 740.449 466.235 740.449 488.614C739.025 529.176 768.933 566.941 813.083 569.739C848.687 571.137 888.565 545.961 889.989 498.405C890.701 456.444 857.233 416.582 807.386 416.582ZM589.485 615.196C629.362 615.196 659.27 641.072 659.27 678.137C659.27 708.209 634.347 741.079 588.773 741.079C547.471 741.079 511.867 712.405 474.838 663.451C506.882 642.471 544.623 617.294 589.485 615.196ZM813.795 523.582C800.265 522.882 784.599 510.994 785.311 494.209C784.599 480.922 797.417 464.837 813.795 465.536C825.9 464.837 840.854 475.327 841.566 494.209C840.854 510.294 828.749 523.582 813.795 523.582Z"

/** 701×501 of artwork, laid into the card's interior. */
const THREAD_FIT = "translate(2.7 4.2) scale(0.015121) translate(-190 -290)"

/**
 * The Knowledge Passport mark: the Faden thread, on a card.
 *
 * Not a new emblem. The thread is already what this app signs its work with,
 * and the Passport is the one document that carries it between subjects — so
 * the mark is the existing logo issued as a card, which is what a passport
 * actually is.
 *
 * Then the thing every real document has and no icon set ships: foil. A band of
 * colour sweeps the strokes every few seconds, masked to the artwork so the
 * chroma only ever lands on the lines themselves. It is the one place in an
 * otherwise achromatic interface where colour appears at all, which is what
 * makes the row read as *yours* at a glance rather than as another setting.
 *
 * Slow and rare on purpose: an icon that shimmers constantly in a sidebar you
 * sit in for an hour is a fault, not a flourish. Hovering the row runs it once
 * immediately — see `globals.css`. Under `prefers-reduced-motion` the foil is
 * simply still.
 */
export function PassportMark({ className }: { className?: string }) {
  const id = useId()
  const mask = `passport-mask-${id}`
  const foil = `passport-foil-${id}`

  // Drawn twice: once in ink, once as the mask the foil is painted through.
  const glyph = (stroke: string) => (
    <>
      <rect
        x="1.5"
        y="2.9"
        width="13"
        height="10.2"
        rx="1.7"
        fill="none"
        stroke={stroke}
        strokeWidth="1.1"
      />
      <path d={THREAD} transform={THREAD_FIT} fill={stroke} />
    </>
  )

  return (
    <svg
      viewBox="0 0 16 16"
      role="img"
      aria-hidden="true"
      className={cn("passport-mark", className)}
    >
      <defs>
        <mask id={mask}>{glyph("#fff")}</mask>
        <linearGradient id={foil} x1="0" y1="0" x2="1" y2="0.35">
          <stop offset="0%" stopColor="oklch(0.72 0.15 220)" stopOpacity="0" />
          <stop
            offset="30%"
            stopColor="oklch(0.72 0.15 220)"
            stopOpacity="0.75"
          />
          <stop offset="50%" stopColor="oklch(0.95 0.06 160)" stopOpacity="1" />
          <stop
            offset="70%"
            stopColor="oklch(0.68 0.19 305)"
            stopOpacity="0.8"
          />
          <stop
            offset="100%"
            stopColor="oklch(0.68 0.19 305)"
            stopOpacity="0"
          />
        </linearGradient>
      </defs>

      {glyph("currentColor")}

      <g mask={`url(#${mask})`}>
        <rect
          className="passport-mark-foil"
          x="-18"
          y="-2"
          width="18"
          height="20"
          fill={`url(#${foil})`}
        />
      </g>
    </svg>
  )
}
