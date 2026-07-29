/**
 * Reading a website's own description of itself.
 *
 * Everything here goes out to the open web, so it all runs through this server
 * rather than the learner's browser. Not because the browser could not fetch a
 * page — it could not, cross-origin, but that is the smaller reason — but
 * because a card that loaded its own picture would tell the publisher which
 * lesson is on screen and when the reader's pointer paused over it.
 *
 * Nothing here is stored. A site's icon, title and picture are what it is
 * saying today, and a card or a pill is only worth showing if it is the current
 * one — a copy in our database would be a second, quietly wrong answer that
 * nobody ever goes back to correct. Requests carry a cache lifetime instead, so
 * the browser holds them for as long as they are worth holding and this server
 * keeps nothing at all.
 */

import type { PagePreviewResponse } from "@workspace/contracts"

const TIMEOUT_MS = 5000
/** A page can be long; its head is not. */
const MAX_HTML_BYTES = 1_000_000

export interface FetchedImage {
  mimeType: string
  bytes: Uint8Array
}

/** The wire shape, so the card and this agree without a second definition. */
export type PagePreview = PagePreviewResponse

interface FetchedPage {
  html: string
  /** Where the page ended up, so relative urls resolve against redirects. */
  url: string
}

/**
 * A page's markup, or null if it is not a page.
 *
 * Truncated rather than streamed: `<meta>` and `<link>` belong in the head, and
 * a page that buries them below a megabyte has hidden them from every other
 * reader too.
 */
export async function fetchHtml(url: string): Promise<FetchedPage | null> {
  const response = await fetch(url, {
    signal: AbortSignal.timeout(TIMEOUT_MS),
    headers: { accept: "text/html" },
  }).catch(() => null)
  if (!response?.ok) return null
  if (!(response.headers.get("content-type") ?? "").includes("text/html")) {
    return null
  }

  const html = await response.text().catch(() => "")
  return { html: html.slice(0, MAX_HTML_BYTES), url: response.url }
}

/**
 * An image, if what came back really is one.
 *
 * The content type is the test rather than the status: a site with no
 * `/favicon.ico` typically answers that path with its 404 *page*, at 200.
 */
export async function fetchImage(
  url: string,
  maxBytes: number
): Promise<FetchedImage | null> {
  const response = await fetch(url, {
    signal: AbortSignal.timeout(TIMEOUT_MS),
    headers: { accept: "image/*" },
  }).catch(() => null)
  if (!response?.ok) return null

  const mimeType = (response.headers.get("content-type") ?? "")
    .split(";")[0]
    ?.trim()
    .toLowerCase()
  if (!mimeType?.startsWith("image/")) return null

  const bytes = new Uint8Array(await response.arrayBuffer())
  if (bytes.length === 0 || bytes.length > maxBytes) return null

  return { mimeType, bytes }
}

/** What a page says about itself, fetched now and kept nowhere. */
export function previewFor(url: string): Promise<PagePreview | null> {
  return coalesce(`preview:${url}`, async () => {
    const page = await fetchHtml(url)
    return page ? parseOpenGraph(page.html) : null
  })
}

/** Bigger than any real favicon; a host serving more is serving a mistake. */
const MAX_FAVICON_BYTES = 256 * 1024

/**
 * A host's icon, in the order a browser would take it: the `<link rel="icon">`
 * the page declares, then `/favicon.ico`.
 *
 * That way round because a site that has moved on still tends to serve the old
 * file, and the old file is often a one-bit white glyph that renders as an
 * empty square.
 */
export function faviconFor(host: string): Promise<FetchedImage | null> {
  return coalesce(`icon:${host}`, async () => {
    const page = await fetchHtml(`https://${host}/`)
    const declared = page ? parseIconUrls(page.html, page.url) : []

    // A page can declare a dozen; trying them all would spend a second on a
    // 16-pixel picture.
    for (const url of declared.slice(0, 3)) {
      const icon = await fetchImage(url, MAX_FAVICON_BYTES)
      if (icon) return icon
    }
    return fetchImage(`https://${host}/favicon.ico`, MAX_FAVICON_BYTES)
  })
}

/** Lookups in flight, keyed by what was asked for. */
const inFlight = new Map<string, Promise<unknown>>()

/**
 * Collapses identical lookups that overlap, and remembers nothing once they
 * finish.
 *
 * Five pills from one publication paint at the same moment and ask for the same
 * icon; without this that is five requests to a site that answered the first
 * one. It is not a cache — the entry is gone as soon as the answer arrives, so
 * the next hover still asks the web afresh.
 */
function coalesce<T>(key: string, work: () => Promise<T>): Promise<T> {
  const running = inFlight.get(key) as Promise<T> | undefined
  if (running) return running

  const started = work()
    .catch(() => null as T)
    .finally(() => inFlight.delete(key))

  inFlight.set(key, started)
  return started
}

/**
 * Open Graph, with the fallbacks every real page needs.
 *
 * `og:` first because it is what the site chose to be shown as; `twitter:` next
 * because a page with one usually has both; the plain document title and
 * description last, because they are what a page that never thought about
 * sharing still has. A card with only a title is still worth showing — a card
 * with nothing is not, which is what null everywhere means.
 *
 * `og:image` is deliberately not read. It is a banner sized for a social feed,
 * as often the publication's logo as anything to do with the page.
 */
export function parseOpenGraph(html: string): PagePreview {
  const meta = metaContent(html)

  return {
    title:
      meta("og:title", "twitter:title") ??
      decodeEntities(
        /<title\b[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1]?.trim() ?? ""
      ) ??
      null,
    description: meta("og:description", "twitter:description", "description"),
    siteName: meta("og:site_name", "application-name"),
  }
}

/**
 * The `<link rel="icon">` urls a page declares, largest first.
 *
 * Largest because these are drawn at 16px on a display that may be at 2x or 3x,
 * and `sizes` is the only thing separating a crisp 180px PNG from the 16px
 * relic beside it. One with no size sorts last but still beats `/favicon.ico`,
 * which nobody has looked at since 2012.
 */
export function parseIconUrls(html: string, baseUrl: string): string[] {
  const candidates: { url: string; size: number }[] = []

  for (const [tag] of html.matchAll(/<link\b[^>]*>/gi)) {
    const rel = attribute(tag, "rel")
    // Catches `icon`, `shortcut icon` and `apple-touch-icon` alike — the last
    // is usually the best artwork a site has.
    if (!rel || !/\bicon\b/i.test(rel)) continue
    const href = attribute(tag, "href")
    if (!href) continue

    const sizes = attribute(tag, "sizes") ?? ""
    try {
      candidates.push({
        url: new URL(href, baseUrl).toString(),
        // `sizes="any"` means a vector, which is as large as it needs to be.
        size: /any/i.test(sizes)
          ? Number.MAX_SAFE_INTEGER
          : Number.parseInt(sizes, 10) || 0,
      })
    } catch {
      continue
    }
  }

  return candidates
    .sort((a, b) => b.size - a.size)
    .map((candidate) => candidate.url)
}

/**
 * Reads `<meta>` by property or name, in the order asked for.
 *
 * Both spellings are accepted for every key: Open Graph says `property` and
 * Twitter says `name`, and enough pages get it the wrong way round that
 * insisting on the correct one loses cards for no reason.
 */
function metaContent(html: string): (...keys: string[]) => string | null {
  const found = new Map<string, string>()

  for (const [tag] of html.matchAll(/<meta\b[^>]*>/gi)) {
    const key = (attribute(tag, "property") ?? attribute(tag, "name"))
      ?.trim()
      .toLowerCase()
    if (!key || found.has(key)) continue
    const content = attribute(tag, "content")?.trim()
    if (content) found.set(key, content)
  }

  return (...keys) => {
    for (const key of keys) {
      const value = found.get(key)
      if (value) return decodeEntities(value)
    }
    return null
  }
}

/** One attribute out of one tag, quoted or bare. */
function attribute(tag: string, name: string): string | null {
  const match = new RegExp(
    `\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s"'>]+))`,
    "i"
  ).exec(tag)
  return match ? (match[1] ?? match[2] ?? match[3] ?? null) : null
}

const NAMED_ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
}

/**
 * Entities, decoded — because this text is rendered as text.
 *
 * Titles and descriptions are full of `&amp;` and `&#039;`, and a card reading
 * "Newton&#039;s third law" is worse than no card. Only the handful that
 * actually appear in metadata: this is not an HTML parser and should not grow
 * into one.
 */
function decodeEntities(text: string): string | null {
  const decoded = text
    .replace(/&#x([0-9a-f]+);/gi, (_, hex: string) =>
      String.fromCodePoint(Number.parseInt(hex, 16))
    )
    .replace(/&#(\d+);/g, (_, code: string) =>
      String.fromCodePoint(Number.parseInt(code, 10))
    )
    .replace(
      /&([a-z]+);/gi,
      (whole, name: string) => NAMED_ENTITIES[name.toLowerCase()] ?? whole
    )
    // Markup collapses whitespace; a title split over three indented lines is
    // one line as far as anyone reading it is concerned.
    .replace(/\s+/g, " ")
    .trim()

  return decoded || null
}
