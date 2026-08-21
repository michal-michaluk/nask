import { execFile } from "child_process";
import { promisify } from "util";
import { defineTool, type InlineExtension } from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";

/**
 * Custom `rag_search` tool for the knowledge-explorer chat.
 *
 * Runs the local `rag` CLI (semantic search over the indexed `nask` knowledge
 * base) via `child_process.execFile` with an args array — never a shell string,
 * so the query is never interpolated into shell syntax.
 *
 * CLI contract (see docs/spec/knowledge-explorer.md §Custom tool `rag_search`):
 *
 *   rag search --json -k <k> --collection nask "<query>"
 *
 * The CLI prints model-load warnings to stderr; only stdout is parsed.
 */

const RAG_CLI = "rag";
const RAG_COLLECTION = "nask";
const RAG_DEFAULT_K = 5;
const RAG_MIN_K = 1;
const RAG_MAX_K = 10;
const RAG_TIMEOUT_MS = 60_000;
const RAG_MAX_BUFFER = 16 * 1024 * 1024;

export const RAG_SEARCH_EXTENSION_NAME = "pi-web-rag-search";

/** One result object returned by `rag search --json` (contract from the spec). */
export interface RagSearchResult {
  file: string;
  line_start: number;
  line_end: number;
  heading: string;
  collection: string;
  score: number;
  snippet: string;
}

export interface RagSearchOutput {
  /** Raw JSON array exactly as printed by the CLI (stdout, trimmed). */
  raw: string;
  /** Parsed search results. */
  results: RagSearchResult[];
}

/** Minimal `execFile`-compatible executor, injectable for unit tests. */
export interface ExecFileImpl {
  (
    command: string,
    args: string[],
    options?: { signal?: AbortSignal; timeout?: number; maxBuffer?: number },
  ): Promise<{ stdout: string; stderr: string }>;
}

const execFileAsync = promisify(execFile) as unknown as ExecFileImpl;

/** Clamp `k` to the [1, 10] range; default 5 when omitted. */
export function clampK(k: number | undefined): number {
  if (k === undefined || Number.isNaN(k)) return RAG_DEFAULT_K;
  return Math.min(RAG_MAX_K, Math.max(RAG_MIN_K, Math.trunc(k)));
}

/** Build the CLI args array (no shell, no interpolation). */
export function buildRagSearchArgs(query: string, k: number | undefined): string[] {
  return ["search", "--json", "-k", String(clampK(k)), "--collection", RAG_COLLECTION, query];
}

/** Parse trimmed CLI stdout into the raw JSON + result array; readable errors. */
export function parseRagOutput(stdout: string): RagSearchOutput {
  const raw = stdout.trim();
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err);
    throw new Error(`rag search failed: invalid JSON output from rag CLI (${detail})`);
  }
  if (!Array.isArray(parsed)) {
    throw new Error("rag search failed: rag CLI returned a non-array JSON value");
  }
  return { raw, results: parsed as RagSearchResult[] };
}

function toReadableCliError(err: unknown, signal: AbortSignal | undefined): Error {
  if (signal?.aborted) return new Error("rag search aborted");
  if (err instanceof Error && "code" in err) {
    const code = (err as NodeJS.ErrnoException).code;
    if (code === "ENOENT") {
      return new Error(
        "rag CLI unavailable: 'rag' was not found in PATH. Install the rag CLI and index the nask knowledge base (see README).",
      );
    }
    if (typeof code === "number") {
      return new Error(`rag search failed: command exited with code ${code}`);
    }
  }
  return new Error(`rag search failed: ${err instanceof Error ? err.message : String(err)}`);
}

export interface SearchKnowledgeBaseOptions {
  signal?: AbortSignal;
  /** Override the CLI executor (unit tests inject a mock here). */
  execFileImpl?: ExecFileImpl;
}

/** Run `rag search --json` against the nask collection and parse the results. */
export async function searchKnowledgeBase(
  query: string,
  k: number | undefined,
  options: SearchKnowledgeBaseOptions = {},
): Promise<RagSearchOutput> {
  const { signal, execFileImpl = execFileAsync } = options;
  let stdout: string;
  try {
    const result = await execFileImpl(RAG_CLI, buildRagSearchArgs(query, k), {
      signal,
      timeout: RAG_TIMEOUT_MS,
      maxBuffer: RAG_MAX_BUFFER,
    });
    stdout = result.stdout;
  } catch (err) {
    throw toReadableCliError(err, signal);
  }
  return parseRagOutput(stdout);
}

/**
 * Build the `rag_search` tool definition. `execFileImpl` is injectable so unit
 * tests can exercise `execute` without spawning the real CLI.
 */
export function createRagSearchToolDefinition(execFileImpl: ExecFileImpl = execFileAsync) {
  return defineTool({
    name: "rag_search",
    label: "rag_search",
    description:
      "Semantic search over the nask knowledge base (registry domain documentation). " +
      "Returns a JSON array of matching chunks with file, line_start, line_end, heading, " +
      "collection, score and snippet. Use the snippet/heading as context and cite file + heading.",
    promptSnippet: "Search the nask knowledge base (rag_search)",
    promptGuidelines: [
      "Cite sources as file path + heading (e.g. nask/domeny/... — \"Heading\").",
      "If the search returns nothing relevant, say the knowledge base has no answer instead of guessing.",
    ],
    parameters: Type.Object({
      query: Type.String({ description: "Search query (English or Polish)" }),
      k: Type.Optional(Type.Number({ description: "Number of results to return (default 5, max 10)" })),
    }),
    async execute(_toolCallId, params, signal, _onUpdate, _context) {
      const { raw, results } = await searchKnowledgeBase(params.query, params.k, { signal, execFileImpl });
      return {
        content: [{ type: "text", text: raw }],
        details: results,
      };
    },
  });
}

export const ragSearchTool = createRagSearchToolDefinition();

/** Inline extension registering `rag_search` (pattern: lib/project-command-env.ts). */
export const ragSearchExtension: InlineExtension = {
  name: RAG_SEARCH_EXTENSION_NAME,
  hidden: true,
  factory: (pi) => {
    pi.registerTool(ragSearchTool);
  },
};
