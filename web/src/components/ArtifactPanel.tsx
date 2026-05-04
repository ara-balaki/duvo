import { artifactDownloadUrl } from "../api";
import type { ArtifactMeta } from "../types";

export function ArtifactPanel(props: {
  runId: string | null;
  artifacts: ArtifactMeta[];
}) {
  if (props.artifacts.length === 0) {
    return (
      <div className="panel">
        <h3>Artifacts</h3>
        <div className="panel-empty">No artifacts yet.</div>
      </div>
    );
  }

  return (
    <div className="panel">
      <h3>Artifacts</h3>
      <ul className="artifact-list">
        {props.artifacts.map((a) => (
          <li key={a.id} className="artifact-item">
            <div className="artifact-meta">
              <strong>{a.filename}</strong>
              <span className="trace-meta">
                {a.rowCount !== undefined ? `${a.rowCount} rows · ` : ""}
                {a.sizeBytes} bytes
              </span>
            </div>
            {props.runId && (
              <a
                className="button button-secondary"
                href={artifactDownloadUrl(props.runId, a.id)}
                download={a.filename}
              >
                Download
              </a>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
