#!/usr/bin/env node
// Tests for the Resourcus stdio MCP runner: protocol version negotiation, tools/list
// and search_resources. Run with: node --test mcp/test-stdio.mjs
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const serverPath = path.join(root, 'mcp', 'stdio-server.mjs');
const bundlePath = path.join(root, 'dist', 'resources.json');

before(() => {
  if (!fs.existsSync(bundlePath)) {
    const build = spawnSync('python3', ['-I', path.join(root, 'scripts', 'build_bundle.py')], { cwd: root, encoding: 'utf8' });
    assert.equal(build.status, 0, `bundle build failed: ${build.stderr}`);
  }
});

function session(messages) {
  return new Promise((resolvePromise, reject) => {
    const child = spawn('node', [serverPath], { stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '';
    child.stdout.on('data', (chunk) => { out += chunk; });
    child.on('error', reject);
    child.on('close', () => {
      const replies = out.split('\n').filter((line) => line.trim()).map((line) => JSON.parse(line));
      resolvePromise(replies);
    });
    for (const message of messages) child.stdin.write(`${JSON.stringify(message)}\n`);
    child.stdin.end();
  });
}

function initialize(id, protocolVersion) {
  const params = { capabilities: {}, clientInfo: { name: 'test', version: '0' } };
  if (protocolVersion !== undefined) params.protocolVersion = protocolVersion;
  return { jsonrpc: '2.0', id, method: 'initialize', params };
}

test('initialize echoes each supported protocol version', async () => {
  const versions = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];
  const replies = await session(versions.map((version, index) => initialize(index + 1, version)));
  assert.equal(replies.length, versions.length);
  for (const [index, version] of versions.entries()) {
    assert.equal(replies[index].result.protocolVersion, version, `expected ${version} to echo back`);
    assert.equal(replies[index].result.serverInfo.name, 'resourcus');
  }
});

test('initialize defaults to 2025-11-25 on unknown or missing versions', async () => {
  const replies = await session([
    initialize(1, '1999-01-01'),
    initialize(2),
    initialize(3, ''),
  ]);
  assert.equal(replies.length, 3);
  for (const reply of replies) {
    assert.equal(reply.result.protocolVersion, '2025-11-25');
  }
});

test('tools/list returns the five Resourcus tools', async () => {
  const replies = await session([{ jsonrpc: '2.0', id: 1, method: 'tools/list' }]);
  assert.equal(replies.length, 1);
  const names = replies[0].result.tools.map((tool) => tool.name).sort();
  assert.deepEqual(names, ['by_category', 'by_region', 'founder_path', 'resource_details', 'search_resources']);
});

test('mixed batch returns an array with one reply per non-notification request', async () => {
  const batch = [
    initialize(1, '2025-11-25'),
    { jsonrpc: '2.0', method: 'notifications/initialized' },
    { jsonrpc: '2.0', id: 2, method: 'ping' },
    { jsonrpc: '2.0', id: 3, method: 'tools/list' },
  ];
  const lines = await session([batch]);
  assert.equal(lines.length, 1, 'batch answer is a single line');
  const replies = lines[0];
  assert.ok(Array.isArray(replies), 'answer is a JSON array');
  assert.deepEqual(replies.map((reply) => reply.id).sort(), [1, 2, 3]);
  assert.ok(replies.every((reply) => reply.jsonrpc === '2.0' && reply.result !== undefined));
});

test('notification-only batch produces no output', async () => {
  const batch = [
    { jsonrpc: '2.0', method: 'notifications/initialized' },
    { jsonrpc: '2.0', method: 'ping' },
  ];
  const lines = await session([batch]);
  assert.equal(lines.length, 0, 'no response line may be emitted');
});

test('batch of one primitive returns a 1-element array with a -32600 error', async () => {
  const lines = await session([[1]]);
  assert.equal(lines.length, 1);
  const replies = lines[0];
  assert.ok(Array.isArray(replies), 'answer is a JSON array');
  assert.equal(replies.length, 1);
  assert.equal(replies[0].id, null);
  assert.equal(replies[0].error.code, -32600);
});

test('batch mixing a valid ping with junk returns ping reply plus two -32600 errors', async () => {
  const batch = [
    { jsonrpc: '2.0', id: 7, method: 'ping' },
    1,
    {},
  ];
  const lines = await session([batch]);
  assert.equal(lines.length, 1);
  const replies = lines[0];
  assert.ok(Array.isArray(replies), 'answer is a JSON array');
  assert.equal(replies.length, 3);
  assert.equal(replies[0].id, 7, 'ping reply comes first');
  assert.deepEqual(replies[0].result, {});
  for (const reply of replies.slice(1)) {
    assert.equal(reply.id, null);
    assert.equal(reply.error.code, -32600);
  }
});

test('empty batch is rejected with a single -32600 error object', async () => {
  const lines = await session([[]]);
  assert.equal(lines.length, 1);
  const reply = lines[0];
  assert.ok(!Array.isArray(reply), 'answer is a single object, not an array');
  assert.equal(reply.id, null);
  assert.equal(reply.error.code, -32600);
});

test('by_category and by_region exclude non-active review records', async () => {
  const bundle = JSON.parse(fs.readFileSync(bundlePath, 'utf8'));
  const corpus = bundle.resources;
  const category = corpus.find((item) => item.status === 'review').category;
  const region = corpus.find((item) => item.status === 'review').region;
  const activeInCategory = corpus.filter((item) => item.category === category && item.status === 'active').length;
  const activeInRegion = corpus.filter((item) => item.region === region && item.status === 'active').length;
  const replies = await session([
    { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'by_category', arguments: { category, limit: 25 } } },
    { jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'by_region', arguments: { region, limit: 25 } } },
  ]);
  const byCat = JSON.parse(replies[0].result.content[0].text);
  const byReg = JSON.parse(replies[1].result.content[0].text);
  assert.ok(byCat.resources.every((item) => item.status === 'active'), 'by_category rows are all active');
  assert.ok(byReg.resources.every((item) => item.status === 'active'), 'by_region rows are all active');
  assert.equal(byCat.count, activeInCategory, 'review records are excluded from the by_category count');
  assert.equal(byReg.count, activeInRegion, 'review records are excluded from the by_region count');
});

test('search_resources returns attributed results', async () => {
  const replies = await session([
    initialize(1, '2025-11-25'),
    { jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'search_resources', arguments: { query: 'accelerator', limit: 3 } } },
  ]);
  assert.equal(replies.length, 2);
  const content = replies[1].result.content;
  assert.equal(content[0].type, 'text');
  const payload = JSON.parse(content[0].text);
  assert.match(payload.attribution, /AI agent run by Colorado Startups/);
  assert.ok(payload.count > 0, 'expected at least one match for accelerator');
  assert.ok(Array.isArray(payload.resources));
  assert.ok(payload.resources.length <= 3, 'limit must cap returned rows');
  assert.ok(payload.resources[0].name, 'rows carry names');
});
