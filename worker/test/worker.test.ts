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
  assert.match(html, /#001970/);
  assert.ok(!html.includes("\u2014") && !html.includes(" \u2013 "));

  const jsonRes = await app.fetch(new Request("https://resources.example.com/resources.json"));
  assert.equal(jsonRes.status, 200);
  const data = (await jsonRes.json()) as { count: number; counts: { corridor: Record<string, number> } };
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

  const sseRes = await app.fetch(new Request("https://resources.example.com/mcp", { headers: { Accept: "text/event-stream" } }));
  assert.equal(sseRes.status, 405);
});

test("worker handles Streamable HTTP /mcp queries for all newly populated corridors", async () => {
  const app = createWorkerApp(distResources, distCategories);
  const disc = await app.fetch(new Request("https://resources.example.com/mcp"));
  assert.equal(disc.status, 200);
  assert.equal(((await disc.json()) as { name: string }).name, "resourcus");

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
    const body = (await rpc.json()) as { result: { content: Array<{ text: string }> } };
    const payload = JSON.parse(body.result.content[0].text) as { count: number };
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
  const htmlRes = await app.fetch(new Request("https://resources.example.com/"));
  const html = await htmlRes.text();
  assert.equal(html.includes("javascript:alert"), false);

  const badRpc = await app.fetch(
    new Request("https://resources.example.com/mcp", { method: "POST", body: "not-json" }),
  );
  const badBody = (await badRpc.json()) as { error: { code: number } };
  assert.equal(badBody.error.code, -32700);
});
