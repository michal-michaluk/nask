// Storybook-only stand-in for `@/hooks/useAgentSession`, wired via a webpack
// alias in .storybook/main.ts (alias `@/hooks/useAgentSession` → this file).
//
// WHY (shallow-render decision, documented in the T5 issues log):
// The real hook talks to many endpoints the exact-match pact stub does not
// serve (`/api/sessions/[id]?deferThinking=1`, `/api/agent/[id]/events` SSE,
// `/api/agent/[id]` state polls, ...). Those would 404 against the stub and
// the browser logs a "Failed to load resource" console error for each one —
// which the Playwright smoke gate treats as a story failure. The pact has no
// interaction for the live agent/session lifecycle, so a fully-wired
// ChatWindow cannot render with zero console errors. Per the spec's T5
// allowance, ChatWindow stories render with a MOCKED hook instead.
//
// DATA POLICY: the mock is NOT an API mock — no fetch interception anywhere.
// Its message/entry payloads are the example shapes recorded in the PACT
// contract itself (`pacts/pi-web-ui-api.json`, `GET /api/sessions/[id]` —
// session 01a022a5), read at story-authoring time and inlined as typed args
// (fixture data, the same source the stub serves). Story variants are picked
// up from `globalThis.__STORY_CHAT_STATE__` (set by each story's render fn).
import { useCallback, useRef } from "react";
import type {
  AgentMessage,
  AssistantMessage,
  ToolResultMessage,
} from "../../lib/types";
import type { SessionStatsInfo } from "../../lib/pi-types";
import type { StreamingState } from "../../lib/streaming-message";
import type {
  AgentPhase,
  BuiltinSlashCommandResult,
  NoticeItem,
  QueuedMessages,
  SlashCommandInfo,
  ThinkingLevelOption,
  UseAgentSessionOptions,
} from "../../hooks/useAgentSession";

export type { AgentPhase, NoticeItem } from "../../hooks/useAgentSession";

// ── Fixture data (example shapes from pacts/pi-web-ui-api.json) ─────────────

/** The recorded `GET /api/sessions/01a022a5-…` assistant entry: thinking +
 *  two `read` tool calls (verbatim from the contract). */
const PACT_ASSISTANT_TOOLCALLS: AssistantMessage = {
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
  responseId: "d53a783b-2c62-43a6-b713-56e90abacecb",
  rawStopReason: "tool_calls",
};

const PACT_TOOL_RESULT_1: ToolResultMessage = {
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
};

const PACT_TOOL_RESULT_2: ToolResultMessage = {
  role: "toolResult",
  toolCallId: "call_01_0KefdV3cuSplJn961ubY6170",
  toolName: "read",
  content: [
    {
      type: "text",
      text: "Read AGENTS.md — nested-repo gitlink auto-bump hooks + auto-execution policy.",
    },
  ],
  isError: false,
  timestamp: 1787287673100,
};

const PACT_ANSWER: AssistantMessage = {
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
  responseId: "d53a783b-2c62-43a6-b713-56e90abacecb",
  rawStopReason: "end_turn",
};

const PACT_USER: AgentMessage = {
  role: "user",
  content: [
    {
      type: "text",
      text: "Implement T2 capture-contract: generate a PACT contract file from REAL API responses of the running Pi Web app, plus response fixtures. Follow the spec at docs/specs/ui-quality-gates.md (Phase 2 T2, decisions C2/C3).",
    },
  ],
  timestamp: 1787287669646,
};

/** Messages + entryIds mirror the pact's session-detail shape (a distilled,
 *  readable turn: user → tool calls → results → final answer). */
const PACT_MESSAGES: AgentMessage[] = [
  PACT_USER,
  PACT_ASSISTANT_TOOLCALLS,
  PACT_TOOL_RESULT_1,
  PACT_TOOL_RESULT_2,
  PACT_ANSWER,
];
const PACT_ENTRY_IDS = ["1ae3fee3", "28da21d1", "r-call-00", "r-call-01", "ans-1"];

// ── Model catalog (example shapes from `GET /api/models?cwd=…`) ─────────────
const PACT_MODEL_NAMES: Record<string, string> = {
  "deepseek:deepseek-v4-flash": "DeepSeek V4 Flash",
  "deepseek:deepseek-v4-pro": "DeepSeek V4 Pro",
  "opencode:claude-fable-5": "Claude Fable 5",
  "opencode:claude-haiku-4-5": "Claude Haiku 4.5",
  "opencode:claude-opus-4-5": "Claude Opus 4.5",
};
const PACT_MODEL_LIST: { id: string; name: string; provider: string }[] = [
  { id: "big-pickle", name: "Big Pickle", provider: "opencode" },
  { id: "claude-fable-5", name: "Claude Fable 5", provider: "opencode" },
  { id: "claude-haiku-4-5", name: "Claude Haiku 4.5", provider: "opencode" },
];
const PACT_THINKING_LEVELS: Record<string, string[]> = {
  "deepseek:deepseek-v4-flash": ["off", "low", "high", "max"],
  "deepseek:deepseek-v4-pro": ["off", "high", "max"],
  "opencode:claude-fable-5": ["minimal", "low", "medium", "high", "xhigh", "max"],
};
const PACT_THINKING_LEVEL_MAPS: Record<string, Record<string, string | null>> = {
  "deepseek:deepseek-v4-flash": {
    minimal: null,
    low: "low",
    medium: null,
    high: "high",
    max: "max",
  },
  "deepseek:deepseek-v4-pro": { minimal: null, low: null, medium: null, high: "high", max: "max" },
  "opencode:claude-fable-5": { off: null, xhigh: "xhigh", max: "max" },
};

// ── Story variants (set via globalThis.__STORY_CHAT_STATE__) ─────────────────
type StoryChatState = {
  mode?: "idle" | "running";
  messages?: AgentMessage[];
  entryIds?: string[];
};

function readStoryState(): StoryChatState {
  const state = (globalThis as { __STORY_CHAT_STATE__?: StoryChatState }).__STORY_CHAT_STATE__;
  return state ?? {};
}

const IDLE_STATS: SessionStatsInfo = {
  sessionFile: "/Users/michal/.pi/agent/sessions/--Users-michal-workspace-bottega-ai-mind--/2026-08-21T04-47-49-643Z_01a022a5-8b8b-7f97-ad01-c8988699b78b.jsonl",
  sessionId: "01a022a5-8b8b-7f97-ad01-c8988699b78b",
  sessionName: "general#82cc404d",
  userMessages: 1,
  assistantMessages: 2,
  toolCalls: 2,
  toolResults: 2,
  totalMessages: 5,
  tokens: { input: 1265, output: 465, cacheRead: 14848, cacheWrite: 0, total: 16578 },
  cost: 0.0005675488,
  totalActiveMs: 1120536,
};

const RUNNING_STATS: SessionStatsInfo = {
  ...IDLE_STATS,
  userMessages: 2,
  assistantMessages: 3,
  toolCalls: 4,
  toolResults: 3,
  totalMessages: 8,
  tokens: { input: 3420, output: 1108, cacheRead: 29140, cacheWrite: 512, total: 34180 },
  cost: 0.0019,
  totalActiveMs: 742000,
};

export function useAgentSession(options: UseAgentSessionOptions) {
  const { mode, messages, entryIds } = readStoryState();
  const running = mode === "running";

  const sessionIdRef = useRef<string | null>(options.session?.id ?? null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const lastUserMsgRef = useRef<HTMLDivElement | null>(null);

  const noop = useCallback(() => {}, []);
  const handleSend = useCallback((_text: string, _images?: unknown[]) => {}, []);
  const handleModelChange = useCallback((_provider: string, _modelId: string) => {}, []);
  const loadSlashCommands = useCallback(
    async (): Promise<SlashCommandInfo[]> => [],
    [],
  );
  const handleBuiltinSlashCommand = useCallback(
    async (): Promise<BuiltinSlashCommandResult> => ({ handled: false }),
    [],
  );

  const streamState: StreamingState = { isStreaming: false, streamingMessage: null };

  return {
    // session load
    loading: false,
    error: null,
    messages: messages ?? PACT_MESSAGES,
    entryIds: entryIds ?? PACT_ENTRY_IDS,
    streamState,
    // agent state
    agentRunning: running,
    bashRunning: false,
    pendingBash: null,
    // model state
    modelNames: PACT_MODEL_NAMES,
    modelList: PACT_MODEL_LIST,
    modelError: null,
    modelScopeWarnings: [],
    modelThinkingLevels: PACT_THINKING_LEVELS,
    modelThinkingLevelMaps: PACT_THINKING_LEVEL_MAPS,
    toolPreset: undefined,
    thinkingLevel: "high" as ThinkingLevelOption,
    // turn state
    retryInfo: null,
    contextUsage: running
      ? { percent: 62, contextWindow: 200000, tokens: 124000 }
      : null,
    forkingEntryId: null,
    isCompacting: false,
    compactError: null,
    compactResult: null,
    displayModel: { provider: "deepseek", modelId: "deepseek-v4-flash" },
    modelSwitching: false,
    sessionStats: running ? RUNNING_STATS : IDLE_STATS,
    // composer
    slashCommands: [] as SlashCommandInfo[],
    slashCommandsLoading: false,
    queuedMessages: { steering: [], followUp: [] } as QueuedMessages,
    // extension UI
    notices: (running
      ? [{ id: "notice-1", message: "Agent is running tools…", type: "info" as const }]
      : []) as NoticeItem[],
    extensionDialog: null,
    extensionCustomUi: null,
    extensionStatuses: [],
    extensionWidgets: [],
    respondToExtensionUi: noop,
    sendExtensionCustomInput: noop,
    isAutoModelSelection: false,
    agentPhase: running
      ? ({ kind: "running_tools", tools: [{ id: "t1", name: "bash", progress: "42%" }] } as AgentPhase)
      : (null as AgentPhase),
    isNew: false,
    // refs
    sessionIdRef,
    messagesEndRef,
    scrollContainerRef,
    lastUserMsgRef,
    promptAnchorActive: false,
    // handlers
    handleSend,
    handleAbort: noop,
    handleFork: noop,
    handleNavigate: noop,
    handleModelChange,
    handleCompact: noop,
    handleSteer: noop,
    handleFollowUp: noop,
    handlePromptWithStreamingBehavior: noop,
    handleAbortCompaction: noop,
    handleRecallQueue: noop,
    handleBuiltinSlashCommand,
    handleToolPresetChange: noop,
    handleThinkingLevelChange: noop,
    loadSlashCommands,
    scrollUserMsgToTop: noop,
  };
}

export default useAgentSession;
