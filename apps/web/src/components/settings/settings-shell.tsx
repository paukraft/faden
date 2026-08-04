import {
  PlugsConnectedIcon,
  ReceiptIcon,
  UserIcon,
} from "@phosphor-icons/react"
import type { ComponentType } from "react"
import { Link } from "@tanstack/react-router"

import { PageShell } from "@/components/page-shell"
import { cn } from "@workspace/ui/lib/utils"

/**
 * What settings there are, in the order they are read in.
 *
 * A list rather than a switch, because the point of the shell is that the next
 * one is a row here and a route file — nothing else moves. Exported because
 * `/settings` itself has no page: it sends you to the first row, so the order
 * here is the whole of what decides where opening settings lands.
 *
 * `as const` keeps each `to` a literal, which is what lets the router check
 * both the links below and that redirect against the real route tree.
 */
export const SETTINGS_SECTIONS = [
  {
    to: "/settings/personalisation",
    label: "Personalisation",
    icon: UserIcon,
  },
  { to: "/settings/providers", label: "Providers", icon: PlugsConnectedIcon },
  // Under the providers, because it is what they charged for — and last,
  // because it is the only row here that changes nothing when you read it.
  { to: "/settings/usage", label: "Usage", icon: ReceiptIcon },
] as const satisfies ReadonlyArray<{
  to: string
  label: string
  icon: ComponentType<{ className?: string; weight?: "bold" | "fill" }>
}>

/**
 * Settings, alongside the conversation rather than on top of it.
 *
 * Its own route: connecting a provider is a detour with a browser round-trip in
 * the middle, and doing that in a sheet over a live lesson would put the thing
 * you are configuring behind the thing configuring it.
 */
export function SettingsShell({ children }: { children: React.ReactNode }) {
  return (
    <PageShell>
      {/* A column of sections beside the page, until a column of sections is
          most of the page — then it is a row above it, which is the same list
          spent on the axis there is room on. */}
      <div className="flex flex-col gap-6 md:flex-row md:gap-10">
        <nav className="-mx-4 no-scrollbar flex gap-1 overflow-x-auto px-4 md:mx-0 md:w-40 md:shrink-0 md:flex-col md:overflow-visible md:px-0">
          {SETTINGS_SECTIONS.map((section) => (
            <Link
              key={section.to}
              to={section.to}
              className="flex h-7 shrink-0 items-center gap-2 rounded-lg px-2 text-sm text-muted-foreground transition-colors hover:bg-accent hover:text-foreground pointer-coarse:h-9"
              activeProps={{
                className: cn("bg-accent font-medium text-foreground"),
              }}
            >
              <section.icon className="size-3.5" />
              {section.label}
            </Link>
          ))}
        </nav>

        <div className="min-w-0 flex-1">{children}</div>
      </div>
    </PageShell>
  )
}
