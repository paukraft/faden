/**
 * The shared artifact kit.
 *
 * Deliberately small and meant to grow: when two artifacts need the same thing,
 * it belongs here rather than being written twice. This is the reuse the
 * teaching workspace always wanted and never got, made structural — artifacts
 * that build on a common kit look like one course instead of a pile of one-offs.
 *
 * Reach for `bun add` when a real library is warranted; nothing here is a cage.
 */
export {
  Canvas,
  readPalette,
  type CanvasProps,
  type Clock,
  type LegendItem,
  type Palette,
} from "./Canvas.tsx"
export { Controls, Readout, Slider, type SliderProps } from "./Controls.tsx"
export {
  arrow,
  car,
  cart,
  crate,
  ground,
  guide,
  SCALE_HEIGHT,
  scale,
  tag,
} from "./draw.ts"
export { Figure } from "./Figure.tsx"
export { formatNumber } from "./format.ts"
export { Tex } from "./Math.tsx"
export { useAnimationFrame } from "./useAnimationFrame.ts"
