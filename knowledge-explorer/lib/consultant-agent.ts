import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseFrontmatter } from "./frontmatter";

export interface ConsultantAgent {
  systemPrompt: string;
  toolNames: string[];
}

const AGENT_RELATIVE_PATH = join(".pi", "agents", "consultant.md");

// knowledge-explorer/lib/consultant-agent.ts -> repo root is two levels up
// (eval/nask/), where the versioned .pi/agents/consultant.md lives.
// Avoid new URL(relative, import.meta.url) which bundlers try to resolve
// as module paths. Use import.meta.url string manipulation instead.
function resolveRepoRoot(): string {
  const url = new URL(import.meta.url);
  // url.pathname = /.../eval/nask/knowledge-explorer/lib/consultant-agent.ts
  const parts = url.pathname.replace(/\/+$/, "").split("/");
  parts.pop(); // consultant-agent.ts
  parts.pop(); // lib
  parts.pop(); // knowledge-explorer
  return parts.join("/");
}

export const DEFAULT_CONSULTANT_AGENT_PATH = join(resolveRepoRoot(), AGENT_RELATIVE_PATH);

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * `tools: ext:rag_search, read` in the agent frontmatter uses the
 * pi-subagents `ext:` prefix convention (the tool is an inline extension,
 * not a pi built-in). Strip it so the entries are real tool names.
 */
function stripExtPrefix(tools: unknown): string[] {
  const entries =
    typeof tools === "string"
      ? tools.split(",")
      : Array.isArray(tools)
        ? tools.map((entry) => String(entry))
        : [];
  return entries
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0)
    .map((entry) => entry.replace(/^ext:/, "").trim());
}

/**
 * Load the custom pi agent `consultant` from `.pi/agents/consultant.md`:
 * the file body becomes the session system prompt (prompt_mode: replace —
 * the default pi system prompt is ignored), and the frontmatter `tools:`
 * list becomes the session tool names with the `ext:` prefix stripped.
 *
 * Throws a readable error when the file is missing or the frontmatter is
 * missing / unparseable.
 */
export async function loadConsultantAgent(
  agentFilePath: string = DEFAULT_CONSULTANT_AGENT_PATH,
): Promise<ConsultantAgent> {
  let raw: string;
  try {
    raw = await readFile(agentFilePath, "utf8");
  } catch (error) {
    throw new Error(
      `Cannot read consultant agent file "${agentFilePath}": ${errorMessage(error)}`,
    );
  }

  const { data, rest } = parseFrontmatter(raw);
  if (!data) {
    throw new Error(
      `Consultant agent file "${agentFilePath}" has missing or invalid frontmatter`,
    );
  }

  const systemPrompt = rest.trim();
  const toolNames = stripExtPrefix(data["tools"]);

  return { systemPrompt, toolNames };
}
