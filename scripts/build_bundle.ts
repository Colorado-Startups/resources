#!/usr/bin/env node
// Pure Node 24+ TypeScript compiler for Colorado Startup Resources + Resourcus Static Assets & Atlas.
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import {
  canonicalDomain,
  canonicalUrl,
  categoryFor,
  checkTree,
  cityRegionMap,
  corridorsFor,
  EXPECTED_CATEGORIES,
  EXPECTED_CATEGORY_ORDER,
  EXPECTED_CORRIDORS,
  EXPECTED_NAMED_CORRIDORS,
  EXPECTED_REGIONS,
  EXPECTED_STAGES,
  parseResourceYaml,
  regionFor,
  STAGE_ORDER,
  validateRecord,
  type EnrichedResource,
  type ResourceRecord,
  type TaxonomyDoc,
} from "./resource_lib.ts";
import { syncUpstream, UPSTREAM_DIR, verifyUpstreamSync } from "./sync_upstream.ts";

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const TAXONOMY_PATH = path.join(ROOT, "taxonomy.json");
export const DATA_DIR = path.join(ROOT, "data", "resources");
export const LINK_HEALTH_SCHEMA = "colorado-startups.resources.link-health/v1";
export const DEFAULT_LINK_HEALTH_MAX_AGE_DAYS = 14;

const DAY_MS = 86_400_000;
const LINK_STATES = new Set(["ok", "redirected", "blocked", "dead", "unreachable"]);

export interface LinkHealthProbe {
  id: string;
  url: string;
  status: number;
  method: "HEAD" | "GET";
  state: "ok" | "redirected" | "blocked" | "dead" | "unreachable";
  redirected_to?: string;
  cross_host_redirect?: boolean;
  error?: string;
}

export interface LinkHealthReport {
  schema: string;
  generated_at: string;
  fail_open: boolean;
  checked: number;
  counts: Record<string, number>;
  results: LinkHealthProbe[];
}

export function writeFileAtomic(filePath: string, content: string): void {
  const dir = path.dirname(filePath);
  fs.mkdirSync(dir, { recursive: true });
  const tmpPath = path.join(dir, `.${path.basename(filePath)}.${process.pid}.${crypto.randomBytes(6).toString("hex")}.tmp`);
  try {
    fs.writeFileSync(tmpPath, content, "utf8");
    fs.renameSync(tmpPath, filePath);
  } catch (err) {
    try {
      fs.rmSync(tmpPath, { force: true });
    } catch {
      // Ignore cleanup error and rethrow the original write/rename failure.
    }
    throw err;
  }
}

export function parseLinkHealthMaxAgeDays(raw?: string | number): number {
  if (raw === undefined || raw === "") return DEFAULT_LINK_HEALTH_MAX_AGE_DAYS;
  const value = typeof raw === "number" ? raw : Number(raw);
  if (!Number.isFinite(value) || value <= 0) {
    throw new Error(`Invalid link-health max age days: ${JSON.stringify(raw)} (expected a positive number)`);
  }
  return value;
}

function isLinkHealthProbe(entry: unknown): entry is LinkHealthProbe {
  if (!entry || typeof entry !== "object" || Array.isArray(entry)) return false;
  const rec = entry as Record<string, unknown>;
  return (
    typeof rec.id === "string" &&
    rec.id.length > 0 &&
    typeof rec.url === "string" &&
    rec.url.length > 0 &&
    typeof rec.status === "number" &&
    Number.isFinite(rec.status) &&
    (rec.method === "HEAD" || rec.method === "GET") &&
    typeof rec.state === "string" &&
    LINK_STATES.has(rec.state)
  );
}

export function validateLinkHealthReport(
  raw: unknown,
  options: { maxAgeDays?: number; nowDate?: Date } = {},
): { ok: true; report: LinkHealthReport; ageDays: number } | { ok: false; reason: string } {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { ok: false, reason: "link-health payload is not a JSON object" };
  }
  const doc = raw as Record<string, unknown>;
  if (doc.schema !== LINK_HEALTH_SCHEMA) {
    return { ok: false, reason: `unexpected schema ${JSON.stringify(doc.schema)} (expected ${LINK_HEALTH_SCHEMA})` };
  }
  if (typeof doc.generated_at !== "string") {
    return { ok: false, reason: "missing or invalid generated_at timestamp" };
  }
  const generatedMs = Date.parse(doc.generated_at);
  if (!Number.isFinite(generatedMs)) {
    return { ok: false, reason: `unparseable generated_at timestamp ${JSON.stringify(doc.generated_at)}` };
  }
  if (!Array.isArray(doc.results)) {
    return { ok: false, reason: "missing results array" };
  }

  const nowMs = (options.nowDate ?? new Date()).getTime();
  const ageMs = nowMs - generatedMs;
  const maxAgeDays = options.maxAgeDays ?? DEFAULT_LINK_HEALTH_MAX_AGE_DAYS;
  if (ageMs < -DAY_MS) {
    return { ok: false, reason: "generated_at is more than 1 day in the future" };
  }
  if (ageMs > maxAgeDays * DAY_MS) {
    return {
      ok: false,
      reason: `stale link-health report (age ${(ageMs / DAY_MS).toFixed(1)} days > max ${maxAgeDays} days)`,
    };
  }

  const results = doc.results.filter(isLinkHealthProbe);
  const counts: Record<string, number> = { ok: 0, redirected: 0, blocked: 0, dead: 0, unreachable: 0 };
  for (const probe of results) counts[probe.state] = (counts[probe.state] ?? 0) + 1;
  return {
    ok: true,
    ageDays: Math.max(0, ageMs / DAY_MS),
    report: {
      schema: LINK_HEALTH_SCHEMA,
      generated_at: doc.generated_at,
      fail_open: doc.fail_open !== false,
      checked: results.length,
      counts,
      results,
    },
  };
}

export function filterFreshLinkHealth(
  raw: unknown,
  records: readonly Pick<EnrichedResource, "id" | "url">[],
  options: { maxAgeDays?: number; nowDate?: Date } = {},
): { report: LinkHealthReport | null; reason?: string; matchedCount: number } {
  const validated = validateLinkHealthReport(raw, options);
  if (!validated.ok) return { report: null, reason: validated.reason, matchedCount: 0 };

  const byId = new Map(records.map((r) => [r.id, canonicalUrl(r.url) || r.url]));
  const matched = validated.report.results.filter((probe) => {
    const expectedUrl = byId.get(probe.id);
    if (!expectedUrl) return false;
    return (canonicalUrl(probe.url) || probe.url) === expectedUrl;
  });
  const counts: Record<string, number> = { ok: 0, redirected: 0, blocked: 0, dead: 0, unreachable: 0 };
  for (const probe of matched) counts[probe.state] = (counts[probe.state] ?? 0) + 1;
  return {
    report: {
      ...validated.report,
      checked: matched.length,
      counts,
      results: matched,
    },
    matchedCount: matched.length,
  };
}

export function loadJson<T>(filePath: string): T {
  return JSON.parse(fs.readFileSync(filePath, "utf8")) as T;
}

export function resourceFiles(dataDir = DATA_DIR, root = ROOT): string[] {
  const out: string[] = [];
  if (!fs.existsSync(dataDir)) return out;
  function walk(dir: string): void {
    const entries = fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of entries) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.name.endsWith(".yaml") || entry.name.endsWith(".yml")) out.push(full);
    }
  }
  walk(dataDir);
  return out.sort((a, b) => path.relative(root, a).localeCompare(path.relative(root, b)));
}

export function validateTaxonomy(taxonomy: TaxonomyDoc): string[] {
  const errors: string[] = [];
  const categories = new Set(Object.keys(taxonomy.categories ?? {}));
  if (categories.size !== EXPECTED_CATEGORIES.size || [...EXPECTED_CATEGORIES].some((c) => !categories.has(c))) {
    errors.push("categories must exactly match the 10 CSR-aligned keys");
  }
  const priority = taxonomy.category_priority ?? [];
  if (new Set(priority).size !== categories.size || priority.length !== categories.size || priority.some((c) => !categories.has(c))) {
    errors.push("category_priority must contain each category once");
  }
  const order = taxonomy.category_order ?? [];
  if (order.length !== EXPECTED_CATEGORY_ORDER.length || order.some((c, i) => c !== EXPECTED_CATEGORY_ORDER[i])) {
    errors.push("category_order must match the public CSR category order");
  }
  const stages = new Set(Object.keys(taxonomy.stages ?? {}));
  if (stages.size !== EXPECTED_STAGES.size || [...EXPECTED_STAGES].some((s) => !stages.has(s))) {
    errors.push("stages must exactly match idea, launch, growth and support");
  }
  const regions = new Set(Object.keys(taxonomy.regions ?? {}));
  if (regions.size !== EXPECTED_REGIONS.size || [...EXPECTED_REGIONS].some((r) => !regions.has(r))) {
    errors.push("regions must exactly match the 14 Colorado resource regions");
  }
  const corridors = taxonomy.corridors ?? {};
  const corridorKeys = new Set(Object.keys(corridors));
  if (corridorKeys.size !== EXPECTED_CORRIDORS.size || [...EXPECTED_CORRIDORS].some((c) => !corridorKeys.has(c))) {
    errors.push("corridors must exactly match the Colorado Startups corridor keys");
  }
  for (const [slug, [label, domain, geography]] of Object.entries(EXPECTED_NAMED_CORRIDORS)) {
    const item = corridors[slug];
    if (item?.label !== label) errors.push(`corridor ${slug} must use the locked name ${label}`);
    if (item?.domain !== domain) errors.push(`corridor ${slug} must use the locked domain ${domain}`);
    if (item?.geography !== geography) errors.push(`corridor ${slug} must use the locked geography ${geography}`);
  }
  const seenCities = new Map<string, string>();
  for (const [region, data] of Object.entries(taxonomy.regions ?? {})) {
    if (!EXPECTED_CORRIDORS.has(data.corridor)) errors.push(`region ${region} has unknown corridor ${data.corridor}`);
    const regionCities = new Set<string>();
    for (const city of data.cities ?? []) {
      const key = city.toLowerCase();
      regionCities.add(key);
      const prev = seenCities.get(key);
      if (prev) errors.push(`city ${city} is mapped in both ${prev} and ${region}`);
      seenCities.set(key, region);
    }
    for (const [cityKey, mapped] of Object.entries(data.city_corridors ?? {})) {
      if (!regionCities.has(cityKey)) errors.push(`region ${region} maps corridors for unknown city ${cityKey}`);
      if (!Array.isArray(mapped) || mapped.length === 0) errors.push(`region ${region} city ${cityKey} must map to at least one corridor`);
      else {
        if (new Set(mapped).size !== mapped.length) errors.push(`region ${region} city ${cityKey} repeats a corridor`);
        for (const c of mapped) {
          if (!EXPECTED_CORRIDORS.has(c)) errors.push(`region ${region} city ${cityKey} has unknown corridor ${c}`);
        }
      }
    }
  }
  for (const [stage, data] of Object.entries(taxonomy.stages ?? {})) {
    if (!data.substages || Object.keys(data.substages).length === 0) errors.push(`stage ${stage} has no substages`);
  }
  for (const [host, reason] of Object.entries(taxonomy.shared_domain_hosts ?? {})) {
    if (!host.trim() || typeof reason !== "string" || !reason.trim()) {
      errors.push(`shared_domain_hosts entry for ${JSON.stringify(host)} must map to a non-empty reason string`);
    }
  }
  return errors;
}

export function loadResources(taxonomy: TaxonomyDoc, dataDir = DATA_DIR, root = ROOT): {
  records: EnrichedResource[];
  errors: string[];
  warnings: string[];
} {
  const records: EnrichedResource[] = [];
  const errors: string[] = [];
  const warnings: string[] = [];
  const cityMap = cityRegionMap(taxonomy);
  const seenIds = new Set<string>();

  for (const fullPath of resourceFiles(dataDir, root)) {
    const rel = path.relative(root, fullPath).split(path.sep).join("/");
    let rawRec: Record<string, unknown>;
    try {
      rawRec = parseResourceYaml(fs.readFileSync(fullPath, "utf8"), rel);
    } catch (error) {
      errors.push(`${rel}: ${(error as Error).message}`);
      continue;
    }
    const { errors: recErrs, warnings: recWarns } = validateRecord(rawRec, rel, taxonomy);
    const parentStage = path.basename(path.dirname(fullPath));
    if (!STAGE_ORDER.includes(parentStage as (typeof STAGE_ORDER)[number])) {
      recErrs.push(`file is outside the four stage directories: ${parentStage}`);
    } else if (rawRec.stage && rawRec.stage !== parentStage) {
      recErrs.push(`stage ${String(rawRec.stage)} does not match directory ${parentStage}`);
    }
    const rid = String(rawRec.id ?? "");
    if (rid && seenIds.has(rid)) recErrs.push(`duplicate resource id ${rid}`);
    if (rid) seenIds.add(rid);

    for (const err of recErrs) errors.push(`${rel}: ${err}`);
    for (const warn of recWarns) warnings.push(`${rel}: ${warn}`);
    if (recErrs.length) continue;

    const typed = rawRec as unknown as ResourceRecord;
    const region = regionFor(typed, taxonomy, cityMap) ?? "statewide";
    const corridors = corridorsFor(typed, region, taxonomy);
    records.push({
      ...typed,
      category: categoryFor(typed, taxonomy),
      region,
      corridors,
      corridor: corridors[0],
      canonical_domain: canonicalDomain(typed.url),
    });
  }
  return { records, errors, warnings };
}

export function duplicateDomains(records: readonly { canonical_domain: string; id: string }[]): Record<string, string[]> {
  const groups = new Map<string, string[]>();
  for (const r of records) {
    if (!r.canonical_domain) continue;
    const list = groups.get(r.canonical_domain) ?? [];
    list.push(r.id);
    groups.set(r.canonical_domain, list);
  }
  const out: Record<string, string[]> = {};
  for (const [k, ids] of [...groups.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    if (ids.length > 1) out[k] = ids.sort();
  }
  return out;
}

export function unannotatedDuplicateDomains(
  records: readonly { canonical_domain: string; id: string }[],
  taxonomy: TaxonomyDoc,
): Record<string, string[]> {
  const sharedHosts = new Set(Object.keys(taxonomy.shared_domain_hosts ?? {}));
  return Object.fromEntries(
    Object.entries(duplicateDomains(records)).filter(([domain]) => !sharedHosts.has(domain)),
  );
}

export function duplicateUrls(records: readonly { url: string; id: string }[]): Record<string, string[]> {
  const groups = new Map<string, string[]>();
  for (const r of records) {
    const key = canonicalUrl(r.url);
    if (!key) continue;
    const list = groups.get(key) ?? [];
    list.push(r.id);
    groups.set(key, list);
  }
  const out: Record<string, string[]> = {};
  for (const [k, ids] of [...groups.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    if (ids.length > 1) out[k] = ids.sort();
  }
  return out;
}

function renderAiMarkdown(bundle: Record<string, unknown>, categoriesDoc: Record<string, unknown>): string {
  const resources = ((bundle.resources ?? []) as EnrichedResource[]).filter((r) => r.status === "active");
  const categories = (categoriesDoc.categories ?? {}) as Record<string, { summary: string; count: number }>;
  const categoryOrder = (categoriesDoc.category_order ?? Object.keys(categories)) as string[];
  const lines = [
    "# Colorado Startup Resources AI bundle",
    "",
    "Resourcus is a Hero Agent run by Colorado Startups on an open-source AI model. It can make mistakes, so check each resource before you rely on it. It provides read-only public Colorado startup resource data.",
    "",
    "| Metric | Count |",
    "| --- | ---: |",
    `| Resources | ${bundle.count} |`,
    `| Active | ${bundle.active_count} |`,
    `| Categories | ${Object.keys(categories).length} |`,
    `| Regions | ${Object.keys((categoriesDoc.regions as object) ?? {}).length} |`,
    `| Corridors | ${Object.keys((categoriesDoc.corridors as object) ?? {}).length} |`,
    "",
    "## Categories",
    "",
    "| Category | Resources | Use |",
    "| --- | ---: | --- |",
    ...categoryOrder.map((key) => `| \`${key}\` | ${categories[key]?.count ?? 0} | ${categories[key]?.summary ?? ""} |`),
    "",
    "## Active Resources",
    "",
    "| ID | Name | City | Corridors | Category | URL |",
    "| --- | --- | --- | --- | --- | --- |",
    ...resources.map(
      (r) =>
        `| ${r.id} | ${r.name.replace(/\|/g, "\\|")} | ${r.city} | ${r.corridors.join(", ")} | ${r.category} | ${r.url} |`,
    ),
  ];
  return `${lines.join("\n")}\n`;
}

function normalizeSubpathAssetUrls(content: string, kind: "html" | "js"): string {
  if (kind === "html") {
    return content
      .replaceAll('href="/favicon.svg"', 'href="favicon.svg"')
      .replaceAll('href="/styles.css"', 'href="styles.css"')
      .replaceAll('href="/resources.json"', 'href="resources.json"')
      .replaceAll('href="/resources-ai.md"', 'href="resources-ai.md"')
      .replaceAll('src="/app.js"', 'src="app.js"');
  }
  return content
    .replaceAll('fetch("/resources.json")', 'fetch("resources.json")')
    .replaceAll(
      'const mcpUrl = location.origin + "/mcp";',
      'const mcpUrl = location.hostname.endsWith(".github.io") ? "https://coloradostartups.org/mcp/resourcus" : location.origin + "/mcp";',
    )
    .replaceAll("{ mcpServers: { knowstor:", "{ mcpServers: { resourcus:")
    .replaceAll("{ mcpServers: { resourzeus:", "{ mcpServers: { resourcus:");
}

interface UpstreamAtlasModule {
  classifyRecordQuality: (record: EnrichedResource, nowDate?: Date) => string;
}

interface UpstreamYamlModule {
  serializeResourceYaml: (record: Record<string, unknown>) => string;
}

interface UpstreamBundleModule {
  loadConfig: (root: string) => { public_url?: string };
  buildDirectory: (options: {
    root: string;
    write?: boolean;
    siteOrigin?: string;
    mcpLive?: boolean;
  }) => {
    exitCode: number;
    atlas?: Record<string, unknown>;
    errors: string[];
  };
}

export async function buildDirectory(
  options: {
    root?: string;
    write?: boolean;
    checkOnly?: boolean;
    linkHealthPath?: string;
    linkHealthMaxAgeDays?: number;
    nowDate?: Date;
  } = {},
): Promise<number> {
  const root = options.root ?? ROOT;
  const taxPath = path.join(root, "taxonomy.json");
  const dataDir = path.join(root, "data", "resources");
  const writeFiles = options.write ?? !options.checkOnly;

  let syncCheck = verifyUpstreamSync(root);
  if (!syncCheck.ok && writeFiles && !syncCheck.dirty) {
    try {
      syncUpstream(root);
      syncCheck = verifyUpstreamSync(root);
    } catch (err) {
      console.error(err instanceof Error ? err.message : String(err));
      return 1;
    }
  }
  if (!syncCheck.ok) {
    for (const err of syncCheck.errors) console.error(err);
    return 1;
  }

  const taxonomy = loadJson<TaxonomyDoc>(taxPath);
  const taxErrors = validateTaxonomy(taxonomy);
  const { records, errors, warnings } = loadResources(taxonomy, dataDir, root);
  const allErrors = [...taxErrors, ...errors];
  if (allErrors.length) {
    for (const err of allErrors) console.error(err);
    return 1;
  }

  const safetyFindings = checkTree(root);
  if (writeFiles && safetyFindings.length) {
    for (const f of safetyFindings) console.error(f);
    return 2;
  }

  const statusCounts: Record<string, number> = { active: 0, review: 0, dead: 0 };
  const categoryCounts: Record<string, number> = {};
  const stageCounts: Record<string, number> = {};
  const regionCounts: Record<string, number> = {};
  const corridorCounts: Record<string, number> = {};
  for (const r of records) {
    statusCounts[r.status] = (statusCounts[r.status] ?? 0) + 1;
    categoryCounts[r.category] = (categoryCounts[r.category] ?? 0) + 1;
    stageCounts[r.stage] = (stageCounts[r.stage] ?? 0) + 1;
    regionCounts[r.region] = (regionCounts[r.region] ?? 0) + 1;
    for (const c of r.corridors) corridorCounts[c] = (corridorCounts[c] ?? 0) + 1;
  }

  const orderedCategoryCounts = Object.fromEntries(taxonomy.category_order.map((k) => [k, categoryCounts[k] ?? 0]));
  const orderedCorridorCounts = Object.fromEntries(Object.keys(taxonomy.corridors).map((k) => [k, corridorCounts[k] ?? 0]));

  const nonDead = records.filter((r) => r.status !== "dead");
  const urlDupes = Object.keys(duplicateUrls(nonDead)).length;
  const domDupes = duplicateDomains(nonDead);
  const unannotatedDomDupes = unannotatedDuplicateDomains(nonDead, taxonomy);

  console.log(`resources: ${records.length} total, ${statusCounts.active ?? 0} active, ${statusCounts.review ?? 0} review, ${statusCounts.dead ?? 0} dead`);
  console.log(`categories: ${Object.keys(categoryCounts).sort().map((k) => `${k}=${categoryCounts[k]}`).join(", ")}`);
  console.log(`canonical-domain warnings: ${Object.keys(unannotatedDomDupes).length} unannotated duplicate domain group(s) (${Object.keys(domDupes).length} shared-host group(s) documented)`);
  console.log(`canonical-url warnings: ${urlDupes} duplicate URL group(s)`);
  if (warnings.length) console.log(`warnings: ${warnings.length}`);

  if (!writeFiles) {
    console.log("check: validation only; dist files not written");
    console.log("bundle: clean");
    return 0;
  }

  const upstreamCoreDir = path.join(root, UPSTREAM_DIR, "packages", "core");
  const upstreamAtlas = (await import(pathToFileURL(path.join(upstreamCoreDir, "atlas.ts")).href)) as UpstreamAtlasModule;
  const upstreamYaml = (await import(pathToFileURL(path.join(upstreamCoreDir, "yaml.ts")).href)) as UpstreamYamlModule;
  const upstreamBundle = (await import(pathToFileURL(path.join(upstreamCoreDir, "bundle.ts")).href)) as UpstreamBundleModule;

  const enrichedWithQuality = records.map((r) => ({
    ...r,
    quality_tier: upstreamAtlas.classifyRecordQuality(r),
  }));

  const bundle = {
    schema: "colorado-startups.resources.bundle/v1",
    generated_at: new Date().toISOString().replace(/\.\d{3}Z$/, "Z"),
    source: "https://github.com/Colorado-Startups/resources",
    license: "CC BY 4.0",
    attribution: "Colorado Startups",
    count: enrichedWithQuality.length,
    active_count: statusCounts.active ?? 0,
    counts: {
      status: statusCounts,
      category: orderedCategoryCounts,
      stage: stageCounts,
      region: regionCounts,
      corridor: orderedCorridorCounts,
    },
    resources: enrichedWithQuality,
  };

  const categoriesDoc = {
    schema: "colorado-startups.resources.categories/v1",
    category_order: taxonomy.category_order,
    category_priority: taxonomy.category_priority,
    categories: Object.fromEntries(
      taxonomy.category_order.map((slug) => [
        slug,
        { label: taxonomy.categories[slug].label, summary: taxonomy.categories[slug].summary, count: categoryCounts[slug] ?? 0 },
      ]),
    ),
    stages: taxonomy.stages,
    regions: Object.fromEntries(
      Object.entries(taxonomy.regions).map(([slug, d]) => {
        const clean: Record<string, unknown> = { label: d.label, corridor: d.corridor };
        if (d.city_corridors) clean.city_corridors = d.city_corridors;
        clean.count = regionCounts[slug] ?? 0;
        return [slug, clean];
      }),
    ),
    corridors: Object.fromEntries(
      Object.entries(taxonomy.corridors).map(([slug, d]) => [
        slug,
        { ...d, count: corridorCounts[slug] ?? 0 },
      ]),
    ),
  };

  const stagingDir = fs.mkdtempSync(path.join(os.tmpdir(), "knowstor-ui-"));
  let upstreamAtlasReport: Record<string, unknown>;
  let indexHtml: string;
  let stylesCss: string;
  let appJs: string;
  let faviconSvg: string;
  try {
    fs.copyFileSync(path.join(root, "knowstor.config.yaml"), path.join(stagingDir, "knowstor.config.yaml"));
    fs.copyFileSync(taxPath, path.join(stagingDir, "taxonomy.json"));
    const linkHealthFile = options.linkHealthPath ?? path.join(root, "dist", "link-health.json");
    const maxAgeDays = options.linkHealthMaxAgeDays ?? parseLinkHealthMaxAgeDays(process.env.LINK_HEALTH_MAX_AGE_DAYS);
    if (fs.existsSync(linkHealthFile)) {
      let parsed: unknown = null;
      let parseErr: string | undefined;
      try {
        parsed = JSON.parse(fs.readFileSync(linkHealthFile, "utf8"));
      } catch (err) {
        parseErr = err instanceof Error ? err.message : String(err);
      }
      if (parseErr) {
        console.log(`link-health: ignored (invalid JSON: ${parseErr})`);
      } else {
        const filtered = filterFreshLinkHealth(parsed, records, { maxAgeDays, nowDate: options.nowDate });
        if (filtered.report) {
          fs.mkdirSync(path.join(stagingDir, "dist"), { recursive: true });
          fs.writeFileSync(
            path.join(stagingDir, "dist", "link-health.json"),
            `${JSON.stringify(filtered.report, null, 2)}\n`,
            "utf8",
          );
          console.log(
            `link-health: applied ${filtered.matchedCount} matching probe(s) from ${filtered.report.generated_at} (dead=${filtered.report.counts.dead ?? 0}, redirected=${filtered.report.counts.redirected ?? 0}, unreachable=${filtered.report.counts.unreachable ?? 0}, max_age_days=${maxAgeDays})`,
          );
        } else {
          console.log(`link-health: ignored (${filtered.reason ?? "invalid JSON"})`);
        }
      }
    }
    for (const rec of records) {
      const stageDir = path.join(stagingDir, "data", "resources", rec.stage);
      fs.mkdirSync(stageDir, { recursive: true });
      fs.writeFileSync(
        path.join(stageDir, `${rec.id}.yaml`),
        upstreamYaml.serializeResourceYaml(rec as unknown as Record<string, unknown>),
        "utf8",
      );
    }

    const upstreamConfig = upstreamBundle.loadConfig(stagingDir);
    const upstreamRes = upstreamBundle.buildDirectory({
      root: stagingDir,
      write: true,
      siteOrigin: upstreamConfig.public_url,
      mcpLive: true,
    });
    if (upstreamRes.exitCode !== 0 || !upstreamRes.atlas) {
      for (const err of upstreamRes.errors) console.error(err);
      return upstreamRes.exitCode || 1;
    }

    upstreamAtlasReport = upstreamRes.atlas;
    const stagingPub = path.join(stagingDir, "dist", "public");
    indexHtml = normalizeSubpathAssetUrls(fs.readFileSync(path.join(stagingPub, "index.html"), "utf8"), "html");
    appJs = normalizeSubpathAssetUrls(fs.readFileSync(path.join(stagingPub, "app.js"), "utf8"), "js");
    stylesCss = fs.readFileSync(path.join(stagingPub, "styles.css"), "utf8");
    faviconSvg = fs.readFileSync(path.join(stagingPub, "favicon.svg"), "utf8");
  } finally {
    fs.rmSync(stagingDir, { recursive: true, force: true });
  }

  const distDir = path.join(root, "dist");
  const pubDir = path.join(distDir, "public");
  fs.mkdirSync(pubDir, { recursive: true });
  const resText = `${JSON.stringify(bundle, null, 2)}\n`;
  const catText = `${JSON.stringify(categoriesDoc, null, 2)}\n`;
  const atlasText = `${JSON.stringify(upstreamAtlasReport, null, 2)}\n`;
  const aiText = renderAiMarkdown(bundle, categoriesDoc);

  writeFileAtomic(path.join(distDir, "resources.json"), resText);
  writeFileAtomic(path.join(distDir, "categories.json"), catText);
  writeFileAtomic(path.join(distDir, "atlas.json"), atlasText);
  writeFileAtomic(path.join(distDir, "resources-ai.md"), aiText);

  writeFileAtomic(path.join(pubDir, "resources.json"), resText);
  writeFileAtomic(path.join(pubDir, "categories.json"), catText);
  writeFileAtomic(path.join(pubDir, "atlas.json"), atlasText);
  writeFileAtomic(path.join(pubDir, "resources-ai.md"), aiText);
  writeFileAtomic(path.join(pubDir, "styles.css"), stylesCss);
  writeFileAtomic(path.join(pubDir, "app.js"), appJs);
  writeFileAtomic(path.join(pubDir, "favicon.svg"), faviconSvg);
  writeFileAtomic(path.join(pubDir, "index.html"), indexHtml);
  writeFileAtomic(
    path.join(pubDir, "_headers"),
    [
      "/*",
      "  Content-Security-Policy: default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; font-src 'self'; object-src 'none'; base-uri 'self'; form-action 'none'; frame-ancestors 'none'",
      "  X-Content-Type-Options: nosniff",
      "  Referrer-Policy: no-referrer",
      "  Permissions-Policy: geolocation=(), microphone=(), camera=()",
      "/resources.json",
      "  Access-Control-Allow-Origin: *",
      "/categories.json",
      "  Access-Control-Allow-Origin: *",
      "/atlas.json",
      "  Access-Control-Allow-Origin: *",
      "/resources-ai.md",
      "  Access-Control-Allow-Origin: *",
      "",
    ].join("\n"),
  );
  writeFileAtomic(
    path.join(pubDir, "sitemap.xml"),
    '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n  <url><loc>https://coloradostartups.org/ecosystem-canvas/</loc></url>\n  <url><loc>https://resourcus.coloradostartups.workers.dev/</loc></url>\n</urlset>\n',
  );
  console.log("wrote: dist/categories.json, dist/resources-ai.md, dist/resources.json, dist/atlas.json, dist/public/*");
  console.log("bundle: clean");
  return 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
  buildDirectory({ checkOnly: process.argv.includes("--check") }).then((code) => {
    process.exitCode = code;
  });
}
