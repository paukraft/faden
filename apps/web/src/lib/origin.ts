/**
 * Where the API and the artifacts app are, from wherever this page was opened.
 *
 * All three servers are the same machine on three ports, but it is the *browser*
 * that resolves them — and a phone that resolves `localhost` gets the phone. So
 * the host is taken from the address the app was actually reached at, whatever
 * that is: loopback on this machine, a LAN IP or a Bonjour name from a phone on
 * the same network, a MagicDNS name from anywhere. Nothing to configure per
 * address, and no address that works in one browser and not another.
 *
 * `VITE_SERVER_ORIGIN` / `VITE_ARTIFACTS_ORIGIN` still win, for the case the
 * derivation cannot cover: a server that is genuinely on another host or port.
 *
 * Loopback during SSR — there is no location there. Nothing the server renders
 * carries either origin (every fetch is client-side), so it never reaches the
 * document.
 */
export function originOn(port: number, override?: string) {
  if (override) return override
  if (typeof window === "undefined") return `http://127.0.0.1:${port}`
  const { protocol, hostname } = window.location
  return `${protocol}//${hostname}:${port}`
}
