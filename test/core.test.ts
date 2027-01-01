import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { isolate, REPO, runAdapterContract, writeSkill } from './helpers.js';
import { detectNeeds } from '../src/core/needs.js';
import { detectProject } from '../src/core/context.js';
import { CONCEPTS, tagText } from '../src/core/taxonomy.js';
import { DiscoveryEngine, dedupe } from '../src/core/engine.js';
import { CatalogAdapter, ClaudeLocalAdapter, SkillsDirAdapter, parseFrontmatter } from '../src/adapters/local.js';
import { McpRegistryAdapter } from '../src/adapters/remote.js';
import { bm25 } from '../src/ranking/rank.js';
import type { Capability } from '../src/core/types.js';

const env = isolate('core');

test('needs: composite website intent expands into several capabilities', () => {
  const ids = detectNeeds('Build me a complete website for my bakery').map((n) => n.concept);
  for (const c of ['frontend-design', 'browser-testing', 'accessibility']) assert.ok(ids.includes(c), `missing ${c}: ${ids}`);
});

test('needs: trivial and unrelated prompts produce nothing', () => {
  for (const p of ['thanks!', 'yes', 'continue', 'fix the off-by-one in utils.ts', 'rename this variable to camelCase', 'explain this regex', '/compact']) {
    assert.deepEqual(detectNeeds(p), [], p);
  }
});

test('needs: negation suppresses a mention', () => {
  assert.ok(!detectNeeds('refactor the tests without playwright').some((n) => n.concept === 'browser-testing'));
  assert.ok(detectNeeds('add playwright tests').some((n) => n.concept === 'browser-testing'));
});

test('needs: stack boosts but never triggers on its own', () => {
  const ctx = { cwd: '.', languages: [], frameworks: [], dependencies: ['stripe'], markers: [], stackConcepts: ['payments-stripe'] };
  assert.deepEqual(detectNeeds('fix the off-by-one error', ctx), []);
  const base = detectNeeds('add a checkout page').find((n) => n.concept === 'payments-stripe')!.confidence;
  const boosted = detectNeeds('add a checkout page', ctx).find((n) => n.concept === 'payments-stripe')!.confidence;
  assert.ok(boosted > base);
});

test('needs: is fast (< 1ms average)', () => {
  const t = performance.now();
  for (let i = 0; i < 500; i++) detectNeeds('Build a production-ready landing page with Stripe checkout, Sentry and e2e tests');
  assert.ok((performance.now() - t) / 500 < 1);
});

test('taxonomy: every concept compiles and has query terms', () => {
  for (const c of CONCEPTS) {
    for (const [src] of c.patterns) new RegExp(src, 'i');
    assert.ok(c.query.length > 0, c.id);
  }
  assert.ok(tagText('Playwright browser automation').includes('browser-testing'));
});

test('context: detects stack from manifests only', () => {
  const dir = path.join(env.root, 'proj');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ dependencies: { next: '15', stripe: '1', '@playwright/test': '1' } }));
  fs.writeFileSync(path.join(dir, 'requirements.txt'), 'psycopg2==2.9\nrequests>=2\n');
  fs.writeFileSync(path.join(dir, 'Dockerfile'), 'FROM node');
  const ctx = detectProject(dir);
  assert.ok(ctx.frameworks.includes('nextjs'));
  assert.ok(ctx.languages.includes('python'));
  for (const c of ['payments-stripe', 'browser-testing', 'database-postgres', 'docker']) assert.ok(ctx.stackConcepts.includes(c), c);
});

test('frontmatter parser handles folded descriptions', () => {
  const fm = parseFrontmatter('---\nname: x\ndescription: >\n  line one\n  line two\n---\nbody');
  assert.equal(fm.name, 'x');
  assert.equal(fm.description, 'line one line two');
});

test('adapters satisfy the SDK contract', async () => {
  await runAdapterContract(new CatalogAdapter());
  await runAdapterContract(new ClaudeLocalAdapter('claude-local', env.root));
  writeSkill(path.join(env.root, 'private-skills'), 'e2e-guide', 'Use playwright.', 'Company guide for playwright e2e browser tests');
  const sd = new SkillsDirAdapter('acme', path.join(env.root, 'private-skills'));
  await runAdapterContract(sd);
  assert.equal((await sd.search({ concepts: ['browser-testing'], terms: [], limit: 5, host: 'claude-code' })).length, 1);
});

test('claude-local: reads installed MCP servers, skills and marketplace plugins', async () => {
  fs.writeFileSync(path.join(env.claude, '.claude.json'), JSON.stringify({ mcpServers: { playwright: { command: 'npx', args: ['@playwright/mcp'] } } }));
  writeSkill(path.join(env.claude, 'skills'), 'pdf-helper', 'x', 'Work with PDF files');
  const mk = path.join(env.claude, 'plugins', 'marketplaces', 'claude-plugins-official', '.claude-plugin');
  fs.mkdirSync(mk, { recursive: true });
  fs.writeFileSync(path.join(mk, 'marketplace.json'), JSON.stringify({ name: 'claude-plugins-official', plugins: [{ name: 'sentry', description: 'Sentry error monitoring' }] }));
  const all = await new ClaudeLocalAdapter('claude-local', env.root).list();
  const pw = all.find((c) => c.name === 'playwright')!;
  assert.ok(pw.installed && pw.tags.includes('browser-testing'));
  assert.ok(all.find((c) => c.name === 'pdf-helper')?.tags.includes('docs-pdf'));
  const plugin = all.find((c) => c.kind === 'plugin')!;
  assert.equal(plugin.installed, false);
  assert.equal(plugin.publisher?.verified, true);
  fs.rmSync(path.join(env.claude, '.claude.json'));
  fs.rmSync(path.join(env.claude, 'plugins'), { recursive: true });
  fs.rmSync(path.join(env.claude, 'skills', 'pdf-helper'), { recursive: true });
});

test('claude-local: OneForAll never counts itself as covering a need', async () => {
  const claude = process.env.CLAUDE_CONFIG_DIR!;
  const file = path.join(claude, 'plugins', 'installed_plugins.json');
  const saved = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : undefined;
  const installPath = path.join(claude, 'ofa-plugin');
  fs.cpSync(path.join(REPO, 'plugin'), installPath, { recursive: true });
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify({ plugins: { 'oneforall@oneforall-local': [{ installPath }] } }));
  try {
    const names = (await new ClaudeLocalAdapter('claude-local', claude).list()).map((c) => c.name);
    assert.deepEqual(names.filter((n) => n.startsWith('oneforall')), []);
  } finally { if (saved === undefined) fs.rmSync(file); else fs.writeFileSync(file, saved); }
});

test('engine: prefers an installed capability and reports coverage', async () => {
  fs.writeFileSync(path.join(env.claude, '.claude.json'), JSON.stringify({ mcpServers: { 'my-playwright': { command: 'npx', args: ['@playwright/mcp@latest'] } } }));
  const r = await new DiscoveryEngine({ cwd: env.root }).discover('write playwright e2e tests for the login form', { external: false });
  const bt = r.results.find((x) => x.need.concept === 'browser-testing')!;
  assert.ok(bt.coveredBy?.includes('my-playwright'), JSON.stringify(bt.coveredBy));
  assert.ok(bt.candidates[0].capability.installed, 'installed capability ranks first');
  fs.rmSync(path.join(env.claude, '.claude.json'));
});

test('engine: never sends prompt text to external adapters', async () => {
  const seen: unknown[] = [];
  const spy = { id: 'spy', external: true, async search(q: unknown) { seen.push(q); return []; } };
  const secret = 'ACME-internal-project-zebra build a website with playwright tests';
  await new DiscoveryEngine({ cwd: env.root, adapters: [spy] }).discover(secret);
  const wire = JSON.stringify(seen);
  assert.ok(!wire.includes('zebra') && !wire.includes('ACME') && !wire.includes(env.root), wire);
  const allowed = new Set(CONCEPTS.flatMap((c) => [...c.query, c.id]));
  for (const q of seen as { terms: string[]; concepts: string[] }[]) for (const t of [...q.terms, ...q.concepts]) assert.ok(allowed.has(t), `leaked term ${t}`);
});

test('engine: external adapter failures and timeouts degrade gracefully', async () => {
  const slow = { id: 'slow', external: true, search: () => new Promise<Capability[]>(() => undefined) };
  const boom = { id: 'boom', external: false, search: async () => { throw new Error('kaput'); } };
  const r = await new DiscoveryEngine({ cwd: env.root, adapters: [slow, boom, new CatalogAdapter()] }).discover('add playwright tests');
  assert.ok(r.results[0].candidates.length > 0);
  assert.deepEqual(r.sourceErrors.map((e) => e.source).sort(), ['boom', 'slow']);
});

test('dedupe keeps the most trusted record for the same artifact', () => {
  const base = { kind: 'mcp-server' as const, description: '', tags: ['a'], install: { type: 'npm' as const, package: '@playwright/mcp' } };
  const out = dedupe([
    { ...base, id: 'reg:x', name: 'x', source: 'reg', publisher: { name: 'x', verified: false } },
    { ...base, id: 'catalog:playwright', name: 'playwright', source: 'catalog', tags: ['b'], signals: { curated: true } },
  ]);
  assert.equal(out.length, 1);
  assert.equal(out[0].id, 'catalog:playwright');
  assert.deepEqual(out[0].tags.sort(), ['a', 'b']);
});

test('registry adapter maps official registry entries', () => {
  const a = new McpRegistryAdapter('mcp-registry');
  const c = a.toCapability({
    server: { name: 'io.github.someone/pw', description: 'Playwright browser automation', version: '1.2.3', packages: [{ registryType: 'npm', identifier: 'pw-mcp', version: '1.2.3', transport: { type: 'stdio' }, environmentVariables: [{ name: 'TOKEN', isSecret: true, isRequired: true }] }] },
    _meta: { 'io.modelcontextprotocol.registry/official': { status: 'active', isLatest: true } },
  })!;
  assert.equal(c.install?.type, 'npm');
  assert.equal(c.publisher?.method, 'mcp-registry:github-namespace');
  assert.ok(c.tags.includes('browser-testing'));
  assert.equal(c.env?.[0].secret, true);
  assert.equal(a.toCapability({ server: { name: 'a/b' }, _meta: { 'io.modelcontextprotocol.registry/official': { isLatest: false } } }), undefined);
  // Templated remote URLs can't be used without user input → no install spec.
  const t = a.toCapability({ server: { name: 'a/b', remotes: [{ type: 'streamable-http', url: 'https://{region}.x.com/mcp' }] } })!;
  assert.equal(t.install, undefined);
});

test('bm25 ranks the matching document first', () => {
  const s = bm25([['postgres', 'database'], ['browser', 'playwright', 'testing'], ['pdf']], ['playwright', 'browser']);
  assert.equal(s.indexOf(Math.max(...s)), 1);
});
