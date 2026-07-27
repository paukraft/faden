import {
  REASONING_LEVELS,
  type ModelInfo,
  type ModelListResponse,
  type ModelProvider,
  type ReasoningLevel,
} from "@workspace/contracts"
import type { Db } from "../db/index.ts"
import { getPreferences } from "../store/preferences.ts"
import type { PiDriver } from "./piDriver.ts"

/** Sensible middle rung for a model that reports no ladder of its own. */
export const FALLBACK_REASONING: ReasoningLevel = "medium"

/**
 * What this machine can actually run, taken from Pi's catalogue.
 *
 * `getAvailable` filters to providers with working credentials, which is the
 * only honest list to put in a picker: offering a subscription you are not
 * logged into is a menu of ways to fail. It also means the picker grows by
 * running `pi` and `/login`, with nothing to change here.
 *
 * A provider switched off in settings drops out for the same reason, one step
 * further on: it works, and we are choosing not to use it.
 */
export function modelLister(
  driver: PiDriver,
  db: Db
): () => Promise<ModelListResponse> {
  return async () => {
    const runtime = await driver.runtime()
    const available = await runtime.getAvailable()
    const disabled = new Set(getPreferences(db).disabledProviders)

    const providers = new Map<string, ModelProvider>()
    for (const model of available) {
      const providerId = model.provider
      if (disabled.has(providerId)) continue
      let provider = providers.get(providerId)
      if (!provider) {
        provider = {
          id: providerId,
          name: runtime.getProvider(providerId)?.name ?? providerId,
          models: [],
        }
        providers.set(providerId, provider)
      }

      provider.models.push(toModelInfo(providerId, model))
    }

    const listed = [...providers.values()].sort((a, b) =>
      a.name.localeCompare(b.name)
    )
    const defaultModelId = driver.defaultModel ?? null

    return {
      providers: listed,
      // Only if it is one of the models above: a default naming something this
      // machine cannot reach — switched off, logged out, gone from the
      // catalogue — would leave the picker showing a blank.
      defaultModelId: listed.some((provider) =>
        provider.models.some((model) => model.id === defaultModelId)
      )
        ? defaultModelId
        : null,
      defaultReasoning: driver.defaultReasoning ?? FALLBACK_REASONING,
    }
  }
}

/**
 * One entry of Pi's catalogue, as the wire sees it.
 *
 * Shared by the picker's list and the per-provider one behind settings, so a
 * model reads the same in both — the only difference between those two is which
 * models they are asked for.
 */
export function toModelInfo(
  providerId: string,
  model: CatalogueModel
): ModelInfo {
  return {
    id: `${providerId}/${model.id}`,
    name: model.name,
    providerId,
    reasoningLevels: supportedLevels(model),
    contextWindow: model.contextWindow,
    // Providers strip images a model cannot read rather than refusing the
    // request, so this is what stops an attached photo vanishing silently.
    acceptsImages: model.input?.includes("image") ?? true,
  }
}

/** As much of Pi's model record as crosses this boundary. */
interface CatalogueModel {
  id: string
  name: string
  contextWindow: number
  input?: readonly string[]
  reasoning: boolean
  thinkingLevelMap?: Partial<Record<string, string | null>>
}

/**
 * The rungs a model really has.
 *
 * Pi maps its thinking levels per model and marks the unsupported ones `null`;
 * a level the map says nothing about falls back to the provider default, so
 * absence means supported. A non-reasoning model gets nothing but `off`.
 */
function supportedLevels(model: CatalogueModel): ReasoningLevel[] {
  if (!model.reasoning) return ["off"]
  const map = model.thinkingLevelMap
  if (!map) return REASONING_LEVELS
  return REASONING_LEVELS.filter((level) => map[level] !== null)
}
