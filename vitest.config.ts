import { defineConfig } from "vitest/config"
import { ForksPoolWorker } from "vitest/node"

export default defineConfig({
  envDir: false,
  test: {
    include: ["test/**/*.test.ts"],
    // Registering even a faux provider refreshes Pi's built-in auth availability in
    // the background. Vitest normally merges the entire parent environment. Replace
    // it before worker startup; use a file as a non-directory home outside fixtures.
    pool: {
      name: "isolated-pi",
      createPoolWorker: (options) => new ForksPoolWorker({
        ...options,
        env: {
          NODE_ENV: "test",
          VITEST: "true",
          TEST: "true",
          PI_OFFLINE: "1",
          LATITUDE_ISOLATED_WORKER: "1",
          HOME: import.meta.filename,
          USERPROFILE: import.meta.filename
        }
      })
    }
  }
})
