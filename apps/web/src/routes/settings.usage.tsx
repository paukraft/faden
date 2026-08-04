import { createFileRoute } from "@tanstack/react-router"

import { UsageSettings } from "@/components/settings/usage-settings"

export const Route = createFileRoute("/settings/usage")({
  component: UsageSettings,
})
