import { Outlet, createFileRoute } from "@tanstack/react-router"

import { SettingsShell } from "@/components/settings/settings-shell"

export const Route = createFileRoute("/settings")({ component: Settings })

function Settings() {
  return (
    <SettingsShell>
      <Outlet />
    </SettingsShell>
  )
}
