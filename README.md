# Faden

A tutor that runs a course. One learner, one topic, one conversation that lasts
months.

Built on the method that worked in a hand-run predecessor course: a coding agent
teaching physics point by point, backed by durable markdown. The difference is
that the parts which used to live in the model's head — the queue position, the
score table, the list of recurring slips — are now state, so they survive a
context window.

## Running it

```bash
npx fadencli
```

That clones Faden to `~/.faden/app`, installs it, starts it, and opens the app.
The command it installs is `faden`; the package is `fadencli` only because npm
holds `faden` back as too close to names like `faker` and `sade`.
Node 22.19 or newer and `git` are the requirements — the server runs TypeScript
directly and opens its database with `node:sqlite`, and neither exists before
that. Bun installs the workspace and is fetched automatically if you don't have
it; nothing runs on it. No database to provision, no container, no key in a
config file. It runs on your own machine and keeps everything there.

| | |
| --- | --- |
| `faden start` | in the background; `-f` to stay in the foreground |
| `faden stop` · `restart` · `status` | |
| `faden open` | open the app in your browser |
| `faden logs -f` | follow the log |
| `faden update` · `upgrade` | pull, reinstall, restart if it was running |
| `faden doctor` | check this machine can run it |
| `faden topic …` | drive a course with no UI — see below |

`faden` run inside a checkout uses *that* checkout, so the same commands work
whether you installed it or cloned it. `FADEN_DATA_DIR` moves all of it.

To work on Faden rather than with it, clone it and skip the launcher:

```bash
git clone https://github.com/paukraft/faden.git
cd faden
bun install
bun dev
```

The launcher runs `serve` and a clone runs `dev`; the difference is a file
watcher on the API server, which an install has no use for. Either way all
three start:

| | |
| --- | --- |
| `:8181` | the app — **http://faden.localhost:8181** |
| `:4818` | API + WebSocket |
| `:4819` | artifacts |

`faden.localhost` is configured nowhere and needs no hosts file: RFC 6761
reserves everything under `.localhost` for loopback and browsers resolve it
themselves, the same on macOS, Windows and Linux. `localhost:8181` is the same
address if you prefer it.

Only the app's port is allowed to move. It is deliberately not `--strictPort`,
so if something already holds `8181` Vite takes the next one and `faden` reads
back where it landed rather than guessing. The other two are pinned, because
the app resolves them from fixed ports — one of those drifting is not a
fallback, it is a broken install that still claims to have started.

Open it and go to **Settings → Providers** first: it lists everything Pi
can talk to, and the tutor cannot run until one of them is connected. Sign in to
a subscription or paste a key there and Pi stores it in its own `auth.json`,
exactly as `/login` at a terminal would — so a machine already set up for `pi`
arrives connected.

Nothing needs configuring for a local run: the API binds loopback, wants no
token, and writes to `~/.faden`. The `.env.example` beside each app is there for
the cases that do — reaching it from another device, or pointing it somewhere
else.

Then press **+** and say what you want to learn, in as many words as you like.
That is the first message of the conversation: the tutor answers it, names the
topic itself, and asks what you're after before it teaches anything.

For something to look at first:

```bash
cd apps/server && bun run seed
```

That writes **Physics (example)** — a course four points into its second lesson,
with two named detours and three interactive figures bound to the turns that
produced them. It is the conversation the interface was designed against, seeded
straight into the database so it comes out identical every time. Re-runnable,
and safe while the server is up.

Drive it without a UI — against the running server, so a course can be driven
from a script and watched in the browser at the same time:

```bash
faden topic new-topic "physics, from scratch, for the maths I never did"
faden topic say <threadId> "ok lets continue"
faden topic next <threadId>          # the learner pressed Next
faden topic watch <threadId>         # stream events
```

`faden topic` with no arguments lists everything. In a checkout it is
`node src/cli/index.ts …` from `apps/server`, which is the same program.

### From a phone on the same network

All three servers already listen on every interface, and the app talks to the
API and the artifacts app at *the host it was itself opened at* — so opening
`http://<this-machine>:8181` from a phone is enough, whichever address that is:
the LAN IP, the Bonjour name (`scutil --get LocalHostName`), a Tailscale
`*.ts.net` name. A phone that resolved `localhost` would get the phone, which is
why the address cannot be baked in. Both non-IP suffixes are in `allowedHosts`
in the two Vite configs — Vite answers 403 to a `Host` header it was not told
about, though a bare IP it accepts anyway.

The one thing that does have to be configured is the token. Copy the two
templates and fill in the same random string in both:

```bash
cp apps/server/.env.example apps/server/.env
cp apps/web/.env.local.example apps/web/.env.local
```

`apps/server/.env`, loaded by `bun run dev`:

```
FADEN_HOST=0.0.0.0
FADEN_TOKEN=<any random string>
```

and the same string in `apps/web/.env.local`, which the browser sends:

```
VITE_SERVER_TOKEN=<same as FADEN_TOKEN>
```

The token is not optional: the server refuses a non-loopback bind without one,
because reaching the API means reaching an agent with shell on this machine.

`VITE_SERVER_ORIGIN` and `VITE_ARTIFACTS_ORIGIN` override the derived origins,
for the case they cover — a server genuinely on another host or port.

## Layout

| Path | What it is |
| --- | --- |
| `apps/server` | Pi session host, event log, teaching state, HTTP + WebSocket |
| `apps/artifacts` | Vite app; each artifact is a page, sharing a component kit |
| `apps/web` | The interface |
| `packages/contracts` | TypeBox schemas: entities, events, protocol, tool params |
| `packages/ui` | Shared shadcn components and the design system |
| `packages/cli` | The `faden` launcher published to npm — installs and supervises the above |

A topic's prose — mission, notes, glossary, learning records — is a directory of
markdown under `~/.faden/workspaces`, outside this repo. The tutor reads
and writes it with ordinary file tools, you can edit it by hand, and it outlives
this app entirely. The database indexes the structured parts. Point an existing
directory at a new thread with `new-workspace` if you already have one.

## Faden and your instance

What Faden is and what one installation has taught are kept apart, so a checkout
can be published without carrying anyone's courses with it:

| | |
| --- | --- |
| `apps/artifacts/src/kit` | components Faden ships — in git |
| `apps/artifacts/src/base` | the reference artifacts, and the seeded example's figures — in git |
| `apps/artifacts/src/instance` | every artifact the tutor writes here — **not** in git |
| `~/.faden` | database, workspaces, Pi sessions — outside the repo entirely |

The tutor may read `kit` and `base` and is told never to write to them, so a
reset to stock Faden is `rm -rf apps/artifacts/src/instance ~/.faden`.

Within its own tree it is asked to build itself a kit rather than a pile: a
component two artifacts on a subject both want moves to
`src/instance/<topic>/_shared/`, and one a second subject wants too moves to
`src/instance/_shared/`, imported as `@shared/<name>`. Anything that has plainly
outgrown that is promoted into `src/kit/` by hand — by you, since that is Faden.

The instance tree lives inside the app rather than beside the database because
an artifact outside the project root resolves neither its imports nor its
Tailwind utilities; `.gitignore` is what keeps it out of the repository.

## How it holds together

**The thread is forever; Pi sessions are disposable.** A topic is one unbroken
conversation, far longer than any context window. Rather than compacting — asking
a model to summarise its own spent tokens and hoping the important parts survive
— each fresh session is briefed from structured state that never degrades: the
mission, the learner's stated preferences, the glossary they own, open watch
items, recent scores, and the exact queue position. Older conversation is not
summarised at all; it stays searchable, and the tutor retrieves the specific
exchange it needs.

**The queue pointer lives in the database.** "One point, then stop" was a prose
convention in that predecessor, and the learner had to ask for it twice. Now the tutor
declares what each turn is doing, and only a point or a check moves the pointer —
so a four-turn tangent cannot lose anyone's place. **Next** in the composer is
that command, not a message the tutor has to interpret.

**Titles are committed; points are not.** The tutor lays out the whole course as
lesson titles up front, and writes each lesson's points just before teaching it —
a plan written for a stranger is aimed at nobody. So the sidebar shows where this
is going without inventing points that do not exist yet, and progress reads
"Lesson 2 of 13" rather than a fraction whose denominator moves.

**Every turn is named.** The tutor gives each one a few words in the learner's own
framing, which is what puts a four-turn detour in the table of contents at all.
Points take their names from the plan; a tangent has nothing else.

**Nothing reaches a client that is not persisted first.** Every event is written
with a monotonic sequence number before broadcast, so a mid-turn refresh, a
reconnect, and a hard kill all replay identically.

**Attachments are files in the workspace.** Pick a file in the composer — or
paste a screenshot, or drop one on it — and it is written into
`attachments/` in the topic's own directory, then named in the message with its
path. Images go to the model inline as well, so a photo of someone's working can
be marked like any other answer; a PDF it opens with the same file tools it uses
for the markdown. Uploads happen as the file is picked and are claimed by the
send that follows, so a file picked and then removed never reaches the tutor,
and the same upload cannot be spent twice.

**Artifacts are code, not blobs.** The agent writes real React into
`apps/artifacts`, imports the shared kit, and typechecks before publishing.
Versions are separate files, so scrolling back to an old message shows the
artifact as it was then.

**Nothing about the artifacts app is written down twice.** `artifact_path`
surveys it from disk — every artifact already built, the kit's exports, the
available design-system components — so the tutor reads a neighbour and extends
the kit instead of inventing a second house style. A list in the guide was stale
within a week; this one cannot be. Open each artifact with a one-line comment
saying what it shows: that line is what the next one's author sees.

## Environment

The model picker in the composer lists whatever Pi has working credentials for —
`/api/models` asks it, so connecting a provider in Settings, or logging into one
with `pi`, makes it appear. Pi swaps models on a live session, so the choice
applies per message and does not restart the conversation; the thread remembers
the last one.

**The briefing is sized to the model, not to the app.** A session is rolled when
it reaches a fraction of what the model can hold, rather than after a fixed
number of turns — so a 200k model runs long and an 8k one is replaced early,
with no setting to keep in sync. The same budget sizes the briefing: the
structured spine always goes in whole, and the verbatim tail and older learning
records are what shrink, because those are the two things `search_history` can
fetch back. A small model is briefed tightly rather than handed a conversation
it cannot read.

A *plan's* limit is not in the catalogue, though — Groq's free tier serves a
131k-window model but refuses anything over 8,000 tokens a minute, and the only
place that number exists is the refusal. So a refusal for size is read rather
than just displayed: the number in it becomes the budget for that model from
then on, the session is marked for replacement, and the raw JSON is turned into
a sentence. Pressing **Try again** then re-runs the turn against a briefing
built to fit. It cannot be known in advance, but it is only paid for once.

**Settings owns none of this.** `/api/providers` is a read of Pi's own auth —
a stored token, a key in `auth.json`, an environment variable it found — and the
socket carries `/login` and `/logout` rather than reimplementing them, because a
sign-in is a conversation: which method, open this URL, paste the code if the
callback cannot land. So a credential set here works at a terminal and the other
way round, and one that came from the environment shows as connected but is not
this app's to revoke.

| Variable | Default | Notes |
| --- | --- | --- |
| `FADEN_MODEL` | `openai-codex/gpt-5.6-sol` | Starting choice. Anthropic refuses third-party apps on Max plan limits |
| `FADEN_DATA_DIR` | `~/.faden` | Database and Pi session storage |
| `FADEN_PORT` | `4317` | API + WebSocket |
| `FADEN_ARTIFACT_PORT` | `4819` | Artifacts app origin |
| `FADEN_HOST` | `127.0.0.1` | Non-loopback requires `FADEN_TOKEN` |
| `FADEN_DRIVER` | — | `echo` to exercise the substrate without a model |

## UI components

```bash
bunx shadcn@latest add <name> -c apps/web        # or -c apps/artifacts
```

Components land in `packages/ui/src/components` and are shared by both apps.

## Tests

```bash
bun run test         # every package
bun run typecheck
bun run lint
```

Or one at a time:

```bash
cd apps/server && bun run test    # substrate, teaching state, tools, recovery
cd apps/web    && bun run test    # the projection from server state to screen
```

The same three run in CI on every push and pull request.

## License

MIT — see [LICENSE](LICENSE).
