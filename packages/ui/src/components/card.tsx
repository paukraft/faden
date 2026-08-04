import { mergeProps } from "@base-ui/react/merge-props"
import { useRender } from "@base-ui/react/use-render"
import { cva } from "class-variance-authority"
import type { VariantProps } from "class-variance-authority"

import { cn } from "@workspace/ui/lib/utils"

/**
 * A card is a fill and nothing else.
 *
 * No edge drawn round it and nothing lifting off the page: the card is a
 * different surface from the page it is on, and that difference is the whole of
 * what says it is a card. An outline would say it twice and a shadow would say
 * it in a register the rest of the app never uses — the only things here that
 * cast one are the things genuinely above the page, dialogs and sheets and the
 * lifted composer.
 *
 * Two sizes, because that is what the app actually asks for: the larger one for
 * a card that is a thing in its own right, the smaller for a card that is a row
 * in a list of them. Radius travels with padding — a tight card wants a tighter
 * corner — so the pair moves together rather than being set twice at each site.
 *
 * Surface only, no layout. Cards here hold a column, a centred row and a
 * wrapping row in roughly equal measure, so the flex belongs to the caller.
 */
const cardVariants = cva("group/card bg-card", {
  variants: {
    size: {
      default: "rounded-2xl p-4",
      sm: "rounded-xl p-3",
    },
    /**
     * Pointing at a card moves it a shade further off the page, and pressing it
     * moves it under the finger. Transform as well as colour: the tint alone
     * reads as a hover target, the give reads as a thing you can press.
     */
    interactive: {
      true: "transition-[background-color,transform] duration-200 ease-out hover:bg-secondary active:scale-[0.995] motion-reduce:transition-none",
      false: "",
    },
  },
  defaultVariants: {
    size: "default",
    interactive: false,
  },
})

function Card({
  className,
  size = "default",
  interactive = false,
  render,
  ...props
}: useRender.ComponentProps<"div"> & VariantProps<typeof cardVariants>) {
  return useRender({
    defaultTagName: "div",
    props: mergeProps<"div">(
      {
        className: cn(cardVariants({ size, interactive }), className),
      },
      props
    ),
    render,
    state: {
      slot: "card",
      size,
    },
  })
}

export { Card, cardVariants }
