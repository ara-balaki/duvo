import { randomUUID } from "node:crypto";
import type { Artifact } from "./types.js";

export const createCsvTool = {
  name: "create_csv",
  description:
    "Create a CSV file artifact the user can download. Provide rows as an array of JSON objects with consistent keys. Use this exactly once per run, after gathering all news items, with columns: title, source, url, published_at, category, summary.",
  input_schema: {
    type: "object" as const,
    properties: {
      filename: {
        type: "string",
        description: "Filename for the CSV. Must end in .csv.",
      },
      rows: {
        type: "array",
        description: "Array of row objects. All rows should have the same keys.",
        items: { type: "object" },
      },
      columns: {
        type: "array",
        description:
          "Optional explicit ordering of column names. If omitted, derived from the first row's keys.",
        items: { type: "string" },
      },
    },
    required: ["filename", "rows"],
  },
};

export const webSearchTool = {
  type: "web_search_20250305" as const,
  name: "web_search",
  max_uses: 6,
};

function csvEscape(value: unknown): string {
  if (value === null || value === undefined) return "";
  const s = typeof value === "string" ? value : String(value);
  if (/[",\n\r]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export type CreateCsvResult = {
  artifact: Artifact;
  toolOutput: {
    artifactId: string;
    filename: string;
    rowCount: number;
    sizeBytes: number;
    columns: string[];
  };
};

export function handleCreateCsv(input: unknown): CreateCsvResult {
  if (!input || typeof input !== "object") {
    throw new Error("create_csv input must be an object");
  }
  const { filename, rows, columns } = input as {
    filename?: unknown;
    rows?: unknown;
    columns?: unknown;
  };
  if (typeof filename !== "string" || !filename.endsWith(".csv")) {
    throw new Error("filename must be a string ending in .csv");
  }
  if (!Array.isArray(rows) || rows.length === 0) {
    throw new Error("rows must be a non-empty array");
  }
  const firstRow = rows[0];
  if (!firstRow || typeof firstRow !== "object") {
    throw new Error("rows must contain objects");
  }

  let cols: string[];
  if (Array.isArray(columns) && columns.every((c) => typeof c === "string")) {
    cols = columns as string[];
  } else {
    const seen = new Set<string>();
    for (const row of rows) {
      if (row && typeof row === "object") {
        for (const k of Object.keys(row)) seen.add(k);
      }
    }
    cols = Array.from(seen);
  }

  const lines: string[] = [];
  lines.push(cols.map(csvEscape).join(","));
  for (const row of rows as Record<string, unknown>[]) {
    lines.push(cols.map((c) => csvEscape(row[c])).join(","));
  }
  const csv = lines.join("\n") + "\n";
  const bytes = Buffer.from(csv, "utf8");

  const artifact: Artifact = {
    id: `art_${randomUUID().replace(/-/g, "").slice(0, 16)}`,
    filename,
    mimeType: "text/csv; charset=utf-8",
    bytes,
    createdAt: Date.now(),
    rowCount: rows.length,
  };

  return {
    artifact,
    toolOutput: {
      artifactId: artifact.id,
      filename: artifact.filename,
      rowCount: rows.length,
      sizeBytes: bytes.byteLength,
      columns: cols,
    },
  };
}
