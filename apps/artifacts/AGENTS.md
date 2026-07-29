# Artifacts app

Interactive documents shown beside the conversation. One file per artifact
version; the route table is derived from the filesystem, so writing the file is
all it takes to publish it.

Every path below is relative to this directory. Your working directory is the
learner's workspace, which is somewhere else entirely — `artifact_path` gives
you the absolute equivalents, and it is worth calling before you write anything.

## Two trees

```
src/kit/                                the components Faden ships
src/base/example/<slug>/vN.tsx          the artifacts Faden ships
src/instance/…                          everything you write
```

`src/kit/` and `src/base/` are Faden itself and are in version control. **Never
edit a file in either, and never add one.** They are yours to read and to copy
from — a checkout has to be able to come back to exactly what it shipped with,
and that is only true while nothing you do reaches them.

Everything else in this document is about `src/instance/`, which is yours
entirely and is not in version control.

## Where a new artifact goes

```
src/instance/<topic>/<slug>/v1.tsx      →  /a/<topic>/<slug>/v1
```

`<topic>` is the workspace name (e.g. `physics`), `<slug>` is kebab-case. Export
a default React component — a React page, with the run of the language and every
package in it. Call the `artifact_path` tool if you want the exact absolute
path; call `register_artifact` once the file is written.

Write the point in prose before you start this file. Writing and typechecking
it takes minutes, and those are minutes the learner spends reading rather than
watching a spinner — the figure lands in the panel beside a point they have
already begun.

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
  copy one. `src/base/example/` is the set that ships for exactly this, and the
  ones you built yourself are closer still.
- **Extract, don't repeat.** When a second artifact needs something the first
  one built, move it out and import it from both — see below. A dozen artifacts
  sharing components read as one course; a dozen one-offs read as a pile.

## Build yourself a kit as you go

You accumulate a subject. The tenth artifact about orbits should not redraw the
central body from scratch, and it should not have to: it should import the one
the second and fifth already agreed on.

```
src/instance/<topic>/_shared/<name>.tsx    this subject's own components
src/instance/_shared/<name>.tsx            yours across every subject
```

The ladder, and take one rung at a time:

1. **First use** — write it inside the artifact. Nothing is shared until
   something wants to share it, and a component extracted before its second use
   is a guess about what the second use will need.
2. **Second artifact, same subject** — move it to `<topic>/_shared/` and import
   it from both (`import { Planet } from "../_shared/planet"`). This is the rung
   that matters most and the one easiest to skip.
3. **A second subject wants it** — move it to `src/instance/_shared/`, imported
   as `@shared/<name>`. Only when the thing is genuinely not about the subject
   any more: a labelled scrubber is; a planet is not.

`_shared` directories are not routes, so nothing in them is versioned — edit
these files freely, unlike an artifact version. Give each a one-line doc comment
saying what it is for: `artifact_path` reads that line back to you next time,
and it is the whole of what you will be told about it.

The one rung above this ladder is `src/kit/`, and it is not yours to climb. If
something in `src/instance/_shared/` has clearly become universal, say so in
prose — a human moves it.

`src/kit/` currently covers a title/caption frame, labelled sliders, hold-to-act
strips and readouts, LaTeX, locale-aware number formatting and apportionment,
canvas setup with a resolved colour palette and a play/pause control, drawing
primitives and a small cast of physical objects — but ask the tool rather than
trusting that sentence.

Take what your artifact needs and leave the rest. Most of that list is for
figures drawn on a canvas, and most artifacts are not.

## Choosing the shape

Decide what kind of thing your point is before you build it. The shape follows
from that, and picking the wrong one is not recoverable by polish:

- **A relation between two quantities** — compound interest against years,
  demand against price, error against sample size, solubility against
  temperature, running time against input. That is a chart; see below. This is
  the commonest shape by a distance and it has almost nothing to do with
  physics.
- **A whole divided into parts** — a budget, a vote, an energy split, where the
  hours go. Widths or areas that add up, and `split` so the labelled parts add
  up too. Often just a row of divs.
- **Something that unfolds in an order** — a proof, a protocol, an algorithm, a
  chain of causes, a sequence of events. The learner should be able to step it,
  not watch it, and steps are elements: a list where the current one is lit and
  the rest are ground, with a control that advances it.
- **A structure of relationships** — a family tree, a grammar, a network, a
  dependency, a molecule. Nodes and edges, and usually SVG.
- **A comparison across cases** — three treaties, four sorting algorithms, two
  readings of the same sentence. A table you can sort or a set of cards you can
  line up, in elements, and almost never a drawing.
- **A thing moving in a space** — the case the sprites in `sprites.ts` are for.
  Real, and much rarer than the kit's contents make it look.

Let the shape stay whatever it actually is. An abstraction is easier to hold as
itself than in a physical costume: a "flow" of votes down a pipe teaches the
pipe, where a row of seats filling up teaches the votes.

## Choosing the medium

**An artifact is a React page.** Everything a React page can be, an artifact can
be: a table you can sort, a paragraph that highlights its own clauses as you
step through it, a map, a form that scores itself, three cards you can flip. The
kit is a toolset and a style — take what the point needs, and a file that
imports nothing from it but `Figure` is a normal file.

Three mediums, and the right one is usually obvious once the shape is:

- **Elements** — HTML and the design system, laid out with Tailwind. The default
  for anything made of text, rows, cards, steps, choices or comparisons.
  Selectable, accessible, responsive and themed for free, and it takes the app's
  own type rather than approximating it. A stepped proof, a sortable table of
  cases, a passage with its subject and verb picked out, a decision the learner
  makes and then sees scored — all of these are elements, and all of them are
  worse on a canvas.
- **SVG** — a diagram whose parts are countable and mostly still. Nodes and
  edges, a tree, a molecule, a shaded region of a Venn diagram, a floor plan.
  Declarative, so the shape lives in the JSX rather than in a sequence of draw
  calls, and `fill-*` / `stroke-*` take the same semantic tokens as everything
  else.
- **Canvas** (`Canvas` from the kit) — many things at once, or motion, or a
  scene recomputed every frame. Two hundred particles, a field, a wave, an orbit,
  anything integrating over time. This is what the kit's `draw` and `sprites`
  serve, and it is the *narrowest* of the three.

Canvas earns its place when you need per-frame redrawing, or more things at once
than the DOM should hold. Everything else is lighter, sharper and more
accessible as elements.

## Charts

A chart is elements, so it is Recharts through the design system's `chart`
component — not something drawn on a canvas. `ChartContainer` takes a config
naming each series, compiles it to `--color-<key>` custom properties, and swaps
with the theme; everything inside is ordinary Recharts.

```tsx
import { Area, AreaChart, XAxis, YAxis } from "recharts"
import { type ChartConfig, ChartContainer } from "@workspace/ui/components/chart"

const SERIES = {
  balance: { label: "balance", color: "var(--chart-1)" },
} satisfies ChartConfig
```

The house defaults are in the kit, as prop bundles you spread — `chartGrid`,
`chartAxis`, `chartSeries`, `chartCursor`, `ChartTip`. They are bundles rather
than wrapper components because Recharts finds its axes and grid by inspecting
the *type* of each child, so a component of your own that renders an `<XAxis/>`
is invisible to it and the chart silently loses its axis.

```tsx
<CartesianGrid {...chartGrid} />
<XAxis dataKey="year" {...chartAxis({ decimals: 0 })} />
<YAxis domain={[0, "auto"]} width={44} {...chartAxis({ decimals: 0 })} />
<Area dataKey="balance" type="monotone" stroke="var(--color-balance)" {...chartSeries} />
<ChartTooltip cursor={chartCursor} content={<ChartTip labels={{ balance: "balance" }} />} />
```

**Gridlines are on, both directions.** This is the Recharts default worth
reversing hardest and the easiest thing to talk yourself out of in the name of
restraint: a teaching chart exists to be *read off*. Without them a learner sees
that the curve is steep and cannot tell you what it is worth at year twenty, so
the figure leaves an impression instead of a point. Ground weight, solid rather
than dashed — a dashed grid at this density reads as texture — and quiet enough
that the series never competes with it. The axis rules come off in exchange: the
gridlines already say where the values are, and a box ruled round a plot is
furniture to see past.

Fills go under the line at ground weight; the line is the subject.

**Give it a tooltip.** Reading a value off a curve is most of what a chart is
for, and a chart you cannot query is a picture of data. `ChartTooltip` with
`ChartTooltipContent` is the house one; set the cursor to a hairline at ground
weight rather than leaving Recharts' default grey slab, and put every series the
comparison needs in it, not just the one under the pointer.

Sample the series on the values the tooltip will name. A run of 60 points across
30 years lands on half-years, so the tooltip reads "Year 14" over the balance
for year 13.5 — the numbers are right and the label is wrong, which is worse
than either. One point per whole year, and `type="monotone"` keeps the curve
smooth between them.

**Never give a Y axis a fixed `width`.** It is the one number on a chart that
cannot be picked in advance: it is set by the longest tick label, which is set
by the data, which a slider is free to move by three orders of magnitude.
`chartYAxis()` passes `width: "auto"` and the type size to measure at, so the
axis grows to fit "280,000" instead of clipping it to "80,000".

Two more that mislead: start a value axis at zero (`domain={[0, "auto"]}` —
`"dataMax"` makes the top tick whatever the data happens to be, so the axis
reads 0, 2,000, 4,000, 7,612), and label a point the argument depends on with a
`ReferenceDot` or `ReferenceLine` rather than leaving the reader to find it.

Read `src/base/example/compound-growth/v1.tsx` for the whole shape of it.

## Design system

Artifacts use the same shadcn setup as the rest of the app, via
`@workspace/ui`. Import from `@workspace/ui/components/<name>` and style with
Tailwind classes and semantic tokens (`bg-card`, `text-muted-foreground`,
`border`, `fill-chart-2`). Never hardcode a hex colour; light and dark both
have to work.

This is the whole styling system for an artifact built out of elements, and it
is not a lesser path — `Figure` for the frame and caption, and then whatever the
subject needs inside it.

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

Country flags come from `nucleo-flags`, named `Icon<Country>` in PascalCase
(`IconSweden`, `IconUnitedStates`, `IconEurope`):

```tsx
import { IconJapan } from "nucleo-flags"

;<IconJapan className="size-4" title="Japan" />
```

They are full-colour marks, so `text-*` does nothing to them — size with
Tailwind or the `size` prop. Use one where the country _is_ the data (a
comparison between nations, a launch site, a unit's country of origin), not as
decoration next to a name that already says it.

Never hand-draw an icon as inline SVG when one of these libraries has it, and
never use an emoji as one: emoji render differently on every platform and do not
take the theme's colour.

An icon earns its place by replacing a word, not by decorating one. A control
whose whole meaning is a glyph — play, pause, reset — is icon-only with an
`aria-label`; a label that already says what it means gains nothing from a
picture of itself beside it. Anything drawn _inside_ the figure is drawing, not
iconography: it belongs on the canvas in the palette's colours, where an icon
font's proportions would be wrong.

`Canvas` already ships the play/pause, so an animated figure gets one without
asking and no artifact should build a second one. Pausing freezes the clock but
keeps redrawing, so the sliders still work on a stopped scene — which is what
makes "stop it and look" a real move rather than a dead end.

## What good looks like

These hold whatever an artifact is made of — a canvas scene, an SVG diagram, a
table you can sort, a paragraph that highlights itself. They are the house
style, and they are the part that has to be the same across a course.

- **The interaction is the explanation.** If it could have been a static image,
  make it a static image. Interactivity should let the learner falsify a belief
  ("what if I make the wavelength huge?"), not just wiggle.
- **Draw the thing, not a box with its name in it.** A rectangle labelled
  "engine" between two rectangles labelled "hot" and "cold" is a diagram of the
  sentence you already wrote; it asks the learner to accept the whole point as a
  premise. A wheel that turns when there is a gradient and stops when there is
  not *is* the point, and it is barely more code. The same test everywhere: a
  parliament is seats, not a box marked "legislature"; a market is buyers and
  sellers meeting, not an arrow labelled "trade". If the only thing making your
  drawing about its subject is the text printed on it, it is not about its
  subject yet.
- **Ink has weight, and getting it wrong is what makes an artifact look wrong.**
  Everything you build has ground — the big shapes the content sits *on*, a
  road, a tank, a plot's interior, a timeline's spine, a table's zebra rows, the
  card behind a step — and subject, which is what the eye should land on. Ground
  is a wash you could nearly mistake for the card it sits on, never outlined and
  never glowing; subject is the only thing allowed to be dark, saturated or
  edged. Get this backwards and you have built something that looks like it came
  from a different product, and it will not be obvious to you, because every
  individual choice looked reasonable.

  The three settings are `WEIGHT.ground` / `.detail` / `.subject`, and they are
  the same three in every medium — spent through `fade` on a canvas, and as the
  opacity on a semantic token everywhere else. `bg-foreground/[0.06]`,
  `border`, `text-muted-foreground` and `text-foreground` are the element-side
  spellings of exactly this scale, which is why an artifact built out of rows
  and one built out of draw calls can sit in the same course and look like one
  thing.
- **Every channel carries one quantity, and no channel may contradict the
  point.** Position, size, colour, speed, opacity, spacing — each is a channel,
  and each is making a claim whether you meant it to or not. Write them down and
  check each against the lesson. A figure about efficiency once drew the hot
  side higher than the cold by the temperature *difference*, because it looked
  like heat falling downhill: 250 K over 100 K gets 60% of the heat out and
  1,000 K over 550 K gets 45%, so the better engine was drawn nearly level and
  creeping while the worse one raced. The prettiest channel in the picture was
  arguing for exactly the misconception the caption was trying to prevent. A
  decorative channel that disagrees with the point is worse than no channel:
  delete it.
- **Nothing is ever cut off.** The panel is as narrow as a phone and as wide as
  a laptop, and the numbers in it are set by the learner, not by you: a chart
  laid out while looking at "8,000" clips the leading digit off "280,000" the
  moment the rate slider goes up, and what the learner reads is an axis saying
  "80,000" where it means "280,000" — not a cramped figure, a wrong one. So
  never size a box against a value you happened to see. On a chart that means
  `chartYAxis()`, which measures its own width; on a canvas it means laying out
  against `chrome` and the picture rather than against constants; in elements it
  means letting content set the width and letting long things wrap or scroll
  inside their own box rather than pushing the page sideways. Drag every control
  to both ends at the narrowest width you can make the panel, and look.
- **Move, don't jump.** A slider is discrete — a step of 1, a step of 0.5 — so
  everything downstream of one arrives in jumps, and a curve that jumps reads as
  a *different* curve rather than as the same curve responding. What the learner
  loses is the thing the figure exists to show: not what the answer is at 7%,
  but which way it goes as you push the rate up. `useEased` gives you the value
  on its way there — draw with that and keep the panel on the exact number,
  which is the answer rather than the journey. Everything else in the app
  already moves this way (the strips settle, the status line morphs), so a
  figure that snaps is the one part of the panel that feels like another
  program. It honours reduced motion on its own.
- **Encode a quantity in one dimension.** Scale a mark's width *and* its length
  with the same number and the ink area goes as the square of it, so 100
  against 38 arrives at the eye looking like seven to one. Pick the dimension —
  length, width, height, angle — and hold everything else fixed.
- **Make the numbers close.** Round a whole and its parts separately and they
  stop adding up: 62.5 and 37.5 both round away from zero and a figure about
  conservation opens on 63 + 38 = 101. `split(total, shares)` apportions instead
  and always sums exactly. The same discipline for anything shown twice — a
  quantity in the picture and in the panel is one number in two places, so
  derive the second from the first rather than rounding the same value twice.
  This is the error a learner is most likely to find, and there is no reading of
  it except that the figure is broken.
- **Caption it.** `Figure`'s caption should say what to notice. An interactive
  figure with no stated point is a toy.
- **Label units.** Every quantity gets a unit; wrong units are a common learner
  slip and the artifact should model the habit.
- **One ink, one meaning.** Nothing in a figure should be the colour of
  something else in it: a lane drawn in the grey the measurements are written
  in, or two legend swatches you have to squint at, is a figure whose legend has
  to be consulted. Give the row the colour of the thing — `tone="chart1"` puts
  the slider and readout in the ink its quantity is drawn in, so which cart a
  number belongs to is answered by looking. When a figure needs two colours you
  can tell apart, use `chart1` and `chartContrast` (`palette.chartContrast`,
  `tone="chartContrast"`): the numbered ramp is one blue in five lightnesses and
  the same five in both themes, so every other pairing goes faint on light or on
  dark, while `chartContrast` is whichever end of it the current surface can
  carry.
- **Colour what a thing is made of.** When the material is the variable — ice
  against rubber, water against air — the figure should say so without being
  read: `styles.css` carries `--material-ice`, `--material-wood` and
  `--material-rubber` (add a pair there, light and dark, for anything it is
  missing), `palette.ink("--material-ice")` resolves one for the canvas, and
  `ground`'s last argument paints the floor in it. Give the control the same
  ink — a `Choice` option takes `tint`, and the chosen segment then wears the
  colour the figure just changed to, so picking a floor and watching it change
  are one event rather than two. Temperature is the same argument again and it
  already has its pair: `--thermal-hot` and `--thermal-cold`, with
  `tone="thermalHot"` / `"thermalCold"` for the rows and the legend swatches, so
  a figure with a hot end and a cold end never has to be told which is which.
  The general move: when the subject already owns a colour in the learner's
  head — hot and cold, profit and loss, one party against another, alive and
  dead tissue — spend it. A figure that has to be told which of two blues is the
  hot one has made the reader do work the world already did.
- **Group the digits.** Any number you write yourself — a canvas `tag`, a
  caption — goes through the kit's `formatNumber`, so `35786000` reads as
  `35,786,000` in the learner's own convention. Sliders and readouts already do.
- **Keep it one idea.** Working memory is small. One artifact, one thing.

### If you are drawing on a canvas

Mechanics of the kit's `Canvas`, and nothing to do with an artifact built out
of elements.

- **Either it moves, or it says it doesn't.** `Canvas` puts a play/pause button
  on every figure unless told otherwise, so a figure that redraws identically
  every frame ships a control that does nothing — which reads as broken.
  Pass `animated={false}`. And if it *should* move, integrate it: advance state
  by `clock.delta` inside `useMotion`, never compute position from
  `clock.elapsed`, or every slider becomes a time machine that rewrites where
  everything has been.
- **Narrate the state, in the DOM.** What the scene is doing right now —
  "coasting", "the floor is cancelling the push exactly" — goes to `Canvas`'s
  `status`, which renders it as real type in the same pill the legend uses and
  crossfades when it changes. Never paint a sentence onto the canvas: it misses
  the app's font stack and its smoothing, and becomes the one thing on screen
  that looks like it came from another program. `tag`, `arrow`'s label and
  `dimension` remain the tools for a number pinned to a thing in the picture,
  which has to move with what it names.
- **Lay out against the picture, never against numbers you chose.** `draw`'s
  second argument is `{ w, h, chrome }`, and `chrome` is how far down the top
  edge the legend and play button reach and how far up the bottom edge the
  status sits — measured, every frame. Derive from those: `chrome.top + 16`,
  `h - chrome.bottom - 8`, a floor at `chrome.top + 12 + <how tall the thing on
  it is>`. A y typed in because it looked right is right at one width only: the
  same panel is a third narrower on a phone, where a one-line legend wraps to
  two and everything laid out under it moves down 15px — through the picture, or
  off the top of it. And remember what a sprite's own size costs: `cart`,
  `crate` and `scale` are drawn standing *on* the baseline you give them, so a
  46-tall cart on a baseline of 60 has 14 pixels of air above the canvas.
  Anything the kit draws past the panel bleeds into extra canvas rather than
  being cropped, and anything you draw yourself with `fillRect` does not — but
  a figure relying on either is a figure that was laid out at a guess.
- **Number the arrow.** A vector drawn to scale still only says "longer than it
  was", and the learner has to go to the panel to find out how much longer.
  `arrow`'s `label` writes the quantity on the shaft — and writes it with the
  same rounding its readout uses, so the two are one number in two places
  rather than two that nearly agree. `labelAt` says which end has room:
  `"alongside"` for an arrow that ends at the thing it acts on, `"ahead"` for
  one that leaves the thing it belongs to and so has bodywork under half its
  shaft. Both are continuous in the arrow's direction rather than switched
  between by a threshold, so a vector that spins carries its number round with
  it — keep it that way when you extend it, because a label that teleports
  mid-turn is read as a second thing appearing. Anything else in the figure
  with a size gets the same treatment — `dimension` for a span, `tag` for a
  distance covered. Edges are the kit's problem and not yours: a label with no
  room past the tip gives up that spot and takes the one beside the shaft,
  anything still overhanging is slid back inside the frame, and anything landing
  on the legend, on the status line or on a label already drawn this frame steps
  off it — so a figure that reads in the middle of the canvas still reads at the
  end of it. That is a backstop and not a layout, though: it fires late and it
  moves a number away from the thing it names. A figure with a fixed corner
  piece — an inset dial, a key — should `keepClear` its box before it draws
  anything that travels, so the label with somewhere else to be is the one that
  gives way.

### If the learner sets a quantity

`Controls` is the house instrument for values you can set, and a figure with
sliders should use it rather than assembling its own. An artifact whose
interaction is not setting values — stepping a process, choosing a branch,
sorting a table, revealing an answer — has no business with it and should build
the control its subject actually wants, out of the design system, styled to the
rules above.

- **Controls are strips, in the card.** Everything the learner can touch lives
  inside `Controls`, in the kit's own strip: `Slider` for a value to set, `Hold`
  for a force to apply while pressed, `Row` to put two of them side by side when
  they are one choice. A shadcn `Button` above the card is a second visual
  system arriving for two words — ink heavier than anything else in the panel,
  sized for a form — and it reads as the main event when it is one of five rows.
  The design system is for the app; the panel has its own.
- **Open somewhere worth looking at.** A control's starting value is the
  figure's first impression, and either end of its own range is the worst one on
  offer: at the minimum the arrows are stubs, the curve is flat and the term the
  artifact is about is zero; at the maximum there is nowhere left to drag. Start
  every control inside its range — the middle, or the case the caption is
  actually discussing when the subject has a canonical one (Earth's _g_, room
  temperature) and that case is not itself an end. Room to move in both
  directions is also what tells the learner the row is draggable at all. The
  ends still have to hold up (see below); they are just not where the figure
  opens.
- **Name the letter.** A slider or readout that is a variable in the formula
  takes `symbol` — `symbol="m"` leads the row with the same glyph the caption's
  equation uses, so "Heavy cart's mass" and the _m_ in `F = m·a` stop being two
  unrelated things. Read down the column and the panel is the
  equation. A row that is genuinely not in it takes `symbol=""`, which holds the
  column empty rather than breaking the alignment to say so. Say what it is
  called too — `symbolName="mu, how much grip two surfaces have"` puts that on a
  tooltip over the letter, and a learner who cannot pronounce a symbol cannot
  ask anyone about it or type it into a search. The kit has no table of these
  and never will: the letter that means wavelength in optics means a decay rate
  in finance, and only the artifact knows which lesson it is in. Without one the
  tooltip falls back to the row's own words, which is a floor, not the job done.
- **Every letter gets a row.** If it appears in the formula, it appears in the
  panel — including the ones the artifact holds fixed. A card showing _v_ and
  _K_ under a caption that says `K = ½mv²` is asking the learner to
  take _m_ on trust, and a mass that lives only in a `const` at the top of the
  file is a number they cannot see. A constant is a `Readout` with the value in
  it; make it a `Slider` instead the moment varying it is part of the point.
- **Show the substitution.** A readout that is a relation carries it —
  `formula="= F/m"` — and, with `numbers="= 10.0/3.0"` built from this frame's
  values, that formula becomes a switch: one tap and every formula in the card
  fills in at once, with the answers already sitting on the right. Doing the
  substitution by hand is the step a learner skips, and skipping it is how a
  formula stays decoration.

Open the first line of each file with a one-sentence comment saying what it
shows — that line is what the next artifact's author sees in the listing.

## Before you register

Typechecking says it runs. It does not say it is right, and the two failures
that matter most both pass a typecheck cleanly: a figure that never changes,
and a figure that is confidently wrong. Read your own file back against four
questions — it takes a moment and it is the difference between a figure the
learner trusts and one they catch out.

1. **Does the interaction do anything?** Work every control. If a canvas figure
   redraws identically every frame, pass `animated={false}`; if a button changes
   nothing a learner would notice, it is decoration.
2. **Do the numbers close?** Add up every quantity you print. Check each against
   the readout that also shows it. Substitute the formula you display and
   confirm it produces the value beside it — a row reading `= 1 − 300/800`
   next to `63 %` is off by a factor of a hundred, and it is the learner
   following most closely who finds it.
3. **Is every claim true?** Not "does the formula match the textbook" — does the
   *picture* claim anything the subject does not support? Walk each channel and
   say out loud what it is asserting. This is where a figure teaches something
   false while every line of its code is correct.
4. **Would it survive the extremes?** Drag every control to both ends in your
   head. Labels with no stream under them, arrows of zero length, a curve off
   the top of the plot, a divide by zero at the minimum — the ends of a slider
   are exactly where a curious learner goes first.
5. **Does it hold at every width, at those extremes?** The two multiply: the
   longest label the sliders can produce, in the narrowest panel. That is where
   things get clipped, and clipped is worse than cramped because a number
   missing its first digit still reads as a number.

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
