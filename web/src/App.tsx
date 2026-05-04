import { useEffect, useState } from "react";
import { cancelRun, startRun, streamEvents } from "./api";
import { ArtifactPanel } from "./components/ArtifactPanel";
import { McpConfig } from "./components/McpConfig";
import { PromptBar } from "./components/PromptBar";
import { TraceView } from "./components/TraceView";
import { VerdictPanel } from "./components/Verdict";
import { useRunStore } from "./store";
import type { McpServerConfig } from "./types";

export function App() {
  const [state, dispatch] = useRunStore();
  const [mcpServers, setMcpServers] = useState<McpServerConfig[]>([]);
  const [startError, setStartError] = useState<string | null>(null);

  // Subscribe to SSE whenever a runId is set.
  useEffect(() => {
    if (!state.runId) return;
    const close = streamEvents(state.runId, (event) => {
      dispatch({ type: "event", event });
    });
    return close;
  }, [state.runId, dispatch]);

  const isRunning = state.status === "running";

  const handleRun = async (prompt: string) => {
    setStartError(null);
    try {
      const validServers = mcpServers.filter((s) => s.name && s.url);
      const { runId } = await startRun(prompt, validServers);
      dispatch({ type: "start", runId, prompt });
    } catch (err) {
      setStartError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleCancel = async () => {
    if (state.runId) await cancelRun(state.runId);
  };

  return (
    <div className="app">
      <header className="app-header">
        <h1>duvo</h1>
        <span className="trace-meta">
          agentic automation · expert AI news collector
        </span>
      </header>

      <main className="app-main">
        <section className="left-col">
          <PromptBar
            isRunning={isRunning}
            onRun={handleRun}
            onCancel={handleCancel}
          />
          {startError && <div className="error-banner">{startError}</div>}

          <McpConfig
            servers={mcpServers}
            onChange={setMcpServers}
            disabled={isRunning}
          />

          <div className="status-bar">
            <span className={"status status-" + state.status}>
              {state.status}
            </span>
            {state.runId && <span className="trace-meta">{state.runId}</span>}
          </div>

          {state.errorMessage && (
            <div className="error-banner">{state.errorMessage}</div>
          )}

          <VerdictPanel verdict={state.verdict} />
          <ArtifactPanel runId={state.runId} artifacts={state.artifacts} />
        </section>

        <section className="right-col">
          <h2>Trace</h2>
          <TraceView events={state.events} />
        </section>
      </main>
    </div>
  );
}
