// mcp/core.mjs: pure, dependency-free Resourcus MCP definitions and handlers.
// Zero Node builtins or import.meta.url so both Node stdio and Cloudflare Workers
// (workerd) share one implementation cleanly.

export const MAX_RESULTS = 25;
export const ATTRIBUTION = "Resourcus is an AI agent run by Colorado Startups.";
export const SERVER_INFO = {
  name: "resourcus",
  version: "1.0.0",
  title: "Resourcus by Colorado Startups",
};
export const INSTRUCTIONS =
  "Resourcus is an AI agent run by Colorado Startups. It provides read-only public Colorado startup resource data.";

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
];

export const CORRIDOR_SLUGS = [
  "photon-mountain",
  "space-peak",
  "fusion-canyon",
  "genome-basin",
  "aero-plateau",
  "therma-mesa",
  "elsewhere",
  "statewide",
];

export const PLACE_SLUGS = [...new Set([...REGION_SLUGS, ...CORRIDOR_SLUGS])];

export const toolDefinitions = [
  {
    name: "search_resources",
    title: "Search Colorado startup resources",
    description: "Search resources by words, category, stage, region, corridor, city or type.",
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string", description: "Words to match in names, descriptions, tags, cities and types." },
        category: { type: "string", description: "One CSR-aligned category." },
        stage: { type: "string", enum: ["idea", "launch", "growth", "support"] },
        region: { type: "string", enum: PLACE_SLUGS, description: "One of the 14 Colorado resource regions or one Colorado Startups corridor." },
        corridor: { type: "string", enum: CORRIDOR_SLUGS },
        limit: { type: "integer", minimum: 1, maximum: MAX_RESULTS },
      },
    },
  },
  {
    name: "founder_path",
    title: "Suggest a founder path",
    description: "Recommend a short, stage-aware sequence of public Colorado resources.",
    inputSchema: {
      type: "object",
      properties: {
        stage: { type: "string", enum: ["idea", "launch", "growth", "support"], default: "idea" },
        need: { type: "string", description: "A need such as funding, customers, space, hiring or legal help." },
        region: { type: "string", enum: PLACE_SLUGS, description: "Optional Colorado resource region or Colorado Startups corridor." },
        corridor: { type: "string", enum: CORRIDOR_SLUGS },
        limit: { type: "integer", minimum: 1, maximum: 10 },
      },
    },
  },
  {
    name: "by_category",
    title: "List resources by category",
    description: "List active resources in one of the 10 CSR-aligned categories.",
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
    inputSchema: {
      type: "object",
      properties: {
        region: { type: "string", enum: PLACE_SLUGS, description: "One of the 14 Colorado resource regions or one of the Colorado Startups corridors." },
        corridor: { type: "string", enum: CORRIDOR_SLUGS },
        limit: { type: "integer", minimum: 1, maximum: MAX_RESULTS },
      },
    },
  },
  {
    name: "resource_details",
    title: "Get one resource",
    description: "Return the complete public record for one resource id.",
    inputSchema: {
      type: "object",
      required: ["id"],
      properties: {
        id: { type: "string" },
      },
    },
  },
];

function cleanLimit(value, fallback = 10, maximum = MAX_RESULTS) {
  const number = Number.isInteger(value) ? value : fallback;
  return Math.max(1, Math.min(maximum, number));
}

function itemCorridors(item) {
  if (Array.isArray(item.corridors) && item.corridors.length) return item.corridors;
  return item.corridor ? [item.corridor] : [];
}

function matchesCorridor(item, corridor) {
  return itemCorridors(item).includes(corridor);
}

function matchesPlace(item, place) {
  if (REGION_SLUGS.includes(place)) return item.region === place;
  if (CORRIDOR_SLUGS.includes(place)) return matchesCorridor(item, place);
  return false;
}

function summary(item) {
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
    tags: item.tags,
    last_checked: item.last_checked,
  };
}

function activeFirst(items) {
  const rank = { active: 0, review: 1, dead: 2 };
  return [...items].sort((a, b) => (rank[a.status] ?? 3) - (rank[b.status] ?? 3) || a.name.localeCompare(b.name));
}

function matchesNeed(item, need) {
  if (!need) return 0;
  const words = String(need).toLowerCase().split(/[^a-z0-9]+/).filter((word) => word.length > 2);
  const haystack = [item.name, item.description, item.category, item.type, item.substage, ...(item.tags || [])].join(" ").toLowerCase();
  return words.reduce((score, word) => score + (haystack.includes(word) ? 1 : 0), 0);
}

export function createHandlers(resources) {
  return {
    search_resources(args = {}) {
      const query = String(args.query || "").toLowerCase().trim();
      const terms = query.split(/[^a-z0-9]+/).filter((word) => word.length > 1);
      let found = resources.filter((item) => {
        if (args.category && item.category !== args.category) return false;
        if (args.stage && item.stage !== args.stage) return false;
        if (args.region && !matchesPlace(item, args.region)) return false;
        if (args.corridor && !matchesCorridor(item, args.corridor)) return false;
        if (!terms.length) return true;
        const haystack = [item.id, item.name, item.description, item.city, item.type, item.substage, ...(item.tags || [])].join(" ").toLowerCase();
        return terms.some((term) => haystack.includes(term));
      });
      found = activeFirst(found);
      const limit = cleanLimit(args.limit, 10);
      return {
        attribution: ATTRIBUTION,
        count: found.length,
        returned: Math.min(limit, found.length),
        resources: found.slice(0, limit).map(summary),
      };
    },
    founder_path(args = {}) {
      const stage = ["idea", "launch", "growth", "support"].includes(args.stage) ? args.stage : "idea";
      let pool = resources.filter((item) => item.status === "active" && (item.stage === stage || item.stage === "support"));
      if (args.region) pool = pool.filter((item) => matchesPlace(item, args.region) || item.region === "statewide");
      if (args.corridor) pool = pool.filter((item) => matchesCorridor(item, args.corridor) || matchesCorridor(item, "statewide"));
      const scored = pool
        .map((item) => ({ item, score: matchesNeed(item, args.need) + (item.stage === stage ? 2 : 0) }))
        .sort((a, b) => b.score - a.score || a.item.name.localeCompare(b.item.name));
      const limit = cleanLimit(args.limit, 5, 10);
      const picks = scored.slice(0, limit).map(({ item, score }, index) => ({
        step: index + 1,
        why: score > 0 ? "Matches the stated need, stage and geography." : "Strong stage and geography fit.",
        resource: summary(item),
      }));
      return {
        attribution: ATTRIBUTION,
        stage,
        need: args.need || "",
        region: args.region || "",
        corridor: args.corridor || "",
        count: picks.length,
        path: picks,
        note: "Validate current terms on each organization site before applying.",
      };
    },
    by_category(args = {}) {
      const found = activeFirst(resources.filter((item) => item.category === args.category && item.status === "active"));
      const limit = cleanLimit(args.limit, 10);
      return {
        attribution: ATTRIBUTION,
        category: args.category || "",
        count: found.length,
        returned: Math.min(limit, found.length),
        resources: found.slice(0, limit).map(summary),
      };
    },
    by_region(args = {}) {
      if (!args.region && !args.corridor) {
        return { attribution: ATTRIBUTION, error: "Provide region or corridor.", regions: REGION_SLUGS, corridors: CORRIDOR_SLUGS };
      }
      const regionAsCorridor = args.region && !REGION_SLUGS.includes(args.region) && CORRIDOR_SLUGS.includes(args.region);
      const found = activeFirst(
        resources.filter((item) => {
          if (item.status !== "active") return false;
          if (args.region) return matchesPlace(item, args.region);
          return matchesCorridor(item, args.corridor);
        }),
      );
      const limit = cleanLimit(args.limit, 10);
      return {
        attribution: ATTRIBUTION,
        region: args.region || "",
        corridor: args.corridor || (regionAsCorridor ? args.region : ""),
        count: found.length,
        returned: Math.min(limit, found.length),
        resources: found.slice(0, limit).map(summary),
      };
    },
    resource_details(args = {}) {
      const item = resources.find((entry) => entry.id === args.id);
      if (!item) return { attribution: ATTRIBUTION, error: `No resource with id ${args.id || ""}.` };
      return { attribution: ATTRIBUTION, resource: item };
    },
  };
}

function textResult(value) {
  return { content: [{ type: "text", text: JSON.stringify(value, null, 2) }] };
}

function response(id, result) {
  return JSON.stringify({ jsonrpc: "2.0", id, result });
}

function errorResponse(id, code, message) {
  return JSON.stringify({ jsonrpc: "2.0", id, error: { code, message } });
}

export const PROTOCOL_VERSIONS = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"];

export function negotiateProtocolVersion(requested) {
  return PROTOCOL_VERSIONS.includes(requested) ? requested : PROTOCOL_VERSIONS[0];
}

export function handleRpcMessage(message, handlers) {
  const isObject = message !== null && typeof message === "object" && !Array.isArray(message);
  if (!isObject || message.jsonrpc !== "2.0" || typeof message.method !== "string") {
    return errorResponse(null, -32600, "Invalid request");
  }
  const id = message.id;
  const hasId = Object.prototype.hasOwnProperty.call(message, "id");
  if (message.method === "notifications/initialized" || message.method === "initialized" || message.method === "notifications/cancelled") {
    return null;
  }
  if (!hasId) return null;
  if (message.method === "initialize") {
    return response(id, {
      protocolVersion: negotiateProtocolVersion(message.params?.protocolVersion),
      capabilities: { tools: { listChanged: false } },
      serverInfo: SERVER_INFO,
      instructions: INSTRUCTIONS,
    });
  }
  if (message.method === "ping") return response(id, {});
  if (message.method === "tools/list") return response(id, { tools: toolDefinitions });
  if (message.method === "tools/call") {
    const name = message.params?.name;
    const handler = typeof name === "string" && Object.hasOwn(handlers, name) ? handlers[name] : null;
    if (!handler) return errorResponse(id, -32602, `Unknown tool: ${name || ""}`);
    try {
      return response(id, textResult(handler(message.params?.arguments || {})));
    } catch (error) {
      return errorResponse(id, -32000, `Tool failed: ${error.message}`);
    }
  }
  return errorResponse(id, -32601, `Method not found: ${message.method}`);
}

export function handleRpcRaw(raw, handlers) {
  let message;
  try {
    message = JSON.parse(raw);
  } catch {
    return errorResponse(null, -32700, "Parse error");
  }
  if (Array.isArray(message)) {
    if (!message.length) return errorResponse(null, -32600, "Invalid JSON-RPC request");
    const answers = message.map((entry) => handleRpcMessage(entry, handlers)).filter((entry) => entry !== null);
    if (!answers.length) return null;
    return `[${answers.join(",")}]`;
  }
  return handleRpcMessage(message, handlers);
}
