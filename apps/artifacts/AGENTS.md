# Artifacts app

Interactive documents shown beside the conversation. One file per artifact
version; the route table is derived from the filesystem, so writing the file is
all it takes to publish it.

Every path below is relative to this directory. Your working directory is the
learner's workspace, which is somewhere else entirely — `artifact_path` gives
you the absolute equivalents, and it is worth calling before you write anything.

## Where a new artifact goes

```
src/artifacts/<topic>/<slug>/v1.tsx     →  /a/<topic>/<slug>/v1
```

`<topic>` is the workspace name (e.g. `physics`), `<slug>` is kebab-case. Export
a default React component. Call the `artifact_path` tool if you want the exact
absolute path; call `register_artifact` once the file is written.

Vite hot-reloads it. There is no build step and no registration file to edit.

## Versions are immutable

To revise, write the **next** file — `v2.tsx` — and never edit an earlier one.
An older message in the conversation keeps rendering the version that existed
when it was sent, which is the point: the learner can scroll back and see what
they actually saw. `register_artifact` refuses a version that would overwrite a
published one.

A new version is for a real change. To put an existing artifact back in the
panel for a later turn — because that turn is working with it, not merely
mentioning it — call `show_artifact`, which costs no version and keeps whatever
the learner has set up in it.

## Start from what exists

`artifact_path` lists every artifact already built, the shared kit's exports,
the available design-system components and the installed icon sets — read from
disk, so it is never the stale inventory a document like this one becomes.

Two things to do with that list:

- **Read a neighbour.** Open the artifact closest to the one you are about to
  write and follow it. Consistency across a course is worth more than any
  individual flourish, and the fastest way to learn the conventions here is to
  copy one.
- **Extend the kit, don't repeat it.** When a second artifact needs something
  the first one built, move it into `src/kit/` and import it from both. A dozen
  artifacts sharing a kit read as one course; a dozen one-offs read as a pile.

`src/kit/` currently covers canvas setup with a resolved colour palette,
labelled sliders and readouts, a title/caption frame, LaTeX, an animation loop,
locale-aware number formatting and canvas drawing primitives — but ask the tool
rather than trusting that sentence.

## Design system

Artifacts use the same shadcn setup as the rest of the app, via
`@workspace/ui`. Import from `@workspace/ui/components/<name>` and style with
Tailwind classes and semantic tokens (`bg-card`, `text-muted-foreground`,
`border`, `fill-chart-2`). Never hardcode a hex colour; light and dark both
have to work.

Add a component you need with:

```
bunx shadcn@latest add <name> -c apps/artifacts
```

## Icons

Same set as the rest of the app — [Phosphor](https://phosphoricons.com), named
`<Name>Icon`:

```tsx
import { PlayIcon, PauseIcon, ArrowClockwiseIcon } from "@phosphor-icons/react"

const PlayButton = () => (
  <Button size="icon">
    <PlayIcon className="size-4" weight="fill" />
  </Button>
)
```

Size with Tailwind (`size-4`), colour with `text-*` — it inherits
`currentColor`, so semantic tokens work as they do on text. `weight` takes
`regular` (default), `bold`, `fill`, `duotone`.

For a mark Phosphor does not have — a brand or a domain glyph — fall back to
`react-icons`, importing from the narrowest subpath so the bundle stays small:

```tsx
import { SiNasa } from "react-icons/si"
```

Never hand-draw an icon as inline SVG when either library has it, and never use
an emoji as one: emoji render differently on every platform and do not take the
theme's colour.

## What good looks like

- **The interaction is the explanation.** If it could have been a static image,
  make it a static image. Interactivity should let the learner falsify a belief
  ("what if I make the wavelength huge?"), not just wiggle.
- **Caption it.** `Figure`'s caption should say what to notice. An interactive
  figure with no stated point is a toy.
- **Label units.** Every quantity gets a unit; wrong units are a common learner
  slip and the artifact should model the habit.
- **Group the digits.** Any number you write yourself — a canvas `tag`, a
  caption — goes through the kit's `formatNumber`, so `35786000` reads as
  `35,786,000` in the learner's own convention. Sliders and readouts already do.
- **Keep it one idea.** Working memory is small. One artifact, one thing.

Open the first line of each file with a one-sentence comment saying what it
shows — that line is what the next artifact's author sees in the listing.

## Constraints

Almost none. Network access, WASM and any npm package are fine — run
`bun add <pkg>` in this app. Two real ones:

- **It must typecheck.** Run `bun run typecheck` here before registering; a
  broken artifact renders as an error overlay in the panel.
- **Canvas cannot read CSS custom properties.** `ctx.strokeStyle = "var(--border)"`
  is silently ignored. `Canvas` passes `draw` a resolved `palette` as its fourth
  argument — use `palette.border`, `palette.chart1`…`palette.chart5`,
  `palette.foreground`, `palette.muted`.

SVG is a good fit for anything static enough to describe declaratively, and
`fill-*` / `stroke-*` accept the same semantic tokens (`fill-chart-2/20`,
`stroke-border`). Those utilities only exist once `register_artifact` has run —
it nudges Tailwind to rescan — so an artifact previewed before registering may
look unstyled. Register, then look.
