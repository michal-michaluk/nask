// Client-side helper for POST /api/agent/[id].
//
// Every /api/agent/[id] route returns one of:
//   { success: true, data: <result> }
//   { error: string }              (non-2xx)
//
// Call sites previously repeated the same 5-line fetch block 13× in
// hooks/useAgentSession.ts. This helper collapses that down to one line.

// Base-url indirection: when `globalThis.__PACT_MOCK_URL__` is set (e.g. by the
// Storybook preview against the Pact stub server), the /api call in this helper
// is prefixed with that origin. Defaults to "" so runtime behavior is unchanged
// — the API resolves relative to the current origin. Note: this hook only covers
// fetches in this module (POST /api/agent/[id]); other components' direct
// /api/... fetches are untouched (see docs/specs/ui-quality-gates.md O1).
export function getApiBaseUrl(): string {
  const mockUrl = (globalThis as { __PACT_MOCK_URL__?: string }).__PACT_MOCK_URL__;
  return mockUrl ?? "";
}

export class AgentCommandError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly code?: string,
    public readonly accepted?: boolean,
  ) {
    super(message);
    this.name = "AgentCommandError";
  }
}

export function isPromptRejectedError(error: unknown): error is AgentCommandError {
  return error instanceof AgentCommandError
    && error.code === "prompt_rejected"
    && error.accepted === false;
}

export async function sendAgentCommand<T = unknown>(
  sessionId: string,
  command: Record<string, unknown>,
): Promise<T> {
  const res = await fetch(`${getApiBaseUrl()}/api/agent/${encodeURIComponent(sessionId)}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(command),
  });
  const body = (await res.json().catch(() => ({}))) as {
    success?: boolean;
    data?: T;
    error?: string;
    code?: string;
    accepted?: boolean;
  };
  if (!res.ok || body.error) {
    throw new AgentCommandError(
      body.error ?? `HTTP ${res.status}`,
      res.status,
      body.code,
      body.accepted,
    );
  }
  return body.data as T;
}
