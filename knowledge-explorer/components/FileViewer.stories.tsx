// FileViewer story — the REAL component, rendering file content served by the
// pact stub: GET /api/files/Users/michal/workspace/bottega-ai-mind/AGENTS.md
// ?type=read is a recorded interaction (the captured AGENTS.md read), so the
// story displays actual contract data (markdown preview / source).
//
// Deliberate choices:
//  - `watchEnabled={false}` — the live-sync EventSource endpoint is not in the
//    contract; without it the story makes exactly one API call, which matches.
//  - no `cwd` prop — the git-diff fetch (`/api/git/diff?cwd=…`) is skipped
//    when cwd is undefined (component guard), keeping the story at zero
//    unmatched requests.
import type { Meta, StoryObj } from "@storybook/react";
import { FileViewer } from "./FileViewer";

const FILE_PATH = "/Users/michal/workspace/bottega-ai-mind/AGENTS.md";

const meta = {
  title: "Files/FileViewer",
  component: FileViewer,
  parameters: {
    layout: "fullscreen",
    viewport: { defaultViewport: "desktop" },
  },
  render: (args) => (
    <div style={{ display: "flex", height: "100dvh", background: "var(--bg)" }}>
      <div
        style={{
          flex: 1,
          minWidth: 0,
          display: "flex",
          flexDirection: "column",
          border: "1px solid var(--border)",
          borderRadius: 8,
          overflow: "hidden",
          margin: 16,
        }}
      >
        <FileViewer {...args} />
      </div>
    </div>
  ),
} satisfies Meta<typeof FileViewer>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Markdown file with no mode hint → auto-switches to Preview, rendering the
 *  captured AGENTS.md content (headings, tables, code fences) from the stub. */
export const MarkdownPreview: Story = {
  args: {
    filePath: FILE_PATH,
    watchEnabled: false,
    onAtMention: () => {},
  },
};

/** Same stub content forced into Source mode (syntax-highlighted markdown). */
export const SourceView: Story = {
  args: {
    ...MarkdownPreview.args,
    initialDisplayMode: "source",
  },
};
