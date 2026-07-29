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
    // localhost nor a bare IP — so both suffixes have to be named.
    allowedHosts: [".local", ".ts.net"],
  },
})

export default config
