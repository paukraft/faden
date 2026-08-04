import { originOn } from "@/lib/origin"

import type { ThemeMode } from "@/hooks/use-theme-mode"

/**
 * Artifacts are served by their own app on their own port, and embedded here as
 * a plain cross-origin iframe — see `apps/artifacts/vite.config.ts` for why.
 * The host is whichever one this page was opened at; see `lib/origin`.
 */
export const ARTIFACTS_ORIGIN = originOn(
  4819,
  import.meta.env.VITE_ARTIFACTS_ORIGIN
)

/**
 * The theme rides in on the URL so the artifact's first paint already matches;
 * later flips arrive by postMessage, because changing the src would reload it.
 */
export function artifactUrl(path: string, theme: ThemeMode) {
  return `${ARTIFACTS_ORIGIN}/a/${path}?theme=${theme}`
}

export type ArtifactThemeMessage = { type: "theme"; theme: ThemeMode }
