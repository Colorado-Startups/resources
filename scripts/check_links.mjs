#!/usr/bin/env node
// Fail-open link health checker for weekly freshness work.
// Network trouble is reported as data and never blocks the caller. Only bad input exits nonzero.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const inputPath = path.join(root, 'dist', 'resources.json');
const outputPath = path.join(root, 'dist', 'link-health.json');

function usage() {
  console.error('usage: node scripts/check_links.mjs [--limit N] [--dry-run]');
}

function parseArgs(argv) {
  const out = { limit: Infinity, dryRun: false };
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--dry-run') out.dryRun = true;
    else if (argv[i] === '--limit') {
      const value = Number(argv[i + 1]);
      if (!Number.isInteger(value) || value < 1) return null;
      out.limit = value;
      i += 1;
    } else return null;
  }
  return out;
}

function hostOf(value) {
  try {
    return new URL(value).hostname.toLowerCase().replace(/^www\./, '');
  } catch {
    return '';
  }
}

async function probe(item, timeoutMs = 9000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    let response = await fetch(item.url, {
      method: 'HEAD',
      redirect: 'manual',
      signal: controller.signal,
      headers: { 'user-agent': 'Resourcus link health check; Colorado Startups' },
    });
    let method = 'HEAD';
    if ([405, 403, 501].includes(response.status)) {
      response = await fetch(item.url, {
        method: 'GET',
        redirect: 'manual',
        signal: controller.signal,
        headers: { 'user-agent': 'Resourcus link health check; Colorado Startups' },
      });
      method = 'GET';
    }
    const location = response.headers.get('location') || '';
    const redirected = response.status >= 300 && response.status < 400;
    const resolved = redirected && location ? new URL(location, item.url).toString() : '';
    let state = 'ok';
    if (redirected) state = 'redirected';
    if (response.status >= 400) state = 'dead';
    const crossHost = resolved && hostOf(resolved) !== hostOf(item.url);
    return {
      id: item.id,
      url: item.url,
      status: response.status,
      method,
      state,
      redirected_to: resolved,
      cross_host_redirect: Boolean(crossHost),
    };
  } catch (error) {
    return {
      id: item.id,
      url: item.url,
      status: 0,
      method: 'HEAD',
      state: 'unreachable',
      error: error && error.name === 'AbortError' ? 'timeout' : 'network-error',
    };
  } finally {
    clearTimeout(timer);
  }
}

async function mapLimit(items, limit, worker) {
  const results = new Array(items.length);
  let next = 0;
  async function lane() {
    while (next < items.length) {
      const index = next;
      next += 1;
      results[index] = await worker(items[index]);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, lane));
  return results;
}

const args = parseArgs(process.argv.slice(2));
if (!args) {
  usage();
  process.exit(2);
}
if (!fs.existsSync(inputPath)) {
  console.error('link check: dist/resources.json is missing; run python3 -I scripts/build_bundle.py first');
  process.exit(2);
}

let bundle;
try {
  bundle = JSON.parse(fs.readFileSync(inputPath, 'utf8'));
} catch (error) {
  console.error(`link check: dist/resources.json does not parse: ${error.message}`);
  process.exit(2);
}

const candidates = (bundle.resources || [])
  .filter((item) => item.status !== 'dead' && typeof item.url === 'string')
  .slice(0, args.limit);

if (args.dryRun) {
  console.log(`link check: dry run; would probe ${candidates.length} URLs with concurrency 8`);
  process.exit(0);
}

const started = new Date().toISOString();
const results = await mapLimit(candidates, 8, probe);
const counts = results.reduce((acc, item) => {
  acc[item.state] = (acc[item.state] || 0) + 1;
  return acc;
}, {});
const report = {
  schema: 'colorado-startups.resources.link-health/v1',
  generated_at: started,
  fail_open: true,
  checked: results.length,
  counts,
  results,
};
fs.mkdirSync(path.dirname(outputPath), { recursive: true });
fs.writeFileSync(outputPath, `${JSON.stringify(report, null, 2)}\n`);

console.log(`link check: checked=${results.length} ok=${counts.ok || 0} redirected=${counts.redirected || 0} dead=${counts.dead || 0} unreachable=${counts.unreachable || 0}`);
for (const item of results.filter((entry) => entry.state !== 'ok').slice(0, 30)) {
  const target = item.redirected_to ? ` -> ${item.redirected_to}` : '';
  console.log(`${item.state}: ${item.id} ${item.status}${target}`);
}
console.log('link check: fail-open report written to dist/link-health.json');
process.exit(0);
