import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { createWorkerApp } from "../src/index.ts";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const distResources = JSON.parse(readFileSync(path.join(root, "dist/resources.json"), "utf8"));
const distCategories = JSON.parse(readFileSync(path.join(root, "dist/categories.json"), "utf8"));

test("worker renders Brand Navy directory overview and serves open data feeds", async () => {
  const app = createWorkerApp(distResources, distCategories);
  const res = await app.fetch(new Request("https://resources.example.com/"));
  assert.equal(res.status, 200);
  const html = await res.text();
  assert.match(html, /Resourcus Directory Hub/);
  assert.match(html, /name="description"/);
  assert.match(html, /rel="icon"/);
  assert.match(html, /href="\/styles\.css"/);
  assert.ok(!html.includes("\u2014") && !html.includes(" \u2013 "));
  const icoRes = await app.fetch(new Request("https://resources.example.com/favicon.ico"));
  assert.equal(icoRes.status, 204);
  const svgRes = await app.fetch(new Request("https://resources.example.com/favicon.svg"));
  assert.equal(svgRes.status, 200);
  const cssRes = await app.fetch(new Request("https://resources.example.com/styles.css"));
  assert.equal(cssRes.status, 200);
  assert.match(await cssRes.text(), /#001970/);

  const jsonRes = await app.fetch(new Request("https://resources.example.com/resources.json"));
  assert.equal(jsonRes.status, 200);
  const data = (await jsonRes.json()) as { count: number; counts: { corridor: Record<string, number> } };
  assert.ok(data.count > 500);
  assert.ok(data.counts.corridor["genome-basin"] >= 3);
  assert.ok(data.counts.corridor["aero-plateau"] >= 7);
  assert.ok(data.counts.corridor["therma-caldera"] >= 5);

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

  const sseRes = await app.fetch(new Request("https://resources.example.com/mcp", { headers: { Accept: "text/event-stream" } }));
  assert.equal(sseRes.status, 405);
});

test("worker handles Streamable HTTP /mcp queries for all newly populated corridors", async () => {
  const app = createWorkerApp(distResources, distCategories);
  const disc = await app.fetch(new Request("https://resources.example.com/mcp"));
  assert.equal(disc.status, 200);
  assert.equal(((await disc.json()) as { name: string }).name, "resourcus");

  for (const corridor of ["genome-basin", "aero-plateau", "therma-caldera"]) {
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
    assert.equal(rpc.headers.get("mcp-protocol-version"), "2026-07-28");
    const body = (await rpc.json()) as { result: { resultType: string; content: Array<{ text: string }> } };
    assert.equal(body.result.resultType, "complete");
    const payload = JSON.parse(body.result.content[0].text) as { count: number };
    assert.ok(payload.count >= 3, `${corridor} expected >= 3 resources, got ${payload.count}`);
  }

  const legacyList = await app.fetch(
    new Request("https://resources.example.com/mcp", {
      method: "POST",
      headers: { "Content-Type": "application/json", "MCP-Protocol-Version": "2025-11-25" },
      body: JSON.stringify({ jsonrpc: "2.0", id: "legacy", method: "tools/list" }),
    }),
  );
  assert.equal(legacyList.status, 200);
  assert.equal(legacyList.headers.get("mcp-protocol-version"), "2025-11-25");
  assert.equal(((await legacyList.json()) as { result: { resultType?: string } }).result.resultType, undefined);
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
  const htmlRes = await app.fetch(new Request("https://resources.example.com/"));
  const html = await htmlRes.text();
  assert.equal(html.includes("javascript:alert"), false);

  const badRpc = await app.fetch(
    new Request("https://resources.example.com/mcp", { method: "POST", body: "null" }),
  );
  const badBody = (await badRpc.json()) as { error: { code: number } };
  assert.equal(badBody.error.code, -32600);

  const parseErr = await app.fetch(
    new Request("https://resources.example.com/mcp", { method: "POST", body: "not-json" }),
  );
  assert.equal(((await parseErr.json()) as { error: { code: number } }).error.code, -32700);

  const protoAttack = await app.fetch(
    new Request("https://resources.example.com/mcp", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: "proto-check", method: "tools/call", params: { name: "toString", arguments: {} } }),
    }),
  );
  assert.equal(((await protoAttack.json()) as { error: { code: number } }).error.code, -32602);

  const delRes = await app.fetch(new Request("https://resources.example.com/mcp", { method: "DELETE" }));
  assert.equal(delRes.status, 204);

  // env.ASSETS static delivery with strict CSP + nosniff
  const assetApp = createWorkerApp(distResources, distCategories);
  const assetRes = await assetApp.fetch(new Request("https://resources.example.com/"), {
    ASSETS: {
      async fetch() {
        return new Response("<h1>Static Asset</h1>", { headers: { "Content-Type": "text/html" } });
      },
    },
  });
  assert.equal(assetRes.status, 200);
  assert.match(assetRes.headers.get("content-security-policy") ?? "", /default-src 'self'/);
  assert.equal(assetRes.headers.get("x-content-type-options"), "nosniff");
  const assetIco = await assetApp.fetch(new Request("https://resources.example.com/favicon.ico"), {
    ASSETS: {
      async fetch() {
        return new Response("Not Found", { status: 404 });
      },
    },
  });
  assert.equal(assetIco.status, 204);

  // scheduled() waitUntil and secret-token log redaction
  let waited = false;
  await app.scheduled({ cron: "0 6 * * 1" }, {}, { waitUntil: () => { waited = true; } });
  assert.equal(waited, true);

  const secretUrl = "https://hooks.example.com/rebuild?token=secret-value-123";
  const originalFetch = globalThis.fetch;
  const originalLog = console.log;
  const logged: string[] = [];
  let calledUrl = "";
  globalThis.fetch = (async (url: string | URL | Request) => {
    calledUrl = String(url);
    return new Response("ok", { status: 200 });
  }) as typeof fetch;
  console.log = (...args: unknown[]) => { logged.push(args.join(" ")); };
  try {
    await app.scheduled({ cron: "0 6 * * 1" }, { REBUILD_WEBHOOK_URL: secretUrl }, { waitUntil: (p) => p });
    assert.equal(calledUrl, secretUrl);
    assert.ok(logged.some((line) => line.includes('"target":"rebuild-webhook"') && line.includes('"status":200')));
    assert.ok(logged.every((line) => !line.includes("secret-value-123")));

    globalThis.fetch = (async () => { throw new TypeError("network failed for secret-value-123"); }) as typeof fetch;
    await app.scheduled({ cron: "0 6 * * 1" }, { REBUILD_WEBHOOK_URL: secretUrl }, { waitUntil: (p) => p });
    const joined = logged.join("\n");
    assert.match(joined, /"error":"TypeError"/);
    assert.equal(joined.includes("secret-value-123"), false);
  } finally {
    globalThis.fetch = originalFetch;
    console.log = originalLog;
  }
});
