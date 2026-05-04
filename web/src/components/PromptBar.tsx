import { useState } from "react";

const EXAMPLE_PROMPT =
  "Fetch the latest AI news from the web and save them into a CSV";

export function PromptBar(props: {
  isRunning: boolean;
  onRun: (prompt: string) => void;
  onCancel: () => void;
}) {
  const [prompt, setPrompt] = useState(EXAMPLE_PROMPT);

  return (
    <div className="prompt-bar">
      <textarea
        className="prompt-textarea"
        value={prompt}
        onChange={(e) => setPrompt(e.target.value)}
        rows={3}
        placeholder="Tell the agent what to do…"
        disabled={props.isRunning}
      />
      <div className="prompt-actions">
        <button
          type="button"
          className="link-button"
          onClick={() => setPrompt(EXAMPLE_PROMPT)}
          disabled={props.isRunning}
        >
          Use example
        </button>
        {props.isRunning ? (
          <button
            type="button"
            className="button button-cancel"
            onClick={props.onCancel}
          >
            Cancel
          </button>
        ) : (
          <button
            type="button"
            className="button button-run"
            onClick={() => prompt.trim() && props.onRun(prompt.trim())}
            disabled={!prompt.trim()}
          >
            Run
          </button>
        )}
      </div>
    </div>
  );
}
