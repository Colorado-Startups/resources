import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { createWorkerApp } from "../src/index.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const distResources = JSON.parse(readFileSync(path.join(root, "dist/resources.json"), "utf8"));
const distCategories = JSON.parse(readFileSync(path.join(root, "dist/categories.json"), "utf8"));

test("worker renders Brand Navy directory overview and serves open data feeds", async () => {
  const app = createWorkerApp(distResources, distCategories);
  const res = await app.fetch(new Request("https://resources.example.com/"));
  assert.equal(res.status, 200);
  const html = await res.text();
  assert.match(html, /Resourcus Directory Hub/);
  assert.match(html, /#001970/);
  assert.ok(!html.includes("\u2014") && !html.includes(" \u2013 "));

  const jsonRes = await app.fetch(new Request("https://resources.example.com/resources.json"));
  assert.equal(jsonRes.status, 200);
  const data = await jsonRes.json();
  assert.ok(data.count > 500);
  assert.ok(data.counts.corridor["genome-basin"] >= 3);
  assert.ok(data.counts.corridor["aero-plateau"] >= 7);
  assert.ok(data.counts.corridor["therma-mesa"] >= 5);

  const mdRes = await app.fetch(new Request("https://resources.example.com/resources-ai.md"));
  assert.equal(mdRes.status, 200);
  const mdText = await mdRes.text();
  assert.match(mdText, /Colorado Startup Resources/);
  assert.match(mdText, /## Categories/);
  assert.match(mdText, /\| `programs` \|/);
  const fitzLine = mdText.split("\n").find((line) => line.includes("| fitzsimons-innovation-community |"));
  assert.ok(fitzLine, "expected fitzsimons-innovation-community row in /resources-ai.md");
  assert.match(fitzLine, /genome-basin/);
  assert.match(fitzLine, /aero-plateau/);

  const sseRes = await app.fetch(
    new Request("https://resources.example.com/mcp", { headers: { Accept: "text/event-stream" } }),
  );
  assert.equal(sseRes.status, 405);
});

test("worker handles Streamable HTTP /mcp queries for all newly populated corridors", async () => {
  const app = createWorkerApp(distResources, distCategories);
  const disc = await app.fetch(new Request("https://resources.example.com/mcp"));
  assert.equal(disc.status, 200);
  assert.equal((await disc.json()).name, "resourcus");

  for (const corridor of ["genome-basin", "aero-plateau", "therma-mesa"]) {
    const rpc = await app.fetch(
      new Request("https://resources.example.com/mcp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: corridor,
          method: "tools/call",
          params: { name: "by_region", arguments: { corridor } },
        }),
      }),
    );
    assert.equal(rpc.status, 200);
    const body = await rpc.json();
    const payload = JSON.parse(body.result.content[0].text);
    assert.ok(payload.count >= 3, `${corridor} expected >= 3 resources, got ${payload.count}`);
  }
});

test("worker rejects malformed JSON-RPC, strips unsafe HTML hrefs, and runs scheduled()", async () => {
  const app = createWorkerApp(
    {
      count: 1,
      active_count: 1,
      counts: { corridor: { "photon-mountain": 1 } },
      resources: [
        {
          id: "xss-test",
          name: "Unsafe Test",
          url: "javascript:alert(1)",
          city: "Denver",
          corridor: "photon-mountain",
          category: "programs",
          stage: "launch",
          substage: "develop",
          region: "denver-metro",
          type: "program",
          status: "active",
          description: "Test listing.",
          tags: ["test"],
          last_checked: "2026-12-10",
        },
      ],
    },
    distCategories,
  );

  const html = await (await app.fetch(new Request("https://resources.example.com/"))).text();
  assert.ok(!html.includes("javascript:alert(1)"));

  const badRpc = await app.fetch(
    new Request("https://resources.example.com/mcp", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "null",
    }),
  );
  assert.equal(badRpc.status, 200);
  assert.equal((await badRpc.json()).error.code, -32600);

  const unknownTool = await app.fetch(
    new Request("https://resources.example.com/mcp", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: "proto-check",
        method: "tools/call",
        params: { name: "toString", arguments: {} },
      }),
    }),
  );
  assert.equal(unknownTool.status, 200);
  assert.equal((await unknownTool.json()).error.code, -32602);

  let waited = false;
  await app.scheduled({ cron: "0 6 * * 1" }, {}, { waitUntil: () => { waited = true; } });
  assert.equal(waited, true);

  const secretUrl = "https://hooks.example.com/rebuild?token=secret-value-123";
  const originalFetch = globalThis.fetch;
  const originalLog = console.log;
  const logged = [];
  let calledUrl = "";
  globalThis.fetch = async (url) => {
    calledUrl = String(url);
    return new Response("ok", { status: 200 });
  };
  console.log = (...args) => { logged.push(args.join(" ")); };
  try {
    await app.scheduled(
      { cron: "0 6 * * 1" },
      { REBUILD_WEBHOOK_URL: secretUrl },
      { waitUntil: (promise) => promise },
    );
    await new Promise((r) => setTimeout(r, 10));
    assert.equal(calledUrl, secretUrl);
    assert.ok(logged.some((line) => line.includes('"target":"rebuild-webhook"') && line.includes('"status":200')));
    assert.ok(logged.every((line) => !line.includes("secret-value-123")));
    globalThis.fetch = async () => {
      throw new TypeError("network failed for secret-value-123");
    };
    await app.scheduled(
      { cron: "0 6 * * 1" },
      { REBUILD_WEBHOOK_URL: secretUrl },
      { waitUntil: (promise) => promise },
    );
    await new Promise((r) => setTimeout(r, 10));
    const joined = logged.join("\n");
    assert.match(joined, /"target":"rebuild-webhook"/);
    assert.match(joined, /"error":"TypeError"/);
    assert.ok(!joined.includes("secret-value-123"));
  } finally {
    globalThis.fetch = originalFetch;
    console.log = originalLog;
  }
});
