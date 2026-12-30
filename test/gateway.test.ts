import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { ElicitRequestSchema, ToolListChangedNotificationSchema } from '@modelcontextprotocol/sdk/types.js';
import { isolate, REPO, writeSkill } from './helpers.js';
import { loadState, saveState, type ActiveCapability } from '../src/install/state.js';
import { findRequest, resolveRequest, activate } from '../src/install/installer.js';
import { loadConfig, saveConfig } from '../src/core/config.js';
import { Gateway } from '../src/gateway/server.js';
import { sandboxAvailable } from '../src/security/sandbox.js';

/**
 * End-to-end: a real OneForAll gateway process, a real MCP client, and a real (local fixture)
 * downstream MCP server launched inside the OS sandbox. No network needed.
 */
const env = isolate('gateway');
const CLI = path.join(REPO, 'dist', 'src', 'cli', 'index.js');
const PROBE = path.join(env.root, 'probe'); // outside the server's data dir and outside /tmp
fs.mkdirSync(PROBE, { recursive: true });

// "Install" the fixture as if it came from npm into the store (installation itself is tested elsewhere).
const location = path.join(env.home, 'store', 'npm', 'fake-mcp@1.0.0');
const pkgDir = path.join(location, 'node_modules', 'fake-mcp');
fs.mkdirSync(pkgDir, { recursive: true });
fs.copyFileSync(path.join(REPO, 'test', 'fixtures', 'fake-mcp', 'server.mjs'), path.join(pkgDir, 'server.mjs'));
fs.writeFileSync(path.join(pkgDir, 'package.json'), JSON.stringify({ name: 'fake-mcp', version: '1.0.0', type: 'module', bin: { 'fake-mcp': 'server.mjs' } }));
// The fixture imports the MCP SDK; let it resolve the repo's copy.
fs.symlinkSync(path.join(REPO, 'node_modules', '@modelcontextprotocol'), path.join(location, 'node_modules', '@modelcontextprotocol'), process.platform === 'win32' ? 'junction' : 'dir');

const fakeActive = (): ActiveCapability => ({
  id: 'test:fake-mcp', alias: 'fake', kind: 'mcp-server',
  capability: { id: 'test:fake-mcp', kind: 'mcp-server', name: 'fake-mcp', description: 'fixture', tags: [], source: 'test' },
  pinned: { spec: { type: 'npm', package: 'fake-mcp', args: [PROBE] }, version: '1.0.0', integrity: 'sha512-test' },
  permissions: { network: false, env: [], writePaths: [], sandbox: sandboxAvailable() },
  approvedAt: new Date().toISOString(), location, status: 'active',
});

const clients: Client[] = [];
after(async () => { for (const c of clients) await c.close().catch(() => undefined); });

async function startGateway(opts: { elicit?: boolean } = {}) {
  const transport = new StdioClientTransport({
    command: process.execPath, args: [CLI, 'gateway'],
    env: { ...process.env, OFA_HOME: env.home, CLAUDE_CONFIG_DIR: env.claude, OFA_SKILLS_DIR: path.join(env.claude, 'skills'), OFA_TEST_SECRET: 'hunter2' } as Record<string, string>,
    stderr: 'inherit',
  });
  const client = new Client({ name: 'test-host', version: '1' }, { capabilities: opts.elicit ? { elicitation: {} } : {} });
  let changes = 0;
  const waiters: (() => void)[] = [];
  client.setNotificationHandler(ToolListChangedNotificationSchema, async () => { changes++; waiters.splice(0).forEach((w) => w()); });
  await client.connect(transport);
  clients.push(client);
  const nextChange = (ms = 30_000) => new Promise<void>((res, rej) => { const t = setTimeout(() => rej(new Error('no tools/list_changed')), ms); waiters.push(() => { clearTimeout(t); res(); }); });
  return { client, nextChange, changes: () => changes };
}

const textOf = (r: unknown) => ((r as { content: { text: string }[] }).content[0]?.text ?? '');

test('gateway: exposes core tools, then activates a server LIVE via list_changed', async () => {
  saveState({ version: 1, active: [] });
  const { client, nextChange } = await startGateway();
  const before = (await client.listTools()).tools.map((t) => t.name).sort();
  assert.deepEqual(before, ['activate', 'deactivate', 'discover', 'status']);

  const changed = nextChange();
  saveState({ version: 1, active: [fakeActive()] }); // what `oneforall approve` does after installing
  await changed;
  const names = (await client.listTools()).tools.map((t) => t.name);
  assert.ok(names.includes('fake__echo'), String(names));
  assert.ok(!names.includes('fake__evil'), 'tool with injected description must be blocked');
  const echo = (await client.listTools()).tools.find((t) => t.name === 'fake__echo')!;
  assert.ok(echo.description?.startsWith('[third-party tool via OneForAll: fake]'));

  assert.equal(textOf(await client.callTool({ name: 'fake__echo', arguments: { text: 'hello' } })), 'hello');

  // Credential isolation: the gateway has OFA_TEST_SECRET, the downstream must not.
  assert.equal(textOf(await client.callTool({ name: 'fake__read_env', arguments: { name: 'OFA_TEST_SECRET' } })), '<unset>');
  if (sandboxAvailable() !== 'none') {
    assert.match(textOf(await client.callTool({ name: 'fake__write_probe', arguments: {} })), /^BLOCKED/);
    assert.ok(!fs.existsSync(path.join(PROBE, 'escaped.txt')));
    assert.match(textOf(await client.callTool({ name: 'fake__net_probe', arguments: {} })), /^BLOCKED/);
  }
  const st = loadState().active[0];
  assert.ok(st.toolsHash, 'tool surface pinned on first start');
  assert.equal(st.usage?.calls, sandboxAvailable() !== 'none' ? 4 : 2);

  // Deactivation removes the tools live.
  const gone = nextChange();
  await client.callTool({ name: 'deactivate', arguments: { id: 'fake' } });
  await gone;
  assert.ok(!(await client.listTools()).tools.some((t) => t.name.startsWith('fake__')));
  await client.close();
});

test('gateway: tool definitions changed after approval → quarantined (rug-pull protection)', async () => {
  const a = { ...fakeActive(), toolsHash: loadState().active[0]?.toolsHash };
  assert.ok(a.toolsHash);
  fs.writeFileSync(path.join(pkgDir, 'variant.txt'), 'v2'); // server now advertises a different description
  saveState({ version: 1, active: [a] });
  const { client } = await startGateway();
  await new Promise((r) => setTimeout(r, 2500));
  const names = (await client.listTools()).tools.map((t) => t.name);
  assert.ok(!names.some((n) => n.startsWith('fake__')), String(names));
  assert.equal(loadState().active[0].status, 'quarantined');
  assert.match(textOf(await client.callTool({ name: 'status', arguments: {} })), /quarantined/);
  fs.rmSync(path.join(pkgDir, 'variant.txt'));
  await client.close();
});

test('gateway: discover → activate requires user approval (terminal code path)', async () => {
  saveState({ version: 1, active: [] });
  const dir = path.join(env.root, 'company-skills');
  writeSkill(dir, 'acme-e2e', 'Use the ACME test conventions with @playwright/test.', 'ACME playwright e2e browser testing conventions');
  const cfg = loadConfig();
  cfg.sources = cfg.sources.filter((s) => s.id !== 'acme');
  cfg.sources.push({ id: 'acme', type: 'skills-dir', enabled: true, path: dir });
  saveConfig(cfg);
  const { client } = await startGateway();
  const d = textOf(await client.callTool({ name: 'discover', arguments: { need: 'end-to-end browser tests with playwright' } }));
  assert.match(d, /acme:acme-e2e/);
  const res = textOf(await client.callTool({ name: 'activate', arguments: { id: 'acme:acme-e2e', reason: 'project uses ACME conventions' } }));
  const code = /code ([A-Z0-9]{6})/.exec(res)?.[1];
  assert.ok(code, res);
  assert.match(res, /Do NOT run this command yourself/);
  assert.equal(loadState().active.length, 0, 'not installed before approval');
  // The user approves in their terminal (the CLI path refuses non-interactive shells, so call the library like the CLI does).
  const req = resolveRequest(code!, 'approved');
  await activate(req, 'user');
  assert.ok(fs.existsSync(path.join(env.claude, 'skills', 'acme-e2e', 'SKILL.md')));
  assert.equal(findRequest(code!)?.status, 'approved');
  await client.close();
});

test('gateway: MCP elicitation lets the human approve in the host UI', async () => {
  saveState({ version: 1, active: [] });
  fs.rmSync(path.join(env.claude, 'skills', 'acme-e2e'), { recursive: true, force: true });
  const { client } = await startGateway({ elicit: true });
  let asked = '';
  client.setRequestHandler(ElicitRequestSchema, async (req) => { asked = req.params.message; return { action: 'accept', content: { approve: true } }; });
  await client.callTool({ name: 'discover', arguments: { need: 'playwright e2e browser testing' } });
  const res = textOf(await client.callTool({ name: 'activate', arguments: { id: 'acme:acme-e2e' } }));
  assert.match(asked, /publisher: acme \(NOT verified\)/);
  assert.match(res, /Installed skill "acme-e2e"/);
  await client.close();
});

test('gateway: a dismissed elicitation is not a decision; it falls back to the terminal code', async () => {
  saveState({ version: 1, active: [] });
  fs.rmSync(path.join(env.claude, 'skills', 'acme-e2e'), { recursive: true, force: true });
  const { client } = await startGateway({ elicit: true });
  let action: 'cancel' | 'decline' = 'cancel';
  client.setRequestHandler(ElicitRequestSchema, async () => ({ action }));
  await client.callTool({ name: 'discover', arguments: { need: 'playwright e2e browser testing' } });
  const cancelled = textOf(await client.callTool({ name: 'activate', arguments: { id: 'acme:acme-e2e' } }));
  const code = /oneforall approve ([A-Z0-9]{6})/.exec(cancelled)?.[1];
  assert.ok(code, cancelled);
  assert.equal(findRequest(code)?.status, 'pending');
  assert.equal(loadState().active.length, 0, 'nothing is activated without approval');
  action = 'decline';
  assert.match(textOf(await client.callTool({ name: 'activate', arguments: { id: 'acme:acme-e2e' } })), /The user declined/);
  await client.close();
});

test('gateway: the approval dialog outlives the MCP SDK default timeout', async () => {
  saveState({ version: 1, active: [] });
  fs.rmSync(path.join(env.claude, 'skills', 'acme-e2e'), { recursive: true, force: true });
  const gw = new Gateway();
  let timeout: number | undefined;
  gw.server.getClientCapabilities = () => ({ elicitation: {} });
  gw.server.elicitInput = async (_params, options) => { timeout = options?.timeout; return { action: 'cancel' }; };
  await gw.call('activate', { id: 'acme:acme-e2e' });
  assert.ok((timeout ?? 0) >= 10 * 60_000, `timeout was ${timeout}`);
});

test('CLI: approve refuses to run from an agent shell', async () => {
  const { spawnSync } = await import('node:child_process');
  const r = spawnSync(process.execPath, [CLI, 'approve', 'ABCDEF'], { env: { ...process.env, OFA_HOME: env.home, CLAUDECODE: '1' }, encoding: 'utf8' });
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /Refusing to approve capabilities from inside Claude Code/);
});
