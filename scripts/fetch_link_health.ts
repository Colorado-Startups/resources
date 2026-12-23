#!/usr/bin/env node
// Fail-open fetcher for the latest fresh weekly-resource-freshness link-health.json artifact.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseLinkHealthMaxAgeDays, ROOT, validateLinkHealthReport, writeFileAtomic } from "./build_bundle.ts";

const DEFAULT_REPO = "Colorado-Startups/resources";
const WORKFLOW_FILE = "weekly-check.yml";
const ARTIFACT_NAME = "weekly-resource-freshness";
const REPO_RE = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;
const DAY_MS = 86_400_000;

interface WorkflowRunSummary {
  id: number;
  created_at?: string;
}

interface ArtifactSummary {
  id: number;
  name: string;
  expired?: boolean;
  archive_download_url?: string;
}

export interface FetchCliArgs {
  dryRun: boolean;
  strict: boolean;
  maxAgeDays: number;
  outPath: string;
  repo: string;
}

export interface FetchLinkHealthResult {
  ok: boolean;
  wrote: boolean;
  reason: string;
  generatedAt?: string;
  checked?: number;
}

export function parseArgs(argv: readonly string[]): FetchCliArgs | null {
  let dryRun = false;
  let strict = false;
  let maxAgeDays: number;
  try {
    maxAgeDays = parseLinkHealthMaxAgeDays(process.env.LINK_HEALTH_MAX_AGE_DAYS);
  } catch {
    return null;
  }
  let outPath = path.join(ROOT, "dist", "link-health.json");
  let repo = process.env.LINK_HEALTH_REPO || DEFAULT_REPO;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--dry-run") {
      dryRun = true;
    } else if (arg === "--strict") {
      strict = true;
    } else if (arg === "--max-age-days") {
      const next = argv[i + 1];
      if (!next) return null;
      try {
        maxAgeDays = parseLinkHealthMaxAgeDays(next);
      } catch {
        return null;
      }
      i += 1;
    } else if (arg === "--out") {
      const next = argv[i + 1];
      if (!next) return null;
      outPath = path.resolve(next);
      i += 1;
    } else if (arg === "--repo") {
      const next = argv[i + 1];
      if (!next) return null;
      repo = next;
      i += 1;
    } else {
      return null;
    }
  }
  if (!REPO_RE.test(repo)) return null;
  return { dryRun, strict, maxAgeDays, outPath, repo };
}

export function extractLinkHealthFromZip(zipPath: string): string | null {
  const listing = execFileSync("unzip", ["-Z1", zipPath], { encoding: "utf8" });
  const entries = listing
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  const target = entries.includes("link-health.json")
    ? "link-health.json"
    : entries.includes("dist/link-health.json")
      ? "dist/link-health.json"
      : null;
  if (!target) return null;
  return execFileSync("unzip", ["-p", zipPath, target], {
    encoding: "utf8",
    maxBuffer: 16 * 1024 * 1024,
  });
}

async function fetchJsonWithToken<T>(url: string, token: string): Promise<T> {
  const res = await fetch(url, {
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
      "User-Agent": "Resourcus-Build",
    },
  });
  if (!res.ok) {
    throw new Error(`GitHub API HTTP ${res.status} for ${url}`);
  }
  return (await res.json()) as T;
}

async function downloadArtifactWithToken(downloadUrl: string, token: string): Promise<Buffer> {
  const initial = await fetch(downloadUrl, {
    redirect: "manual",
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
      "User-Agent": "Resourcus-Build",
    },
  });
  if (initial.status >= 300 && initial.status < 400) {
    const location = initial.headers.get("location") ?? "";
    let parsed: URL;
    try {
      parsed = new URL(location);
    } catch {
      throw new Error("artifact download redirect missing valid Location URL");
    }
    if (parsed.protocol !== "https:") {
      throw new Error(`refusing non-HTTPS artifact redirect (${parsed.protocol})`);
    }
    // Never forward GitHub Authorization header to the redirect storage host.
    const redirected = await fetch(parsed.toString(), { redirect: "error" });
    if (!redirected.ok) {
      throw new Error(`artifact storage HTTP ${redirected.status}`);
    }
    return Buffer.from(await redirected.arrayBuffer());
  }
  if (!initial.ok) {
    throw new Error(`artifact download HTTP ${initial.status}`);
  }
  return Buffer.from(await initial.arrayBuffer());
}

function readExistingFreshTimestamp(outPath: string, maxAgeDays: number, nowDate: Date): number | null {
  if (!fs.existsSync(outPath)) return null;
  try {
    const parsed = JSON.parse(fs.readFileSync(outPath, "utf8")) as unknown;
    const validated = validateLinkHealthReport(parsed, { maxAgeDays, nowDate });
    if (!validated.ok) return null;
    return Date.parse(validated.report.generated_at);
  } catch {
    return null;
  }
}

async function findArtifactJson(options: { repo: string; maxAgeDays: number; nowDate: Date }): Promise<string | null> {
  const token = process.env.GH_TOKEN || process.env.GITHUB_TOKEN || "";
  const cutoffMs = options.nowDate.getTime() - (options.maxAgeDays + 1) * DAY_MS;

  let runs: WorkflowRunSummary[];
  if (token) {
    const doc = await fetchJsonWithToken<{ workflow_runs?: WorkflowRunSummary[] }>(
      `https://api.github.com/repos/${options.repo}/actions/workflows/${WORKFLOW_FILE}/runs?branch=main&status=success&per_page=10`,
      token,
    );
    runs = Array.isArray(doc.workflow_runs) ? doc.workflow_runs : [];
  } else {
    const raw = execFileSync(
      "gh",
      [
        "api",
        `repos/${options.repo}/actions/workflows/${WORKFLOW_FILE}/runs?branch=main&status=success&per_page=10`,
      ],
      { encoding: "utf8", maxBuffer: 4 * 1024 * 1024 },
    );
    const doc = JSON.parse(raw) as { workflow_runs?: WorkflowRunSummary[] };
    runs = Array.isArray(doc.workflow_runs) ? doc.workflow_runs : [];
  }

  for (const run of runs) {
    const createdMs = run.created_at ? Date.parse(run.created_at) : NaN;
    if (Number.isFinite(createdMs) && createdMs < cutoffMs) continue;

    let artifacts: ArtifactSummary[];
    if (token) {
      const doc = await fetchJsonWithToken<{ artifacts?: ArtifactSummary[] }>(
        `https://api.github.com/repos/${options.repo}/actions/runs/${run.id}/artifacts?name=${ARTIFACT_NAME}`,
        token,
      );
      artifacts = Array.isArray(doc.artifacts) ? doc.artifacts : [];
    } else {
      const raw = execFileSync(
        "gh",
        ["api", `repos/${options.repo}/actions/runs/${run.id}/artifacts?name=${ARTIFACT_NAME}`],
        { encoding: "utf8", maxBuffer: 4 * 1024 * 1024 },
      );
      const doc = JSON.parse(raw) as { artifacts?: ArtifactSummary[] };
      artifacts = Array.isArray(doc.artifacts) ? doc.artifacts : [];
    }

    const artifact = artifacts.find((item) => item.name === ARTIFACT_NAME && !item.expired);
    if (!artifact) continue;

    const tmpZip = path.join(os.tmpdir(), `resourcus-link-health-${process.pid}-${artifact.id}.zip`);
    try {
      let zipBuf: Buffer;
      if (token) {
        if (!artifact.archive_download_url) continue;
        zipBuf = await downloadArtifactWithToken(artifact.archive_download_url, token);
      } else {
        zipBuf = execFileSync("gh", ["api", `repos/${options.repo}/actions/artifacts/${artifact.id}/zip`], {
          maxBuffer: 32 * 1024 * 1024,
        });
      }
      fs.writeFileSync(tmpZip, zipBuf);
      const jsonText = extractLinkHealthFromZip(tmpZip);
      if (jsonText !== null) return jsonText;
    } finally {
      fs.rmSync(tmpZip, { force: true });
    }
  }
  return null;
}

export async function fetchLatestLinkHealth(options: {
  repo?: string;
  outPath?: string;
  maxAgeDays?: number;
  dryRun?: boolean;
  nowDate?: Date;
} = {}): Promise<FetchLinkHealthResult> {
  const repo = options.repo ?? DEFAULT_REPO;
  const outPath = options.outPath ?? path.join(ROOT, "dist", "link-health.json");
  const maxAgeDays = options.maxAgeDays ?? DEFAULT_LINK_HEALTH_MAX_AGE_DAYS;
  const nowDate = options.nowDate ?? new Date();

  if (!REPO_RE.test(repo)) {
    return { ok: false, wrote: false, reason: `invalid repo ${JSON.stringify(repo)}` };
  }
  if (options.dryRun) {
    console.log(
      `link-health fetch: dry run; repo=${repo} workflow=${WORKFLOW_FILE} artifact=${ARTIFACT_NAME} max_age_days=${maxAgeDays} out=${outPath}`,
    );
    return { ok: true, wrote: false, reason: "dry-run" };
  }

  let jsonText: string | null;
  try {
    jsonText = await findArtifactJson({ repo, maxAgeDays, nowDate });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return { ok: false, wrote: false, reason: msg };
  }
  if (!jsonText) {
    return { ok: false, wrote: false, reason: `no non-expired ${ARTIFACT_NAME} artifact found within ${maxAgeDays} days` };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonText);
  } catch (err) {
    return { ok: false, wrote: false, reason: `invalid JSON in artifact: ${err instanceof Error ? err.message : String(err)}` };
  }

  const validated = validateLinkHealthReport(parsed, { maxAgeDays, nowDate });
  if (!validated.ok) {
    return { ok: false, wrote: false, reason: validated.reason };
  }

  const existingMs = readExistingFreshTimestamp(outPath, maxAgeDays, nowDate);
  const fetchedMs = Date.parse(validated.report.generated_at);
  if (existingMs !== null && existingMs >= fetchedMs) {
    return {
      ok: true,
      wrote: false,
      reason: `local ${path.basename(outPath)} is already current or newer (${new Date(existingMs).toISOString()})`,
      generatedAt: new Date(existingMs).toISOString(),
      checked: validated.report.checked,
    };
  }

  writeFileAtomic(outPath, `${JSON.stringify(validated.report, null, 2)}\n`);
  return {
    ok: true,
    wrote: true,
    reason: "updated",
    generatedAt: validated.report.generated_at,
    checked: validated.report.checked,
  };
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  if (!args) {
    console.error(
      "usage: node scripts/fetch_link_health.ts [--dry-run] [--strict] [--max-age-days N] [--out path] [--repo owner/repo]",
    );
    process.exit(2);
  }
  const result = await fetchLatestLinkHealth(args);
  if (result.reason === "dry-run") return;
  if (result.ok) {
    if (result.wrote) {
      console.log(`link-health fetch: wrote ${args.outPath} (${result.checked} probes from ${result.generatedAt})`);
    } else {
      console.log(`link-health fetch: kept existing (${result.reason})`);
    }
    return;
  }
  console.log(`link-health fetch: skipped (${result.reason})`);
  if (args.strict) process.exit(1);
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
  main();
}
