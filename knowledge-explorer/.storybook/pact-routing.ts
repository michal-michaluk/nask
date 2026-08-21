// Fetch-rewrite helper for Storybook stories (spec: docs/specs/ui-quality-gates.md
// — LEAN data strategy via the Pact stub, "Fetch routing for stories" note).
//
// When `globalThis.__PACT_MOCK_URL__` is set, every fetch whose URL starts
// with "/api/" is rewritten to `{__PACT_MOCK_URL__}{url}` so relative API calls
// hit the pact stub. When unset, fetch passes through untouched — arguments are
// forwarded as-is, so runtime behavior is byte-identical. No external deps.
//
// Absolute URLs (http(s)://...) and non-/api/ relative URLs are never touched.
// The mock URL is read on every call, so setting/clearing the global after
// install takes effect immediately. Install is idempotent and SSR-safe.
// A trailing slash on the base is normalized so "http://host:8090/" cannot
// produce "http://host:8090//api/...".

type PactMockGlobal = {
  __PACT_MOCK_URL__?: string;
  __pactRoutingInstalled?: boolean;
};

export function installPactRouting(): void {
  const g = globalThis as PactMockGlobal & { fetch?: typeof fetch };
  if (typeof g.fetch !== "function" || g.__pactRoutingInstalled) return;

  const originalFetch = g.fetch.bind(globalThis);
  g.fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
    const raw = g.__PACT_MOCK_URL__;
    const base = raw ? raw.replace(/\/+$/, "") : "";
    const isApiPath =
      typeof input === "string" && (input === "/api" || input.startsWith("/api/"));
    if (base && isApiPath) {
      return originalFetch(`${base}${input}`, init);
    }
    return originalFetch(input, init);
  }) as typeof fetch;

  g.__pactRoutingInstalled = true;
}
