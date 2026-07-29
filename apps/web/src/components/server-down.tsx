/**
 * The server runs on your own machine, so "unreachable" almost always means it
 * is not started — worth saying, rather than showing an empty app.
 *
 * The whole window rather than a page inside the frame: with no topic list
 * there is nothing for the sidebar to be, and a frame around this would be the
 * app pretending it is still working.
 */
export function ServerDown({ message }: { message: string }) {
  return (
    <main className="mx-auto flex h-svh max-w-md flex-col justify-center gap-2 p-6">
      <h1 className="text-sm font-semibold">Can't reach the Faden server</h1>
      <p className="text-sm text-pretty text-muted-foreground">
        Start it with{" "}
        <code className="rounded bg-muted px-1 py-0.5">bun run dev</code> in{" "}
        <code className="rounded bg-muted px-1 py-0.5">apps/server</code>.
      </p>
      <p className="text-xs text-muted-foreground/70">{message}</p>
    </main>
  )
}
