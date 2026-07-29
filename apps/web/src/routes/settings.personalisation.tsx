import { createFileRoute } from "@tanstack/react-router"

import { PersonalisationSettings } from "@/components/settings/personalisation-settings"

export const Route = createFileRoute("/settings/personalisation")({
  component: PersonalisationSettings,
})
