import Anthropic from "@anthropic-ai/sdk";
import type { Artifact, Verdict } from "./types.js";

const JUDGE_MODEL = "claude-opus-4-7";

const JUDGE_SYSTEM = `You are a strict but fair evaluator of an AI agent's work. The agent was asked to gather the latest AI news from the web and produce a deduplicated CSV with columns: title, source, url, published_at, category, summary.

Given the user's original goal, the agent's final assistant message, and a manifest of any artifacts it produced (including the first rows of any CSV), grade the work.

Use the submit_verdict tool exactly once. Pass it:
- passed: true only if the agent produced a CSV with at least 5 plausibly-real news items, reasonable source diversity, no obvious fabricated URLs, and the columns asked for.
- score: integer 0-100. 0 = no useful output, 100 = excellent.
- rationale: 2-4 sentences citing concrete evidence from the manifest (row count, source diversity, missing fields, suspected fabrications).`;

const VERDICT_TOOL: Anthropic.Messages.Tool = {
  name: "submit_verdict",
  description: "Submit the final pass/fail verdict for the agent's work.",
  input_schema: {
    type: "object",
    properties: {
      passed: { type: "boolean" },
      score: { type: "integer", minimum: 0, maximum: 100 },
      rationale: { type: "string" },
    },
    required: ["passed", "score", "rationale"],
  },
};

function previewCsv(bytes: Buffer, maxLines: number): string {
  const text = bytes.toString("utf8");
  const lines = text.split("\n");
  const head = lines.slice(0, maxLines + 1); // header + N rows
  let preview = head.join("\n");
  if (lines.length > head.length) {
    preview += `\n... (${lines.length - head.length} more lines truncated)`;
  }
  return preview;
}

export async function runJudge(opts: {
  client: Anthropic;
  signal: AbortSignal;
  prompt: string;
  finalAssistantText: string;
  artifacts: Artifact[];
}): Promise<Verdict> {
  const { client, signal, prompt, finalAssistantText, artifacts } = opts;

  const manifestParts: string[] = [];
  if (artifacts.length === 0) {
    manifestParts.push("(no artifacts were produced)");
  } else {
    for (const a of artifacts) {
      manifestParts.push(
        `Artifact: ${a.filename} (${a.mimeType}, ${a.bytes.byteLength} bytes, rowCount=${a.rowCount ?? "?"})`,
      );
      if (a.mimeType.startsWith("text/csv")) {
        manifestParts.push("First rows:\n" + previewCsv(a.bytes, 12));
      }
    }
  }

  const userContent = `## Original user goal
${prompt}

## Agent's final assistant message
${finalAssistantText.trim() || "(empty)"}

## Artifacts manifest
${manifestParts.join("\n\n")}`;

  const response = await client.messages.create(
    {
      model: JUDGE_MODEL,
      max_tokens: 1024,
      system: JUDGE_SYSTEM,
      tools: [VERDICT_TOOL],
      tool_choice: { type: "tool", name: "submit_verdict" },
      messages: [{ role: "user", content: userContent }],
    },
    { signal },
  );

  const toolUse = response.content.find(
    (b): b is Anthropic.Messages.ToolUseBlock => b.type === "tool_use",
  );
  if (!toolUse) {
    return {
      passed: false,
      score: 0,
      rationale: "Judge did not return a verdict tool call.",
    };
  }
  const input = toolUse.input as Partial<Verdict>;
  return {
    passed: Boolean(input.passed),
    score: typeof input.score === "number" ? input.score : 0,
    rationale: typeof input.rationale === "string" ? input.rationale : "",
  };
}
