import { defineConfig } from "vitest/config"
import { ForksPoolWorker } from "vitest/node"

export default defineConfig(({ mode }) => ({
  envDir: false,
  test: {
    // Bound simultaneous Pi loaders; several SDK suites also build multiple sessions.
    maxWorkers: 2,
    include: mode === "install" ? ["test/install.smoke.ts"] : ["test/**/*.test.ts"],
    // Registering even a faux provider refreshes Pi's built-in auth availability in
    // the background. Vitest normally merges the entire parent environment. Replace
    // it before worker startup; use a file as a non-directory home outside fixtures.
    pool: {
      name: "isolated-pi",
      createPoolWorker: (options) => new ForksPoolWorker({
        ...options,
        env: {
          // Only the opt-in distribution test lets Pi launch npm and Git.
          ...(mode === "install" ?
            {
              PATH: options.env.PATH,
              LATITUDE_ARCHIVE: options.env.LATITUDE_ARCHIVE,
              npm_config_registry: "https://registry.npmjs.org/",
              npm_config_globalconfig: "/dev/null",
              npm_config_ignore_scripts: "true",
              npm_config_update_notifier: "false",
              GIT_CONFIG_NOSYSTEM: "1",
              GIT_TERMINAL_PROMPT: "0",
              GIT_ALLOW_PROTOCOL: "file:https",
              GIT_CONFIG_COUNT: "3",
              GIT_CONFIG_KEY_0: `url.${new URL(".", import.meta.url).href}.insteadOf`,
              GIT_CONFIG_VALUE_0: "https://smoke.invalid/fixture/latitude",
              GIT_CONFIG_KEY_1: "url.https://github.com/.insteadOf",
              GIT_CONFIG_VALUE_1: "ssh://git@github.com/",
              GIT_CONFIG_KEY_2: "url.https://github.com/.insteadOf",
              GIT_CONFIG_VALUE_2: "git@github.com:"
            } :
            {}),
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
}))
