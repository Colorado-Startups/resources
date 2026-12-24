#!/usr/bin/env node
// Offline Resourcus MCP stdio runner in Node 24 TypeScript.
// Resourcus is an AI-powered Hero Agent run by Colorado Startups.
import fs from "node:fs";
import path from "node:path";
import readline from "node:readline";
import { fileURLToPath } from "node:url";
import { createHandlers, handleRpcRaw, PROTOCOL_VERSIONS, type McpResourceRecord, type RpcSessionContext } from "./core.ts";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const bundlePath = process.env.RESOURCUS_BUNDLE || path.join(root, "dist", "resources.json");

if (!fs.existsSync(bundlePath)) {
  console.error("resourcus stdio: dist/resources.json is missing; run node scripts/build_bundle.ts first");
  process.exit(2);
}
const bundle = JSON.parse(fs.readFileSync(bundlePath, "utf8")) as { resources?: McpResourceRecord[] };
const handlers = createHandlers(bundle.resources ?? []);
const sessionContext: RpcSessionContext = { protocolVersion: PROTOCOL_VERSIONS[0] };

const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
rl.on("line", (line) => {
  if (!line.trim()) return;
  const answer = handleRpcRaw(line, handlers, sessionContext);
  if (answer) process.stdout.write(`${answer}\n`);
});
