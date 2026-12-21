import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { ToolListChangedNotificationSchema } from '@modelcontextprotocol/sdk/types.js';
import { isolate, REPO } from './helpers.js';
import { CatalogAdapter } from '../src/adapters/local.js';
import { McpRegistryAdapter } from '../src/adapters/remote.js';
import { activate, installNpm, requestInstall, resolveRequest } from '../src/install/installer.js';
import { loadState } from '../src/install/state.js';
import { savePolicy, defaultPolicy } from '../src/security/policy.js';

/** Real network: npm registry, GitHub, official MCP Registry. Run with OFA_NETWORK_TESTS=1. */
const skip = process.env.OFA_NETWORK_TESTS !== '1' && 'set OFA_NETWORK_TESTS=1 to run network integration tests';
const env = isolate('network');
savePolicy(defaultPolicy());

test('real npm MCP server: pin → install (scripts disabled) → integrity → sandboxed live activation', { skip, timeout: 240_000 }, async () => {
  const cap = (await new CatalogAdapter().list()).find((c) => c.name === 'everything')!;
  const out = await requestInstall(cap, 'agent', 'verify gateway');
  assert.equal(out.status, 'pending');
  assert.ok(out.summary.some((l) => /integrity sha512-/.test(l) && /install scripts DISABLED/.test(l)), out.summary.join('\n'));

  const transport = new StdioClientTransport({ command: process.execPath, args: [path.join(REPO, 'dist', 'src', 'cli', 'index.js'), 'gateway'], env: { ...process.env, OFA_HOME: env.home, CLAUDE_CONFIG_DIR: env.claude } as Record<string, string>, stderr: 'inherit' });
  const client = new Client({ name: 't', version: '1' });
  let resolveChange!: () => void;
  const changed = new Promise<void>((r) => { resolveChange = r; });
  client.setNotificationHandler(ToolListChangedNotificationSchema, async () => resolveChange());
  await client.connect(transport);

  const a = await activate(resolveRequest(out.code!, 'approved'), 'user');
  assert.ok(fs.existsSync(path.join(a.location!, 'package-lock.json')));
  await changed;
  const tools = (await client.listTools()).tools.map((t) => t.name);
  const echo = tools.find((t) => t.startsWith('everything__echo'));
  assert.ok(echo, tools.join(','));
  const r = await client.callTool({ name: echo!, arguments: { message: 'hi from OneForAll' } }) as { content: { text: string }[] };
  assert.match(r.content[0].text, /hi from OneForAll/);
  assert.ok(loadState().active[0].toolsHash);
  await client.close();
});

test('integrity mismatch aborts and cleans up', { skip, timeout: 120_000 }, () => {
  assert.throws(() => installNpm('@modelcontextprotocol/server-memory', '2.2.4', 'sha512-AAAA'), /Integrity mismatch/);
});

test('real GitHub skill: pinned to a commit, hashed and scanned', { skip, timeout: 120_000 }, async () => {
  const cap = (await new CatalogAdapter().list()).find((c) => c.name === 'frontend-design')!;
  const out = await requestInstall(cap, 'agent');
  assert.equal(out.status, 'pending', out.reasons.join(';'));
  const line = out.summary.find((l) => l.startsWith('skill files:'))!;
  assert.match(line, /github\.com\/anthropics\/skills @ [0-9a-f]{12} sha256 [0-9a-f]{16}/);
});

test('official MCP Registry search returns usable, tagged results', { skip, timeout: 60_000 }, async () => {
  const res = await new McpRegistryAdapter('mcp-registry').search({ concepts: ['browser-testing'], terms: ['playwright'], limit: 20, host: 'claude-code' });
  assert.ok(res.length > 0);
  assert.ok(res.some((c) => c.tags.includes('browser-testing')));
});
