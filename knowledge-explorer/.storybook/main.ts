import type { StorybookConfig } from "@storybook/nextjs";
import path from "node:path";
import { fileURLToPath } from "node:url";

// main.ts is loaded as ESM (file:// URL) — no __dirname; resolve from the
// config file's own location.
const configDir = path.dirname(fileURLToPath(import.meta.url));

const config: StorybookConfig = {
  framework: "@storybook/nextjs",
  stories: ["../components/**/*.stories.@(ts|tsx)"],
  addons: [
    "@storybook/addon-docs",
    "@storybook/addon-a11y",
  ],
  webpackFinal: async (config) => {
    // T5 shallow-render mocks (see docs/specs/ui-quality-gates.md Phase 3 T5
    // and the per-story issues log):
    //  - `@/hooks/useAgentSession` → ChatWindow cannot render fully against the
    //    exact-match pact stub (live agent-session lifecycle endpoints are not
    //    in the contract; they would 404 and fail the zero-console-error smoke
    //    gate). The mock returns the pact's recorded session/message shapes and
    //    never intercepts fetch.
    //  - `./SessionSidebar` → AppShell's shell story mounts the sidebar slot
    //    with a stub-driven stand-in (real GET /api/sessions through the pact
    //    routing helper) because the real sidebar's cwd flow hits worktrees /
    //    project-trust / file-list endpoints the stub does not serve.
    //
    // Implemented with NormalModuleReplacementPlugin (raw request match, runs
    // before resolution) instead of resolve.alias: the @storybook/nextjs
    // preset REBUILDS resolve.alias as an object after this hook runs (its own
    // webpackFinal re-spreads the alias map), so alias entries declared here
    // are either overwritten or outranked by Next's tsconfig-path `@/*` entry
    // (enhanced-resolve matches in declaration order — first match wins).
    const webpack = (await import("webpack")).default;
    config.plugins = config.plugins ?? [];
    config.plugins.push(
      new webpack.NormalModuleReplacementPlugin(
        /^@\/hooks\/useAgentSession$/,
        path.resolve(configDir, "mocks/useAgentSession.story.tsx"),
      ),
      new webpack.NormalModuleReplacementPlugin(
        /^\.\/SessionSidebar$/,
        path.resolve(configDir, "mocks/SessionSidebar.story.tsx"),
      ),
    );
    return config;
  },
};

export default config;
