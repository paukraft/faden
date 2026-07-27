import { ArrowLeftIcon, PlugsConnectedIcon } from "@phosphor-icons/react"
import type { ComponentType } from "react"
import { Link } from "@tanstack/react-router"

import { cn } from "@workspace/ui/lib/utils"

/**
 * What settings there are.
 *
 * A list rather than a switch, because the point of the shell is that the next
 * one is a row here and a route file — nothing else moves.
 */
const sections: Array<{
  to: string
  label: string
  icon: ComponentType<{ className?: string; weight?: "bold" | "fill" }>
}> = [
  { to: "/settings/providers", label: "Providers", icon: PlugsConnectedIcon },
]

/**
 * Settings, alongside the conversation rather than on top of it.
 *
 * Its own route: connecting a provider is a detour with a browser round-trip in
 * the middle, and doing that in a sheet over a live lesson would put the thing
 * you are configuring behind the thing configuring it.
 */
export function SettingsShell({ children }: { children: React.ReactNode }) {
  return (
    <main className="h-svh overflow-y-auto">
      <div className="mx-auto w-full max-w-3xl px-6 py-8">
        <Link
          to="/"
          className="-ml-2 inline-flex h-7 items-center gap-1.5 rounded-lg px-2 text-xs font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
        >
          <ArrowLeftIcon weight="bold" className="size-3.5" />
          Back to the conversation
        </Link>

        <div className="mt-6 flex flex-col gap-8 md:flex-row md:gap-10">
          <nav className="flex gap-1 md:w-40 md:shrink-0 md:flex-col">
            {sections.map((section) => (
              <Link
                key={section.to}
                to={section.to}
                className="flex h-7 items-center gap-2 rounded-lg px-2 text-sm text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
                activeProps={{
                  className: cn("bg-accent font-medium text-foreground"),
                }}
              >
                <section.icon className="size-3.5" />
                {section.label}
              </Link>
            ))}
          </nav>

          <div className="min-w-0 flex-1 pb-16">{children}</div>
        </div>
      </div>
    </main>
  )
}
