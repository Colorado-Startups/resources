#!/usr/bin/env node
import { test, before } from "node:test";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const serverPath = path.join(root, "mcp", "stdio-server.ts");
const bundlePath = path.join(root, "dist", "resources.json");
const NAMED_CORRIDOR_SLUGS = ["photon-mountain", "fluxon-ridge", "plasma-prairie", "neuron-basin", "graviton-upland", "therma-mesa", "zeolite-plateau"];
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

test("initialize echoes 2026-07-28 down to 2024-11-05, defaults unknown, and supports server/discover", async () => {
  const versions = ["2026-07-28", "2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"];
  const replies = await session([
    ...versions.map((v, i) => initialize(i + 1, v)),
    initialize(98, "1999-01-01"),
    { jsonrpc: "2.0", id: 99, method: "server/discover" },
  ]);
  assert.equal(replies.length, versions.length + 2);
  for (const [i, v] of versions.entries()) {
    const res = replies[i].result as { protocolVersion: string; serverInfo: { name: string } };
    assert.equal(res.protocolVersion, v);
    assert.equal(res.serverInfo.name, "resourcus");
  }
  assert.equal((replies[versions.length].result as { protocolVersion: string }).protocolVersion, "2026-07-28");
  const disc = replies[versions.length + 1].result as { resultType: string; cacheScope: string };
  assert.equal(disc.resultType, "complete");
  assert.equal(disc.cacheScope, "public");
});

test("tools/list exposes all 5 Resourcus tools with 7 corridors and 14 regions", async () => {
  const replies = await session([{ jsonrpc: "2.0", id: 1, method: "tools/list" }]);
  const tools = (replies[0].result as { tools: Array<{ name: string; inputSchema: { properties: { region?: { enum: string[] }; corridor?: { enum: string[] } } } }> }).tools;
  assert.deepEqual(tools.map((t) => t.name).sort(), ["by_category", "by_region", "founder_path", "resource_details", "search_resources"]);
  const byRegion = tools.find((t) => t.name === "by_region")!;
  for (const slug of NAMED_CORRIDOR_SLUGS) {
    assert.ok(byRegion.inputSchema.properties.region?.enum.includes(slug));
    assert.ok(byRegion.inputSchema.properties.corridor?.enum.includes(slug));
  }
  for (const slug of REGION_SLUGS) assert.ok(byRegion.inputSchema.properties.region?.enum.includes(slug));
});

test("by_region accepts each of the seven corridors and fourteen regions", async () => {
  const corridorReplies = await session(
    NAMED_CORRIDOR_SLUGS.map((slug, index) => ({
      jsonrpc: "2.0", id: index + 1, method: "tools/call", params: { name: "by_region", arguments: { region: slug, limit: 25 } },
    })),
  );
  for (const [index, slug] of NAMED_CORRIDOR_SLUGS.entries()) {
    const payload = JSON.parse((corridorReplies[index].result as { content: Array<{ text: string }> }).content[0].text) as { corridor: string; count: number; resources: Array<{ corridors: string[] }> };
    assert.equal(payload.corridor, slug);
    assert.ok(Number.isInteger(payload.count));
    assert.ok(payload.resources.every((item) => item.corridors.includes(slug)));
  }

  const regionReplies = await session(
    REGION_SLUGS.map((slug, index) => ({
      jsonrpc: "2.0", id: index + 1, method: "tools/call", params: { name: "by_region", arguments: { region: slug, limit: 1 } },
    })),
  );
  for (const [index, slug] of REGION_SLUGS.entries()) {
    const payload = JSON.parse((regionReplies[index].result as { content: Array<{ text: string }> }).content[0].text) as { region: string; resources: Array<{ region: string }> };
    assert.equal(payload.region, slug);
    assert.ok(payload.resources.every((item) => item.region === slug));
  }
});

test("JSON-RPC batch, notification-only batch, primitive/empty batch error semantics", async () => {
  const mixed = await session([[
    initialize(1, "2025-11-25"),
    { jsonrpc: "2.0", method: "notifications/initialized" },
    { jsonrpc: "2.0", id: 2, method: "ping" },
    { jsonrpc: "2.0", id: 3, method: "tools/list" },
  ]]) as unknown as Array<Array<{ id: number; result: unknown }>>;
  assert.equal(mixed.length, 1);
  assert.deepEqual(mixed[0].map((r) => r.id).sort(), [1, 2, 3]);

  const notifOnly = await session([[
    { jsonrpc: "2.0", method: "notifications/initialized" },
    { jsonrpc: "2.0", method: "ping" },
  ]]);
  assert.equal(notifOnly.length, 0);

  const prim = await session([[1]]) as unknown as Array<Array<{ id: null; error: { code: number } }>>;
  assert.equal(prim[0].length, 1);
  assert.equal(prim[0][0].error.code, -32600);

  const mixedJunk = await session([[{ jsonrpc: "2.0", id: 7, method: "ping" }, 1, {}]]) as unknown as Array<Array<{ id: unknown; error?: { code: number } }>>;
  assert.equal(mixedJunk[0].length, 3);
  assert.equal(mixedJunk[0][0].id, 7);
  assert.equal(mixedJunk[0][1].error?.code, -32600);
  assert.equal(mixedJunk[0][2].error?.code, -32600);

  const emptyBatch = await session([[]]);
  assert.equal((emptyBatch[0].error as { code: number }).code, -32600);
});

test("by_category and by_region exclude non-active records and search returns attributed hits", async () => {
  const bundle = JSON.parse(fs.readFileSync(bundlePath, "utf8")) as { resources: Array<{ status: string; category: string; region: string }> };
  const corpus = bundle.resources;
  const nonActive = corpus.find((item) => item.status === "review") ?? corpus.find((item) => item.status !== "active")!;
  const activeInCat = corpus.filter((item) => item.category === nonActive.category && item.status === "active").length;
  const activeInReg = corpus.filter((item) => item.region === nonActive.region && item.status === "active").length;
  const replies = await session([
    { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "by_category", arguments: { category: nonActive.category, limit: 25 } } },
    { jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "by_region", arguments: { region: nonActive.region, limit: 25 } } },
    { jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "search_resources", arguments: { query: "accelerator", limit: 3 } } },
  ]);
  const byCat = JSON.parse((replies[0].result as { content: Array<{ text: string }> }).content[0].text) as { count: number; resources: Array<{ status: string }> };
  const byReg = JSON.parse((replies[1].result as { content: Array<{ text: string }> }).content[0].text) as { count: number; resources: Array<{ status: string }> };
  const searched = JSON.parse((replies[2].result as { content: Array<{ text: string }> }).content[0].text) as { attribution: string; count: number; resources: unknown[] };
  assert.ok(byCat.resources.every((r) => r.status === "active"));
  assert.ok(byReg.resources.every((r) => r.status === "active"));
  assert.equal(byCat.count, activeInCat);
  assert.equal(byReg.count, activeInReg);
  assert.match(searched.attribution, /Hero Agent run by Colorado Startups on an open-source AI model/);
  assert.ok(searched.count > 0 && searched.resources.length <= 3);
});

test("MCP 2026-07-28 includes resultType and CacheableResult while <= 2025-11-25 preserves legacy shapes", async () => {
  const v2026 = await session([
    initialize(1, "2026-07-28"),
    { jsonrpc: "2.0", id: 2, method: "ping" },
    { jsonrpc: "2.0", id: 3, method: "tools/list" },
    { jsonrpc: "2.0", id: 4, method: "tools/call", params: { name: "search_resources", arguments: { query: "Colorado", limit: 1 } } },
  ]);
  assert.equal((v2026[1].result as { resultType: string }).resultType, "complete");
  const list2026 = v2026[2].result as { resultType: string; ttlMs: number; cacheScope: string };
  assert.equal(list2026.resultType, "complete");
  assert.equal(list2026.ttlMs, 300_000);
  assert.equal(list2026.cacheScope, "public");
  assert.equal((v2026[3].result as { resultType: string }).resultType, "complete");

  const v2025 = await session([
    initialize(1, "2025-11-25"),
    { jsonrpc: "2.0", id: 2, method: "ping" },
    { jsonrpc: "2.0", id: 3, method: "tools/list" },
    { jsonrpc: "2.0", id: 4, method: "tools/call", params: { name: "search_resources", arguments: { query: "Colorado", limit: 1 } } },
  ]);
  assert.deepEqual(v2025[1].result, {});
  assert.equal((v2025[2].result as { resultType?: string }).resultType, undefined);
  assert.equal((v2025[3].result as { resultType?: string }).resultType, undefined);
});
