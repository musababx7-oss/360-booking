// Runs one assistant turn on the Claude Agent SDK, locked down to the tools of the caller's role.
// No built-in tool (files, shell, web, subagents) is available, nothing is read from disk settings,
// and no session is written to disk. The only way the model can act is through the tools passed in.
import { mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { createSdkMcpServer, query } from "@anthropic-ai/claude-agent-sdk";
import type { AssistantTool } from "./tools";

export type RunInput = {
  system: string;
  prompt: string;
  tools: AssistantTool[];
  signal: AbortSignal;
  onText: (delta: string) => void;
  onToolStart: (name: string) => void;
};
export type RunResult = { ok: true } | { ok: false; error: "busy" | "failed" | "too_long" };

export type AssistantRunner = {
  /** True when no more turns can start now (each turn is one Claude Code process, so they are capped). */
  busy: () => boolean;
  run: (input: RunInput) => Promise<RunResult>;
};

const SERVER = "space360";
export const MODEL = "claude-sonnet-5-5";
// Belt and braces: `tools: []` already removes every built-in tool; these names are denied as well.
const BUILT_INS = ["Bash", "Read", "Write", "Edit", "Glob", "Grep", "WebFetch", "WebSearch", "Agent", "Task",
  "TodoWrite", "NotebookEdit", "Skill", "ToolSearch", "ListMcpResourcesTool", "ReadMcpResourceTool"];

export function agentSdkRunner(opts: { maxConcurrent?: number; maxTurns?: number } = {}): AssistantRunner {
  const max = opts.maxConcurrent ?? 2;
  let active = 0;
  // An empty folder as the working directory: there is nothing there to read even if a tool slipped through.
  const cwd = path.join(tmpdir(), "space360-assistant-empty");
  mkdirSync(cwd, { recursive: true });

  return {
    busy: () => active >= max,
    async run(input) {
      if (active >= max) return { ok: false, error: "busy" };
      active++;
      const abort = new AbortController();
      const onAbort = () => abort.abort();
      input.signal.addEventListener("abort", onAbort);
      try {
        const server = createSdkMcpServer({ name: SERVER, version: "1.0.0", tools: input.tools, alwaysLoad: true });
        const stream = query({
          prompt: input.prompt,
          options: {
            model: MODEL,
            systemPrompt: input.system,
            tools: [],
            disallowedTools: BUILT_INS,
            allowedTools: input.tools.map((t) => `mcp__${SERVER}__${t.name}`),
            permissionMode: "dontAsk",
            mcpServers: { [SERVER]: server },
            strictMcpConfig: true,
            settingSources: [],
            persistSession: false,
            maxTurns: opts.maxTurns ?? 8,
            cwd,
            includePartialMessages: true,
            abortController: abort,
            env: { ...process.env, CLAUDE_CODE_DISABLE_AUTO_MEMORY: "1", CLAUDE_AGENT_SDK_CLIENT_APP: "space360-assistant/1.0" },
          },
        });
        let result: RunResult = { ok: false, error: "failed" };
        for await (const m of stream) {
          if (m.type === "stream_event" && m.parent_tool_use_id === null) {
            const e = m.event;
            if (e.type === "content_block_delta" && e.delta.type === "text_delta") input.onText(e.delta.text);
            else if (e.type === "content_block_start" && e.content_block.type === "tool_use") {
              input.onToolStart(e.content_block.name.replace(`mcp__${SERVER}__`, ""));
            }
          } else if (m.type === "result") {
            result = m.subtype === "success" ? { ok: true } : { ok: false, error: m.subtype === "error_max_turns" ? "too_long" : "failed" };
          }
        }
        return result;
      } catch (err) {
        if (!abort.signal.aborted) console.error("assistant run failed", err);
        return { ok: false, error: "failed" };
      } finally {
        input.signal.removeEventListener("abort", onAbort);
        active--;
      }
    },
  };
}
