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
