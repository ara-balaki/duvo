import { useState } from "react";
import type { McpServerConfig } from "../types";

export function McpConfig(props: {
  servers: McpServerConfig[];
  onChange: (servers: McpServerConfig[]) => void;
  disabled: boolean;
}) {
  const [open, setOpen] = useState(false);

  const update = (i: number, patch: Partial<McpServerConfig>) => {
    const next = [...props.servers];
    next[i] = { ...next[i], ...patch };
    props.onChange(next);
  };
  const remove = (i: number) => {
    const next = [...props.servers];
    next.splice(i, 1);
    props.onChange(next);
  };
  const add = () => {
    props.onChange([...props.servers, { name: "", url: "" }]);
  };

  return (
    <details
      className="panel mcp-panel"
      open={open}
      onToggle={(e) => setOpen((e.target as HTMLDetailsElement).open)}
    >
      <summary>
        <h3 style={{ display: "inline" }}>
          MCP servers{" "}
          <span className="trace-meta">
            ({props.servers.length} configured)
          </span>
        </h3>
      </summary>
      <p className="trace-meta">
        Optional. Add HTTP/SSE-based MCP servers — the agent will be able to
        call tools they expose. Credentials are forwarded only to the Anthropic
        MCP connector.
      </p>
      {props.servers.map((s, i) => (
        <div key={i} className="mcp-row">
          <input
            placeholder="name"
            value={s.name}
            onChange={(e) => update(i, { name: e.target.value })}
            disabled={props.disabled}
          />
          <input
            placeholder="https://…"
            value={s.url}
            onChange={(e) => update(i, { url: e.target.value })}
            disabled={props.disabled}
          />
          <input
            placeholder="auth token (optional)"
            value={s.authToken ?? ""}
            onChange={(e) => update(i, { authToken: e.target.value })}
            disabled={props.disabled}
          />
          <button
            type="button"
            className="link-button"
            onClick={() => remove(i)}
            disabled={props.disabled}
          >
            remove
          </button>
        </div>
      ))}
      <button
        type="button"
        className="button button-secondary"
        onClick={add}
        disabled={props.disabled}
      >
        + Add MCP server
      </button>
    </details>
  );
}
