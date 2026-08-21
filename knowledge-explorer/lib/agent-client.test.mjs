import assert from "node:assert/strict";
import test from "node:test";
import { createJiti } from "jiti";

const jiti = createJiti(import.meta.url, {
  interopDefault: true,
  moduleCache: false,
});
const { AgentCommandError, isPromptRejectedError, sendAgentCommand, getApiBaseUrl } = await jiti.import("./agent-client.ts");

test("agent command HTTP rejections are distinguishable from transport failures", async (t) => {
  const originalFetch = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = originalFetch;
  });

  globalThis.fetch = async () => new Response(
    JSON.stringify({
      error: "Authentication failed",
      code: "prompt_rejected",
      accepted: false,
    }),
    { status: 500, headers: { "Content-Type": "application/json" } },
  );

  await assert.rejects(
    sendAgentCommand("session-id", { type: "prompt", message: "hello" }),
    (error) => {
      assert.equal(error instanceof AgentCommandError, true);
      assert.equal(error.status, 500);
      assert.equal(error.message, "Authentication failed");
      assert.equal(error.code, "prompt_rejected");
      assert.equal(error.accepted, false);
      assert.equal(isPromptRejectedError(error), true);
      return true;
    },
  );

  const transportError = new TypeError("connection reset");
  globalThis.fetch = async () => {
    throw transportError;
  };

  await assert.rejects(
    sendAgentCommand("session-id", { type: "prompt", message: "hello" }),
    (error) => {
      assert.equal(error, transportError);
      assert.equal(error instanceof AgentCommandError, false);
      assert.equal(isPromptRejectedError(error), false);
      return true;
    },
  );
});

test("only an explicit negative prompt acknowledgement is definitive", () => {
  assert.equal(
    isPromptRejectedError(new AgentCommandError("proxy failure", 502)),
    false,
  );
  assert.equal(
    isPromptRejectedError(new AgentCommandError("generic API failure", 500, "internal_error", false)),
    false,
  );
});

test("api base url defaults to relative /api when __PACT_MOCK_URL__ is unset", async (t) => {
  const originalFetch = globalThis.fetch;
  const originalMockUrl = globalThis.__PACT_MOCK_URL__;
  t.after(() => {
    globalThis.fetch = originalFetch;
    if (originalMockUrl === undefined) {
      delete globalThis.__PACT_MOCK_URL__;
    } else {
      globalThis.__PACT_MOCK_URL__ = originalMockUrl;
    }
  });

  delete globalThis.__PACT_MOCK_URL__;

  assert.equal(getApiBaseUrl(), "");

  let requestedUrl = "";
  globalThis.fetch = async (input) => {
    requestedUrl = String(input);
    return new Response(JSON.stringify({ success: true, data: { ok: true } }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  };

  await sendAgentCommand("session-id", { type: "prompt", message: "hello" });
  assert.equal(requestedUrl, "/api/agent/session-id");
});

test("api base url honors __PACT_MOCK_URL__", async (t) => {
  const originalFetch = globalThis.fetch;
  const originalMockUrl = globalThis.__PACT_MOCK_URL__;
  t.after(() => {
    globalThis.fetch = originalFetch;
    if (originalMockUrl === undefined) {
      delete globalThis.__PACT_MOCK_URL__;
    } else {
      globalThis.__PACT_MOCK_URL__ = originalMockUrl;
    }
  });

  globalThis.__PACT_MOCK_URL__ = "http://127.0.0.1:8090";

  assert.equal(getApiBaseUrl(), "http://127.0.0.1:8090");

  let requestedUrl = "";
  globalThis.fetch = async (input) => {
    requestedUrl = String(input);
    return new Response(JSON.stringify({ success: true, data: { ok: true } }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  };

  await sendAgentCommand("session-id", { type: "prompt", message: "hello" });
  assert.equal(requestedUrl, "http://127.0.0.1:8090/api/agent/session-id");
});
