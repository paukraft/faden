import { defineConfig } from "vite"
import { devtools } from "@tanstack/devtools-vite"
import { tanstackStart } from "@tanstack/react-start/plugin/vite"
import viteReact from "@vitejs/plugin-react"
import tailwindcss from "@tailwindcss/vite"

const config = defineConfig({
  resolve: { tsconfigPaths: true },
  plugins: [devtools(), tailwindcss(), tanstackStart(), viteReact()],
  server: {
    // Reachable from a phone on the same network. Vite answers 403 to a Host
    // header it does not know, and a Bonjour or Tailscale name is neither
    // localhost nor a bare IP — so every suffix has to be named.
    //
    // `.localhost` is the one you can have for free: every resolver already
    // sends anything under it to loopback, so `faden.localhost` needs no hosts
    // file, no daemon and no sudo — and the API and artifacts origins follow it
    // automatically, being derived from whatever host the page was opened at.
    allowedHosts: [".local", ".ts.net", ".localhost"],
  },
})

export default config
