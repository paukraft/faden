import { StrictMode, Suspense, lazy, type ComponentType } from "react"
import { createRoot } from "react-dom/client"
import { ArtifactLoader } from "@workspace/ui/components/artifact-loader"
import "./styles.css"

/**
 * Artifacts are files, and the route table is derived from them.
 *
 * `<tree>/<topic>/<slug>/v<n>.tsx` becomes `/a/<topic>/<slug>/v<n>`. The agent
 * creates an artifact by writing a file — no registration step, no build, and
 * Vite hot-reloads it. Versions are separate files precisely so an older
 * message keeps rendering what it rendered at the time: a revision writes
 * `v2.tsx` and never touches `v1.tsx`.
 *
 * Two trees, one route space. `base/` ships with Faden and is in version
 * control; `instance/` is what this installation has taught and is not. They
 * cannot collide: the topic directories under `base/` are reserved names, and
 * no learner's topic is given one.
 */
const modules = {
  ...import.meta.glob<{ default: ComponentType }>("./base/*/*/v*.tsx"),
  ...import.meta.glob<{ default: ComponentType }>("./instance/*/*/v*.tsx"),
}

/**
 * An embedded artifact has no access to the app's theme — different origin,
 * different document. So the host states it: once on the URL, so the first paint
 * already matches, and by postMessage afterwards, because reloading to pick up a
 * theme flip would throw away whatever the learner had set up.
 */
function followHostTheme() {
  const apply = (theme: string | null) =>
    document.documentElement.classList.toggle("dark", theme === "dark")

  apply(new URLSearchParams(window.location.search).get("theme"))

  window.addEventListener("message", (event: MessageEvent) => {
    const data = event.data as { type?: string; theme?: string } | null
    if (data?.type === "theme") apply(data.theme ?? null)
  })
}

followHostTheme()

/**
 * `_`-prefixed directories are shared components, not artifacts — a topic's
 * own `_shared/` and the instance-wide one. They are never routes, whatever
 * their file names happen to be.
 */
const ROUTE = /^\.\/(?:base|instance)\/(?!_)([^/]+)\/(?!_)([^/]+)\/(v\d+)\.tsx$/

export interface ArtifactRoute {
  topic: string
  slug: string
  version: string
  key: string
  load: () => Promise<{ default: ComponentType }>
}

export const routes: ArtifactRoute[] = Object.entries(modules)
  .map(([path, load]) => {
    const match = ROUTE.exec(path)
    if (!match) return null
    const [, topic, slug, version] = match as unknown as [
      string,
      string,
      string,
      string,
    ]
    return { topic, slug, version, key: `${topic}/${slug}/${version}`, load }
  })
  .filter((route): route is ArtifactRoute => route !== null)
  .sort((a, b) => a.key.localeCompare(b.key))

function currentKey(): string | null {
  // /a/<topic>/<slug>/v<n>, with `latest` resolving to the highest version.
  const parts = window.location.pathname.split("/").filter(Boolean)
  if (parts[0] !== "a" || parts.length < 3) return null
  const [, topic, slug, version] = parts as [string, string, string, string?]

  if (!version || version === "latest") {
    const candidates = routes
      .filter((r) => r.topic === topic && r.slug === slug)
      .sort(
        (a, b) =>
          Number.parseInt(a.version.slice(1), 10) -
          Number.parseInt(b.version.slice(1), 10)
      )
    return candidates.at(-1)?.key ?? null
  }
  return `${topic}/${slug}/${version}`
}

function Index() {
  return (
    <div className="mx-auto max-w-3xl p-6">
      <h1 className="mb-3 text-lg font-medium">Artifacts</h1>
      {routes.length === 0 ? (
        <p>
          None yet. Write <code>src/instance/&lt;topic&gt;/&lt;slug&gt;/v1.tsx</code>{" "}
          exporting a default component.
        </p>
      ) : (
        <ul className="list-disc pl-5">
          {routes.map((route) => (
            <li key={route.key}>
              <a className="underline" href={`/a/${route.key}`}>{route.key}</a>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

function NotFound({ requested }: { requested: string | null }) {
  return (
    <div className="mx-auto max-w-3xl p-6">
      <h1 className="mb-3 text-lg font-medium">No such artifact</h1>
      <p>
        Nothing is registered for <code>{requested ?? window.location.pathname}</code>.
      </p>
      <p>
        <a href="/">See what exists</a>
      </p>
    </div>
  )
}

const key = currentKey()
const route = key ? routes.find((r) => r.key === key) : null

/**
 * Only ever seen when an artifact is opened outside the chat — in the iframe the
 * host's title is the one on the tab. The slug is what exists to name it with,
 * so it is spelled back out as words.
 */
document.title = route
  ? `${route.slug.replace(/-/g, " ").replace(/^./, (c) => c.toUpperCase())} · Faden`
  : `${key ? "Not found" : "Artifacts"} · Faden`

const App = route
  ? lazy(route.load)
  : () => (key ? <NotFound requested={key} /> : <Index />)

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    {/* The same loader the panel is already showing, so the handoff from "frame
        connecting" to "artifact code arriving" is invisible. It needs an
        explicit height: nothing above #root has one, so `h-full` collapses and
        the orbit would sit at the top instead of centred. */}
    <Suspense fallback={<ArtifactLoader className="min-h-svh" />}>
      <App />
    </Suspense>
  </StrictMode>
)
