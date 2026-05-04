import { EventEmitter } from "node:events";
import { randomUUID } from "node:crypto";
import type {
  AgentEvent,
  Artifact,
  ArtifactMeta,
  McpServerConfig,
  RunStatus,
  StoredEvent,
  Verdict,
} from "./types.js";

export type Run = {
  id: string;
  prompt: string;
  status: RunStatus;
  events: StoredEvent[];
  artifacts: Artifact[];
  verdict?: Verdict;
  mcpServers?: McpServerConfig[];
  abortController: AbortController;
  emitter: EventEmitter;
  createdAt: number;
};

const runs = new Map<string, Run>();

export function createRun(input: {
  prompt: string;
  mcpServers?: McpServerConfig[];
}): Run {
  const emitter = new EventEmitter();
  emitter.setMaxListeners(0);
  const run: Run = {
    id: `run_${randomUUID().replace(/-/g, "").slice(0, 16)}`,
    prompt: input.prompt,
    status: "running",
    events: [],
    artifacts: [],
    mcpServers: input.mcpServers,
    abortController: new AbortController(),
    emitter,
    createdAt: Date.now(),
  };
  runs.set(run.id, run);
  return run;
}

export function getRun(id: string): Run | undefined {
  return runs.get(id);
}

export function emitEvent(run: Run, event: AgentEvent): StoredEvent {
  const stored: StoredEvent = {
    ...event,
    seq: run.events.length,
    ts: Date.now(),
  };
  run.events.push(stored);
  run.emitter.emit("event", stored);
  return stored;
}

export function addArtifact(run: Run, artifact: Artifact): ArtifactMeta {
  run.artifacts.push(artifact);
  const meta: ArtifactMeta = {
    id: artifact.id,
    filename: artifact.filename,
    mimeType: artifact.mimeType,
    createdAt: artifact.createdAt,
    rowCount: artifact.rowCount,
    sizeBytes: artifact.bytes.byteLength,
  };
  emitEvent(run, { type: "artifact_created", artifact: meta });
  return meta;
}

export function getArtifact(run: Run, artifactId: string): Artifact | undefined {
  return run.artifacts.find((a) => a.id === artifactId);
}

export function snapshot(run: Run) {
  return {
    id: run.id,
    prompt: run.prompt,
    status: run.status,
    events: run.events,
    artifacts: run.artifacts.map((a) => ({
      id: a.id,
      filename: a.filename,
      mimeType: a.mimeType,
      createdAt: a.createdAt,
      rowCount: a.rowCount,
      sizeBytes: a.bytes.byteLength,
    })),
    verdict: run.verdict,
    mcpServers: run.mcpServers,
    createdAt: run.createdAt,
  };
}
