import { createFileRoute, redirect } from "@tanstack/react-router"

import { SETTINGS_SECTIONS } from "@/components/settings/settings-shell"

/** Settings opens on the first row of its own list, wherever that list moves. */
export const Route = createFileRoute("/settings/")({
  beforeLoad: () => {
    throw redirect({ to: SETTINGS_SECTIONS[0].to })
  },
})
