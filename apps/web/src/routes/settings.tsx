import { Outlet, createFileRoute } from "@tanstack/react-router"

import { SettingsShell } from "@/components/settings/settings-shell"

// The deepest match's title wins, so this covers every settings page and the
// conversation's own title, written from the topic, never has to contend with it.
export const Route = createFileRoute("/settings")({
  head: () => ({ meta: [{ title: "Settings · Faden" }] }),
  component: Settings,
})

function Settings() {
  return (
    <SettingsShell>
      <Outlet />
    </SettingsShell>
  )
}
