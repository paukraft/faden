import { REASONING_LEVELS, type ReasoningLevel } from "@workspace/contracts"
import type { Db } from "../db/index.ts"
import { transact } from "../db/index.ts"

/**
 * The settings that are this app's rather than Pi's.
 *
 * Pi owns credentials — which accounts exist and whether they work. What this
 * app decides is which of them it will actually use, and what a turn runs on
 * when neither the message nor the thread has an opinion. Both are one row in
 * `preference`, read together because there is no case for reading one alone.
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
}

const DISABLED = "providers.disabled"
const MODEL = "model.default"
const REASONING = "reasoning.default"

export function getPreferences(db: Db): Preferences {
  const rows = db.prepare(`SELECT key, value FROM preference`).all() as {
    key: string
    value: string
  }[]
  const stored = new Map(rows.map((row) => [row.key, row.value]))

  const reasoning = stored.get(REASONING) as ReasoningLevel | undefined
  return {
    disabledProviders: parseIds(stored.get(DISABLED)),
    defaultModel: stored.get(MODEL) ?? null,
    // Hand-editable, like the rest of this table: a level that is not one
    // reads as no preference rather than as a level nothing supports.
    defaultReasoning:
      reasoning && REASONING_LEVELS.includes(reasoning) ? reasoning : null,
  }
}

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
