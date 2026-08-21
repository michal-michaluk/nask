// MessageView stories — args-driven variants for every message role, with
// message/result payloads shaped after the examples recorded in
// pacts/pi-web-ui-api.json (`GET /api/sessions/[id]`) and distilled into
// readable turns (fixture data read at story-authoring time — same source the
// pact stub serves). No fetch mocks: MessageView itself fetches nothing on
// render (thinking blocks are lazy + user-triggered).
import type { Meta, StoryObj } from "@storybook/react";
import { MessageView } from "./MessageView";
import type {
  AgentMessage,
  AssistantMessage,
  CustomMessage,
  ToolResultMessage,
  UserMessage,
} from "@/lib/types";

const meta = {
  title: "Chat/MessageView",
  component: MessageView,
  parameters: {
    layout: "padded",
    // Match the app's chat column width so bubbles/diffs render as in-app.
    viewport: { defaultViewport: "desktop" },
  },
  render: (args) => (
    <div style={{ maxWidth: 820, margin: "0 auto", fontFamily: "var(--font-mono)" }}>
      <MessageView {...args} />
    </div>
  ),
} satisfies Meta<typeof MessageView>;

export default meta;
type Story = StoryObj<typeof meta>;

// ── User variants ───────────────────────────────────────────────────────────

export const UserPlainText: Story = {
  args: {
    message: {
      role: "user",
      content: [
        {
          type: "text",
          text: "Implement T2 capture-contract: generate a PACT contract file from REAL API responses of the running Pi Web app, plus response fixtures. Follow the spec at docs/specs/ui-quality-gates.md (Phase 2 T2, decisions C2/C3).",
        },
      ],
      timestamp: 1787287669646,
    } as UserMessage,
    cwd: "/Users/michal/workspace/bottega-ai-mind",
    onOpenFile: () => {},
    showTimestamp: true,
  },
};

export const UserSkillCommand: Story = {
  args: {
    message: {
      role: "user",
      content: [
        {
          type: "text",
          text: [
            '<skill name="implement" location="/Users/michal/.agents/skills/implement/SKILL.md">',
            "References are relative to /Users/michal/.agents/skills/implement.",
            "",
            "Execute the implementation plan node-by-node: for each node create a sub-task, run a subagent with check + review gates, log time/tokens, close it.",
            "</skill>",
            "",
            "Run it for T5 storybook-stories.",
          ].join("\n"),
        },
      ],
      timestamp: 1787287670000,
    } as UserMessage,
    cwd: "/Users/michal/workspace/bottega-ai-mind",
    onOpenFile: () => {},
    showTimestamp: true,
  },
};

// ── Assistant variants ──────────────────────────────────────────────────────

export const AssistantThinkingAndToolCalls: Story = {
  args: {
    message: {
      role: "assistant",
      content: [
        {
          type: "thinking",
          thinking: "Let me start by reading the source of truth documents, then explore the workspace structure to understand what I'm working with.",
          thinkingSignature: "reasoning_content",
        },
        {
          type: "toolCall",
          toolCallId: "call_00_LdvvTrOoGy4SL3SXRa8h6626",
          toolName: "read",
          input: {
            path: "/Users/michal/workspace/bottega-ai-mind/blueprints/web-agentic/example/docs/specs/ui-quality-gates.md",
          },
        },
        {
          type: "toolCall",
          toolCallId: "call_01_0KefdV3cuSplJn961ubY6170",
          toolName: "read",
          input: {
            path: "/Users/michal/workspace/bottega-ai-mind/blueprints/web-agentic/example/AGENTS.md",
          },
        },
      ],
      api: "openai-completions",
      provider: "deepseek",
      model: "deepseek-v4-flash",
      usage: {
        input: 1265,
        output: 153,
        cacheRead: 14848,
        cacheWrite: 0,
        cost: {
          input: 0.00017710000000000002,
          output: 0.00004284,
          cacheRead: 0.0000415744,
          cacheWrite: 0,
          total: 0.0002615144,
        },
      },
      stopReason: "toolUse",
      timestamp: 1787287669646,
    } as AssistantMessage,
    modelNames: { "deepseek:deepseek-v4-flash": "DeepSeek V4 Flash" },
    toolResults: new Map<string, ToolResultMessage>([
      [
        "call_00_LdvvTrOoGy4SL3SXRa8h6626",
        {
          role: "toolResult",
          toolCallId: "call_00_LdvvTrOoGy4SL3SXRa8h6626",
          toolName: "read",
          content: [
            {
              type: "text",
              text: "Read ui-quality-gates.md — approved spec for PACT/Storybook/a11y/VR gates (9 interactions, LEAN stub data strategy).",
            },
          ],
          isError: false,
          timestamp: 1787287672400,
        },
      ],
    ]),
    cwd: "/Users/michal/workspace/bottega-ai-mind",
    sessionId: "01a022a5-8b8b-7f97-ad01-c8988699b78b",
    entryId: "28da21d1",
    showTimestamp: true,
    prevTimestamp: 1787287669646,
  },
};

export const AssistantFinalAnswer: Story = {
  args: {
    message: {
      role: "assistant",
      content: [
        {
          type: "text",
          text: [
            "I have the full picture now.",
            "",
            "## Plan",
            "",
            "1. **PACT contracts** — capture the REST scope from the live instance",
            "2. **Stub-served stories** — every story fetches `/api/*` through the pact stub",
            "3. **Gates** — `sb:build` + Playwright smoke with zero console errors",
            "",
            "```sh",
            "npm run sb:build",
            "node scripts/sb-smoke.mjs",
            "```",
            "",
            "The stub serves the pact files themselves, so contract data and story data stay the same source.",
          ].join("\n"),
        },
      ],
      api: "openai-completions",
      provider: "deepseek",
      model: "deepseek-v4-flash",
      usage: {
        input: 1265,
        output: 312,
        cacheRead: 14848,
        cacheWrite: 0,
        cost: {
          input: 0.00017710000000000002,
          output: 0.00008736,
          cacheRead: 0.0000415744,
          cacheWrite: 0,
          total: 0.0003060344,
        },
      },
      stopReason: "endTurn",
      timestamp: 1787287679800,
    } as AssistantMessage,
    modelNames: { "deepseek:deepseek-v4-flash": "DeepSeek V4 Flash" },
    cwd: "/Users/michal/workspace/bottega-ai-mind",
    showTimestamp: true,
  },
};

export const ToolCallError: Story = {
  args: {
    message: {
      role: "assistant",
      content: [
        {
          type: "toolCall",
          toolCallId: "call_02_bad",
          toolName: "apply_patch",
          input: {
            patch: "*** Begin Patch\n*** Add File: lib/example.ts\n+export const ok = true;\n*** End Patch",
          },
        },
      ],
      api: "openai-completions",
      provider: "opencode",
      model: "claude-haiku-4-5",
      stopReason: "toolUse",
      timestamp: 1787287682000,
    } as AssistantMessage,
    modelNames: { "opencode:claude-haiku-4-5": "Claude Haiku 4.5" },
    toolResults: new Map<string, ToolResultMessage>([
      [
        "call_02_bad",
        {
          role: "toolResult",
          toolCallId: "call_02_bad",
          toolName: "apply_patch",
          content: [
            {
              type: "text",
              text: "Error: patch does not apply cleanly — hunks overlap at lib/example.ts:12",
            },
          ],
          isError: true,
          timestamp: 1787287682500,
        },
      ],
    ]),
    cwd: "/Users/michal/workspace/bottega-ai-mind",
    sessionId: "01a022a5-8b8b-7f97-ad01-c8988699b78b",
    entryId: "28da21d1",
    showTimestamp: true,
  },
};

// ── Special role variants ───────────────────────────────────────────────────

export const BashExecution: Story = {
  args: {
    message: {
      role: "bashExecution",
      command: "node scripts/pact-validate.mjs && node scripts/assert-pact-scope.mjs",
      output: "pact validate: OK\nassert-pact-scope: OK",
      exitCode: 0,
      truncated: false,
      timestamp: 1787287684000,
    } as AgentMessage,
    sessionId: "01a022a5-8b8b-7f97-ad01-c8988699b78b",
  },
};

export const CompactionSummary: Story = {
  args: {
    message: {
      role: "custom",
      customType: "compaction",
      display: true,
      content: [
        {
          type: "text",
          text: [
            "Captured the REST scope into pacts/pi-web-ui-api.json (9 interactions), wrote capture-contract.mjs, distilled oversized payloads, and verified with pact validate + assert-pact-scope.",
            "",
            "<read-files>",
            "docs/specs/ui-quality-gates.md",
            "pacts/pi-web-ui-api.json",
            "scripts/capture-contract.mjs",
            "</read-files>",
            "<modified-files>",
            "pacts/pi-web-ui-api.json",
            "test/pact/fixtures/sessions.json",
            "</modified-files>",
          ].join("\n"),
        },
      ],
      timestamp: 1787287689000,
    } as CustomMessage,
  },
};

export const StreamingAssistant: Story = {
  args: {
    message: {
      role: "assistant",
      content: [
        {
          type: "text",
          text: "The contract is captured. Now writing the stub server wrapper that serves the pact files…",
        },
      ],
      api: "openai-completions",
      provider: "deepseek",
      model: "deepseek-v4-flash",
      timestamp: 1787287690000,
    } as AssistantMessage,
    isStreaming: true,
    modelNames: { "deepseek:deepseek-v4-flash": "DeepSeek V4 Flash" },
    cwd: "/Users/michal/workspace/bottega-ai-mind",
  },
};
