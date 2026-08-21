// FileExplorer story — the REAL component, rendering against the pact stub
// through the real fetch path (no mocks):
//   - GET /api/files/{cwd}?type=list  → the contract records only
//     `GET /api/files/.../AGENTS.md?type=read` (no directory-listing
//     interaction), so the exact-match stub answers 404 → FileExplorer
//     renders its built-in error state. That IS the stub's data — the story
//     proves the component's graceful degradation on a contract gap.
//   - GET /api/git/status?cwd=…       → likewise unmatched → 404 (swallowed
//     by the component; git section stays empty).
//
// The smoke gate treats those two 404s as expected (declared below in
// parameters.pact.allowed404 — every other console/page error still fails);
// this mirrors stub-smoke's own assertion that the stub is exact-match.
import type { Meta, StoryObj } from "@storybook/react";
import { FileExplorer } from "./FileExplorer";

const CWD = "/Users/michal/workspace/bottega-ai-mind";

const meta = {
  title: "Files/FileExplorer",
  component: FileExplorer,
  parameters: {
    layout: "fullscreen",
    viewport: { defaultViewport: "desktop" },
    pact: {
      // Unmatched-request 404s this story intentionally triggers against the
      // exact-match stub (URLs normalized: path + decoded query).
      allowed404: [
        `/api/files/${CWD}?type=list`,
        `/api/git/status?cwd=${CWD}`,
      ],
    },
  },
  render: (args) => (
    <div style={{ display: "flex", height: "100dvh", background: "var(--bg)" }}>
      <div
        style={{
          width: 300,
          flexShrink: 0,
          background: "var(--bg-panel)",
          borderRight: "1px solid var(--border)",
          overflow: "hidden",
        }}
      >
        <FileExplorer {...args} />
      </div>
    </div>
  ),
} satisfies Meta<typeof FileExplorer>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Default: loads the directory listing from the stub (which answers the
 *  contract's exact-match 404 for the unrecorded list interaction) and
 *  renders the component's error state + empty git section. */
export const Default: Story = {
  args: {
    cwd: CWD,
    onOpenFile: () => {},
    changesCollapsed: true,
  },
};

/** With the git changes panel expanded: the stub has no git/status
 *  interaction either, so the panel shows the (empty) changes count state. */
export const ChangesPanelExpanded: Story = {
  args: {
    ...Default.args,
    changesCollapsed: false,
  },
};
