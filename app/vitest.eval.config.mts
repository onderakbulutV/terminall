import { resolve } from "node:path";
import { defineConfig } from "vitest/config";

// npm run eval: the agent evals (evals/), apart from npm test
export default defineConfig({
  resolve: { alias: { "@shared": resolve("src/shared") } },
  test: { include: ["evals/**/*.eval.ts"], testTimeout: 4 * 60 * 60 * 1000, hookTimeout: 60_000 },
});
