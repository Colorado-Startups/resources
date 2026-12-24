// Resourcus Worker: $0 Cloudflare Static Assets CDN + Streamable HTTP /mcp.
// Resourcus is an AI-powered Hero Agent run by Colorado Startups.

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
        if (!headers.has("Referrer-Policy")) headers.set("Referrer-Policy", "no-referrer");
        return new Response(assetRes.body, { status: assetRes.status, statusText: assetRes.statusText, headers });
      }

      if (url.pathname === "/" && request.method === "GET") {
        return new Response(
          "Static UI requires env.ASSETS built from pinned Colorado-Startups/resourzeus.",
          {
            status: 503,
            headers: {
              "Content-Type": "text/plain; charset=utf-8",
              "Content-Security-Policy": STRICT_CSP,
              "X-Content-Type-Options": "nosniff",
              "Referrer-Policy": "no-referrer",
            },
          },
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
