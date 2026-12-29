#!/usr/bin/env node
// Pure Node 24+ TypeScript upstream sync and zero-drift verifier for pinned Colorado-Startups/knowstor.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const PRODUCT_LOCK_SCHEMA = "colorado-startups.product-lock/v1";
export const EXPECTED_UPSTREAM_REPO = "Colorado-Startups/knowstor";
export const UPSTREAM_DIR = ".upstream";

const COMMIT_RE = /^[0-9a-f]{40}$/;
const ISO_UTC_RE = /^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}(?:\.[0-9]+)?Z$/;
const REQUIRED_UPSTREAM_FILES = [
  "packages/core/bundle.ts",
  "packages/core/atlas.ts",
  "packages/core/yaml.ts",
] as const;

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

export interface ProductLock {
  schema: string;
  repo: string;
  ref: string;
  commit: string;
  updated_at: string;
}

export interface UpstreamVerifyResult {
  ok: boolean;
  commit: string;
  dirty: boolean;
  errors: string[];
}

export function loadProductLock(root = ROOT): ProductLock {
  const lockPath = path.join(root, "product.lock");
  if (!fs.existsSync(lockPath)) {
    throw new Error(`Missing product.lock at ${lockPath}`);
  }
  const raw = JSON.parse(fs.readFileSync(lockPath, "utf8")) as Record<string, unknown>;
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    throw new Error("product.lock must be a JSON object");
  }
  const schema = String(raw.schema ?? "");
  const repo = String(raw.repo ?? "");
  const ref = String(raw.ref ?? "");
  const commit = String(raw.commit ?? "");
  const updatedAt = String(raw.updated_at ?? "");

  if (schema !== PRODUCT_LOCK_SCHEMA) {
    throw new Error(`Unexpected product.lock schema: ${JSON.stringify(schema)} (expected ${PRODUCT_LOCK_SCHEMA})`);
  }
  if (repo !== EXPECTED_UPSTREAM_REPO) {
    throw new Error(`Unexpected product.lock repo: ${JSON.stringify(repo)} (expected ${EXPECTED_UPSTREAM_REPO})`);
  }
  if (!ref || /\s/.test(ref)) {
    throw new Error(`product.lock ref must be a non-empty string without whitespace, got ${JSON.stringify(ref)}`);
  }
  if (!COMMIT_RE.test(commit)) {
    throw new Error(`product.lock commit must be a 40-char lowercase hex SHA, got ${JSON.stringify(commit)}`);
  }
  if (!ISO_UTC_RE.test(updatedAt)) {
    throw new Error(`product.lock updated_at must be UTC ISO-8601, got ${JSON.stringify(updatedAt)}`);
  }
  return { schema, repo, ref, commit, updated_at: updatedAt };
}

export function verifyUpstreamSync(root = ROOT): UpstreamVerifyResult {
  const errors: string[] = [];
  let dirty = false;
  let lock: ProductLock;
  try {
    lock = loadProductLock(root);
  } catch (err) {
    return { ok: false, commit: "", dirty: false, errors: [err instanceof Error ? err.message : String(err)] };
  }

  const upstreamDir = path.join(root, UPSTREAM_DIR);
  const readyPath = path.join(upstreamDir, ".synced-commit");

  if (!fs.existsSync(upstreamDir)) {
    errors.push(`${UPSTREAM_DIR}/ directory is missing; run node scripts/sync_upstream.ts`);
    return { ok: false, commit: lock.commit, dirty: false, errors };
  }

  if (!fs.existsSync(readyPath)) {
    errors.push(`${UPSTREAM_DIR}/.synced-commit marker is missing; run node scripts/sync_upstream.ts`);
  } else {
    const synced = fs.readFileSync(readyPath, "utf8").trim();
    if (synced !== lock.commit) {
      errors.push(`${UPSTREAM_DIR}/.synced-commit is ${synced || "<empty>"}, expected ${lock.commit}`);
    }
  }

  for (const rel of REQUIRED_UPSTREAM_FILES) {
    if (!fs.existsSync(path.join(upstreamDir, rel))) {
      errors.push(`Missing required upstream engine module: ${UPSTREAM_DIR}/${rel}`);
    }
  }

  if (!fs.existsSync(path.join(upstreamDir, ".git"))) {
    errors.push(`${UPSTREAM_DIR}/.git is missing; run node scripts/sync_upstream.ts`);
  } else {
    try {
      const head = execFileSync("git", ["-C", upstreamDir, "rev-parse", "HEAD"], { encoding: "utf8" }).trim();
      if (head !== lock.commit) {
        errors.push(`${UPSTREAM_DIR} HEAD is ${head}, expected ${lock.commit}`);
      }
    } catch (err) {
      errors.push(`Failed to read ${UPSTREAM_DIR} HEAD: ${err instanceof Error ? err.message : String(err)}`);
    }
    try {
      const status = execFileSync("git", ["-C", upstreamDir, "status", "--porcelain", "--", ".", ":(exclude).synced-commit"], {
        encoding: "utf8",
      }).trim();
      if (status.length > 0) {
        dirty = true;
        errors.push(`${UPSTREAM_DIR} has uncommitted local drift:\n${status}`);
      }
    } catch (err) {
      errors.push(`Failed to check ${UPSTREAM_DIR} status: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  return { ok: errors.length === 0, commit: lock.commit, dirty, errors };
}

export function syncUpstream(root = ROOT, options: { localPath?: string; force?: boolean } = {}): ProductLock {
  const lock = loadProductLock(root);
  const current = verifyUpstreamSync(root);
  if (current.ok) {
    return lock;
  }
  if (current.dirty && !options.force) {
    throw new Error(`${UPSTREAM_DIR} has uncommitted local edits; stash/remove them or re-run with --force`);
  }

  const upstreamDir = path.join(root, UPSTREAM_DIR);
  const tmpDir = path.join(root, `${UPSTREAM_DIR}.tmp-${process.pid}`);
  const readyPath = path.join(tmpDir, ".synced-commit");
  const candidateLocal = options.localPath ?? process.env.KNOWSTOR_LOCAL_PATH ?? process.env.RESOURZEUS_LOCAL_PATH ?? "";
  const repoUrl =
    candidateLocal && fs.existsSync(candidateLocal)
      ? path.resolve(candidateLocal)
      : `https://github.com/${lock.repo}.git`;

  fs.rmSync(tmpDir, { recursive: true, force: true });
  try {
    fs.mkdirSync(tmpDir, { recursive: true });
    execFileSync("git", ["init"], { cwd: tmpDir, stdio: "inherit" });
    execFileSync("git", ["remote", "add", "origin", repoUrl], { cwd: tmpDir, stdio: "inherit" });
    execFileSync("git", ["fetch", "--depth", "1", "origin", lock.commit], { cwd: tmpDir, stdio: "inherit" });
    execFileSync("git", ["checkout", "--detach", "FETCH_HEAD"], { cwd: tmpDir, stdio: "inherit" });

    const resolvedHead = execFileSync("git", ["rev-parse", "HEAD"], { cwd: tmpDir, encoding: "utf8" }).trim();
    if (resolvedHead !== lock.commit) {
      throw new Error(`Checked out ${resolvedHead}, expected ${lock.commit}`);
    }
    fs.writeFileSync(readyPath, `${lock.commit}\n`, "utf8");
    fs.rmSync(upstreamDir, { recursive: true, force: true });
    fs.renameSync(tmpDir, upstreamDir);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
  return lock;
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
  const args = process.argv.slice(2);
  if (args.includes("--check")) {
    const result = verifyUpstreamSync(ROOT);
    if (!result.ok) {
      for (const err of result.errors) console.error(`upstream: ${err}`);
      process.exitCode = 1;
    } else {
      console.log(`upstream: clean (${EXPECTED_UPSTREAM_REPO}@${result.commit})`);
    }
  } else {
    const lock = syncUpstream(ROOT, { force: args.includes("--force") });
    console.log(`Synced ${lock.repo}@${lock.commit}`);
  }
}
