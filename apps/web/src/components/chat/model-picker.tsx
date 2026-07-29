import { Fragment } from "react"

import { providerMark } from "@/components/provider-logos"
import type {
  ModelChoice,
  ModelListResponse,
  ReasoningLevel,
} from "@/lib/models"
import { findModel, reasoningLabels, withModel } from "@/lib/models"
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
} from "@workspace/ui/components/select"
import { cn } from "@workspace/ui/lib/utils"

/**
 * A rung per step up the model's ladder, lit up to the one selected — the
 * shortest bar is still legible, so the ramp starts at 40% rather than 1/n.
 *
 * "Off" is the ladder unlit rather than a rung on it, which is what makes each
 * step from there light exactly one more bar however many the model offers.
 */
function ReasoningBars({
  levels,
  level,
}: {
  levels: Array<ReasoningLevel>
  level: ReasoningLevel
}) {
  // typed wider than the filter narrows to, so "off" can still be looked up
  const rungs: Array<ReasoningLevel> = levels.filter((rung) => rung !== "off")
  // off isn't in there, so it falls out as none lit
  const lit = rungs.indexOf(level) + 1

  return (
    <span className="flex h-3.5 items-end gap-px" aria-hidden>
      {rungs.map((rung, index) => (
        <span
          key={rung}
          className={cn(
            "w-0.5 rounded-full transition-colors duration-150",
            index < lit ? "bg-current" : "bg-current/25"
          )}
          style={{
            height: `${40 + (60 * index) / Math.max(rungs.length - 1, 1)}%`,
          }}
        />
      ))}
    </span>
  )
}

/** Both triggers stay out of the way until you go looking for them. */
const trigger =
  "rounded-lg border-transparent bg-transparent px-2 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground data-popup-open:bg-accent data-popup-open:text-foreground dark:bg-transparent dark:hover:bg-accent pointer-coarse:h-9"

/**
 * Model and how hard it thinks — one control, since the second only makes sense
 * against the first, and picking a model can invalidate the level.
 *
 * It sits in the composer because Pi swaps models on a live session: dropping
 * to something cheap for one aside costs nothing and does not restart the
 * conversation, so the choice belongs next to the message it applies to.
 */
export function ModelPicker({
  catalogue,
  value,
  onChange,
}: {
  catalogue: ModelListResponse
  value: ModelChoice
  onChange: (choice: ModelChoice) => void
}) {
  const selected = findModel(catalogue, value.modelId)
  const SelectedLogo = selected ? providerMark(selected.providerId) : undefined
  const levels = selected?.reasoningLevels ?? []

  return (
    // The pair gives ground from the left: a narrow window takes the model's
    // name down to as much of it as fits, because the rung it is thinking at is
    // two glyphs wide and there is nothing to gain by squeezing that instead.
    <div className="flex min-w-0 items-center gap-0.5">
      <Select
        value={value.modelId}
        // nothing clears the selection, so the null branch never fires
        onValueChange={(next) => {
          if (next) onChange(withModel(catalogue, value, next))
        }}
      >
        <SelectTrigger
          className={cn(trigger, "min-w-0 *:data-[slot=select-value]:min-w-0")}
          aria-label="Model"
        >
          <SelectValue>
            {() => (
              <Fragment>
                {SelectedLogo ? <SelectedLogo className="size-3.5" /> : null}
                <span className="truncate">{selected?.name ?? "Model"}</span>
              </Fragment>
            )}
          </SelectValue>
        </SelectTrigger>

        <SelectContent
          side="top"
          align="start"
          sideOffset={6}
          alignItemWithTrigger={false}
          className="w-56"
        >
          {catalogue.providers.map((provider, index) => {
            const Logo = providerMark(provider.id)

            return (
              <Fragment key={provider.id}>
                {index > 0 ? <SelectSeparator /> : null}
                <SelectGroup>
                  <SelectLabel>{provider.name}</SelectLabel>
                  {provider.models.map((model) => (
                    // pr-7 keeps the label clear of the check
                    <SelectItem
                      key={model.id}
                      value={model.id}
                      className="pr-7"
                    >
                      {Logo ? <Logo className="size-4" /> : null}
                      <span className="flex-1">{model.name}</span>
                    </SelectItem>
                  ))}
                </SelectGroup>
              </Fragment>
            )
          })}
        </SelectContent>
      </Select>

      {/* A model with no reasoning ladder has nothing to offer here. */}
      {levels.length > 1 ? (
        <Select
          value={value.reasoning}
          onValueChange={(next) => {
            if (next) onChange({ ...value, reasoning: next as ReasoningLevel })
          }}
        >
          <SelectTrigger
            className={cn(trigger, "shrink-0")}
            aria-label="Reasoning effort"
          >
            <SelectValue>
              {(level: ReasoningLevel) => (
                <Fragment>
                  <ReasoningBars levels={levels} level={level} />
                  {/* The bars already say it, and on a phone the word is what
                      pushes the model's name out of its own control. */}
                  <span className="hidden sm:inline">
                    {reasoningLabels[level]}
                  </span>
                </Fragment>
              )}
            </SelectValue>
          </SelectTrigger>

          <SelectContent
            side="top"
            align="start"
            sideOffset={6}
            alignItemWithTrigger={false}
            className="w-40"
          >
            <SelectGroup>
              <SelectLabel>Reasoning effort</SelectLabel>
              {levels.map((level) => (
                <SelectItem key={level} value={level} className="pr-7">
                  <ReasoningBars levels={levels} level={level} />
                  <span className="flex-1">{reasoningLabels[level]}</span>
                </SelectItem>
              ))}
            </SelectGroup>
          </SelectContent>
        </Select>
      ) : null}
    </div>
  )
}
