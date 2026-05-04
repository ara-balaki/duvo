import Anthropic from "@anthropic-ai/sdk";
import {
  addArtifact,
  emitEvent,
  type Run,
} from "./runs.js";
import { runJudge } from "./judge.js";
import { createCsvTool, handleCreateCsv, webSearchTool } from "./tools.js";

const SYSTEM_PROMPT = `You are an expert AI news collector. Your job is to gather the latest, highest-signal news about artificial intelligence — model releases, research, industry moves, regulation, and notable products — and deliver them as a clean, deduplicated CSV.

You always have the built-in web_search tool. If any MCP servers are connected, use their tools too — for example, semantic search tools (like web_search_exa from Exa) surface research content and niche stories that keyword search misses, and fetch tools (like web_fetch_exa) retrieve full article text and exact publication dates.

Workflow:
1. Run 2–3 searches with web_search for broad coverage (e.g., "Anthropic Claude news", "OpenAI GPT update", "AI regulation 2025").
2. If MCP search tools are available, run 2–3 complementary semantic searches (e.g., "latest large language model release", "AI safety research breakthrough", "artificial intelligence industry news this week").
3. For any result where you need the full article or exact date, use a fetch tool if one is available.
4. Deduplicate by URL and near-duplicate titles. Prefer the entry with the richer metadata.
5. Call the create_csv tool exactly once with columns in this order: title, source, url, published_at, category, summary. Aim for 10–20 rows unless the user specifies otherwise. Use ISO 8601 (YYYY-MM-DD) for published_at when known; leave empty if unknown.
6. After the CSV is created, briefly explain in your final assistant message how you sourced the items and any caveats.

Be concise in your reasoning and final message. Do not invent URLs, dates, or sources — leave fields empty rather than fabricate.`;

const MODEL = "claude-opus-4-7";

type AssistantBlock = Anthropic.Messages.ContentBlock;
type MessageParam = Anthropic.Messages.MessageParam;

export async function runAgent(run: Run): Promise<void> {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) {
    emitEvent(run, {
      type: "error",
      message: "ANTHROPIC_API_KEY is not set on the server.",
    });
    run.status = "error";
    emitEvent(run, { type: "complete" });
    return;
  }

  const client = new Anthropic({ apiKey });
  const signal = run.abortController.signal;

  const messages: MessageParam[] = [
    { role: "user", content: run.prompt },
  ];

  let turn = 0;
  let lastStopReason: string | null = null;
  let finalAssistantText = "";

  try {
    while (true) {
      if (signal.aborted) throw new DOMException("Aborted", "AbortError");

      emitEvent(run, { type: "turn_started", turn });

      const mcpServers = (run.mcpServers ?? []).map((s) => ({
        type: "url" as const,
        name: s.name,
        url: s.url,
        ...(s.authToken ? { authorization_token: s.authToken } : {}),
      }));

      const hasMcp = mcpServers.length > 0;

      // Every declared MCP server needs a matching mcp_toolset entry in tools.
      const mcpTools = mcpServers.map((s) => ({
        type: "mcp_toolset",
        mcp_server_name: s.name,
      }));

      const requestBody: Anthropic.Messages.MessageCreateParamsStreaming = {
        model: MODEL,
        max_tokens: 8192,
        system: [
          {
            type: "text",
            text: SYSTEM_PROMPT,
            cache_control: { type: "ephemeral" },
          },
        ],
        thinking: { type: "adaptive", display: "summarized" },
        tools: [webSearchTool, createCsvTool, ...mcpTools] as any,
        messages,
        stream: true,
      };

      if (hasMcp) {
        (requestBody as any).mcp_servers = mcpServers;
      }

      const stream = client.messages.stream(requestBody, {
        signal,
        headers: hasMcp ? { "anthropic-beta": "mcp-client-2025-11-20" } : undefined,
      });

      const turnText: string[] = [];
      for await (const event of stream) {
        if (event.type === "content_block_delta") {
          const delta = event.delta as any;
          if (delta.type === "thinking_delta" && typeof delta.thinking === "string") {
            emitEvent(run, { type: "thinking_delta", turn, text: delta.thinking });
          } else if (delta.type === "text_delta" && typeof delta.text === "string") {
            turnText.push(delta.text);
            emitEvent(run, { type: "text_delta", turn, text: delta.text });
          }
        }
      }

      const finalMessage = await stream.finalMessage();
      lastStopReason = finalMessage.stop_reason ?? null;

      const assistantBlocks = finalMessage.content;
      messages.push({ role: "assistant", content: assistantBlocks });

      const toolUses = assistantBlocks.filter(
        (b: AssistantBlock): b is Anthropic.Messages.ToolUseBlock =>
          b.type === "tool_use",
      );

      for (const tu of toolUses) {
        emitEvent(run, {
          type: "tool_use",
          turn,
          id: tu.id,
          toolName: tu.name,
          input: tu.input,
        });
      }

      if (turnText.length > 0) {
        finalAssistantText = turnText.join("");
      }

      emitEvent(run, { type: "turn_ended", turn, stopReason: lastStopReason });

      if (lastStopReason !== "tool_use") break;

      const toolResults: Anthropic.Messages.ToolResultBlockParam[] = [];
      for (const tu of toolUses) {
        if (tu.name !== "create_csv") continue;
        try {
          const { artifact, toolOutput } = handleCreateCsv(tu.input);
          addArtifact(run, artifact);
          emitEvent(run, {
            type: "tool_result",
            turn,
            toolUseId: tu.id,
            output: toolOutput,
            isError: false,
          });
          toolResults.push({
            type: "tool_result",
            tool_use_id: tu.id,
            content: JSON.stringify(toolOutput),
          });
        } catch (err) {
          const message = err instanceof Error ? err.message : String(err);
          emitEvent(run, {
            type: "tool_result",
            turn,
            toolUseId: tu.id,
            output: { error: message },
            isError: true,
          });
          toolResults.push({
            type: "tool_result",
            tool_use_id: tu.id,
            content: `Error: ${message}`,
            is_error: true,
          });
        }
      }

      if (toolResults.length === 0) {
        // Only server-side calls this turn (web_search / MCP tools) — nothing to feed back.
        break;
      }

      messages.push({ role: "user", content: toolResults });
      turn += 1;
    }

    if (signal.aborted) throw new DOMException("Aborted", "AbortError");

    const verdict = await runJudge({
      client,
      signal,
      prompt: run.prompt,
      finalAssistantText,
      artifacts: run.artifacts,
    });
    run.verdict = verdict;
    emitEvent(run, { type: "verdict", verdict });
    run.status = "complete";
    emitEvent(run, { type: "complete" });
  } catch (err) {
    if ((err as { name?: string })?.name === "AbortError" || signal.aborted) {
      run.status = "cancelled";
      emitEvent(run, { type: "cancelled" });
      emitEvent(run, { type: "complete" });
      return;
    }
    const message = err instanceof Error ? err.message : String(err);
    run.status = "error";
    emitEvent(run, { type: "error", message });
    emitEvent(run, { type: "complete" });
  }
}
