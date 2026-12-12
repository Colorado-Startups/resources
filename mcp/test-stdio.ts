#!/usr/bin/env node
import { test, before } from "node:test";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const serverPath = path.join(root, "mcp", "stdio-server.ts");
const NAMED_CORRIDOR_SLUGS = ["photon-mountain", "space-peak", "fusion-canyon", "genome-basin", "aero-plateau", "therma-mesa"];
const REGION_SLUGS = [
  "denver-metro", "boulder-valley", "northern-colorado", "pikes-peak", "western-slope",
  "central-mountains", "southwest-colorado", "san-luis-valley", "southeast-colorado",
  "eastern-plains", "northwest-colorado", "south-central", "front-range", "statewide",
];

before(() => {
  const build = spawnSync("node", [path.join(root, "scripts", "build_bundle.ts")], { cwd: root, encoding: "utf8" });
  assert.equal(build.status, 0, `bundle build failed: ${build.stderr}`);
});

function session(messages: unknown[]): Promise<Array<Record<string, unknown>>> {
  return new Promise((resolvePromise, reject) => {
    const child = spawn("node", [serverPath], { stdio: ["pipe", "pipe", "pipe"] });
    let out = "";
    child.stdout.on("data", (chunk) => { out += String(chunk); });
    child.on("error", reject);
    child.on("close", () => {
      resolvePromise(out.split("\n").filter((l) => l.trim()).map((l) => JSON.parse(l) as Record<string, unknown>));
    });
    for (const msg of messages) child.stdin.write(`${JSON.stringify(msg)}\n`);
    child.stdin.end();
  });
}

function initialize(id: number, protocolVersion?: string) {
  const params: Record<string, unknown> = { capabilities: {}, clientInfo: { name: "test", version: "0" } };
  if (protocolVersion !== undefined) params.protocolVersion = protocolVersion;
  return { jsonrpc: "2.0", id, method: "initialize", params };
}

test("initialize negotiates 2026-07-28 down to 2024-11-05 and server/discover works", async () => {
  const versions = ["2026-07-28", "2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"];
  const replies = await session([
    ...versions.map((v, i) => initialize(i + 1, v)),
    { jsonrpc: "2.0", id: 99, method: "server/discover" },
  ]);
  assert.equal(replies.length, versions.length + 1);
  for (const [i, v] of versions.entries()) {
    const res = replies[i].result as { protocolVersion: string; serverInfo: { name: string } };
    assert.equal(res.protocolVersion, v);
    assert.equal(res.serverInfo.name, "resourcus");
  }
  const disc = replies[versions.length].result as { resultType: string; cacheScope: string };
  assert.equal(disc.resultType, "complete");
  assert.equal(disc.cacheScope, "public");
});

test("tools/list exposes all 5 Resourcus tools with 6 corridors and 14 regions", async () => {
  const replies = await session([{ jsonrpc: "2.0", id: 1, method: "tools/list" }]);
  const tools = (replies[0].result as { tools: Array<{ name: string; inputSchema: { properties: { region?: { enum: string[] }; corridor?: { enum: string[] } } } }> }).tools;
  assert.deepEqual(tools.map((t) => t.name).sort(), ["by_category", "by_region", "founder_path", "resource_details", "search_resources"]);
  const byRegion = tools.find((t) => t.name === "by_region")!;
  for (const slug of NAMED_CORRIDOR_SLUGS) {
    assert.ok(byRegion.inputSchema.properties.region?.enum.includes(slug));
    assert.ok(byRegion.inputSchema.properties.corridor?.enum.includes(slug));
  }
  for (const slug of REGION_SLUGS) {
    assert.ok(byRegion.inputSchema.properties.region?.enum.includes(slug));
  }
});
