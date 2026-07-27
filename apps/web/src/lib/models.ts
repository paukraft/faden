import type {
  ModelInfo,
  ModelListResponse,
  ModelProvider,
  ReasoningLevel,
} from "@workspace/contracts"
import { useCallback, useEffect, useState } from "react"

import { fetchModels } from "@/lib/server"

export type { ModelInfo, ModelListResponse, ModelProvider, ReasoningLevel }

export type ModelChoice = {
  modelId: string
  reasoning: ReasoningLevel
}

export const reasoningLabels: Record<ReasoningLevel, string> = {
  off: "Off",
  minimal: "Minimal",
  low: "Low",
  medium: "Medium",
  high: "High",
  xhigh: "Extra high",
  max: "Max",
}

/**
 * The catalogue, from the server.
 *
 * Not a list kept here: the server asks Pi which providers have working
 * credentials — minus any switched off in settings — so the picker shows what
 * this machine will actually run. Logging into another subscription with `pi`
 * makes it appear, with nothing to change in the app.
 *
 * `reload` is for the screen that changes the answer: switching a provider off
 * takes its models out of this list, and settings has to see that immediately.
 */
export function useModels(): {
  catalogue: ModelListResponse | null
  error: string | null
  reload: () => Promise<void>
} {
  const [catalogue, setCatalogue] = useState<ModelListResponse | null>(null)
  const [error, setError] = useState<string | null>(null)

  const reload = useCallback(async () => {
    try {
      setCatalogue(await fetchModels())
      setError(null)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "unknown")
    }
  }, [])

  useEffect(() => {
    void reload()
  }, [reload])

  return { catalogue, error, reload }
}

export function findModel(
  catalogue: ModelListResponse | null,
  modelId: string
): ModelInfo | undefined {
  return catalogue?.providers
    .flatMap((provider) => provider.models)
    .find((model) => model.id === modelId)
}

/** Every model, flattened — used to fall back when a saved choice is gone. */
export function firstModel(
  catalogue: ModelListResponse | null
): ModelInfo | undefined {
  return catalogue?.providers.flatMap((provider) => provider.models)[0]
}

/**
 * Moves a choice onto another model, keeping the effort where the new model
 * supports it. Models do not share a ladder — some have no reasoning at all —
 * so the level has to be re-checked on every switch.
 */
export function withModel(
  catalogue: ModelListResponse | null,
  choice: ModelChoice,
  modelId: string
): ModelChoice {
  const model = findModel(catalogue, modelId)
  const levels = model?.reasoningLevels ?? []

  if (levels.includes(choice.reasoning))
    return { modelId, reasoning: choice.reasoning }

  return {
    modelId,
    reasoning:
      levels.find((level) => level === catalogue?.defaultReasoning) ??
      // Middle of whatever this model does offer, so a switch never silently
      // drops to the cheapest setting.
      levels[Math.floor(levels.length / 2)] ??
      "medium",
  }
}

/**
 * What the composer starts on: whatever the thread last used, else the
 * server's configured default, else anything available.
 *
 * The thread's own choice only counts while it is still on offer — a provider
 * switched off in settings, or logged out, leaves the topic naming a model that
 * is no longer there, and the server would refuse the turn anyway.
 */
export function initialChoice(
  catalogue: ModelListResponse | null,
  thread: { model: string | null; reasoning: ReasoningLevel | null }
): ModelChoice | null {
  const remembered =
    thread.model && findModel(catalogue, thread.model) ? thread.model : null
  const modelId =
    remembered ?? catalogue?.defaultModelId ?? firstModel(catalogue)?.id ?? null
  if (!modelId || !catalogue) return null

  const base: ModelChoice = {
    modelId,
    reasoning: thread.reasoning ?? catalogue.defaultReasoning,
  }
  return withModel(catalogue, base, modelId)
}
