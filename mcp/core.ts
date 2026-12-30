// mcp/core.ts: pure, zero-dependency TypeScript Resourcus MCP definitions and handlers.
// Supports Streamable HTTP 2026-07-28 down to 2024-11-05, server/discover, and 6 read-only tools.

export const MAX_RESULTS = 25;
export const ATTRIBUTION = "Resourcus is a Hero Agent run by Colorado Startups on an open-source AI model. It can make mistakes, so check each resource before you rely on it.";
export const SERVER_INFO = {
  name: "resourcus",
  version: "1.0.2",
  title: "Resourcus by Colorado Startups",
};
export const INSTRUCTIONS =
  "Resourcus is a Hero Agent run by Colorado Startups on an open-source AI model. It can make mistakes, so check each resource before you rely on it. It provides read-only public Colorado startup resource data.";

export const REGION_SLUGS = [
  "denver-metro",
  "boulder-valley",
  "northern-colorado",
  "pikes-peak",
  "western-slope",
  "central-mountains",
  "southwest-colorado",
  "san-luis-valley",
  "southeast-colorado",
  "eastern-plains",
  "northwest-colorado",
  "south-central",
  "front-range",
  "statewide",
] as const;

export const CORRIDOR_SLUGS = [
  "photon-mountain",
  "fluxon-ridge",
  "plasma-prairie",
  "neuron-basin",
  "graviton-upland",
  "therma-mesa",
  "zeolite-plateau",
  "elsewhere",
  "statewide",
] as const;

export const PLACE_SLUGS = [...new Set<string>([...REGION_SLUGS, ...CORRIDOR_SLUGS])];

export interface McpResourceRecord {
  id: string;
  name: string;
  url: string;
  category: string;
  stage: string;
  substage: string;
  region: string;
  corridor: string;
  corridors?: string[];
  city: string;
  type: string;
  status: string;
  description: string;
  tags?: string[];
  last_checked: string;
}

export const toolDefinitions = [
  {
    name: "search_resources",
    title: "Search Colorado startup resources",
    description: "Search resources by words, category, stage, region, corridor, city or type.",
    annotations: { title: "Search Colorado Startup Resources", readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string", description: "Words to match in names, descriptions, tags, cities and types." },
        category: { type: "string" },
        stage: { type: "string", enum: ["idea", "launch", "growth", "support"] },
        region: { type: "string", enum: PLACE_SLUGS },
        corridor: { type: "string", enum: CORRIDOR_SLUGS },
        limit: { type: "integer", minimum: 1, maximum: MAX_RESULTS },
      },
    },
  },
  {
    name: "founder_path",
    title: "Suggest a founder path",
    description: "Recommend a short, stage-aware sequence of public Colorado resources.",
    annotations: { title: "Suggest a Founder Path", readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    inputSchema: {
      type: "object",
      properties: {
        stage: { type: "string", enum: ["idea", "launch", "growth", "support"], default: "idea" },
        need: { type: "string" },
        region: { type: "string", enum: PLACE_SLUGS },
        corridor: { type: "string", enum: CORRIDOR_SLUGS },
        limit: { type: "integer", minimum: 1, maximum: 10 },
      },
    },
  },
  {
    name: "by_category",
    title: "List resources by category",
    description: "List active resources in one of the 10 CSR-aligned categories.",
    annotations: { title: "List Resources by Category", readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    inputSchema: {
      type: "object",
      required: ["category"],
      properties: {
        category: { type: "string" },
        limit: { type: "integer", minimum: 1, maximum: MAX_RESULTS },
      },
    },
  },
  {
    name: "by_region",
    title: "List resources by region",
    description: "List active resources in one Colorado region or corridor.",
    annotations: { title: "List Resources by Region", readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    inputSchema: {
      type: "object",
      properties: {
        region: { type: "string", enum: PLACE_SLUGS },
        corridor: { type: "string", enum: CORRIDOR_SLUGS },
        limit: { type: "integer", minimum: 1, maximum: MAX_RESULTS },
      },
    },
  },
  {
    name: "resource_details",
    title: "Get one resource",
    description: "Return the complete public record for one resource id.",
    annotations: { title: "Get Resource Details", readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    inputSchema: {
      type: "object",
      required: ["id"],
      properties: { id: { type: "string" } },
    },
  },
] as const;

function cleanLimit(value: unknown, fallback = 10, maximum = MAX_RESULTS): number {
  const n = typeof value === "number" && Number.isInteger(value) ? value : fallback;
  return Math.max(1, Math.min(maximum, n));
}

function itemCorridors(item: McpResourceRecord): string[] {
  if (Array.isArray(item.corridors) && item.corridors.length) return item.corridors;
  return item.corridor ? [item.corridor] : [];
}

function matchesPlace(item: McpResourceRecord, place: string): boolean {
  if ((REGION_SLUGS as readonly string[]).includes(place)) return item.region === place;
  if ((CORRIDOR_SLUGS as readonly string[]).includes(place)) return itemCorridors(item).includes(place);
  return false;
}

function summary(item: McpResourceRecord) {
  return {
    id: item.id,
    name: item.name,
    url: item.url,
    category: item.category,
    stage: item.stage,
    substage: item.substage,
    region: item.region,
    corridor: item.corridor,
    corridors: itemCorridors(item),
    city: item.city,
    type: item.type,
    status: item.status,
    description: item.description,
    tags: item.tags ?? [],
    last_checked: item.last_checked,
  };
}

function activeFirst(items: McpResourceRecord[]): McpResourceRecord[] {
  const rank: Record<string, number> = { active: 0, review: 1, dead: 2 };
  return [...items].sort((a, b) => (rank[a.status] ?? 3) - (rank[b.status] ?? 3) || a.name.localeCompare(b.name));
}

function matchesNeed(item: McpResourceRecord, need: unknown): number {
  if (!need) return 0;
  const words = String(need).toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 2);
  const hay = [item.name, item.description, item.category, item.type, item.substage, ...(item.tags ?? [])].join(" ").toLowerCase();
  return words.reduce((acc, w) => acc + (hay.includes(w) ? 1 : 0), 0);
}

export function createHandlers(resources: readonly McpResourceRecord[]) {
  const founderPathFn = (args: Record<string, unknown> = {}) => {
    const rawStage = String(args.stage ?? "");
    const stage = ["idea", "launch", "growth", "support"].includes(rawStage) ? rawStage : "idea";
    let pool = resources.filter((item) => item.status === "active" && (item.stage === stage || item.stage === "support"));
    if (typeof args.region === "string" && args.region) {
      const reg = args.region;
      pool = pool.filter((item) => matchesPlace(item, reg) || item.region === "statewide");
    }
    if (typeof args.corridor === "string" && args.corridor) {
      const cor = args.corridor;
      pool = pool.filter((item) => itemCorridors(item).includes(cor) || itemCorridors(item).includes("statewide"));
    }
    const scored = pool
      .map((item) => ({ item, score: matchesNeed(item, args.need) + (item.stage === stage ? 2 : 0) }))
      .sort((a, b) => b.score - a.score || a.item.name.localeCompare(b.item.name));
    const limit = cleanLimit(args.limit, 5, 10);
    const picks = scored.slice(0, limit).map(({ item, score }, idx) => ({
      step: idx + 1,
      why: score > 0 ? "Matches the stated need, stage and geography." : "Strong stage and geography fit.",
      resource: summary(item),
    }));
    return {
      attribution: ATTRIBUTION,
      stage,
      need: String(args.need ?? ""),
      region: String(args.region ?? ""),
      corridor: String(args.corridor ?? ""),
      count: picks.length,
      path: picks,
      note: "Validate current terms on each organization site before applying.",
    };
  };

  return {
    search_resources(args: Record<string, unknown> = {}) {
      const query = String(args.query ?? "").toLowerCase().trim();
      const terms = query.split(/[^a-z0-9]+/).filter((w) => w.length > 1);
      const found = activeFirst(
        resources.filter((item) => {
          if (args.category && item.category !== args.category) return false;
          if (args.stage && item.stage !== args.stage) return false;
          if (args.region && !matchesPlace(item, String(args.region))) return false;
          if (args.corridor && !itemCorridors(item).includes(String(args.corridor))) return false;
          if (!terms.length) return true;
          const hay = [item.id, item.name, item.description, item.city, item.type, item.substage, ...(item.tags ?? [])].join(" ").toLowerCase();
          return terms.some((t) => hay.includes(t));
        }),
      );
      const limit = cleanLimit(args.limit, 10);
      return { attribution: ATTRIBUTION, count: found.length, returned: Math.min(limit, found.length), resources: found.slice(0, limit).map(summary) };
    },
    founder_path: founderPathFn,
    guided_path: founderPathFn,
    by_category(args: Record<string, unknown> = {}) {
      const found = activeFirst(resources.filter((item) => item.category === args.category && item.status === "active"));
      const limit = cleanLimit(args.limit, 10);
      return { attribution: ATTRIBUTION, category: String(args.category ?? ""), count: found.length, returned: Math.min(limit, found.length), resources: found.slice(0, limit).map(summary) };
    },
    by_region(args: Record<string, unknown> = {}) {
      if (!args.region && !args.corridor) {
        return { attribution: ATTRIBUTION, error: "Provide region or corridor.", regions: REGION_SLUGS, corridors: CORRIDOR_SLUGS };
      }
      const regArg = String(args.region ?? "");
      const corArg = String(args.corridor ?? "");
      const regionAsCorridor = regArg && !(REGION_SLUGS as readonly string[]).includes(regArg) && (CORRIDOR_SLUGS as readonly string[]).includes(regArg);
      const found = activeFirst(
        resources.filter((item) => {
          if (item.status !== "active") return false;
          if (regArg) return matchesPlace(item, regArg);
          return itemCorridors(item).includes(corArg);
        }),
      );
      const limit = cleanLimit(args.limit, 10);
      return { attribution: ATTRIBUTION, region: regArg, corridor: corArg || (regionAsCorridor ? regArg : ""), count: found.length, returned: Math.min(limit, found.length), resources: found.slice(0, limit).map(summary) };
    },
    resource_details(args: Record<string, unknown> = {}) {
      const item = resources.find((entry) => entry.id === args.id);
      if (!item) return { attribution: ATTRIBUTION, error: `No resource with id ${String(args.id ?? "")}.` };
      return { attribution: ATTRIBUTION, resource: item };
    },
  };
}

export const PROTOCOL_VERSIONS = ["2026-07-28", "2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"] as const;

export function negotiateProtocolVersion(requested: unknown): string {
  return typeof requested === "string" && (PROTOCOL_VERSIONS as readonly string[]).includes(requested) ? requested : PROTOCOL_VERSIONS[0];
}

export interface RpcSessionContext {
  protocolVersion: string;
}

function response(id: unknown, result: unknown): string {
  return JSON.stringify({ jsonrpc: "2.0", id, result });
}

function errorResponse(id: unknown, code: number, message: string): string {
  return JSON.stringify({ jsonrpc: "2.0", id, error: { code, message } });
}

function resolveVersion(versionOrContext?: string | RpcSessionContext): string {
  if (!versionOrContext) return PROTOCOL_VERSIONS[0];
  return typeof versionOrContext === "string" ? versionOrContext : versionOrContext.protocolVersion;
}

export function handleRpcMessage(
  message: unknown,
  handlers: ReturnType<typeof createHandlers>,
  versionOrContext?: string | RpcSessionContext,
): string | null {
  if (!message || typeof message !== "object" || Array.isArray(message)) {
    return errorResponse(null, -32600, "Invalid request");
  }
  const msg = message as Record<string, unknown>;
  if (msg.jsonrpc !== "2.0" || typeof msg.method !== "string") {
    return errorResponse(null, -32600, "Invalid request");
  }
  const id = msg.id;
  const hasId = Object.prototype.hasOwnProperty.call(msg, "id");
  if (msg.method === "notifications/initialized" || msg.method === "initialized" || msg.method === "notifications/cancelled") {
    return null;
  }
  if (!hasId) return null;
  const params = (msg.params ?? {}) as Record<string, unknown>;
  if (msg.method === "initialize") {
    const negotiated = negotiateProtocolVersion(params.protocolVersion);
    if (versionOrContext && typeof versionOrContext !== "string") versionOrContext.protocolVersion = negotiated;
    return response(id, {
      protocolVersion: negotiated,
      capabilities: { tools: { listChanged: false } },
      serverInfo: SERVER_INFO,
      instructions: INSTRUCTIONS,
    });
  }
  if (msg.method === "server/discover") {
    return response(id, {
      resultType: "complete",
      ttlMs: 300_000,
      cacheScope: "public",
      supportedVersions: PROTOCOL_VERSIONS,
      capabilities: { tools: { listChanged: false } },
      _meta: { "io.modelcontextprotocol/serverInfo": SERVER_INFO },
    });
  }
  const activeVersion = resolveVersion(versionOrContext);
  const isV2026 = activeVersion === "2026-07-28";
  if (msg.method === "ping") return response(id, isV2026 ? { resultType: "complete" } : {});
  if (msg.method === "tools/list") {
    return response(
      id,
      isV2026
        ? { resultType: "complete", ttlMs: 300_000, cacheScope: "public", tools: toolDefinitions }
        : { tools: toolDefinitions },
    );
  }
  if (msg.method === "tools/call") {
    const name = String(params.name ?? "");
    const handler = Object.hasOwn(handlers, name) ? handlers[name as keyof typeof handlers] : null;
    if (!handler) return errorResponse(id, -32602, `Unknown tool: ${name}`);
    try {
      const out = handler((params.arguments ?? {}) as Record<string, unknown>);
      const payload: Record<string, unknown> = {
        structuredContent: out,
        content: [{ type: "text", text: JSON.stringify(out, null, 2) }],
      };
      if (isV2026) payload.resultType = "complete";
      return response(id, payload);
    } catch (error) {
      return errorResponse(id, -32000, `Tool failed: ${(error as Error).message}`);
    }
  }
  return errorResponse(id, -32601, `Method not found: ${msg.method}`);
}

export function handleRpcRaw(
  raw: string,
  handlers: ReturnType<typeof createHandlers>,
  versionOrContext?: string | RpcSessionContext,
): string | null {
  let message: unknown;
  try {
    message = JSON.parse(raw);
  } catch {
    return errorResponse(null, -32700, "Parse error");
  }
  if (Array.isArray(message)) {
    if (!message.length) return errorResponse(null, -32600, "Invalid JSON-RPC request");
    const answers = message
      .map((entry) => handleRpcMessage(entry, handlers, versionOrContext))
      .filter((e): e is string => e !== null);
    return answers.length ? `[${answers.join(",")}]` : null;
  }
  return handleRpcMessage(message, handlers, versionOrContext);
}
