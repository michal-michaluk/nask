// SessionSidebar story — the REAL component, driven entirely by the pact stub:
// on mount it fetches GET /api/sessions, GET /api/agent/running and
// GET /api/home (all recorded in pacts/pi-web-ui-api.json → served by the
// stub; .storybook/pact-routing.ts rewrites /api/* to it). No fixtures, no
// fetch mocks.
//
// NOTE on imports: this file intentionally imports the component via
// "../components/SessionSidebar" instead of "./SessionSidebar" because
// .storybook/main.ts aliases the exact request "./SessionSidebar" to a
// lightweight stand-in used only by the AppShell shell story (see that story
// and the T5 issues log). Both specifiers resolve to the same real module.
import type { Meta, StoryObj } from "@storybook/react";
import { SessionSidebar } from "../components/SessionSidebar";
import type { SessionInfo } from "@/lib/types";

const SESSION_ID = "01a022a5-8b8b-7f97-ad01-c8988699b78b";

const meta = {
  title: "Sidebar/SessionSidebar",
  component: SessionSidebar,
  parameters: {
    layout: "fullscreen",
    viewport: { defaultViewport: "desktop" },
  },
  render: (args) => (
    <div style={{ display: "flex", height: "100dvh", background: "var(--bg)" }}>
      <div
        style={{
          width: 320,
          flexShrink: 0,
          background: "var(--bg-panel)",
          borderRight: "1px solid var(--border)",
          display: "flex",
          flexDirection: "column",
        }}
      >
        <SessionSidebar {...args} />
      </div>
      <div style={{ flex: 1, display: "flex", alignItems: "center", justifyContent: "center", color: "var(--text-dim)", fontSize: 12 }}>
        session list area (chat column)
      </div>
    </div>
  ),
} satisfies Meta<typeof SessionSidebar>;

export default meta;
type Story = StoryObj<typeof meta>;

const noop = () => {};
const noopSession = (_session: SessionInfo, _isRestore?: boolean) => {};

/** Default mount state: no cwd selected yet. skipInitialProjectSelection keeps
 *  the sidebar from auto-selecting a cwd (which would trigger worktrees /
 *  file-list fetches the exact-match contract does not serve); the session
 *  tree + running state come straight from the stub. */
export const Default: Story = {
  args: {
    selectedSessionId: null,
    onSelectSession: noopSession,
    onNewSession: noop,
    skipInitialProjectSelection: true,
    onInitialRestoreDone: noop,
    onSessionDeleted: noop,
    onCwdChange: noop,
    onOpenFile: noop,
    onAtMention: noop,
    onAtMentions: noop,
    onBackgroundTaskDone: noop,
    onRunningSessionIdsChange: noop,
  },
};

/** The same stub-fed list with a session selected (highlight + unread-clear). */
export const SelectedSession: Story = {
  args: {
    ...Default.args,
    selectedSessionId: SESSION_ID,
  },
};
