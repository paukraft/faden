import react from "@vitejs/plugin-react"
import tailwindcss from "@tailwindcss/vite"
import { fileURLToPath } from "node:url"
import { defineConfig } from "vite"

/**
 * The artifacts app runs on its own port on purpose.
 *
 * Artifacts are embedded in the chat as a plain cross-origin iframe, so a
 * runaway animation or a global-scope collision in one cannot reach the app
 * around it. That is crash isolation, not a sandbox — artifacts get the whole
 * platform, including network access.
 */
export default defineConfig({
  plugins: [tailwindcss(), react()],
  resolve: {
    alias: {
      "@kit": fileURLToPath(new URL("./src/kit/index.ts", import.meta.url)),
      // The tutor's own components, the ones a second topic wanted too. A
      // directory rather than a barrel: it writes files there itself, and an
      // index it has to remember to update is an index that goes stale.
      "@shared": fileURLToPath(new URL("./src/instance/_shared", import.meta.url)),
      "@": fileURLToPath(new URL("./src", import.meta.url)),
    },
    // `@workspace/ui` is deliberately NOT aliased: it is a workspace package
    // with an exports map, and a blanket alias to `src/` silently breaks the
    // subpaths that do not mirror it — `./globals.css` lives at
    // `src/styles/globals.css`.
  },
  // Any artifact route must serve the app shell; the route table is derived
  // from the filesystem at runtime, not from real files under /a/.
  appType: "spa",
  server: {
    port: 4819,
    strictPort: true,
    // Embedded cross-origin, so the dev server must allow it.
    cors: true,
    // Same reason as the web app: a Bonjour, Tailscale or `.localhost` name is
    // neither localhost nor a bare IP, and Vite 403s an unrecognised Host
    // header. The app embeds this one at whatever host it was itself opened at,
    // so this list has to match the web app's or the panel comes up empty.
    allowedHosts: [".local", ".ts.net", ".localhost"],
  },
  build: {
    outDir: "dist",
  },
})
