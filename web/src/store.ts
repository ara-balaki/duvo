import { useReducer } from "react";
import type {
  ArtifactMeta,
  RunStatus,
  StoredEvent,
  Verdict,
} from "./types";

export type RunState = {
  runId: string | null;
  prompt: string;
  status: RunStatus | "idle";
  events: StoredEvent[];
  artifacts: ArtifactMeta[];
  verdict?: Verdict;
  errorMessage?: string;
};

export const initialRunState: RunState = {
  runId: null,
  prompt: "",
  status: "idle",
  events: [],
  artifacts: [],
};

type Action =
  | { type: "start"; runId: string; prompt: string }
  | { type: "event"; event: StoredEvent }
  | { type: "reset" };

function reducer(state: RunState, action: Action): RunState {
  switch (action.type) {
    case "start":
      return {
        runId: action.runId,
        prompt: action.prompt,
        status: "running",
        events: [],
        artifacts: [],
        verdict: undefined,
        errorMessage: undefined,
      };
    case "reset":
      return initialRunState;
    case "event": {
      const ev = action.event;
      // Skip duplicates by seq.
      if (state.events.some((e) => e.seq === ev.seq)) return state;
      const next: RunState = {
        ...state,
        events: [...state.events, ev],
      };
      switch (ev.type) {
        case "artifact_created":
          if (!next.artifacts.some((a) => a.id === ev.artifact.id)) {
            next.artifacts = [...next.artifacts, ev.artifact];
          }
          break;
        case "verdict":
          next.verdict = ev.verdict;
          break;
        case "cancelled":
          next.status = "cancelled";
          break;
        case "error":
          next.status = "error";
          next.errorMessage = ev.message;
          break;
        case "complete":
          if (next.status === "running") next.status = "complete";
          break;
      }
      return next;
    }
    default:
      return state;
  }
}

export function useRunStore() {
  return useReducer(reducer, initialRunState);
}
