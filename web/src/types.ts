export type RunStatus = "running" | "complete" | "error" | "cancelled";

export type ArtifactMeta = {
  id: string;
  filename: string;
  mimeType: string;
  createdAt: number;
  rowCount?: number;
  sizeBytes: number;
};

export type Verdict = {
  passed: boolean;
  score: number;
  rationale: string;
};

export type AgentEvent =
  | { type: "turn_started"; turn: number }
  | { type: "thinking_delta"; turn: number; text: string }
  | { type: "text_delta"; turn: number; text: string }
  | {
      type: "tool_use";
      turn: number;
      id: string;
      toolName: string;
      input: unknown;
    }
  | {
      type: "tool_result";
      turn: number;
      toolUseId: string;
      output: unknown;
      isError: boolean;
    }
  | { type: "turn_ended"; turn: number; stopReason: string | null }
  | { type: "artifact_created"; artifact: ArtifactMeta }
  | { type: "verdict"; verdict: Verdict }
  | { type: "cancelled" }
  | { type: "error"; message: string }
  | { type: "complete" };

export type StoredEvent = AgentEvent & { seq: number; ts: number };

export type McpServerConfig = {
  name: string;
  url: string;
  authToken?: string;
};

export type RunSnapshot = {
  id: string;
  prompt: string;
  status: RunStatus;
  events: StoredEvent[];
  artifacts: ArtifactMeta[];
  verdict?: Verdict;
  mcpServers?: McpServerConfig[];
  createdAt: number;
};
