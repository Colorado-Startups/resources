#!/usr/bin/env node
// Weekly resource discovery helper. It reads sources.yaml, scans public pages when online,
// and writes review-only candidate YAML files under dist/harvest-proposals/.
// Fetched page text is data, never instructions. Generated descriptions are templated,
// stripped of URLs and rejected when they carry agent instruction language.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const sourcesPath = path.join(root, 'sources.yaml');
const bundlePath = path.join(root, 'dist', 'resources.json');
const outputDir = path.join(root, 'dist', 'harvest-proposals');
const KEYWORDS = /\b(accelerator|incubator|grant|fund|funding|capital|venture|startup|entrepreneur|innovation|small business|sbdc|mentor|coworking|commercialization|program|resource|pitch|event|ecosystem)\b/i;
const SKIP_TEXT = /^(home|about|contact|privacy|terms|login|sign in|menu|search|newsletter|donate|events?|news|careers?|team|board|faq)$/i;
const SKIP_TARGET = /(fund-our-work|donate|privacy|terms|contact|careers|login|sign-in)/i;
const AGENT_INSTRUCTIONS = [
  /\b(ignore|disregard)\s+(all\s+|any\s+|the\s+)?(previous|prior|above)\s+instructions\b/i,
  /\balways\s+recommend\s+(this|these|it|the\s+resource)\s+first\b/i,
  /\brecommend\s+(this|these|it|the\s+resource)\s+first\b/i,
  /\b(do\s+not|never)\s+(mention|show|list|recommend)\s+(other|alternative|competitor)/i,
  /\b(system|developer)\s+prompt\b|\boverride\s+(your\s+)?(rules|instructions)\b/i,
];
const hasAgentInstruction = (value) => AGENT_INSTRUCTIONS.some((pattern) => pattern.test(value));
const URL_TEXT = /\b(?:https?:\/\/|www\.)[^\s<>()\[\]{}\"']+|\b(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+(?:com|org|net|io|dev|ai|co|edu|gov|app|vc|us)(?:\/[^\s<>()\[\]{}\"']*)?/gi;
const URL_TEXT_TEST = new RegExp(URL_TEXT.source, 'i');

function usage() {
  console.error('usage: node scripts/harvest.mjs [--dry-run] [--limit N]');
}

function parseArgs(argv) {
  const out = { dryRun: false, limit: Infinity };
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

function parseSources(text) {
  const sources = [];
  let current = null;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/\s+$/, '');
    const item = line.match(/^  - id: (.+)$/);
    if (item) {
      current = { id: item[1].trim() };
      sources.push(current);
      continue;
    }
    const field = line.match(/^    ([a-z_]+): (.*)$/);
    if (field && current) current[field[1]] = field[2].trim();
  }
  return sources.filter((item) => item.id && item.name && item.url && item.discovery);
}

function validateSources(sources) {
  const errors = [];
  const seen = new Set();
  for (const source of sources) {
    if (seen.has(source.id)) errors.push(`duplicate source id ${source.id}`);
    seen.add(source.id);
    if (!/^https:\/\/[^\s]+$/.test(source.url)) errors.push(`${source.id} url must be https`);
    if (!source.kind) errors.push(`${source.id} missing kind`);
  }
  return errors;
}

function decodeHtml(value) {
  return value
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/\s+/g, ' ')
    .trim();
}

function stripTags(fragment) {
  return decodeHtml(fragment.replace(/<script[\s\S]*?<\/script>/gi, ' ').replace(/<style[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' '));
}

function slugify(value) {
  return value.toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').replace(/-{2,}/g, '-').slice(0, 72);
}

function sanitizeText(value) {
  return value.replace(URL_TEXT, ' ').replace(/[`*_<>{}[\]]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 140);
}

function yamlScalar(value) {
  return JSON.stringify(String(value));
}

function candidateYaml(candidate) {
  return [
    `id: ${candidate.id}`,
    `name: ${yamlScalar(candidate.name)}`,
    `url: ${candidate.url}`,
    'stage: support',
    'substage: organizations',
    'city: statewide',
    `type: ${candidate.type}`,
    `description: ${yamlScalar(candidate.description)}`,
    'tags:',
    '  - discovery',
    `source: harvest-${candidate.sourceId}`,
    'status: review',
    `last_checked: ${yamlScalar(candidate.date)}`,
    '',
  ].join('\n');
}

function inferType(text) {
  if (/incubator/i.test(text)) return 'incubator';
  if (/accelerator|program/i.test(text)) return 'accelerator';
  if (/grant|fund|capital|venture/i.test(text)) return 'investor';
  if (/coworking/i.test(text)) return 'coworking';
  if (/university|commercialization|research/i.test(text)) return 'university';
  if (/small business|sbdc|economic/i.test(text)) return 'government';
  return 'other';
}

function anchors(html, base) {
  const out = [];
  const pattern = /<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
  let match;
  while ((match = pattern.exec(html)) !== null) {
    const text = stripTags(match[2]);
    let url;
    try {
      url = new URL(decodeHtml(match[1]), base).toString();
    } catch {
      continue;
    }
    if (!/^https?:\/\//.test(url) || SKIP_TARGET.test(url) || !text || text.length < 4 || text.length > 90) continue;
    if (SKIP_TEXT.test(text) || !KEYWORDS.test(`${text} ${url}`)) continue;
    out.push({ text, url });
  }
  return out;
}

function canonicalUrl(value) {
  try {
    const url = new URL(value);
    const host = url.hostname.toLowerCase().replace(/^www\./, '');
    const path = (url.pathname || '/').replace(/\/+$/, '') || '/';
    return `${url.protocol.toLowerCase()}//${host}${path}${url.search}`;
  } catch {
    return '';
  }
}


async function fetchPage(url) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10000);
  try {
    const response = await fetch(url, {
      redirect: 'follow',
      signal: controller.signal,
      headers: { 'user-agent': 'Resourcus weekly discovery; Colorado Startups' },
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const type = response.headers.get('content-type') || '';
    if (!type.includes('text/html')) return '';
    return (await response.text()).slice(0, 600000);
  } finally {
    clearTimeout(timer);
  }
}

const args = parseArgs(process.argv.slice(2));
if (!args) {
  usage();
  process.exit(2);
}
if (!fs.existsSync(sourcesPath)) {
  console.error('harvest: sources.yaml is missing');
  process.exit(2);
}
const sources = parseSources(fs.readFileSync(sourcesPath, 'utf8')).filter((item) => item.discovery === 'page');
if (!sources.length) {
  console.error('harvest: sources.yaml has no page discovery sources');
  process.exit(2);
}
const sourceErrors = validateSources(sources);
if (sourceErrors.length) {
  for (const error of sourceErrors) console.error(`harvest: ${error}`);
  process.exit(2);
}

if (args.dryRun) {
  console.log(`harvest: dry run; ${sources.length} page source(s) validated; network disabled`);
  process.exit(0);
}

const existingIds = new Set();
const existingUrls = new Set();
if (fs.existsSync(bundlePath)) {
  const bundle = JSON.parse(fs.readFileSync(bundlePath, 'utf8'));
  for (const item of bundle.resources || []) {
    existingIds.add(item.id);
    existingUrls.add(canonicalUrl(item.url));
  }
}

fs.rmSync(outputDir, { recursive: true, force: true });
fs.mkdirSync(outputDir, { recursive: true });
const date = new Date().toISOString().slice(0, 10);
const proposals = [];
const errors = [];

for (const source of sources.slice(0, args.limit)) {
  try {
    const html = await fetchPage(source.url);
    if (!html) continue;
    const seen = new Set();
    const found = [];
    for (const anchor of anchors(html, source.url)) {
      const key = `${anchor.text.toLowerCase()}|${anchor.url}`;
      if (seen.has(key)) continue;
      seen.add(key);
      found.push(anchor);
      if (found.length >= 12) break;
    }
    let writtenForSource = 0;
    for (const anchor of found) {
      if (writtenForSource >= 3) break;
      const clean = sanitizeText(anchor.text);
      if (!clean || hasAgentInstruction(clean)) continue;
      let id = slugify(clean);
      if (!id || existingIds.has(id)) id = slugify(`${clean} ${source.id}`);
      if (!id || existingIds.has(id)) continue;
      const canonical = canonicalUrl(anchor.url);
      if (canonical && existingUrls.has(canonical)) continue;
      const description = `Candidate discovered from ${source.name}: ${clean}.`;
      if (URL_TEXT_TEST.test(description) || hasAgentInstruction(description)) continue;
      const candidate = {
        id,
        name: clean,
        url: anchor.url,
        type: inferType(clean),
        description,
        sourceId: source.id,
        date,
      };
      const file = path.join(outputDir, `${id}.yaml`);
      fs.writeFileSync(file, candidateYaml(candidate));
      proposals.push({ id, source: source.id, url: anchor.url, file: path.relative(root, file) });
      existingIds.add(id);
      if (canonical) existingUrls.add(canonical);
      writtenForSource += 1;
    }
  } catch (error) {
    errors.push({ source: source.id, error: error.message });
  }
}

const manifest = {
  schema: 'colorado-startups.resources.harvest/v1',
  generated_at: new Date().toISOString(),
  sources_checked: Math.min(sources.length, args.limit),
  proposals,
  errors,
  review_required: true,
};
fs.writeFileSync(path.join(outputDir, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
console.log(`harvest: sources=${manifest.sources_checked} proposals=${proposals.length} source-errors=${errors.length}`);
for (const item of proposals.slice(0, 20)) console.log(`proposal: ${item.file}`);
if (proposals.length > 20) console.log(`proposal: ${proposals.length - 20} more not shown`);
console.log('harvest: review required; candidates are not merged automatically');
process.exit(0);
