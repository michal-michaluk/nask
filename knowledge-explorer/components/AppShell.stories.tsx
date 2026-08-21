// AppShell story — the real top bar + shell layout with the welcome
// placeholder, plus the two T5 shallow-render mocks wired in
// .storybook/main.ts:
//   - SessionSidebar → stub-driven stand-in (.storybook/mocks/
//     SessionSidebar.story.tsx) which still consumes GET /api/sessions from
//     the pact stub; the real sidebar's cwd flow would hit worktrees /
//     project-trust / file-list endpoints the exact-match contract does not
//     serve (each would 404 and fail the zero-console-error smoke gate).
//   - useAgentSession → the ChatWindow hook mock (ChatWindow is only mounted
//     after a session is selected, which no story interaction triggers).
//
// next/navigation: the story opts into @storybook/nextjs's app-router mock
// (parameters.nextjs.appDirectory) which provides useRouter + useSearchParams
// contexts; AppShell never issues a fetch on this initial state (no cwd, no
// session), so everything on screen is driven by the stub or the mock.
import type { Meta, StoryObj } from "@storybook/react";
import { AppShell } from "./AppShell";

const meta = {
  title: "Shell/AppShell",
  component: AppShell,
  parameters: {
    layout: "fullscreen",
    nextjs: {
      appDirectory: true,
      navigation: { pathname: "/", query: {} },
    },
  },
} satisfies Meta<typeof AppShell>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

/** Mobile layout: sidebar collapses to an overlay drawer, the top bar shows
 *  the mobile toolbar (the smoke sets the viewport from this parameter). */
export const Mobile: Story = {
  parameters: {
    viewport: { defaultViewport: "mobile1" },
  },
};
