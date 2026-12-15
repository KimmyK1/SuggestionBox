import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

/* Unit tests for pure server rules (hold rules, later the cycle and ranking). Run with npm test. */
export default defineConfig({
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  test: { include: ["src/**/*.test.ts"], environment: "node" },
});
