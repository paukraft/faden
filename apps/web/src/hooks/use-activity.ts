import { useCallback, useEffect, useRef, useState } from "react"

import type { ThreadEvent } from "@workspace/contracts"

import type { Activity } from "@/lib/activity"
import { describeActivity } from "@/lib/activity"

/** A line beside the orb, on its way in, up, or out. */
export interface ActivityNote extends Activity {
  id: number
  /** Its time is up; it stays in the list only long enough to leave. */
  leaving: boolean
}

/** How long a line stays legible before it starts to go. */
const LIFETIME_MS = 4000
/** Matches the exit animation in the orb; a short overrun only delays a splice. */
const EXIT_MS = 300
/**
 * Three at once. Writing a figure fires file tools faster than anyone reads, and
 * a column that grows with them stops being a glance and starts being a log.
 */
const VISIBLE = 3

export interface ActivityHandle {
  notes: ActivityNote[]
  /** Offer an event; only the ones worth a phrase leave anything behind. */
  observe: (event: ThreadEvent) => void
  /** Drop everything — the turn ended, or a different one is starting. */
  reset: () => void
}

/**
 * The running commentary beside the orb.
 *
 * Deliberately not part of the topic projection: this is the only state in the
 * app that is about *when the learner is looking* rather than about what
 * happened. Replaying it would be wrong — a reconnect must not scroll four
 * minutes of finished tool calls past someone — so it is fed live and kept here,
 * where nothing persists it and nothing replays it.
 */
export function useActivity(): ActivityHandle {
  const [notes, setNotes] = useState<ActivityNote[]>([])
  const timers = useRef(new Set<ReturnType<typeof setTimeout>>())
  const lastId = useRef(0)

  const after = useCallback((ms: number, run: () => void) => {
    const timer = setTimeout(() => {
      timers.current.delete(timer)
      run()
    }, ms)
    timers.current.add(timer)
  }, [])

  const retire = useCallback(
    (ids: ReadonlySet<number>) => {
      setNotes((current) =>
        current.map((note) =>
          ids.has(note.id) ? { ...note, leaving: true } : note
        )
      )
      after(EXIT_MS, () =>
        setNotes((current) => current.filter((note) => !ids.has(note.id)))
      )
    },
    [after]
  )

  const observe = useCallback(
    (event: ThreadEvent) => {
      const activity = describeActivity(event)
      if (!activity) return

      const id = ++lastId.current
      setNotes((current) => {
        // The same phrase twice running is one thing happening twice — a page
        // after a page, a file after a file — and reads as a stutter. Let the
        // one already up stand instead.
        if (current.at(-1)?.text === activity.text) return current
        return [...current, { ...activity, id, leaving: false }]
      })
      // A lasting line has no clock of its own; what ends it is the next line.
      if (!activity.lasting) after(LIFETIME_MS, () => retire(new Set([id])))
    },
    [after, retire]
  )

  // The cap and the lasting lines, enforced after the fact rather than inside
  // the update: marking a note as leaving schedules its removal, and scheduling
  // from a state updater runs it twice under strict mode.
  useEffect(() => {
    const live = notes.filter((note) => !note.leaving)
    const done = live.filter(
      (note, index) =>
        index < live.length - VISIBLE ||
        (note.lasting && index < live.length - 1)
    )
    if (done.length > 0) retire(new Set(done.map((note) => note.id)))
  }, [notes, retire])

  const reset = useCallback(() => {
    for (const timer of timers.current) clearTimeout(timer)
    timers.current.clear()
    setNotes([])
  }, [])

  useEffect(() => {
    const pending = timers.current
    return () => {
      for (const timer of pending) clearTimeout(timer)
      pending.clear()
    }
  }, [])

  return { notes, observe, reset }
}
