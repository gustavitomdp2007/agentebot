import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    globals: false,
    include: ["test/**/*.test.ts"],
    setupFiles: ["test/setup.ts"],
    // Los tests comparten la misma base (agentebot_test) y hacen TRUNCATE entre
    // tests, asi que no pueden correr en paralelo.
    fileParallelism: false,
    testTimeout: 20000,
    hookTimeout: 30000,
  },
});
