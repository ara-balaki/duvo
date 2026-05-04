import { config } from "dotenv";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

const __dirname = dirname(fileURLToPath(import.meta.url));
// Resolve .env from the monorepo root regardless of cwd or workspace nesting.
// From server/src/ (dev) or server/dist/ (prod) -> ../../.env = repo root.
config({ path: resolve(__dirname, "../../.env") });
import express from "express";
import cors from "cors";
import { runAgent } from "./agent.js";
import {
  createRun,
  getArtifact,
  getRun,
  snapshot,
} from "./runs.js";
import type { McpServerConfig, StoredEvent } from "./types.js";

const app = express();
app.use(cors());
app.use(express.json({ limit: "1mb" }));

app.get("/api/health", (_req, res) => {
  res.json({
    ok: true,
    hasApiKey: Boolean(process.env.ANTHROPIC_API_KEY),
  });
});

app.post("/api/runs", (req, res) => {
  const { prompt, mcpServers } = req.body ?? {};
  if (typeof prompt !== "string" || prompt.trim().length === 0) {
    res.status(400).json({ error: "prompt must be a non-empty string" });
    return;
  }

  let validatedMcp: McpServerConfig[] | undefined;
  if (Array.isArray(mcpServers)) {
    validatedMcp = [];
    for (const s of mcpServers) {
      if (
        s &&
        typeof s === "object" &&
        typeof s.name === "string" &&
        typeof s.url === "string" &&
        s.name.trim() &&
        s.url.trim()
      ) {
        validatedMcp.push({
          name: s.name,
          url: s.url,
          authToken:
            typeof s.authToken === "string" && s.authToken.trim()
              ? s.authToken
              : undefined,
        });
      }
    }
    if (validatedMcp.length === 0) validatedMcp = undefined;
  }

  const run = createRun({ prompt, mcpServers: validatedMcp });
  // Fire and forget — the agent loop emits events and updates run.status.
  runAgent(run).catch((err) => {
    console.error("Unhandled agent error", err);
  });
  res.json({ runId: run.id });
});

app.get("/api/runs/:id", (req, res) => {
  const run = getRun(req.params.id);
  if (!run) {
    res.status(404).json({ error: "run not found" });
    return;
  }
  res.json(snapshot(run));
});

app.post("/api/runs/:id/cancel", (req, res) => {
  const run = getRun(req.params.id);
  if (!run) {
    res.status(404).json({ error: "run not found" });
    return;
  }
  if (run.status === "running") {
    run.abortController.abort();
  }
  res.json({ ok: true, status: run.status });
});

app.get("/api/runs/:id/artifacts/:artifactId", (req, res) => {
  const run = getRun(req.params.id);
  if (!run) {
    res.status(404).json({ error: "run not found" });
    return;
  }
  const artifact = getArtifact(run, req.params.artifactId);
  if (!artifact) {
    res.status(404).json({ error: "artifact not found" });
    return;
  }
  res.setHeader("Content-Type", artifact.mimeType);
  res.setHeader(
    "Content-Disposition",
    `attachment; filename="${artifact.filename.replace(/"/g, "")}"`,
  );
  res.setHeader("Content-Length", String(artifact.bytes.byteLength));
  res.end(artifact.bytes);
});

app.get("/api/runs/:id/stream", (req, res) => {
  const run = getRun(req.params.id);
  if (!run) {
    res.status(404).json({ error: "run not found" });
    return;
  }

  res.status(200);
  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-cache, no-transform");
  res.setHeader("Connection", "keep-alive");
  res.setHeader("X-Accel-Buffering", "no");
  res.flushHeaders?.();

  const send = (event: StoredEvent) => {
    res.write(`id: ${event.seq}\ndata: ${JSON.stringify(event)}\n\n`);
  };

  // Replay all stored events first.
  for (const ev of run.events) send(ev);

  // If already finished, close after replay.
  if (run.status !== "running") {
    res.end();
    return;
  }

  const onEvent = (event: StoredEvent) => {
    send(event);
    if (event.type === "complete") {
      cleanup();
      res.end();
    }
  };

  const keepalive = setInterval(() => {
    res.write(`: keepalive\n\n`);
  }, 15_000);

  function cleanup() {
    run!.emitter.off("event", onEvent);
    clearInterval(keepalive);
  }

  run.emitter.on("event", onEvent);
  req.on("close", cleanup);
});

const port = Number(process.env.PORT ?? 8787);
app.listen(port, () => {
  console.log(`[duvo-server] listening on http://localhost:${port}`);
  if (!process.env.ANTHROPIC_API_KEY) {
    console.warn(
      "[duvo-server] WARNING: ANTHROPIC_API_KEY is not set. Runs will fail until you add it to .env.",
    );
  }
});
