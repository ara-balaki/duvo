import type { McpServerConfig, StoredEvent } from "./types";

export async function startRun(
  prompt: string,
  mcpServers: McpServerConfig[],
): Promise<{ runId: string }> {
  const res = await fetch("/api/runs", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      prompt,
      mcpServers: mcpServers.length > 0 ? mcpServers : undefined,
    }),
  });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(`Failed to start run: ${res.status} ${text}`);
  }
  return res.json();
}

export async function cancelRun(runId: string): Promise<void> {
  await fetch(`/api/runs/${runId}/cancel`, { method: "POST" });
}

export function streamEvents(
  runId: string,
  onEvent: (event: StoredEvent) => void,
  onError?: (err: Event) => void,
): () => void {
  const es = new EventSource(`/api/runs/${runId}/stream`);
  es.onmessage = (msg) => {
    try {
      const parsed = JSON.parse(msg.data) as StoredEvent;
      onEvent(parsed);
    } catch (err) {
      console.error("Failed to parse SSE event", err);
    }
  };
  es.onerror = (err) => {
    onError?.(err);
    es.close();
  };
  return () => es.close();
}

export function artifactDownloadUrl(runId: string, artifactId: string): string {
  return `/api/runs/${runId}/artifacts/${artifactId}`;
}
