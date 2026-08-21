// ChatWindow story — shallow-render variant (documented decision, T5 issues
// log). The REAL ChatWindow is rendered, but its useAgentSession hook is the
// Storybook mock (.storybook/mocks/useAgentSession.story.tsx, wired via a
// webpack alias in .storybook/main.ts): the real hook talks to live
// agent-session endpoints (/api/sessions/[id]?deferThinking=1,
// /api/agent/[id]/events SSE, /api/agent/[id] polls) that the exact-match pact
// stub does not serve — each would 404 and fail the zero-console-error smoke
// gate. The mock returns the session/message shapes recorded in
// pacts/pi-web-ui-api.json (no fetch interception anywhere) and the session
// prop below is the contract's recorded session info. The session list itself
// is still exercised against the stub by the SessionSidebar story.
import type { Meta, StoryObj } from "@storybook/react";
import { ChatWindow } from "./ChatWindow";
import type { SessionInfo } from "@/lib/types";

const meta = {
  title: "Chat/ChatWindow",
  component: ChatWindow,
  parameters: {
    layout: "fullscreen",
    viewport: { defaultViewport: "desktop" },
  },
  render: (args) => (
    <div style={{ height: "100dvh", display: "flex", flexDirection: "column", background: "var(--bg)" }}>
      <ChatWindow {...args} />
    </div>
  ),
} satisfies Meta<typeof ChatWindow>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Session info as recorded in pacts/pi-web-ui-api.json
 *  (GET /api/sessions → first entry). */
const PACT_SESSION: SessionInfo = {
  path: "/Users/michal/.pi/agent/sessions/--Users-michal-workspace-bottega-ai-mind--/2026-08-21T04-47-49-643Z_01a022a5-8b8b-7f97-ad01-c8988699b78b.jsonl",
  id: "01a022a5-8b8b-7f97-ad01-c8988699b78b",
  cwd: "/Users/michal/workspace/bottega-ai-mind",
  name: "general#82cc404d",
  created: "2026-08-21T04:47:49.643Z",
  modified: "2026-08-21T05:12:22.785Z",
  messageCount: 236,
  firstMessage: "You are implementing T2 `capture-contract` of a quality-gates plan for the Pi Web example app. You WRITE CODE.",
  projectRoot: "/Users/michal/workspace/bottega-ai-mind",
  projectKey: "/Users/michal/workspace/bottega-ai-mind",
  transient: false,
};

const noop = () => {};

// Storybook 10 requires `args` when every component prop is required and meta
// declares none; the per-story render sets the mocked-hook mode and renders
// ChatWindow from those args (same values as the previous hardcoded props).
const CHAT_ARGS = {
  session: PACT_SESSION,
  sessionRunning: false,
  newSessionCwd: null,
  newSessionDraftKey: null,
  onAgentEnd: noop,
  onAttentionNeeded: noop,
  onSessionCreated: noop,
  onSessionForked: noop,
  onBranchDataChange: noop,
  onSystemPromptChange: noop,
  onSystemPromptLoaderChange: noop,
  onSessionStatsChange: noop,
  onSessionStatsPanelOpen: noop,
  onContextUsageChange: noop,
  onOpenFile: noop,
  playDoneSound: noop,
};

/** Existing session: messages (user → thinking + tool calls → results → final
 *  answer) are the pact's recorded example shapes, fed through the mocked
 *  hook. ChatWindow mounts the composer, message list and minimap with zero
 *  network requests (the mock never fetches). */
export const ExistingSession: Story = {
  args: CHAT_ARGS,
  render: (args) => {
    (globalThis as { __STORY_CHAT_STATE__?: unknown }).__STORY_CHAT_STATE__ = { mode: "idle" };
    return <ChatWindow {...args} />;
  },
};

/** Running-state variant: the mock hook reports a busy agent (running tool
 *  phase, notices, live token/context stats) so the composer, status bar and
 *  notices render in their "agent active" state. */
export const RunningSession: Story = {
  args: { ...CHAT_ARGS, sessionRunning: true },
  render: (args) => {
    (globalThis as { __STORY_CHAT_STATE__?: unknown }).__STORY_CHAT_STATE__ = { mode: "running" };
    return <ChatWindow {...args} />;
  },
};
