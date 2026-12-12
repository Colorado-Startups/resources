#!/usr/bin/env node
// Review-only candidate harvester in Node 24 TypeScript with public redirect guard and finalUrl resolution.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  canonicalUrl,
  detectPromptInjection,
  embeddedUrls,
  isPublicHttpUrl,
  serializeResourceYaml,
} from "./resource_lib.ts";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const sourcesPath = path.join(root, "sources.yaml");
const bundlePath = path.join(root, "dist", "resources.json");
const outputDir = path.join(root, "dist", "harvest-proposals");

const KEYWORDS = /\b(accelerator|incubator|grant|fund|funding|capital|venture|startup|entrepreneur|innovation|small business|sbdc|mentor|coworking|commercialization|program|resource|pitch|event|ecosystem)\b/i;
const SKIP_TEXT = /^(home|about|contact|privacy|terms|login|sign in|menu|search|newsletter|donate|events?|news|careers?|team|board|faq)$/i;
const SKIP_TARGET = /(fund-our-work|donate|privacy|terms|contact|careers|login|sign-in)/i;

interface HarvestSource {
  id: string;
  name: string;
  url: string;
  discovery: string;
  kind?: string;
}

function parseSources(text: string): HarvestSource[] {
  const sources: Array<Partial<HarvestSource>> = [];
  let current: Record<string, string> | null = null;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/\s+$/, "");
    const item = /^  - id: (.+)$/.exec(line);
    if (item) {
      current = { id: item[1].trim() };
      sources.push(current);
      continue;
    }
    const field = /^    ([a-z_]+): (.*)$/.exec(line);
    if (field && current) current[field[1]] = field[2].trim();
  }
  return sources.filter((s): s is HarvestSource => Boolean(s.id && s.name && s.url && s.discovery));
}

export function validateSources(sources: readonly HarvestSource[]): string[] {
  const errors: string[] = [];
  const seen = new Set<string>();
  for (const s of sources) {
    if (seen.has(s.id)) errors.push(`duplicate source id ${s.id}`);
    seen.add(s.id);
    if (!/^https:\/\/[^\s]+$/.test(s.url)) errors.push(`${s.id} url must be https`);
    if (!s.kind) errors.push(`${s.id} missing kind`);
  }
  return errors;
}

export function parseArgs(argv: readonly string[]): { dryRun: boolean; limit: number } | null {
  const out = { dryRun: false, limit: Infinity };
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === "--dry-run") out.dryRun = true;
    else if (argv[i] === "--limit") {
      const val = Number(argv[i + 1]);
      if (!Number.isInteger(val) || val < 1) return null;
      out.limit = val;
      i += 1;
    } else return null;
  }
  return out;
}

function decodeHtml(value: string): string {
  return value
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/\s+/g, " ")
    .trim();
}

function sanitizeText(value: string): string {
  let clean = value;
  for (const u of embeddedUrls(clean)) clean = clean.replaceAll(u, " ");
  return clean.replace(/[`*_<>{}[\]]/g, " ").replace(/\s+/g, " ").trim().slice(0, 140);
}

async function fetchPublicPage(url: string, maxRedirects = 5): Promise<{ html: string; finalUrl: string }> {
  let current = url;
  for (let hop = 0; hop <= maxRedirects; hop += 1) {
    if (!isPublicHttpUrl(current)) throw new Error(`blocked non-public redirect target: ${current}`);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10000);
    try {
      const response = await fetch(current, {
        redirect: "manual",
        signal: controller.signal,
        headers: { "user-agent": "Resourcus weekly discovery; Colorado Startups" },
      });
      if (response.status >= 300 && response.status < 400) {
        const location = response.headers.get("location");
        if (!location) throw new Error(`HTTP ${response.status} without location`);
        current = new URL(location, current).toString();
        continue;
      }
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const ctype = response.headers.get("content-type") ?? "";
      if (!ctype.includes("text/html")) return { html: "", finalUrl: response.url || current };
      return { html: (await response.text()).slice(0, 600000), finalUrl: response.url || current };
    } finally {
      clearTimeout(timer);
    }
  }
  throw new Error(`too many redirects fetching ${url}`);
}

function extractAnchors(html: string, baseUrl: string): Array<{ text: string; url: string }> {
  const out: Array<{ text: string; url: string }> = [];
  const pattern = /<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
  let m: RegExpExecArray | null;
  while ((m = pattern.exec(html)) !== null) {
    const text = decodeHtml(m[2].replace(/<script[\s\S]*?<\/script>/gi, " ").replace(/<style[\s\S]*?<\/style>/gi, " ").replace(/<[^>]+>/g, " "));
    let target: string;
    try {
      target = new URL(decodeHtml(m[1]), baseUrl).toString();
    } catch {
      continue;
    }
    if (!/^https?:\/\//.test(target) || SKIP_TARGET.test(target) || !text || text.length < 4 || text.length > 90) continue;
    if (SKIP_TEXT.test(text) || !KEYWORDS.test(`${text} ${target}`)) continue;
    out.push({ text, url: target });
  }
  return out;
}

async function main(): Promise<void> {
  const parsedArgs = parseArgs(process.argv.slice(2));
  if (!parsedArgs) {
    console.error("usage: node scripts/harvest.ts [--dry-run] [--limit N]");
    process.exit(2);
  }
  const { dryRun, limit } = parsedArgs;

  if (!fs.existsSync(sourcesPath)) {
    console.error("harvest: sources.yaml is missing");
    process.exit(2);
  }
  const sources = parseSources(fs.readFileSync(sourcesPath, "utf8")).filter((s) => s.discovery === "page");
  const sourceErrors = validateSources(sources);
  if (sources.length === 0 || sourceErrors.length > 0) {
    console.error(`harvest: ${sourceErrors.join("; ") || "sources.yaml has no page discovery sources"}`);
    process.exit(2);
  }
  if (dryRun) {
    console.log(`harvest: dry run; ${sources.length} page source(s) validated; network disabled`);
    return;
  }

  const existingIds = new Set<string>();
  const existingUrls = new Set<string>();
  if (fs.existsSync(bundlePath)) {
    const bundle = JSON.parse(fs.readFileSync(bundlePath, "utf8")) as { resources?: Array<{ id: string; url: string }> };
    for (const item of bundle.resources ?? []) {
      existingIds.add(item.id);
      existingUrls.add(canonicalUrl(item.url));
    }
  }

  fs.rmSync(outputDir, { recursive: true, force: true });
  fs.mkdirSync(outputDir, { recursive: true });
  const date = new Date().toISOString().slice(0, 10);
  const proposals: Array<{ id: string; source: string; url: string; file: string }> = [];
  const errors: Array<{ source: string; error: string }> = [];

  for (const source of sources.slice(0, limit)) {
    try {
      const { html, finalUrl } = await fetchPublicPage(source.url);
      if (!html) continue;
      let written = 0;
      for (const anchor of extractAnchors(html, finalUrl).slice(0, 12)) {
        if (written >= 3) break;
        const clean = sanitizeText(anchor.text);
        if (!clean || detectPromptInjection(clean).length) continue;
        const slug = clean.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 72);
        if (!slug || existingIds.has(slug)) continue;
        const canon = canonicalUrl(anchor.url);
        if (canon && existingUrls.has(canon)) continue;
        const description = `Candidate discovered from ${source.name}: ${clean}.`;
        if (embeddedUrls(description).length || detectPromptInjection(description).length) continue;
        const file = path.join(outputDir, `${slug}.yaml`);
        fs.writeFileSync(
          file,
          serializeResourceYaml({
            id: slug,
            name: clean,
            url: anchor.url,
            stage: "support",
            substage: "organizations",
            city: "statewide",
            type: "other",
            description,
            tags: ["discovery"],
            source: `harvest-${source.id}`,
            status: "review",
            last_checked: date,
          }),
          "utf8",
        );
        proposals.push({ id: slug, source: source.id, url: anchor.url, file: path.relative(root, file) });
        existingIds.add(slug);
        if (canon) existingUrls.add(canon);
        written += 1;
      }
    } catch (error) {
      errors.push({ source: source.id, error: (error as Error).message });
    }
  }

  fs.writeFileSync(
    path.join(outputDir, "manifest.json"),
    `${JSON.stringify({ schema: "colorado-startups.resources.harvest/v1", generated_at: new Date().toISOString(), sources_checked: Math.min(sources.length, limit), proposals, errors, review_required: true }, null, 2)}\n`,
    "utf8",
  );
  console.log(`harvest: sources=${Math.min(sources.length, limit)} proposals=${proposals.length} source-errors=${errors.length}`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
