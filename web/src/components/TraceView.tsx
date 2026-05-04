import { useMemo } from "react";
import type { StoredEvent } from "../types";

type Timeline = Array<
  | { kind: "thinking"; turn: number; text: string; key: string }
  | { kind: "text"; turn: number; text: string; key: string }
  | {
      kind: "tool_use";
      turn: number;
      toolName: string;
      input: unknown;
      id: string;
      key: string;
    }
  | {
      kind: "tool_result";
      turn: number;
      toolUseId: string;
      output: unknown;
      isError: boolean;
      key: string;
    }
  | {
      kind: "turn_marker";
      turn: number;
      stopReason: string | null;
      key: string;
    }
>;

function buildTimeline(events: StoredEvent[]): Timeline {
  const out: Timeline = [];
  for (const ev of events) {
    if (ev.type === "thinking_delta") {
      const last = out[out.length - 1];
      if (last && last.kind === "thinking" && last.turn === ev.turn) {
        last.text += ev.text;
      } else {
        out.push({
          kind: "thinking",
          turn: ev.turn,
          text: ev.text,
          key: `t-${ev.seq}`,
        });
      }
    } else if (ev.type === "text_delta") {
      const last = out[out.length - 1];
      if (last && last.kind === "text" && last.turn === ev.turn) {
        last.text += ev.text;
      } else {
        out.push({
          kind: "text",
          turn: ev.turn,
          text: ev.text,
          key: `x-${ev.seq}`,
        });
      }
    } else if (ev.type === "tool_use") {
      out.push({
        kind: "tool_use",
        turn: ev.turn,
        toolName: ev.toolName,
        input: ev.input,
        id: ev.id,
        key: `u-${ev.seq}`,
      });
    } else if (ev.type === "tool_result") {
      out.push({
        kind: "tool_result",
        turn: ev.turn,
        toolUseId: ev.toolUseId,
        output: ev.output,
        isError: ev.isError,
        key: `r-${ev.seq}`,
      });
    } else if (ev.type === "turn_ended") {
      out.push({
        kind: "turn_marker",
        turn: ev.turn,
        stopReason: ev.stopReason,
        key: `e-${ev.seq}`,
      });
    }
  }
  return out;
}

export function TraceView(props: { events: StoredEvent[] }) {
  const timeline = useMemo(() => buildTimeline(props.events), [props.events]);

  if (timeline.length === 0) {
    return <div className="trace-empty">Waiting for the agent to start…</div>;
  }

  return (
    <div className="trace">
      {timeline.map((item) => {
        switch (item.kind) {
          case "thinking":
            return (
              <details key={item.key} className="trace-block trace-thinking">
                <summary>
                  <span className="badge badge-thinking">thinking</span>
                  <span className="trace-meta">turn {item.turn}</span>
                </summary>
                <pre>{item.text}</pre>
              </details>
            );
          case "text":
            return (
              <div key={item.key} className="trace-block trace-text">
                <div className="trace-header">
                  <span className="badge badge-text">assistant</span>
                  <span className="trace-meta">turn {item.turn}</span>
                </div>
                <div className="trace-body">{item.text}</div>
              </div>
            );
          case "tool_use":
            return (
              <details key={item.key} className="trace-block trace-tool-use">
                <summary>
                  <span className="badge badge-tool">tool_use</span>
                  <span className="trace-tool-name">{item.toolName}</span>
                  <span className="trace-meta">turn {item.turn}</span>
                </summary>
                <pre>{JSON.stringify(item.input, null, 2)}</pre>
              </details>
            );
          case "tool_result":
            return (
              <details key={item.key} className="trace-block trace-tool-result">
                <summary>
                  <span
                    className={
                      "badge " +
                      (item.isError ? "badge-error" : "badge-success")
                    }
                  >
                    tool_result {item.isError ? "error" : "ok"}
                  </span>
                  <span className="trace-meta">turn {item.turn}</span>
                </summary>
                <pre>{JSON.stringify(item.output, null, 2)}</pre>
              </details>
            );
          case "turn_marker":
            return (
              <div key={item.key} className="trace-turn-marker">
                turn {item.turn} ended
                {item.stopReason ? ` · ${item.stopReason}` : ""}
              </div>
            );
        }
      })}
    </div>
  );
}
