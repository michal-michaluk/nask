import type { Preview } from "@storybook/react";
import { installPactRouting } from "./pact-routing";
import { withI18n } from "./decorators";
import "../app/globals.css";
import "katex/dist/katex.min.css";

// Pact stub base URL for stories (see docs/specs/ui-quality-gates.md — LEAN data
// strategy). When unset, the app's API client keeps its default relative /api
// behavior; when set, all /api calls are prefixed with this origin.
if (typeof globalThis !== "undefined") {
  (globalThis as { __PACT_MOCK_URL__?: string }).__PACT_MOCK_URL__ =
    "http://127.0.0.1:8090";
}

// Rewrite /api/* fetches to the stub origin when __PACT_MOCK_URL__ is set
// (fetch wrapper reads the global per call; pure passthrough when unset).
installPactRouting();

const preview: Preview = {
  // Global decorator: the app root wraps every screen in <I18nProvider>
  // (app/page.tsx); all app components call useI18n() which throws without it.
  decorators: [withI18n],
  parameters: {
    layout: "fullscreen",
    controls: {
      matchers: {
        color: /(background|color)$/i,
        date: /Date$/i,
      },
    },
  },
};

export default preview;
