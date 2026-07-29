import type { Icon } from "@phosphor-icons/react"
import {
  ArrowElbowDownRightIcon,
  ArrowRightIcon,
  BarbellIcon,
  CheckCircleIcon,
  ClockCounterClockwiseIcon,
  ExamIcon,
  EyeIcon,
  GlobeIcon,
  ListChecksIcon,
  MagnifyingGlassIcon,
  PencilSimpleIcon,
  QuotesIcon,
  ShapesIcon,
} from "@phosphor-icons/react"
import { ThinkingOrb } from "thinking-orbs"

import type { ActivityNote } from "@/hooks/use-activity"
import type { ActivityKind } from "@/lib/activity"
import { useThemeMode } from "@/hooks/use-theme-mode"
import { cn } from "@workspace/ui/lib/utils"

/** The orb's own size, and the height the whole strip is pinned to. */
const SIZE = 64

/**
 * The mark on each line.
 *
 * Kept here rather than beside the words, because it is a rendering choice and
 * the phrases are a pure function anyone can test without React. Reused where
 * the app already has a meaning for one: a detour wears the same elbow arrow the
 * sidebar gives it, a check the same exam the composer offers.
 */
const ICONS: Record<ActivityKind, Icon> = {
  teach: ArrowRightIcon,
  check: ExamIcon,
  mark: CheckCircleIcon,
  drill: BarbellIcon,
  tangent: ArrowElbowDownRightIcon,
  plan: ListChecksIcon,
  write: PencilSimpleIcon,
  watch: EyeIcon,
  search: MagnifyingGlassIcon,
  read: GlobeIcon,
  recall: ClockCounterClockwiseIcon,
  cite: QuotesIcon,
  figure: ShapesIcon,
}

/**
 * What the tutor is doing while it isn't talking.
 *
 * Most tool calls are bookkeeping and their effects speak for themselves — the
 * pointer moves, the panel opens. Writing an artifact does not: it is a minute
 * of real work with nothing on screen, and silence reads as a hung app. So the
 * reply box opens with this turning in it, and keeps it under the prose until
 * the turn ends.
 *
 * Beside it, what it is doing right now, a line at a time — searching, planning,
 * building a figure. A turning orb says only "still alive"; the lines are the
 * difference between waiting on a process and watching someone work.
 *
 * The mode is handed over rather than left to the orb's own detection: nothing
 * on this page's root says "light", so its fallback is the OS preference, which
 * paints pale dots onto a pale page whenever the two disagree.
 */
export function WorkingOrb({ notes = [] }: { notes?: ActivityNote[] }) {
  const mode = useThemeMode()

  return (
    // Fixed height, and the notes float over it rather than sitting in the
    // layout: this block is the last thing in the stream, and a column that
    // grew and shrank with them would walk the whole conversation up and down
    // while someone is reading it.
    <div className="relative" style={{ height: SIZE }}>
      <ThinkingOrb state="working" size={SIZE} theme={mode} />

      <ul
        aria-live="polite"
        // Anchored half a line below the orb's midline, so the newest line —
        // the thing actually being done — reads as level with the orb, and the
        // ones ageing out of it stack upward from there. Bottom-anchored rather
        // than centred as a block: centring the stack would slide the line
        // someone is reading upward every time another arrived.
        className={cn(
          "pointer-events-none absolute right-0 bottom-1/2 flex translate-y-2 flex-col gap-1",
          // A fixed 16px row is what makes that half-line exact.
          "text-[0.8125rem] leading-4 text-muted-foreground"
        )}
        style={{ left: SIZE + 8 }}
      >
        {notes.map((note, index) => {
          const Mark = ICONS[note.kind]

          return (
            <li
              key={note.id}
              className={cn(
                "flex items-center gap-1.5",
                "transition-opacity duration-300 ease-out motion-reduce:transition-none",
                note.leaving
                  ? "animate-out duration-300 ease-out fill-mode-forwards fade-out slide-out-to-top-1"
                  : "animate-in duration-200 ease-out fade-in slide-in-from-bottom-1",
                "motion-reduce:animate-none"
              )}
              // Older lines are still readable but plainly past — the newest is
              // the one being done, and it should be the one the eye lands on.
              style={{ opacity: depth(notes, index) }}
            >
              <Mark className="size-3.5 shrink-0" aria-hidden />
              <span className="truncate">{note.text}</span>
            </li>
          )
        })}
      </ul>
    </div>
  )
}

/**
 * How present a line is, by how many live ones came after it.
 *
 * Counted over the ones still standing rather than over the array, so a line on
 * its way out does not brighten the ones above it as it goes — and a leaving
 * line keeps whatever it had, because the exit animation fades from the value
 * computed here rather than from full.
 */
function depth(notes: ActivityNote[], index: number): number {
  const newer = notes
    .slice(index + 1)
    .filter((candidate) => !candidate.leaving).length

  return newer === 0 ? 1 : newer === 1 ? 0.55 : 0.3
}
