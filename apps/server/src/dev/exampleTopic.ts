import type { MessageKind } from "@workspace/contracts"
import { mkdirSync, writeFileSync } from "node:fs"
import { resolve } from "node:path"
import type { Db } from "../db/index.ts"
import { newId } from "../ids.ts"
import { recordArtifactVersion } from "../store/artifacts.ts"
import { createLessonPlan, setLessonStatus } from "../store/lessons.ts"
import { createMessage, tagMessage } from "../store/messages.ts"
import { citeSources, normalizeUrl } from "../store/sources.ts"
import { createThread, setPointer } from "../store/threads.ts"
import {
  createWorkspace,
  setRoadmap,
  setWorkspaceName,
} from "../store/workspaces.ts"
import type { ThreadHub } from "../threads/hub.ts"
import { writeLearningRecord } from "../workspace/files.ts"
import { readPassport, writePassport } from "../workspace/passport.ts"

/**
 * The worked example: a physics course already four points into its second
 * lesson.
 *
 * This is the conversation the interface was designed against, made real —
 * every turn tagged, every detour named, the queue pointer parked mid-lesson,
 * three artifacts bound to the turns that produced them. It exists so the app
 * has something to open before you have taught yourself anything, and so a
 * change to the stream, the legend or the panel can be judged against a known
 * shape rather than against whatever a model happened to say.
 *
 * Seeded straight into the database rather than replayed through a model: it
 * has to come out identical every time, and no tutor would.
 */

const DIR_NAME = "example-physics"

/** What the tutor wrote under the name, in the turn it named the topic. */
const DESCRIPTION = "The deep stuff, intuition first — no pop-sci hand-waving."

const GOAL =
  "Intuition first, then the deep stuff — relativity and quantum without " +
  "pop-sci hand-waving."

const MISSION = `# Physics

## Why

${GOAL}

## Who I am

Self-taught programmer. Comfortable with logic and code, rusty at maths beyond
basic algebra. I want to understand things, not pass an exam.

## Ground rules

- One point at a time. Never five.
- Intuition before the equation.
- Questions are not interruptions — follow them as far as they are useful.
- No fake rigour: say when a derivation is being skipped.

## Roadmap

1. Motion
2. Mass, weight & forces
3. Energy & momentum
4. Gravity & orbits

## Status

Lesson 2 in progress, at "F = m·a".
`

const PASSPORT = `# Knowledge Passport

_What stays true about this learner whatever they are studying. Evidence for any
of it lives in the topic it came from; only conclusions that would change how a
tutor of a different subject teaches belong here._

## How they learn

- One point, then a pause. Asked for it twice before it stuck, so it is not a
  preference to be traded against covering more. — physics 2026-07-03
- Tests a new idea by inventing a thought experiment and running it. Give these
  room; they are how the model gets checked. — physics 2026-07-03
- Proofs and derivations on demand only — curiosity about the subject carries
  this learner, not elegance. — physics 2026-07-06 (provisional, seen in one
  subject)

## What they can already do

- Rearranging formulae, once the two rules were named. — 2026-07-03
- Estimation, and a good instinct for whether an effect is big enough to matter.
  — 2026-07-03

## Watch out for

- Reads a unit as a label rather than as a quantity. Correct in passing, without
  ceremony. — first seen in physics
`

const NOTES = `# Notes

## Pacing and style

Wants one point then a pause, every time. Asked for this twice before it stuck,
so treat it as non-negotiable.

Thinks in analogies from programming and from everyday physical experience, and
tests ideas by inventing thought experiments — the empty-space thruster, the
fridge on the moon. Both were unprompted and both were right. Give these room;
they are how this learner checks their own model.

## Watch

Reads a unit as a label rather than as a quantity ("5 N/kg" for an
acceleration). Correct in passing, without ceremony.
`

const RECORD = `# Lesson 1 — Motion

## Covered

Speed, rearranging formulas, velocity vs speed, acceleration, motion graphs.

## What went well

Derived the physicist's test for acceleration unprompted — "if you need a push,
you're accelerating" — from a thought experiment about thrusters in empty space,
then immediately spotted that braking must count too. That is modelling, not
recall.

Read a flattening position-time graph correctly first time.

## Weak spots

Rearranging formulas took three passes before cancelling stopped looking like a
magic eraser. Worth a callback rather than a re-teach.

## Next

Forces. Mass vs weight first, since the moon question is the one that makes the
distinction stick.
`

interface SeedPoint {
  id: string
  title: string
  brief: string
  callbacks?: string[]
}

interface SeedLesson {
  slug: string
  title: string
  status: "done" | "active" | "planned"
  points: SeedPoint[]
}

const LESSONS: SeedLesson[] = [
  {
    slug: "01-motion",
    title: "Motion",
    status: "done",
    points: [
      { id: "l1p1", title: "Speed", brief: "Distance over time; units first." },
      {
        id: "l1p2",
        title: "Rearranging formulas",
        brief:
          "The same move to both sides. Drill it — this is the tool every " +
          "later lesson borrows.",
      },
      {
        id: "l1p3",
        title: "Velocity ≠ speed",
        brief: "Direction is part of it. Sets up orbits and momentum later.",
      },
      {
        id: "l1p4",
        title: "Acceleration",
        brief: "Rate of change of velocity, so turning counts.",
        callbacks: ["lesson 1: velocity includes direction"],
      },
      {
        id: "l1p5",
        title: "Motion graphs",
        brief:
          "Slope is the quantity above it. Position → velocity → acceleration.",
      },
    ],
  },
  {
    slug: "02-mass-weight-forces",
    title: "Mass, weight & forces",
    status: "active",
    points: [
      {
        id: "l2p1",
        title: "Mass vs weight",
        brief:
          "Stuff versus the pull on it. The bathroom scale is a newton-meter " +
          "in a kg costume.",
      },
      {
        id: "l2p2",
        title: "The newton",
        brief:
          "A unit of change, not of heaviness. 1 N accelerates 1 kg at 1 m/s².",
        callbacks: ["lesson 1: acceleration"],
      },
      {
        id: "l2p3",
        title: "F = m·a",
        brief:
          "Formalises the fridge intuition. Have them rearrange it themselves.",
        callbacks: ["lesson 1: rearranging formulas"],
      },
      {
        id: "l2p4",
        title: "Action & reaction",
        brief: "Forces come in pairs, on different objects.",
      },
      {
        id: "l2p5",
        title: "Apparent weight",
        brief: "Lifts and free fall — what a scale reads when it accelerates.",
      },
    ],
  },
  {
    slug: "03-energy-momentum",
    title: "Energy & momentum",
    status: "planned",
    points: [
      { id: "l3p1", title: "Kinetic energy", brief: "Why the v is squared." },
      {
        id: "l3p2",
        title: "Momentum",
        brief: "Mass × velocity, and why it is conserved.",
      },
      {
        id: "l3p3",
        title: "Conservation",
        brief: "Collisions, worked both ways.",
      },
      {
        id: "l3p4",
        title: "Pythagoras & vectors",
        brief: "Just-in-time maths, inside the collision that needs it.",
      },
    ],
  },
  {
    slug: "04-gravity-orbits",
    title: "Gravity & orbits",
    status: "planned",
    points: [
      {
        id: "l4p1",
        title: "Newton's law of gravitation",
        brief: "Inverse square.",
      },
      {
        id: "l4p2",
        title: "Scientific notation",
        brief: "Taught where the zeros bite.",
      },
      {
        id: "l4p3",
        title: "Why orbits don't fall",
        brief: "They do fall — sideways fast enough to miss.",
        callbacks: ["lesson 1: turning is accelerating"],
      },
    ],
  },
]

interface SeedMessage {
  role: "user" | "assistant"
  lesson: string
  content: string
  kind?: MessageKind
  pointId?: string
  /** A few words naming the turn — what the legend lists. */
  label?: string
  /** Slug of an artifact this turn published. */
  artifact?: string
  /** Pages this turn cited, drawn as pills under it. */
  sources?: { url: string; title: string }[]
}

/**
 * The transcript, verbatim.
 *
 * Turns are inferred from the alternation: a learner message and the reply it
 * produced share a turn, which is what binds an artifact to the answer rather
 * than to the question that asked for it.
 */
const MESSAGES: SeedMessage[] = [
  {
    role: "assistant",
    lesson: "01-motion",
    kind: "point",
    pointId: "l1p3",
    label: "Velocity ≠ speed",
    content: `**Velocity ≠ speed.**

Velocity = speed **plus direction**. 60 km/h north and 60 km/h south are the same *speed*, different *velocity*.

Drive a full circle at a constant 60 km/h → your speed never changes, your velocity changes the whole way round, because the direction keeps turning.

Sounds pedantic now. It's the thing that makes orbits and momentum work later.`,
  },
  { role: "user", lesson: "01-motion", content: "ok" },
  {
    role: "assistant",
    lesson: "01-motion",
    kind: "point",
    pointId: "l1p4",
    label: "Acceleration",
    artifact: "turning-is-accelerating",
    content: `**Acceleration** = how fast velocity changes.

$$
a = \\frac{\\Delta v}{t}
$$

(Δ just means "change in".) 0 → 100 km/h in 10 s → 10 (km/h) per second.

Units in physics proper: **m/s²** — "every second, velocity grows by that many m/s".

Here's the twist, and it follows straight from the last point: since velocity includes direction, **turning IS accelerating** — even at perfectly constant speed.

Check: a car drives a roundabout at a rock-steady 30 km/h. Is it accelerating? Why?`,
  },
  {
    role: "user",
    lesson: "01-motion",
    content: `yes it is as acceleration is connected with direction, as an example i tought of if you fly 30km/h in empty space straight you dont need any energy input you can jsut forever do that, but if you circle like in a roundabout you constantly need to have some thrusters running to do it therefore you are accelerating, does that make sense?

but also with that explaination if i go 30km/h straight in empty space and then fire thrusters in the direction i am currently going and then my km/h get slower and slower till 0 and then i stop, technically did i accelerate then? i guess yes based on my prior explaination`,
  },
  {
    role: "assistant",
    lesson: "01-motion",
    kind: "tangent",
    label: "Is slowing down acceleration too?",
    content: `Both right, and the second one is the better catch.

Your thruster test is exactly the physicist's test: **if you need a push, you're accelerating.** Straight and steady in empty space → no push needed. Circle → constant sideways push → accelerating. Nailed it.

And yes — slowing down is acceleration too. In everyday German/English "accelerate" means *speed up*, but in physics it means **any change in velocity**:

- speeding up → acceleration
- slowing down → acceleration (just pointing backwards)
- turning → acceleration (pointing sideways)

There's no separate word for braking. It's all the same thing with a different direction.

One more, then we close the lesson: a position-time graph starts steep and gradually flattens to horizontal. What did the object do?`,
  },
  {
    role: "user",
    lesson: "01-motion",
    content: "it slowed down till it stopped",
  },
  {
    role: "assistant",
    lesson: "01-motion",
    kind: "point",
    pointId: "l1p5",
    label: "Motion graphs",
    content: `Correct. Steep = fast, flattening = slowing, horizontal = position stops changing = standing still.

**Lesson 1 done.** You can now describe *any* motion: position → velocity → acceleration, each one the rate of change of the one before. That stacking is the whole idea, and it's also secretly what calculus is.

Logged to \`learning-records/\`. Say **go** for lesson 2 — forces, and why a kilogram on the moon is still a kilogram.`,
  },
  { role: "user", lesson: "02-mass-weight-forces", content: "go" },
  {
    role: "assistant",
    lesson: "02-mass-weight-forces",
    kind: "point",
    pointId: "l2p1",
    label: "Mass vs weight",
    content: `**Point 1: mass vs weight.** These are two different things and English lets you get away with mixing them up. Physics doesn't.

- **Mass** = how much *stuff* there is, and how stubbornly it resists being pushed. Unit: **kg**. Same everywhere in the universe.
- **Weight** = the *force* gravity pulls on that stuff with. Unit: **newton (N)**. Depends entirely on where you are.

A 1 kg rock is 1 kg on Earth, on the moon, and drifting in deep space. Its *weight* is ~10 N on Earth, ~1.6 N on the moon, ~0 N in deep space.`,
  },
  {
    role: "user",
    lesson: "02-mass-weight-forces",
    content: `ok but now i'm unsure, so like when i put 1kg on earth on a scale it says 1kg and on moon the same object now says less, but when i think about it the scale read should be correct as the object became less heavy and i can probbably easier move it? so like on the moon i can lift heavier`,
  },
  {
    role: "assistant",
    lesson: "02-mass-weight-forces",
    kind: "tangent",
    label: "Does a scale lie on the moon?",
    artifact: "mass-vs-weight",
    // The one number here the tutor could not have known: what the moon
    // actually pulls with. Cited, so the learner can see which part of the
    // answer came from outside the course.
    sources: [
      {
        url: "https://nssdc.gsfc.nasa.gov/planetary/factsheet/moonfact.html",
        title: "Moon Fact Sheet — NASA NSSDCA",
      },
      {
        url: "https://science.nasa.gov/moon/facts/",
        title: "Moon Facts — NASA Science",
      },
    ],
    content: `Two halves — one right, one worth separating carefully.

**Right:** on the moon your bathroom scale shows less. That's real, not a glitch.

**The catch:** a bathroom scale doesn't measure kg. It measures **force** — how hard you press down on it — and then quietly divides by Earth's gravity to print a kg number. It's a newton-meter wearing a kg costume. Take it to the moon and the costume lies: 1 kg rock → reads ~0.16 kg. The rock did not lose any atoms.

**Lifting vs moving** — the part people miss:

- *Lifting* on the moon: much easier. You're fighting gravity, and gravity is weaker there.
- *Shoving it sideways* on the moon: **exactly as hard as on Earth.** Mass didn't change, and sideways has no gravity to fight.

So a fridge on the moon is easy to pick up and just as brutal to stop once it's sliding at you. Astronauts genuinely have to relearn this.

Sanity check: how would you measure real mass on the moon, without trusting gravity?`,
  },
  {
    role: "user",
    lesson: "02-mass-weight-forces",
    content:
      "push it and see how much it resists? like the fridge thing, if i push both with the same force the heavier one moves slower",
  },
  {
    role: "assistant",
    lesson: "02-mass-weight-forces",
    kind: "point",
    pointId: "l2p2",
    label: "The newton",
    content: `That's it — and you just invented the actual definition. Real spacecraft use exactly that trick.

**Point 2: the newton.** Which brings us to the unit itself:

> **1 N** = the force that gives **1 kg** an acceleration of **1 m/s²**.

Read that again, because it's the sentence that trips everyone: a newton is **not** "how heavy something is". It's *how much change you're causing per second*. Force and acceleration are the same idea in two costumes.

$$
1\\,\\text{N} = 1\\,\\text{kg} \\cdot \\text{m/s}^2
$$

Handy anchor: on Earth, 1 kg weighs about **10 N** (9.81 if you're being precise). A medium apple ≈ 1 N — which is the only true part of the Newton apple story.`,
  },
  {
    role: "user",
    lesson: "02-mass-weight-forces",
    content:
      "ahh ok a N is not how much sth weighs, the apple thing stuck in my head, but its a unit for change",
  },
  {
    role: "assistant",
    lesson: "02-mass-weight-forces",
    kind: "point",
    pointId: "l2p3",
    label: "F = m·a",
    artifact: "same-push-two-masses",
    content: `Exactly that. Force is a unit of *change*, weight is just one particular force that happens to be pointing down.

**Point 3: F = m·a.** Now we can write the single most useful equation in mechanics:

$$
F = m \\cdot a
$$

Force = mass × acceleration. Same push on a heavier thing → less acceleration. That's your fridge intuition, formalised.

Your turn — and use the rearranging drill from lesson 1:

A **10 N** force acts on a **2 kg** box. What's its acceleration?`,
  },
  {
    role: "user",
    lesson: "02-mass-weight-forces",
    content:
      "F = m*a - so then we do /m so we end up with F/m = (m*a)/m which we cancle to F/m = a so a = 10N/2kg so that is then 5N/kg i guess ? lol",
  },
]

/** Title and one-line instruction for each artifact the transcript publishes. */
const ARTIFACTS: Record<string, { title: string; hint: string }> = {
  "turning-is-accelerating": {
    title: "Turning is accelerating",
    hint: "Hold the speed, watch the velocity turn",
  },
  "mass-vs-weight": {
    title: "Mass vs weight",
    hint: "Drag gravity — see what refuses to move",
  },
  "same-push-two-masses": {
    title: "Same push, two masses",
    hint: "Race them and read the acceleration off",
  },
}

/** The point the pointer sits on: `F = m·a`, asked and being answered. */
const POINTER_INDEX = 2

export interface SeedOptions {
  db: Db
  hub: ThreadHub
  /** Where topic directories live — normally `<dataDir>/workspaces`. */
  workspacesDir: string
  /**
   * `apps/artifacts/src/base`, which ships the components this seeds rows for.
   *
   * The base tree rather than the instance one: the example course has to come
   * out identical in a checkout that has taught nothing, so its figures are
   * part of Faden and are in version control with it.
   */
  artifactsBaseDir: string
  /** Origin of the artifacts app, for the published URLs. */
  artifactBaseUrl: string
  /** Written into the workspace files. Absent in tests that only want rows. */
  writeFiles?: boolean
}

export function seedExampleTopic(options: SeedOptions): {
  threadId: string
  dir: string
} {
  const { db, hub, workspacesDir, artifactsBaseDir } = options
  const dir = resolve(workspacesDir, DIR_NAME)

  // Re-runnable: the whole point of a fixture is that it comes back the same.
  // Everything else cascades from the workspace row.
  db.prepare(`DELETE FROM workspace WHERE dir = ?`).run(dir)

  const workspace = createWorkspace(db, { dir, title: "Physics (example)" })
  // A course four points in has been named, and naming it is what writes the
  // line under the name and files it under a subject.
  setWorkspaceName(db, workspace.id, {
    title: workspace.title,
    description: DESCRIPTION,
    category: "science",
  })
  const thread = createThread(db, {
    workspaceId: workspace.id,
    title: "Physics (example)",
  })

  if (options.writeFiles !== false) {
    writeWorkspaceFiles(dir)
    seedPassport(workspacesDir)
  }

  setRoadmap(
    db,
    workspace.id,
    LESSONS.map((lesson) => ({
      slug: lesson.slug,
      title: lesson.title,
      summary: null,
    }))
  )

  const lessonIds = new Map<string, string>()
  for (const lesson of LESSONS) {
    const plan = createLessonPlan(db, {
      workspaceId: workspace.id,
      slug: lesson.slug,
      title: lesson.title,
      points: lesson.points.map((point) => ({
        id: point.id,
        title: point.title,
        brief: point.brief,
        callbacks: point.callbacks ?? [],
      })),
      checks: [],
    })
    setLessonStatus(db, plan.id, lesson.status)
    lessonIds.set(lesson.slug, plan.id)
  }

  replayTranscript(db, hub, thread.id, lessonIds, {
    artifactsBaseDir,
    artifactBaseUrl: options.artifactBaseUrl,
  })

  setPointer(db, thread.id, {
    lessonId: lessonIds.get("02-mass-weight-forces")!,
    pointerIndex: POINTER_INDEX,
  })

  return { threadId: thread.id, dir }
}

function writeWorkspaceFiles(dir: string): void {
  mkdirSync(dir, { recursive: true })
  writeFileSync(resolve(dir, "MISSION.md"), MISSION, "utf8")
  writeFileSync(resolve(dir, "NOTES.md"), NOTES, "utf8")
  writeLearningRecord(dir, "01-motion", RECORD)
}

/**
 * The Knowledge Passport the example course would have written.
 *
 * The only thing this seed touches outside its own directory, and the one thing
 * it will not overwrite: the Passport belongs to whoever installed Faden, not to
 * the worked example, and re-seeding a demo is no reason to lose what a real
 * course established about a real person.
 */
function seedPassport(workspacesDir: string): void {
  if (readPassport(workspacesDir)) return
  writePassport(workspacesDir, PASSPORT)
}

/**
 * Writes the conversation as it would have been recorded live.
 *
 * Events are emitted as well as rows, so a client replaying from seq 0 gets
 * the same thread a client loading history over HTTP does — the example is
 * only useful if it exercises the real paths.
 */
function replayTranscript(
  db: Db,
  hub: ThreadHub,
  threadId: string,
  lessonIds: Map<string, string>,
  artifacts: { artifactsBaseDir: string; artifactBaseUrl: string }
): void {
  let turnId = ""

  MESSAGES.forEach((seed, index) => {
    // A learner message opens a turn and the reply it produces joins it —
    // which is what binds an artifact to the answer rather than to the
    // question. Two assistant messages in a row would be two turns, as
    // pressing Next twice produces.
    const previous = MESSAGES[index - 1]
    if (!previous || seed.role === "user" || previous.role === "assistant") {
      turnId = newId("turn")
      hub.emit(threadId, { type: "turn.start", turnId })
    }

    const message = createMessage(db, {
      threadId,
      turnId,
      role: seed.role,
      status: "complete",
      lessonId: lessonIds.get(seed.lesson) ?? null,
      ...(seed.kind ? { kind: seed.kind } : {}),
      ...(seed.pointId ? { pointId: seed.pointId } : {}),
      content: seed.content,
    })

    if (seed.label) {
      tagMessage(db, message.id, {
        kind: seed.kind ?? "tangent",
        label: seed.label,
      })
    }

    hub.emit(threadId, {
      type: "message.start",
      messageId: message.id,
      turnId,
      ordinal: message.ordinal,
      role: seed.role,
      kind: seed.kind ?? null,
      lessonId: message.lessonId,
      pointId: message.pointId,
      content: seed.content,
      createdAt: message.createdAt,
    })
    hub.emit(threadId, {
      type: "message.end",
      messageId: message.id,
      status: "complete",
      kind: seed.kind ?? null,
      label: seed.label ?? null,
      content: seed.content,
      thinking: null,
    })

    if (seed.sources) {
      const cited = citeSources(db, {
        threadId,
        turnId,
        entries: seed.sources.map((source) => {
          const parsed = normalizeUrl(source.url)
          if (!parsed) throw new Error(`Unusable seed source: ${source.url}`)
          return { url: parsed.url, title: source.title, host: parsed.host }
        }),
      })
      hub.emit(threadId, {
        type: "source.cited",
        turnId,
        sources: cited.map(({ url, title, host }) => ({ url, title, host })),
      })
    }

    if (seed.artifact) {
      publishArtifact(db, hub, {
        threadId,
        turnId,
        messageId: message.id,
        slug: seed.artifact,
        ...artifacts,
      })
    }

    if (seed.role === "assistant") {
      hub.emit(threadId, { type: "turn.end", turnId, reason: "complete" })
    }
  })
}

function publishArtifact(
  db: Db,
  hub: ThreadHub,
  input: {
    threadId: string
    turnId: string
    messageId: string
    slug: string
    artifactsBaseDir: string
    artifactBaseUrl: string
  }
): void {
  const meta = ARTIFACTS[input.slug]!
  const { artifact, version } = recordArtifactVersion(
    db,
    input.artifactsBaseDir,
    {
      threadId: input.threadId,
      // `example` is the base tree's namespace, and no learner's topic is
      // given it — see `artifactNamespace`.
      topic: "example",
      slug: input.slug,
      version: 1,
      title: meta.title,
      hint: meta.hint,
      messageId: input.messageId,
      turnId: input.turnId,
    }
  )

  hub.emit(input.threadId, {
    type: "artifact.created",
    artifactId: artifact.id,
    slug: artifact.slug,
    title: artifact.title,
    hint: artifact.hint,
    version: version.version,
    path: version.path,
    messageId: version.messageId,
    turnId: version.turnId,
    url: `${input.artifactBaseUrl}/a/${version.path}`,
  })
}
