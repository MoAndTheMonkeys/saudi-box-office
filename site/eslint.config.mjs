// The dev-kit's TypeScript rules, adapted for Astro: .astro files are covered by `astro check`, not linted here.
import js from "@eslint/js";
import { defineConfig, globalIgnores } from "eslint/config";
import globals from "globals";
import tseslint from "typescript-eslint";

export default defineConfig(
  globalIgnores([
    "**/dist/**",
    "**/.astro/**",
    "**/node_modules/**",
    "**/public/posters/**",
    "**/test-results/**",
    "**/playwright-report/**",
    "**/.worktrees/**",
    "**/*.d.ts",
  ]),
  js.configs.recommended,
  tseslint.configs.recommended,
  {
    files: ["**/*.{ts,mts}"],
    // Root configs and Node unit tests sit outside the site and Playwright TypeScript projects.
    languageOptions: {
      parserOptions: { projectService: { allowDefaultProject: ["*.ts", "*.mts", "tests/*.test.ts"] }, tsconfigRootDir: import.meta.dirname },
    },
    rules: {
      // A promise nobody awaits fails silently; an async function where a plain one is expected breaks its caller.
      "@typescript-eslint/no-floating-promises": "error",
      "@typescript-eslint/no-misused-promises": "error",
      "@typescript-eslint/no-explicit-any": "error",
      // A file past this size is two files: split it by what changes together.
      "max-lines": ["error", { max: 600, skipBlankLines: true, skipComments: true }],
    },
  },
  { files: ["public/*.js"], languageOptions: { sourceType: "script", globals: globals.browser } },
  { files: ["scripts/*.mjs", "*.mjs"], languageOptions: { sourceType: "module", globals: globals.node } },
  { linterOptions: { reportUnusedDisableDirectives: "error" } },
);
