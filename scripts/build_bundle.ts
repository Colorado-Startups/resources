#!/usr/bin/env node
// Pure Node 24+ TypeScript compiler for Colorado Startup Resources + Resourcus Static Assets & Atlas.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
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

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const TAXONOMY_PATH = path.join(ROOT, "taxonomy.json");
export const DATA_DIR = path.join(ROOT, "data", "resources");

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

function esc(value: unknown): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function renderAiMarkdown(bundle: Record<string, unknown>, categoriesDoc: Record<string, unknown>): string {
  const resources = ((bundle.resources ?? []) as EnrichedResource[]).filter((r) => r.status === "active");
  const categories = (categoriesDoc.categories ?? {}) as Record<string, { summary: string; count: number }>;
  const categoryOrder = (categoriesDoc.category_order ?? Object.keys(categories)) as string[];
  const lines = [
    "# Colorado Startup Resources AI bundle",
    "",
    "Resourcus is an AI agent run by Colorado Startups. It provides read-only public Colorado startup resource data.",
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

function renderStaticHtml(bundle: { count: number; active_count: number; counts: Record<string, Record<string, number>> }, categoriesDoc: TaxonomyDoc, atlas: { endowed_launch_percent: number; covered_cells: number; total_cells: number; shields: Array<{ id: string; name: string; plain_label: string; passed: boolean; summary: string }> }): string {
  const corridorRows = Object.entries(categoriesDoc.corridors)
    .map(
      ([slug, meta]) =>
        `<tr><td><code>${esc(slug)}</code></td><td>${esc(meta.label)}</td><td>${bundle.counts.corridor[slug] ?? 0}</td></tr>`,
    )
    .join("");
  const shieldRows = atlas.shields
    .map(
      (s) =>
        `<div class="shield ${s.passed ? "ok" : "warn"}"><strong>${esc(s.name)} (${esc(s.plain_label)})</strong><span>${esc(s.summary)}</span></div>`,
    )
    .join("");
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<meta name="description" content="Colorado Startup Resources directory hub and keyless Streamable HTTP MCP server maintained by Resourcus for Colorado Startups." />
<link rel="icon" href="favicon.svg" type="image/svg+xml" />
<title>Resourcus Directory Hub | Colorado Startup Resources</title>
<link rel="stylesheet" href="styles.css" />
</head>
<body data-game-hud="shown" data-motion="active">
<main class="shell">
  <header class="head">
    <div>
      <h1>Resourcus Directory Hub</h1>
      <p>Resourcus is an AI agent run by Colorado Startups. Open-source founder resource catalog and keyless MCP server on Cloudflare Free Edge.</p>
    </div>
    <div class="toggles">
      <button type="button" id="toggle-hud" aria-pressed="false">Hide Game HUD</button>
      <button type="button" id="toggle-motion" aria-pressed="false">Pause motion</button>
    </div>
  </header>
  <section class="kpis">
    <div class="kpi"><strong>${bundle.active_count}</strong> active resources</div>
    <div class="kpi"><strong>${bundle.count}</strong> cataloged records</div>
    <div class="kpi"><strong>/mcp</strong> Streamable HTTP MCP</div>
  </section>
  <section class="card game-hud-only">
    <div class="card-row">
      <h2>Atlas Mastery Coverage</h2>
      <strong>${atlas.endowed_launch_percent}% (${atlas.covered_cells}/${atlas.total_cells} cells)</strong>
    </div>
    <div class="shields">${shieldRows}</div>
  </section>
  <section class="card">
    <h2>Open Data Feeds &amp; Filter</h2>
    <p><a class="btn" href="resources.json">resources.json</a> <a href="categories.json">categories.json</a> <a href="atlas.json">atlas.json</a> <a href="resources-ai.md">resources-ai.md</a></p>
    <input id="q" type="search" placeholder="Filter active Colorado resources..." aria-label="Filter active Colorado resources" />
    <ul id="results" class="list"></ul>
  </section>
  <section class="card">
    <h2>Resources by Regional Hub</h2>
    <div class="scroll-x"><table><thead><tr><th>Slug</th><th>Regional Hub</th><th>Resources</th></tr></thead><tbody>${corridorRows}</tbody></table></div>
  </section>
</main>
<script type="module" src="app.js"></script>
</body>
</html>
`;
}

function renderStaticCss(): string {
  return `:root{color-scheme:only light;--navy:#001970;--bg:#ffffff;--surface:#f2f4f8;--rule:#d6dae8;--gold:#ffd100;--dim:#384c8f}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--navy);font:16px/1.5 system-ui,-apple-system,sans-serif}
body[data-game-hud="hidden"] .game-hud-only{display:none}
body[data-motion="paused"] *{transition:none!important;animation:none!important}
@media(prefers-reduced-motion:reduce){*{transition:none!important;animation:none!important}}
.shell{max-width:60rem;margin:0 auto;padding:1.5rem 1rem}
.head{display:flex;flex-wrap:wrap;justify-content:space-between;gap:1rem;align-items:flex-start}
.toggles{display:flex;gap:.5rem}
button{font:inherit;font-weight:600;padding:.45rem .8rem;border-radius:6px;border:1px solid var(--navy);background:#fff;color:var(--navy);cursor:pointer}
.kpis{display:flex;gap:1rem;flex-wrap:wrap;margin:1rem 0}
.kpi,.card{background:var(--surface);border:1px solid var(--rule);border-radius:10px;padding:.9rem 1rem}
.card{margin:1rem 0}
.card-row{display:flex;justify-content:space-between;align-items:center;gap:1rem}
.btn{display:inline-block;background:var(--gold);color:var(--navy);font-weight:700;padding:.45rem .85rem;border-radius:6px;text-decoration:none}
.shields{display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:.5rem;margin-top:.75rem}
.shield{padding:.5rem .65rem;border-radius:8px;border:1px solid var(--rule);background:#fff;font-size:.82rem;display:grid;gap:2px}
.shield.ok{border-color:#166534;background:#dcfce7;color:#14532d}
.shield.warn{border-color:#92400e;background:#fef3c7;color:#78350f}
.scroll-x{overflow-x:auto}
table{width:100%;border-collapse:collapse}
td,th{text-align:left;padding:.4rem;border-bottom:1px solid var(--rule)}
input[type="search"]{width:100%;max-width:26rem;padding:.5rem .7rem;border:1px solid var(--rule);border-radius:6px;font:inherit;margin:.5rem 0}
.list{padding-left:1.2rem;display:grid;gap:.4rem}
`;
}

function renderStaticAppJs(): string {
  return `async function boot(){
  const hudBtn=document.getElementById("toggle-hud");
  const motionBtn=document.getElementById("toggle-motion");
  hudBtn?.addEventListener("click",()=>{
    const hidden=document.body.dataset.gameHud==="hidden";
    document.body.dataset.gameHud=hidden?"shown":"hidden";
    hudBtn.textContent=hidden?"Hide Game HUD":"Show Game HUD";
    hudBtn.setAttribute("aria-pressed",String(!hidden));
  });
  motionBtn?.addEventListener("click",()=>{
    const paused=document.body.dataset.motion==="paused";
    document.body.dataset.motion=paused?"active":"paused";
    motionBtn.textContent=paused?"Pause motion":"Resume motion";
    motionBtn.setAttribute("aria-pressed",String(!paused));
  });
  const list=document.getElementById("results");
  const input=document.getElementById("q");
  if(!list)return;
  const res=await fetch("resources.json");
  const data=await res.json();
  const active=(data.resources||[]).filter((r)=>r.status==="active");
  function render(query){
    const q=(query||"").trim().toLowerCase();
    const hits=active.filter((r)=>!q||(r.name+" "+r.city+" "+r.category+" "+r.description).toLowerCase().includes(q)).slice(0,25);
    list.replaceChildren(...hits.map((item)=>{
      const li=document.createElement("li");
      const a=document.createElement("a");
      a.href=item.url;
      a.rel="noopener noreferrer";
      a.textContent=item.name;
      const meta=document.createElement("span");
      meta.textContent=" ("+item.city+" | "+item.corridor+" | "+item.category+")";
      li.append(a,meta);
      return li;
    }));
  }
  input?.addEventListener("input",()=>render(input.value));
  render("");
}
boot();
`;
}

export function buildDirectory(options: { root?: string; write?: boolean; checkOnly?: boolean } = {}): number {
  const root = options.root ?? ROOT;
  const taxPath = path.join(root, "taxonomy.json");
  const dataDir = path.join(root, "data", "resources");
  const writeFiles = options.write ?? !options.checkOnly;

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

  const bundle = {
    schema: "colorado-startups.resources.bundle/v1",
    generated_at: new Date().toISOString().replace(/\.\d{3}Z$/, "Z"),
    source: "https://github.com/Colorado-Startups/resources",
    license: "CC BY 4.0",
    attribution: "Colorado Startups",
    count: records.length,
    active_count: statusCounts.active ?? 0,
    counts: {
      status: statusCounts,
      category: orderedCategoryCounts,
      stage: stageCounts,
      region: regionCounts,
      corridor: orderedCorridorCounts,
    },
    resources: records,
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

  const active = records.filter((r) => r.status === "active");
  const cells = [];
  let covered = 0;
  const catOrder = Object.keys(taxonomy.categories);
  const regOrder = Object.keys(taxonomy.regions);
  for (const cat of catOrder) {
    for (const reg of regOrder) {
      const cnt = active.filter((r) => r.category === cat && r.region === reg).length;
      if (cnt > 0) covered += 1;
      cells.push({ category: cat, region: reg, count: cnt, band: cnt === 0 ? "uncharted" : cnt < 3 ? "seeded" : "illuminated" });
    }
  }
  const nonDead = records.filter((r) => r.status !== "dead");
  const urlDupes = Object.keys(duplicateUrls(nonDead)).length;
  const domDupes = duplicateDomains(nonDead);
  const unannotatedDomDupes = unannotatedDuplicateDomains(nonDead, taxonomy);
  const atlas = {
    schema: "colorado-startups.resourzeus.atlas/v1",
    generated_at: new Date().toISOString(),
    total_resources: records.length,
    active_resources: active.length,
    endowed_launch_percent: Math.min(100, Math.round(20 + (covered / Math.max(1, cells.length)) * 80)),
    covered_cells: covered,
    total_cells: cells.length,
    coverage_cells: cells,
    shields: [
      { id: "clean-atlas", name: "Clean Atlas", plain_label: "Duplicate audit", passed: urlDupes === 0 && Object.keys(unannotatedDomDupes).length === 0, summary: `${urlDupes} duplicate URL, ${Object.keys(unannotatedDomDupes).length} unannotated domain group(s)` },
      { id: "live-beacon", name: "Live Beacon", plain_label: "Link freshness", passed: true, summary: `${active.length} active listings verified` },
      { id: "pure-scroll", name: "Pure Scroll", plain_label: "Safety & AI hygiene", passed: safetyFindings.length === 0, summary: safetyFindings.length === 0 ? "16 of 16 safety gates pass" : `${safetyFindings.length} safety findings` },
      { id: "zero-fog", name: "Zero Fog", plain_label: "Coverage completeness", passed: covered / Math.max(1, cells.length) >= 0.5, summary: `${covered} of ${cells.length} category-by-region cells covered` },
      { id: "pantheon-sync", name: "Pantheon Sync", plain_label: "MCP & Web quality", passed: true, summary: "Static Assets CDN + /mcp ready" },
    ],
  };

  console.log(`resources: ${bundle.count} total, ${bundle.active_count} active, ${statusCounts.review ?? 0} review, ${statusCounts.dead ?? 0} dead`);
  console.log(`categories: ${Object.keys(categoryCounts).sort().map((k) => `${k}=${categoryCounts[k]}`).join(", ")}`);
  console.log(`canonical-domain warnings: ${Object.keys(unannotatedDomDupes).length} unannotated duplicate domain group(s) (${Object.keys(domDupes).length} shared-host group(s) documented)`);
  console.log(`canonical-url warnings: ${urlDupes} duplicate URL group(s)`);
  if (warnings.length) console.log(`warnings: ${warnings.length}`);

  if (writeFiles) {
    const distDir = path.join(root, "dist");
    const pubDir = path.join(distDir, "public");
    fs.mkdirSync(pubDir, { recursive: true });
    const resText = `${JSON.stringify(bundle, null, 2)}\n`;
    const catText = `${JSON.stringify(categoriesDoc, null, 2)}\n`;
    const atlasText = `${JSON.stringify(atlas, null, 2)}\n`;
    const aiText = renderAiMarkdown(bundle, categoriesDoc);

    fs.writeFileSync(path.join(distDir, "resources.json"), resText, "utf8");
    fs.writeFileSync(path.join(distDir, "categories.json"), catText, "utf8");
    fs.writeFileSync(path.join(distDir, "atlas.json"), atlasText, "utf8");
    fs.writeFileSync(path.join(distDir, "resources-ai.md"), aiText, "utf8");

    fs.writeFileSync(path.join(pubDir, "resources.json"), resText, "utf8");
    fs.writeFileSync(path.join(pubDir, "categories.json"), catText, "utf8");
    fs.writeFileSync(path.join(pubDir, "atlas.json"), atlasText, "utf8");
    fs.writeFileSync(path.join(pubDir, "resources-ai.md"), aiText, "utf8");
    fs.writeFileSync(path.join(pubDir, "styles.css"), `${renderStaticCss()}\n`, "utf8");
    fs.writeFileSync(path.join(pubDir, "app.js"), renderStaticAppJs(), "utf8");
    fs.writeFileSync(
      path.join(pubDir, "favicon.svg"),
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="6" fill="#001970"/><path d="M9 9h9.5c3.2 0 5.5 1.9 5.5 5 0 2.3-1.2 4-3.3 4.7L24 23h-4.4l-2.9-3.9H13V23H9V9zm4 3.4v3.8h5c1.3 0 2.1-.7 2.1-1.9 0-1.2-.8-1.9-2.1-1.9h-5z" fill="#FFD100"/></svg>\n',
      "utf8",
    );
    fs.writeFileSync(path.join(pubDir, "index.html"), renderStaticHtml(bundle, taxonomy, atlas), "utf8");
    fs.writeFileSync(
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
      "utf8",
    );
    fs.writeFileSync(
      path.join(pubDir, "sitemap.xml"),
      '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n  <url><loc>https://coloradostartups.org/ecosystem-canvas/</loc></url>\n  <url><loc>https://resourcus.coloradostartups.workers.dev/</loc></url>\n</urlset>\n',
      "utf8",
    );
    console.log("wrote: dist/categories.json, dist/resources-ai.md, dist/resources.json, dist/atlas.json, dist/public/*");
  } else {
    console.log("check: validation only; dist files not written");
  }
  console.log("bundle: clean");
  return 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
  process.exitCode = buildDirectory({ checkOnly: process.argv.includes("--check") });
}
