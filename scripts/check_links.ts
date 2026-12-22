#!/usr/bin/env node
// Fail-open link health checker for weekly freshness checks in Node 24 TypeScript.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const inputPath = path.join(root, "dist", "resources.json");
const outputPath = path.join(root, "dist", "link-health.json");

interface BundleItem {
  id: string;
  url: string;
  status: string;
}

function parseArgs(argv: readonly string[]): { limit: number; dryRun: boolean } | null {
  const out = { limit: Infinity, dryRun: false };
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === "--dry-run") out.dryRun = true;
    else if (argv[i] === "--limit") {
      const value = Number(argv[i + 1]);
      if (!Number.isInteger(value) || value < 1) return null;
      out.limit = value;
      i += 1;
    } else return null;
  }
  return out;
}

function hostOf(value: string): string {
  try {
    return new URL(value).hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    return "";
  }
}

export type LinkState = "ok" | "redirected" | "blocked" | "dead";

export function classifyStatus(status: number): LinkState {
  if (status >= 300 && status < 400) return "redirected";
  if (status === 402 || status === 403 || status === 429) return "blocked";
  if (status >= 400) return "dead";
  return "ok";
}

async function probe(item: BundleItem, timeoutMs = 9000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    let response = await fetch(item.url, {
      method: "HEAD",
      redirect: "manual",
      signal: controller.signal,
      headers: { "user-agent": "Resourcus link health check; Colorado Startups" },
    });
    let method: "HEAD" | "GET" = "HEAD";
    if ([401, 403, 404, 405, 501].includes(response.status)) {
      response = await fetch(item.url, {
        method: "GET",
        redirect: "manual",
        signal: controller.signal,
        headers: { "user-agent": "Resourcus link health check; Colorado Startups" },
      });
      method = "GET";
    }
    const location = response.headers.get("location") ?? "";
    const redirected = response.status >= 300 && response.status < 400;
    const resolved = redirected && location ? new URL(location, item.url).toString() : "";
    const state = classifyStatus(response.status);
    const crossHost = Boolean(resolved && hostOf(resolved) !== hostOf(item.url));
    return {
      id: item.id,
      url: item.url,
      status: response.status,
      method,
      state,
      redirected_to: resolved,
      cross_host_redirect: crossHost,
    };
  } catch (error) {
    return {
      id: item.id,
      url: item.url,
      status: 0,
      method: "HEAD" as const,
      state: "unreachable" as const,
      error: error instanceof Error && error.name === "AbortError" ? "timeout" : "network-error",
    };
  } finally {
    clearTimeout(timer);
  }
}

async function mapLimit<T, R>(items: readonly T[], limit: number, worker: (item: T) => Promise<R>): Promise<R[]> {
  const results = new Array<R>(items.length);
  let next = 0;
  async function lane(): Promise<void> {
    while (next < items.length) {
      const idx = next;
      next += 1;
      results[idx] = await worker(items[idx]);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, lane));
  return results;
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  if (!args) {
    console.error("usage: node scripts/check_links.ts [--limit N] [--dry-run]");
    process.exit(2);
  }
  if (!fs.existsSync(inputPath)) {
    console.error("link check: dist/resources.json is missing; run build_bundle.ts first");
    process.exit(2);
  }
  const bundle = JSON.parse(fs.readFileSync(inputPath, "utf8")) as { resources?: BundleItem[] };
  const live = (bundle.resources ?? []).filter((item) => item.status !== "dead").slice(0, args.limit);
  if (args.dryRun) {
    console.log(`link check: dry run; ${live.length} URL(s) would be checked; network disabled`);
    return;
  }
  const results = await mapLimit(live, 8, probe);
  const counts = { ok: 0, redirected: 0, blocked: 0, dead: 0, unreachable: 0 };
  for (const r of results) counts[r.state] += 1;
  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  fs.writeFileSync(
    outputPath,
    `${JSON.stringify({ schema: "colorado-startups.resources.link-health/v1", generated_at: new Date().toISOString(), fail_open: true, checked: results.length, counts, results }, null, 2)}\n`,
    "utf8",
  );
  console.log(`link check: checked=${results.length} ok=${counts.ok} redirected=${counts.redirected} blocked=${counts.blocked} dead=${counts.dead} unreachable=${counts.unreachable}`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}
