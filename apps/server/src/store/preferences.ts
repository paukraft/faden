import {
  REASONING_LEVELS,
  TUTOR_CHARACTERS,
  type ReasoningLevel,
  type TutorCharacter,
} from "@workspace/contracts"
import type { Db } from "../db/index.ts"
import { transact } from "../db/index.ts"

/**
 * The settings that are this app's rather than Pi's.
 *
 * Pi owns credentials — which accounts exist and whether they work. What this
 * app decides is which of them it will actually use, what a turn runs on when
 * neither the message nor the thread has an opinion, and the two things the
 * learner says about themselves rather than about a subject. All of it is rows
 * in `preference`, read together because there is no case for reading one alone.
 *
 * What is *not* here is anything the tutor concluded: that is the Knowledge
 * Passport, which the tutor rewrites section by section. These are the
 * learner's own settings, and nothing but this screen ever writes them — which
 * is the reason a name cannot go missing behind an `update_passport`.
 */
export interface Preferences {
  /**
   * Connected, but held out of the catalogue and refused to any turn.
   *
   * Provider ids, not model ids: switching off is something you do to an
   * account you are keeping, so it applies to everything that account offers.
   */
  disabledProviders: string[]
  /** `provider/id` a turn falls back to, or null to use the built-in default. */
  defaultModel: string | null
  defaultReasoning: ReasoningLevel | null
  /** What to call the learner, or null while they have not said. */
  learnerName: string | null
  /** How the tutor sounds. `standard` is the doctrine unaltered. */
  character: TutorCharacter
}

const DISABLED = "providers.disabled"
const MODEL = "model.default"
const REASONING = "reasoning.default"
const NAME = "learner.name"
const CHARACTER = "tutor.character"

/**
 * A name ends up in a system prompt, so it is bounded before it gets there.
 * Long enough for any name and a title with it; short enough that the field
 * cannot become a second set of instructions.
 */
const MAX_NAME = 60

export function getPreferences(db: Db): Preferences {
  const rows = db.prepare(`SELECT key, value FROM preference`).all() as {
    key: string
    value: string
  }[]
  const stored = new Map(rows.map((row) => [row.key, row.value]))

  const reasoning = stored.get(REASONING) as ReasoningLevel | undefined
  const character = stored.get(CHARACTER) as TutorCharacter | undefined
  return {
    disabledProviders: parseIds(stored.get(DISABLED)),
    defaultModel: stored.get(MODEL) ?? null,
    // Hand-editable, like the rest of this table: a level that is not one
    // reads as no preference rather than as a level nothing supports.
    defaultReasoning:
      reasoning && REASONING_LEVELS.includes(reasoning) ? reasoning : null,
    learnerName: normalizeName(stored.get(NAME)),
    character:
      character && TUTOR_CHARACTERS.includes(character)
        ? character
        : "standard",
  }
}

/**
 * What the learner is called, as they typed it.
 *
 * Blank is how the setting is removed rather than an error: clearing the field
 * and saving is the obvious way to take a name back, and storing an empty one
 * would put "their name is" in front of nothing in every briefing after it.
 */
export function setLearnerName(db: Db, name: string): string | null {
  const normalized = normalizeName(name)
  if (normalized) write(db, NAME, normalized)
  else clear(db, NAME)
  return normalized
}

export function setCharacter(db: Db, character: TutorCharacter): void {
  // The default is the absence of a setting, not a stored value: it adds
  // nothing to the prompt, and a row saying so would only be a row to keep true.
  if (character === "standard") clear(db, CHARACTER)
  else write(db, CHARACTER, character)
}

const normalizeName = (value: string | undefined): string | null =>
  value?.trim().slice(0, MAX_NAME) || null

/** Whether a `provider/id` spec belongs to a provider that is switched off. */
export function isDisabled(preferences: Preferences, model: string): boolean {
  return preferences.disabledProviders.includes(model.split("/")[0] ?? model)
}

export function setProviderEnabled(
  db: Db,
  providerId: string,
  enabled: boolean
): void {
  transact(db, () => {
    const current = getPreferences(db)
    const disabled = new Set(current.disabledProviders)
    if (enabled) disabled.delete(providerId)
    else disabled.add(providerId)
    write(db, DISABLED, JSON.stringify([...disabled]))

    // A default pointing at a provider just switched off would name a model
    // nothing can run. Clearing it falls back to the configured default, which
    // is at least something the picker will show.
    if (!enabled && current.defaultModel?.startsWith(`${providerId}/`)) {
      clear(db, MODEL)
    }
  })
}

export function setDefaults(
  db: Db,
  choice: { model: string; reasoning: ReasoningLevel }
): void {
  transact(db, () => {
    write(db, MODEL, choice.model)
    write(db, REASONING, choice.reasoning)
  })
}

/** Hand-editable state, so a malformed list means "none off", not a crash. */
function parseIds(json: string | undefined): string[] {
  if (!json) return []
  try {
    const parsed: unknown = JSON.parse(json)
    return Array.isArray(parsed)
      ? parsed.filter((id): id is string => typeof id === "string")
      : []
  } catch {
    return []
  }
}

function write(db: Db, key: string, value: string): void {
  db.prepare(
    `INSERT INTO preference (key, value) VALUES (?, ?)
       ON CONFLICT (key) DO UPDATE SET value = excluded.value`
  ).run(key, value)
}

function clear(db: Db, key: string): void {
  db.prepare(`DELETE FROM preference WHERE key = ?`).run(key)
}
