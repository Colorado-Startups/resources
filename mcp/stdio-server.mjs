#!/usr/bin/env node
// Optional offline Resourcus MCP stdio runner. It reads dist/resources.json and uses only Node.js.
// Resourcus is an AI agent run by Colorado Startups. The remote production server is streamable HTTP;
// this runner exists for offline inspection and local development.
import fs from "node:fs";
import path from "node:path";
import readline from "node:readline";
import { fileURLToPath } from "node:url";

import { createHandlers, handleRpcRaw } from "./core.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const bundlePath = process.env.RESOURCUS_BUNDLE || path.join(root, "dist", "resources.json");

if (!fs.existsSync(bundlePath)) {
  console.error("resourcus stdio: dist/resources.json is missing; run python3 -I scripts/build_bundle.py first");
  process.exit(2);
}
const bundle = JSON.parse(fs.readFileSync(bundlePath, "utf8"));
const handlers = createHandlers(bundle.resources || []);

const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
rl.on("line", (line) => {
  if (!line.trim()) return;
  const answer = handleRpcRaw(line, handlers);
  if (answer) process.stdout.write(`${answer}\n`);
});
