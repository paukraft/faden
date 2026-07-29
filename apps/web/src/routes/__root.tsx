import {
  HeadContent,
  Outlet,
  Scripts,
  createRootRoute,
} from "@tanstack/react-router"

import { AppShell } from "@/components/app-shell"
import { useDocumentTitle } from "@/hooks/use-document-title"
import { useThemeShortcut } from "@/hooks/use-theme-shortcut"
import { TopicsProvider } from "@/hooks/use-topics"
import { themeInitScript } from "@/lib/theme"
import appCss from "@workspace/ui/globals.css?url"

export const Route = createRootRoute({
  head: () => ({
    meta: [
      {
        charSet: "utf-8",
      },
      {
        name: "viewport",
        // viewport-fit=cover, because this is installable: in standalone the
        // window is the whole screen, notch and home indicator included, and
        // the app has to be told that before `env(safe-area-inset-*)` reports
        // anything but zero.
        content: "width=device-width, initial-scale=1, viewport-fit=cover",
      },
      {
        title: "Faden",
      },
      {
        name: "theme-color",
        content: "#141414",
      },
      {
        property: "og:title",
        content: "Faden",
      },
      {
        property: "og:type",
        content: "website",
      },
      {
        property: "og:image",
        content: "/og-image-on-light.png",
      },
      {
        name: "twitter:card",
        content: "summary_large_image",
      },
    ],
    links: [
      {
        rel: "stylesheet",
        href: appCss,
      },
      /*
       * A tab sits in browser chrome, which follows the system theme rather than
       * this app's toggle — so unlike everywhere else, `prefers-color-scheme` is
       * the right signal here, and the plate that contrasts with the chrome wins.
       *
       * The .ico carries no such mechanism and stays a single dark-plate file: it
       * is the fallback for browsers that ignore `image/svg+xml`, and for the
       * bare /favicon.ico that bookmarks and history entries request directly.
       */
      {
        rel: "icon",
        type: "image/svg+xml",
        href: "/logo-on-light.svg",
        media: "(prefers-color-scheme: light)",
      },
      {
        rel: "icon",
        type: "image/svg+xml",
        href: "/logo-on-dark.svg",
        media: "(prefers-color-scheme: dark)",
      },
      {
        rel: "icon",
        sizes: "48x48",
        href: "/favicon.ico",
      },
      {
        rel: "apple-touch-icon",
        href: "/apple-touch-icon.png",
      },
      {
        rel: "manifest",
        href: "/manifest.json",
      },
    ],
  }),
  notFoundComponent: NotFound,
  shellComponent: RootDocument,
  component: RootLayout,
})

/**
 * Everything every page is inside, mounted once.
 *
 * The topic list and the frame made of it belong above the router rather than
 * to any page in it: a sidebar that each page put up for itself would be taken
 * down and built again on every navigation, which is a list that blinks empty
 * on the way between two pages it is identical on.
 */
function RootLayout() {
  return (
    <TopicsProvider>
      <AppShell>
        <Outlet />
      </AppShell>
    </TopicsProvider>
  )
}

function NotFound() {
  useDocumentTitle("Not found")

  return (
    <main className="container mx-auto p-4 pt-16">
      <h1>404</h1>
      <p>The requested page could not be found.</p>
    </main>
  )
}

function RootDocument({ children }: { children: React.ReactNode }) {
  useThemeShortcut()

  return (
    <html lang="en">
      <head>
        <HeadContent />
        <script dangerouslySetInnerHTML={{ __html: themeInitScript }} />
      </head>
      <body>
        {children}
        <Scripts />
      </body>
    </html>
  )
}
