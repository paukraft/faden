import type { TopicCategory } from "@workspace/contracts"
import { TOPIC_CATEGORIES } from "@workspace/contracts"
import type { Icon } from "@phosphor-icons/react"
import {
  AtomIcon,
  ChartLineUpIcon,
  CodeIcon,
  CompassIcon,
  GearIcon,
  HammerIcon,
  HeartbeatIcon,
  MathOperationsIcon,
  PaintBrushIcon,
  ScrollIcon,
  TranslateIcon,
  UsersThreeIcon,
} from "@phosphor-icons/react"

/**
 * The mark for each shelf.
 *
 * Here rather than in the contracts because an icon set is a client's choice —
 * the server files a course under `science` and has no opinion about atoms.
 * Exhaustive by type, so adding a category to the closed set fails the build
 * here rather than quietly drawing nothing.
 *
 * One object per subject and no abstractions: an atom for science, a hammer for
 * craft. Nothing here is a metaphor anyone has to work out, which is the whole
 * job of a mark read at fourteen pixels beside a title.
 */
const ICONS: Record<TopicCategory, Icon> = {
  science: AtomIcon,
  mathematics: MathOperationsIcon,
  computing: CodeIcon,
  engineering: GearIcon,
  humanities: ScrollIcon,
  language: TranslateIcon,
  arts: PaintBrushIcon,
  society: UsersThreeIcon,
  business: ChartLineUpIcon,
  health: HeartbeatIcon,
  craft: HammerIcon,
  other: CompassIcon,
}

const LABELS = new Map(
  TOPIC_CATEGORIES.map((category) => [category.id, category.label])
)

/** Null for a topic the tutor has not filed yet — there is nothing to draw. */
export function categoryIcon(category: TopicCategory | null): Icon | null {
  return category ? ICONS[category] : null
}

export function categoryLabel(category: TopicCategory | null): string | null {
  return category ? (LABELS.get(category) ?? null) : null
}
