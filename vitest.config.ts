import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["test/**/*.test.ts"],
    testTimeout: 180_000,
    coverage: { provider: "v8", include: ["src/**/*.ts"], exclude: ["src/bridge/worker.ts"], reporter: ["text"] },
  },
});
