// The built site in a real browser. `pnpm build` first; the tests serve dist/.
import { defineConfig } from "@playwright/test";

// Each run serves its own dist/ on a port the system gives it, and never takes a server already running for its own,
// so two checkouts on one box cannot test each other's builds. The server prints its port; webServer.wait keeps it in
// SBO_SITE_PORT before the workers start, and each worker reads this file again with that variable set.
const port = process.env.SBO_SITE_PORT;
export default defineConfig({
  testDir: "tests",
  testMatch: "*.spec.ts", // tests/*.test.ts run under node --test (check.toml, site-units)
  fullyParallel: true,
  // Share the machine with simultaneous worktree checks without changing CI or any test deadline.
  workers: process.env.SBO_TEST_WORKERS ? Number(process.env.SBO_TEST_WORKERS) : undefined,
  reporter: "line",
  timeout: 30_000,
  use: { baseURL: port ? `http://127.0.0.1:${port}` : undefined, viewport: { width: 1280, height: 900 } },
  webServer: { command: "node scripts/serve.mjs 0", wait: { stdout: /on http:\/\/127\.0\.0\.1:(?<sbo_site_port>\d+)/ }, reuseExistingServer: false },
  // Engines, not screens: a test names the screens it needs (reader.ts). Safari's and Firefox's run only the tests tagged for them.
  projects: [
    { name: "chromium" },
    { name: "webkit", grep: /@webkit/, use: { browserName: "webkit" } },
    { name: "firefox", grep: /@firefox/, use: { browserName: "firefox" } },
  ],
});
