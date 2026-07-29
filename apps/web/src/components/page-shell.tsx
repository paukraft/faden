/**
 * A page beside the conversation rather than a sheet over it.
 *
 * Settings and the library are the things here that are neither a lesson nor a
 * document: machinery, with keys to paste and shelves to search and their own
 * second level, so they get the screen. Anything that is read in a minute and
 * put away — the Passport — opens over what you were doing instead.
 *
 * No way back of its own: the sidebar is there on these pages like everywhere
 * else, and a row saying "Home" under a panel already holding the mark would be
 * the app offering the same door twice.
 */
export function PageShell({ children }: { children: React.ReactNode }) {
  return (
    <div
      className="flex-1 overflow-y-auto"
      // Clear of the app's own controls where they are floating over the page,
      // and of nothing where the sidebar is holding them: the frame publishes
      // how much room that takes, so this keeps the same distance the
      // conversation dissolves itself over.
      style={{
        paddingTop: "calc(env(safe-area-inset-top) + var(--head-fade))",
      }}
    >
      <div
        className="mx-auto w-full max-w-3xl px-4 py-6 sm:px-6 sm:py-8"
        style={{ paddingBottom: "calc(env(safe-area-inset-bottom) + 4rem)" }}
      >
        {children}
      </div>
    </div>
  )
}
