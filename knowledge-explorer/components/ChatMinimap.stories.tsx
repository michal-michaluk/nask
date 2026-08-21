// ChatMinimap story — composed exactly like ChatWindow composes it: a real
// scrollable message column whose message divs are wired into messageRefs,
// with the minimap docked on the right. The messages are pact-shaped turns
// (user prompt + assistant answer with headings) so the outline preview and
// node rail render real content. ChatMinimap itself fetches nothing.
import type { Meta, StoryObj } from "@storybook/react";
import { useRef } from "react";
import { ChatMinimap, useMessageRefs } from "./ChatMinimap";
import type { AgentMessage, AssistantMessage, UserMessage } from "@/lib/types";

function user(text: string, timestamp: number): UserMessage {
  return { role: "user", content: [{ type: "text", text }], timestamp };
}

function assistant(text: string, timestamp: number): AssistantMessage {
  return {
    role: "assistant",
    content: [{ type: "text", text }],
    provider: "deepseek",
    model: "deepseek-v4-flash",
    timestamp,
  };
}

const TURNS: AgentMessage[] = [
  user("Capture the REST scope into a pact contract.", 1787287669646),
  assistant(
    [
      "## Capture plan",
      "",
      "Start the dev server, curl each endpoint, distill oversized payloads.",
      "",
      "### Endpoints",
      "",
      "sessions, session detail, files, models, agent running state, home, skills, worktrees.",
    ].join("\n"),
    1787287679800,
  ),
  user("Distill the snapshot to a readable minimum.", 1787287682000),
  assistant(
    [
      "## Distillation",
      "",
      "Trim session lists to 3 entries and message arrays to 2 per turn.",
    ].join("\n"),
    1787287689000,
  ),
  user("Serve the pact files from the stub for Storybook.", 1787287692000),
  assistant(
    [
      "## Stub data strategy",
      "",
      "### Why",
      "",
      "Contract data and story data stay the same source.",
      "",
      "### How",
      "",
      "`__PACT_MOCK_URL__` + a fetch rewrite in the preview; the stub serves `pacts/*.json` on :8090.",
    ].join("\n"),
    1787287698000,
  ),
];

function MinimapDemo() {
  const messageRefs = useMessageRefs(TURNS.length);
  const scrollRef = useRef<HTMLDivElement | null>(null);

  return (
    <div
      style={{
        display: "flex",
        height: 480,
        border: "1px solid var(--border)",
        borderRadius: 8,
        overflow: "hidden",
        background: "var(--bg)",
        fontFamily: "var(--font-mono)",
      }}
    >
      <div ref={scrollRef} style={{ flex: 1, overflowY: "auto", padding: "18px 24px" }}>
        {TURNS.map((message, index) => (
          <div
            key={index}
            ref={(element) => {
              messageRefs.current[index] = element;
            }}
            style={{ marginBottom: 26 }}
          >
            {message.role === "user" ? (
              <div
                style={{
                  maxWidth: "85%",
                  background: "var(--user-bg)",
                  border: "1px solid rgba(59,130,246,0.2)",
                  borderRadius: 12,
                  padding: "8px 12px",
                  fontSize: 14,
                  lineHeight: 1.6,
                  color: "var(--text)",
                }}
              >
                {(message.content as { text: string }[]).map((block) => block.text).join("\n")}
              </div>
            ) : (
              <div style={{ fontSize: 14, lineHeight: 1.7, color: "var(--text)", whiteSpace: "pre-wrap" }}>
                {(message as AssistantMessage).content
                  .filter((block) => block.type === "text")
                  .map((block) => (block as { text: string }).text)
                  .join("\n\n")}
              </div>
            )}
          </div>
        ))}
        <div style={{ height: 40 }} />
      </div>
      <ChatMinimap
        messages={TURNS}
        streamingMessage={null}
        scrollContainer={scrollRef}
        messageRefs={messageRefs}
        onRevealHistory={() => {}}
      />
    </div>
  );
}

const meta = {
  title: "Chat/ChatMinimap",
  component: ChatMinimap,
  parameters: {
    layout: "padded",
    viewport: { defaultViewport: "desktop" },
  },
  render: () => (
    <div style={{ maxWidth: 900, margin: "0 auto" }}>
      <MinimapDemo />
    </div>
  ),
} satisfies Meta<typeof ChatMinimap>;

export default meta;
type Story = StoryObj<typeof meta>;

// Storybook 10 requires `args` when every component prop is required and meta
// declares none; the render (MinimapDemo) builds its own refs via hooks, so
// these mirror the same values and are consumed only by the type system.
export const Default: Story = {
  args: {
    messages: TURNS,
    streamingMessage: null,
    scrollContainer: { current: null },
    messageRefs: { current: [] },
    onRevealHistory: () => {},
  },
};
