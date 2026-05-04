import type { Verdict } from "../types";

export function VerdictPanel(props: { verdict?: Verdict }) {
  if (!props.verdict) return null;
  const v = props.verdict;
  return (
    <div className={"panel verdict-panel " + (v.passed ? "verdict-passed" : "verdict-failed")}>
      <h3>
        Verdict ·{" "}
        <span className={v.passed ? "verdict-pass" : "verdict-fail"}>
          {v.passed ? "passed" : "failed"}
        </span>{" "}
        <span className="trace-meta">score {v.score}/100</span>
      </h3>
      <p className="verdict-rationale">{v.rationale}</p>
    </div>
  );
}
