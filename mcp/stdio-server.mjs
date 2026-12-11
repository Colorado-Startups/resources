#!/usr/bin/env node
// Optional offline Resourcus MCP stdio runner. It reads dist/resources.json and uses only Node.js.
// Resourcus is an AI agent run by Colorado Startups. The remote production server is streamable HTTP;
// this runner exists for offline inspection and local development.
import fs from "node:fs";
import path from "node:path";
import readline from "node:readline";
import { fileURLToPath } from "node:url";

import { createHandlers, handleRpcMessage, handleRpcRaw } from "./core.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const bundlePath = process.env.RESOURCUS_BUNDLE || path.join(root, "dist", "resources.json");

if (!fs.existsSync(bundlePath)) {
  console.error("resourcus stdio: dist/resources.json is missing; run python3 -I scripts/build_bundle.py first");
  process.exit(2);
}
const bundle = JSON.parse(fs.readFileSync(bundlePath, "utf8"));
const handlers = createHandlers(bundle.resources || []);

function handleBatch(messages) {
  if (!messages.length) return JSON.stringify({ jsonrpc: "2.0", id: null, error: { code: -32600, message: "Invalid JSON-RPC request" } });
  const answers = messages.map((entry) => handleRpcMessage(entry, handlers)).filter((entry) => entry !== null);
  if (!answers.length) return null;
  return `[${answers.join(",")}]`;
}

const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
rl.on("line", (line) => {
  if (!line.trim()) return;
  let message;
  try {
    message = JSON.parse(line);
  } catch {
    process.stdout.write(`${handleRpcRaw(line, handlers)}\n`);
    return;
  }
  const answer = Array.isArray(message) ? handleBatch(message) : handleRpcMessage(message, handlers);
  if (answer) process.stdout.write(`${answer}\n`);
});
