import { createFileRoute, redirect } from "@tanstack/react-router"

/** Settings opens on the one that decides whether anything works at all. */
export const Route = createFileRoute("/settings/")({
  beforeLoad: () => {
    throw redirect({ to: "/settings/providers" })
  },
})
