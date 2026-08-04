//  @ts-check

import { tanstackConfig } from "@tanstack/eslint-config"

/**
 * Shared by every package that lints. Kept here rather than copied into each
 * one, because two configs that are meant to be identical drift.
 */
export const base = [
  ...tanstackConfig,
  {
    rules: {
      "import/no-cycle": "off",
      "import/order": "off",
      "sort-imports": "off",
      "@typescript-eslint/array-type": "off",
      "@typescript-eslint/require-await": "off",
      "pnpm/json-enforce-catalog": "off",
      // This project does not run `noUncheckedIndexedAccess`, so TypeScript
      // types `array[i]` as always present and the rule reads every guard
      // around one as dead. The guards are correct and the types are the
      // optimistic ones — so the rule, not the code, is what gives.
      "@typescript-eslint/no-unnecessary-condition": "off",
    },
  },
  {
    ignores: ["eslint.config.js", ".prettierrc"],
  },
]
