import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { parseIconUrls, parseOpenGraph } from "./pageMeta.ts"

/**
 * Reading a page's own description of itself, out of markup nobody wrote for
 * us. Every fallback here exists because some real site needs it: the tags are
 * a convention rather than a format, and a card is only worth opening if it is
 * right about the page behind it.
 */

describe("parseOpenGraph", () => {
  it("prefers what the page chose to be shared as", () => {
    const preview = parseOpenGraph(
      `<html><head>
         <title>phys.org — news</title>
         <meta name="description" content="Science news.">
         <meta property="og:title" content="JWST sees a filament">
         <meta property="og:description" content="Astronomers caught an early black hole.">
         <meta property="og:site_name" content="Phys.org">
         <meta property="og:image" content="/img/card.jpg">
       </head></html>`
    )

    assert.deepEqual(preview, {
      title: "JWST sees a filament",
      description: "Astronomers caught an early black hole.",
      siteName: "Phys.org",
      // No `imageUrl`: the card is words. An `og:image` is a banner sized for
      // a social feed, and it is the site's logo as often as it is the page.
    })
  })

  it("falls back to the plain document for a page that never thought about sharing", () => {
    const preview = parseOpenGraph(
      `<html><head>
         <title>
           Moon Fact Sheet
         </title>
         <meta name="description" content="Bulk parameters of the Moon.">
       </head></html>`
    )

    // Whitespace in markup is not whitespace on screen.
    assert.equal(preview.title, "Moon Fact Sheet")
    assert.equal(preview.description, "Bulk parameters of the Moon.")
    assert.equal(preview.siteName, null)
  })

  it("takes twitter tags when they are all a page has", () => {
    const preview = parseOpenGraph(
      `<meta name="twitter:title" content="Webb, at NASA">
       <meta name="twitter:description" content="What Webb is looking at.">`
    )

    assert.equal(preview.title, "Webb, at NASA")
    assert.equal(preview.description, "What Webb is looking at.")
  })

  it("accepts a tag whose attributes are the wrong way round", () => {
    // `og:` is meant to use `property` and `twitter:` `name`. Plenty of pages
    // do the opposite, and refusing them loses a card for a spelling.
    const preview = parseOpenGraph(
      `<meta name="og:title" content="Swapped, but readable">
       <meta content="Content first, property second" property='og:description'>`
    )

    assert.equal(preview.title, "Swapped, but readable")
    assert.equal(preview.description, "Content first, property second")
  })

  it("decodes the entities that fill real titles", () => {
    const preview = parseOpenGraph(
      `<meta property="og:title" content="Newton&#039;s third law &amp; why it&rsquo;s odd">`
    )

    // `&rsquo;` is not one of the handful worth knowing, so it survives as
    // written rather than becoming a mangled character.
    assert.equal(preview.title, "Newton's third law & why it&rsquo;s odd")
  })

  it("says nothing rather than something empty", () => {
    assert.deepEqual(parseOpenGraph("<html><body>Hi</body></html>"), {
      title: null,
      description: null,
      siteName: null,
    })
  })
})

describe("parseIconUrls", () => {
  it("puts the biggest artwork first and resolves it", () => {
    const urls = parseIconUrls(
      `<link rel="shortcut icon" href="/favicon.ico">
       <link rel="icon" sizes="32x32" href="/icon-32.png">
       <link rel="apple-touch-icon" sizes="180x180" href="https://cdn.example/touch.png">`,
      "https://example.com/article"
    )

    assert.deepEqual(urls, [
      "https://cdn.example/touch.png",
      "https://example.com/icon-32.png",
      // No `sizes` at all sorts last, but still ahead of guessing.
      "https://example.com/favicon.ico",
    ])
  })

  it("treats a vector as the largest there is", () => {
    const urls = parseIconUrls(
      `<link rel="icon" sizes="96x96" href="/big.png">
       <link rel="icon" sizes="any" type="image/svg+xml" href="/icon.svg">`,
      "https://example.com/"
    )

    assert.equal(urls[0], "https://example.com/icon.svg")
  })

  it("ignores links that are not icons", () => {
    assert.deepEqual(
      parseIconUrls(
        `<link rel="stylesheet" href="/app.css">
         <link rel="canonical" href="https://example.com/">`,
        "https://example.com/"
      ),
      []
    )
  })
})
