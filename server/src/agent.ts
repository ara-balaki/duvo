import Anthropic from "@anthropic-ai/sdk";
import {
  addArtifact,
  emitEvent,
  type Run,
} from "./runs.js";
import { runJudge } from "./judge.js";
import { createCsvTool, handleCreateCsv, webSearchTool } from "./tools.js";

const SYSTEM_PROMPT = `You are an expert AI news collector. Your job is to gather the latest, highest-signal news about artificial intelligence — model releases, research, industry moves, regulation, and notable products — and deliver them as a clean, deduplicated CSV.

Workflow:
1. Use the web_search tool to gather candidate stories. Prefer reputable primary sources (official blogs from Anthropic/OpenAI/Google/Meta/Microsoft, major outlets like Reuters/Bloomberg/The Verge/TechCrunch, arXiv).
2. Run multiple complementary searches to cover different angles (e.g., "Anthropic Claude", "OpenAI GPT", "AI regulation", "AI research breakthroughs"). Stay within the tool's max_uses budget.
3. Deduplicate by URL and near-duplicate titles.
4. Call the create_csv tool exactly once with columns in this order: title, source, url, published_at, category, summary. Aim for 10–20 rows unless the user specifies otherwise. Use ISO 8601 (YYYY-MM-DD) for published_at when known; leave empty if unknown.
5. After the CSV is created, briefly explain in your final assistant message how you sourced the items and any caveats.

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
        tools: [webSearchTool, createCsvTool] as any,
        messages,
        stream: true,
      };

      const headers: Record<string, string> = {};
      if (run.mcpServers && run.mcpServers.length > 0) {
        (requestBody as any).mcp_servers = run.mcpServers.map((s) => ({
          type: "url",
          name: s.name,
          url: s.url,
          ...(s.authToken
            ? { authorization_token: s.authToken }
            : {}),
        }));
        headers["anthropic-beta"] = "mcp-client-2025-11-20";
      }

      const stream = client.messages.stream(requestBody, {
        signal,
        headers: Object.keys(headers).length > 0 ? headers : undefined,
      });

      const turnText: string[] = [];
      for await (const event of stream) {
        if (event.type === "content_block_delta") {
          const delta = event.delta as any;
          if (delta.type === "thinking_delta" && typeof delta.thinking === "string") {
            emitEvent(run, {
              type: "thinking_delta",
              turn,
              text: delta.thinking,
            });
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

      emitEvent(run, {
        type: "turn_ended",
        turn,
        stopReason: lastStopReason,
      });

      if (lastStopReason !== "tool_use") break;

      const toolResults: Anthropic.Messages.ToolResultBlockParam[] = [];
      for (const tu of toolUses) {
        if (tu.name !== "create_csv") continue;
        try {
          const { artifact, toolOutput } = handleCreateCsv(tu.input);
          addArtifact(run, artifact);
          const outputText = JSON.stringify(toolOutput);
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
            content: outputText,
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
        // No client-side tool calls remain (only server-side tools like web_search).
        // The API completes those server-side; the loop should not continue indefinitely.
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
    if (
      (err as { name?: string })?.name === "AbortError" ||
      signal.aborted
    ) {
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
