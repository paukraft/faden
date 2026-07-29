/**
 * The shapes the app takes, named once.
 *
 * Not a ladder of sizes: each of these is a question about whether a particular
 * arrangement still works, asked of the thing that decides it. A phone gets its
 * own chrome because it has no sidebar to hang anything on; the artifact docks
 * when — and only when — docking it would still leave a column worth reading in.
 * Anything gated on one of these has to be safe to render as "false" for the
 * first frame, because the server has no viewport to answer with.
 */

/**
 * No room for a second thing on screen: the sidebar is a sheet, and the app's
 * own controls have to float over the conversation because nothing else is
 * holding them.
 *
 * Written in pixels rather than rem, and to the same 768 the sidebar primitive
 * switches at, because the two have to change on the same pixel: half a pixel
 * of disagreement is a frame with the navigation in a sheet and the app still
 * expecting a sidebar to be holding its controls.
 */
export const COMPACT_QUERY = "(max-width: 767.98px)"

/**
 * Enough width that a docked artifact and the conversation can both be read.
 *
 * The sum is what sets it: the sidebar takes 17.5rem, the panel up to 30vw, and
 * the conversation needs something like 34rem left over before its lines get
 * short enough to fight the prose. Below this the panel is still reachable —
 * full size, over the app — it simply stops trying to sit beside anything.
 */
export const DOCK_QUERY = "(min-width: 80rem)"

/**
 * Landscape on a phone, or a window someone has squashed. The composer's run-up
 * — the dissolve above it and the gap under that — is most of the screen here,
 * so it is spent differently rather than kept at a size chosen for a laptop.
 */
export const SHORT_QUERY = "(max-height: 34rem)"

/** Widened so a 28px control still answers to a fingertip. */
export const hitArea =
  "relative after:absolute after:-inset-2 after:content-[''] after:rounded-[inherit]"
