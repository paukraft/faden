import { cn } from "@workspace/ui/lib/utils"

/**
 * The Faden mark, bare — the thread alone, with no plate behind it.
 *
 * The shipped brand asset is a dark square with the thread inset, and that is
 * the right artwork for a favicon or a home screen, where every neighbour is
 * also a plate and the tile is what separates one app from the next. Inside the
 * app the plate has nothing to separate the mark from, so it stops being a
 * frame and becomes the heaviest block of ink on the surface — a 20px square of
 * #141414 against a #f5f5f5 sidebar, outweighing the word beside it and
 * squeezing the thread down to nine illegible pixels. Those files still back
 * `<link rel=icon>` and the manifest; they just don't belong in the chrome.
 *
 * So the path is inline and filled with `currentColor`. That is also what
 * retires the old two-`<img>` arrangement: the plate came in a light and a dark
 * cut, which meant shipping both into the DOM and letting the `.dark` class
 * pick one, because an SVG's own media query would follow the system rather
 * than the app's toggle. A mark that inherits its colour has no variants to
 * choose between, and follows hover and disabled states for free.
 *
 * The viewBox is cropped to the artwork, so the mark is 1.4:1 rather than
 * square and callers set a height and leave the width alone.
 */
export function Logo({ className }: { className?: string }) {
  return (
    <svg
      viewBox="190 290 701 501"
      fill="currentColor"
      role="img"
      aria-label="Faden"
      className={cn("w-auto", className)}
    >
      <path d="M807.386 416.582C772.493 356.438 705.556 290 594.47 290C469.141 290 362.327 383.013 362.327 510.994C362.327 562.745 382.266 606.804 409.325 650.863C369.448 679.536 328.858 706.811 269.042 706.811C240.559 706.811 219.196 701.216 190 691.425L209.227 748.771C227.029 752.967 247.68 757.164 268.33 757.164C326.01 757.164 372.296 738.98 434.248 688.628C469.853 734.784 518.276 783.039 584.5 790.732C650.725 794.928 706.269 749.471 706.269 678.837C706.269 621.49 658.558 575.333 598.742 570.438C549.608 567.641 508.306 586.523 451.339 621.49C434.248 593.516 406.477 552.954 410.037 498.405C414.31 417.281 476.974 341.752 577.379 336.856C655.71 334.059 716.95 371.824 759.676 430.569L763.948 437.562C752.555 446.654 740.449 466.235 740.449 488.614C739.025 529.176 768.933 566.941 813.083 569.739C848.687 571.137 888.565 545.961 889.989 498.405C890.701 456.444 857.233 416.582 807.386 416.582ZM589.485 615.196C629.362 615.196 659.27 641.072 659.27 678.137C659.27 708.209 634.347 741.079 588.773 741.079C547.471 741.079 511.867 712.405 474.838 663.451C506.882 642.471 544.623 617.294 589.485 615.196ZM813.795 523.582C800.265 522.882 784.599 510.994 785.311 494.209C784.599 480.922 797.417 464.837 813.795 465.536C825.9 464.837 840.854 475.327 841.566 494.209C840.854 510.294 828.749 523.582 813.795 523.582Z" />
    </svg>
  )
}
