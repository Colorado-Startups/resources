// Resourcus Worker: $0 Cloudflare Static Assets CDN + Streamable HTTP /mcp.
// Resourcus is an AI agent run by Colorado Startups.

import distResources from "../../dist/resources.json" with { type: "json" };
import distCategories from "../../dist/categories.json" with { type: "json" };
import {
  createHandlers,
  handleRpcRaw,
  INSTRUCTIONS,
  negotiateProtocolVersion,
  SERVER_INFO,
  type McpResourceRecord,
  type RpcSessionContext,
} from "../../mcp/core.ts";

const DIRECTORY_HOME_URL = "https://coloradostartups.org/ecosystem-canvas/";

const STRICT_CSP =
  "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; font-src 'self'; object-src 'none'; base-uri 'self'; form-action 'none'; frame-ancestors 'none'";

const CORS_HEADERS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Accept, Mcp-Session-Id, MCP-Protocol-Version, Mcp-Method, Mcp-Name",
};

interface BundleShape {
  count?: number;
  active_count?: number;
  counts?: { corridor?: Record<string, number> };
  resources?: McpResourceRecord[];
}

interface CategoriesShape {
  categories?: Record<string, { label?: string; summary?: string; count?: number }>;
  category_order?: string[];
  regions?: Record<string, unknown>;
  corridors?: Record<string, { label?: string }>;
}

interface WorkerEnv {
  ASSETS?: { fetch: (input: Request | string | URL) => Promise<Response> };
  REBUILD_WEBHOOK_URL?: string;
}

function esc(value: unknown): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function validUrl(url: unknown): string {
  const text = String(url ?? "").trim();
  if (!text || text.length > 500 || /[\u0000-\u0020]/.test(text)) return "";
  try {
    const u = new URL(text);
    return /^https?:$/.test(u.protocol) ? u.toString() : "";
  } catch {
    return "";
  }
}

function mdCell(value: unknown): string {
  return String(value ?? "").replace(/\|/g, "\\|").replace(/\r?\n/g, " ");
}

function renderAiMarkdown(bundle: BundleShape, categoriesDoc: CategoriesShape): string {
  const resources = (bundle.resources ?? []).filter((item) => item.status === "active");
  const categories = categoriesDoc.categories ?? {};
  const categoryOrder = Array.isArray(categoriesDoc.category_order)
    ? categoriesDoc.category_order
    : Object.keys(categories);
  const lines = [
    "# Colorado Startup Resources AI bundle",
    "",
    INSTRUCTIONS,
    "",
    "| Metric | Count |",
    "| --- | ---: |",
    `| Resources | ${bundle.count ?? (bundle.resources ?? []).length} |`,
    `| Active | ${resources.length} |`,
    `| Categories | ${Object.keys(categories).length} |`,
    `| Regions | ${Object.keys(categoriesDoc.regions ?? {}).length} |`,
    `| Corridors | ${Object.keys(categoriesDoc.corridors ?? {}).length} |`,
    "",
    "## Categories",
    "",
    "| Category | Resources | Use |",
    "| --- | ---: | --- |",
  ];
  for (const key of categoryOrder) {
    const meta = categories[key];
    if (!meta) continue;
    lines.push(`| \`${mdCell(key)}\` | ${meta.count ?? 0} | ${mdCell(meta.summary)} |`);
  }
  lines.push(
    "",
    "## Active Resources",
    "",
    "| ID | Name | City | Corridors | Category | URL |",
    "| --- | --- | --- | --- | --- | --- |",
  );
  for (const item of resources) {
    const corridors = Array.isArray(item.corridors) && item.corridors.length ? item.corridors.join(", ") : item.corridor;
    const row = [item.id, item.name, item.city, corridors, item.category, item.url].map(mdCell);
    lines.push(`| ${row.join(" | ")} |`);
  }
  return `${lines.join("\n")}\n`;
}

function renderHtml(bundle: BundleShape, categoriesDoc: CategoriesShape, origin: string): string {
  const resources = (bundle.resources ?? []).filter((item) => item.status === "active");
  const corridorCounts = bundle.counts?.corridor ?? {};
  const corridorRows = Object.entries(categoriesDoc.corridors ?? {})
    .map(([slug, meta]) => `<tr><td><code>${esc(slug)}</code></td><td>${esc(meta.label)}</td><td>${corridorCounts[slug] ?? 0}</td></tr>`)
    .join("");
  const previewRows = resources
    .slice(0, 25)
    .map((item) => {
      const safeUrl = validUrl(item.url);
      const link = safeUrl ? `<a href="${esc(safeUrl)}" rel="noopener">${esc(item.name)}</a>` : esc(item.name);
      return `<li><strong>${link}</strong> <span class="meta">${esc(item.city)} | ${esc(item.corridor)} | ${esc(item.category)}</span></li>`;
    })
    .join("");
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="description" content="Colorado Startup Resources directory hub and keyless Streamable HTTP MCP server maintained by Resourcus for Colorado Startups.">
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<title>Resourcus Directory Hub | Colorado Startup Resources</title>
<link rel="stylesheet" href="/styles.css">
</head>
<body>
<main>
<h1>Resourcus Directory Hub</h1>
<p>Resourcus is an AI agent run by Colorado Startups. Open-source founder resource catalog and keyless MCP server on Cloudflare Free Edge.</p>
<div class="kpis">
  <div class="kpi"><strong>${bundle.active_count ?? resources.length}</strong> active resources</div>
  <div class="kpi"><strong>${Object.keys(categoriesDoc.categories ?? {}).length}</strong> categories</div>
  <div class="kpi"><strong>${esc(origin)}/mcp</strong> Streamable HTTP MCP</div>
</div>
<div class="card">
  <h2>Open Data &amp; API Feeds</h2>
  <p><a class="btn" href="/resources.json">resources.json</a> <a href="/categories.json">categories.json</a> | <a href="/resources-ai.md">resources-ai.md</a></p>
</div>
<div class="card">
  <h2>Resources by Regional Hub</h2>
  <table><thead><tr><th>Slug</th><th>Regional Hub</th><th>Resources</th></tr></thead><tbody>${corridorRows}</tbody></table>
</div>
<div class="card">
  <h2>Sample Active Listings</h2>
  <ul>${previewRows}</ul>
</div>
</main>
</body>
</html>`;
}

export function createWorkerApp(
  bundle: BundleShape = distResources as unknown as BundleShape,
  categoriesDoc: CategoriesShape = distCategories as unknown as CategoriesShape,
) {
  const resources = bundle.resources ?? [];
  const handlers = createHandlers(resources);
  const aiMarkdown = renderAiMarkdown(bundle, categoriesDoc);

  return {
    async fetch(request: Request, env?: WorkerEnv): Promise<Response> {
      const url = new URL(request.url);
      if (request.method === "OPTIONS") {
        return new Response(null, { status: 204, headers: CORS_HEADERS });
      }
      if (url.pathname === "/mcp" || url.pathname === "/mcp/") {
        if (request.method === "DELETE") {
          return new Response(null, { status: 204, headers: CORS_HEADERS });
        }
        if (request.method === "GET") {
          const accept = request.headers.get("accept") ?? "";
          if (accept.includes("text/event-stream")) {
            return new Response("Method Not Allowed", {
              status: 405,
              headers: { Allow: "POST, GET, DELETE, OPTIONS", "Content-Type": "text/plain; charset=utf-8", ...CORS_HEADERS },
            });
          }
          return new Response(
            JSON.stringify({
              name: SERVER_INFO.name,
              title: SERVER_INFO.title,
              transport: "streamable-http",
              mcp: `${url.origin}/mcp`,
              instructions: INSTRUCTIONS,
              readOnly: true,
            }),
            { headers: { "Content-Type": "application/json; charset=utf-8", ...CORS_HEADERS } },
          );
        }
        if (request.method === "POST") {
          const sessionContext: RpcSessionContext = {
            protocolVersion: negotiateProtocolVersion(request.headers.get("mcp-protocol-version")),
          };
          const out = handleRpcRaw(await request.text(), handlers, sessionContext);
          if (out === null) return new Response(null, { status: 202, headers: CORS_HEADERS });
          return new Response(out, {
            headers: {
              "Content-Type": "application/json; charset=utf-8",
              "MCP-Protocol-Version": sessionContext.protocolVersion,
              ...CORS_HEADERS,
            },
          });
        }
      }

      if (url.pathname === "/favicon.ico" && (request.method === "GET" || request.method === "HEAD")) {
        return new Response(null, { status: 204 });
      }
      if (env?.ASSETS && typeof env.ASSETS.fetch === "function") {
        const assetRes = await env.ASSETS.fetch(request);
        const headers = new Headers(assetRes.headers);
        if (!headers.has("Content-Security-Policy")) headers.set("Content-Security-Policy", STRICT_CSP);
        if (!headers.has("X-Content-Type-Options")) headers.set("X-Content-Type-Options", "nosniff");
        return new Response(assetRes.body, { status: assetRes.status, statusText: assetRes.statusText, headers });
      }

      if (url.pathname === "/" && request.method === "GET") {
        return new Response(renderHtml(bundle, categoriesDoc, url.origin), {
          headers: { "Content-Type": "text/html; charset=utf-8", "Content-Security-Policy": STRICT_CSP, "X-Content-Type-Options": "nosniff" },
        });
      }
      if (url.pathname === "/favicon.svg" && request.method === "GET") {
        return new Response(
          '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="6" fill="#001970"/><path d="M9 9h9.5c3.2 0 5.5 1.9 5.5 5 0 2.3-1.2 4-3.3 4.7L24 23h-4.4l-2.9-3.9H13V23H9V9zm4 3.4v3.8h5c1.3 0 2.1-.7 2.1-1.9 0-1.2-.8-1.9-2.1-1.9h-5z" fill="#FFD100"/></svg>\n',
          { headers: { "Content-Type": "image/svg+xml; charset=utf-8", "X-Content-Type-Options": "nosniff" } },
        );
      }
      if (url.pathname === "/styles.css" && request.method === "GET") {
        return new Response(
          ":root{color-scheme:only light;--bg:#FFFFFF;--surface:#F2F4F8;--ink:#001970;--dim:#384C8F;--rule:#D6DAE8;--gold:#FFD100}body{margin:0;background:var(--bg);color:var(--ink);font:16px/1.5 system-ui,-apple-system,sans-serif}main{max-width:56rem;margin:0 auto;padding:2rem 1rem}.card{background:var(--surface);border:1px solid var(--rule);border-radius:10px;padding:1rem;margin:1rem 0}.kpis{display:flex;gap:1rem;flex-wrap:wrap}.kpi{background:var(--bg);border:1px solid var(--rule);border-radius:8px;padding:.75rem 1rem}.btn{display:inline-block;background:var(--gold);color:var(--ink);font-weight:700;padding:.5rem .9rem;border-radius:6px;text-decoration:none}table{width:100%;border-collapse:collapse}td,th{text-align:left;padding:.4rem;border-bottom:1px solid var(--rule)}.meta{color:var(--dim);font-size:.9rem}\n",
          { headers: { "Content-Type": "text/css; charset=utf-8", "X-Content-Type-Options": "nosniff" } },
        );
      }
      if (url.pathname === "/resources.json" && request.method === "GET") {
        return new Response(JSON.stringify(bundle, null, 2), {
          headers: { "Content-Type": "application/json; charset=utf-8", ...CORS_HEADERS },
        });
      }
      if (url.pathname === "/categories.json" && request.method === "GET") {
        return new Response(JSON.stringify(categoriesDoc, null, 2), {
          headers: { "Content-Type": "application/json; charset=utf-8", ...CORS_HEADERS },
        });
      }
      if (url.pathname === "/resources-ai.md" && request.method === "GET") {
        return new Response(aiMarkdown, {
          headers: { "Content-Type": "text/markdown; charset=utf-8", ...CORS_HEADERS },
        });
      }
      return new Response("Not Found", { status: 404, headers: { "Content-Type": "text/plain; charset=utf-8" } });
    },

    async scheduled(event?: { cron?: string }, env?: WorkerEnv, ctx?: { waitUntil?: (p: Promise<unknown>) => void }): Promise<void> {
      const validated = typeof env?.REBUILD_WEBHOOK_URL === "string" ? validUrl(env.REBUILD_WEBHOOK_URL) : "";
      const target = validated || DIRECTORY_HOME_URL;
      const safeTarget = target === DIRECTORY_HOME_URL ? DIRECTORY_HOME_URL : "rebuild-webhook";
      const run = (async () => {
        try {
          const method = target === DIRECTORY_HOME_URL ? "HEAD" : "POST";
          const res = await fetch(target, { method });
          await res.body?.cancel();
          console.log(JSON.stringify({ cron: event?.cron ?? "manual", target: safeTarget, status: res.status, indexed: resources.length }));
        } catch (err) {
          console.log(JSON.stringify({ cron: event?.cron ?? "manual", target: safeTarget, error: err instanceof Error ? err.name : "fetch_error" }));
        }
      })();
      if (ctx && typeof ctx.waitUntil === "function") ctx.waitUntil(run);
      await run;
    },
  };
}

export default createWorkerApp();
