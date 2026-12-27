import { defineConfig } from "astro/config";

// Static pages only.
export default defineConfig({
  site: "https://sbo.moandthemonkeys.com",
  output: "static",
  trailingSlash: "always",
  build: { format: "directory" },
});
