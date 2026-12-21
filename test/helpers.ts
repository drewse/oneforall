import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import type { SourceAdapter } from '../src/adapters/sdk.js';

export const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

/**
 * Isolated OneForAll + Claude homes inside the repo (NOT in /tmp: the macOS sandbox allows
 * writes to temp dirs, which would make sandbox-escape probes pass vacuously).
 */
export function isolate(name: string): { home: string; claude: string; root: string } {
  const root = path.join(REPO, '.ofa-test', `${name}-${process.pid}`);
  fs.rmSync(root, { recursive: true, force: true });
  const home = path.join(root, 'ofa');
  const claude = path.join(root, 'claude');
  fs.mkdirSync(home, { recursive: true });
  fs.mkdirSync(path.join(claude, 'skills'), { recursive: true });
  process.env.OFA_HOME = home;
  process.env.CLAUDE_CONFIG_DIR = claude;
  process.env.OFA_SKILLS_DIR = path.join(claude, 'skills');
  return { home, claude, root };
}

/** Contract every SourceAdapter must satisfy. Use it in adapter tests. */
export async function runAdapterContract(a: SourceAdapter): Promise<void> {
  assert.equal(typeof a.id, 'string');
  assert.equal(typeof a.external, 'boolean');
  const res = await a.search({ concepts: ['browser-testing'], terms: ['playwright'], limit: 5, host: 'claude-code' });
  assert.ok(Array.isArray(res));
  for (const c of res) {
    assert.ok(c.id.startsWith(a.id + ':'), `id ${c.id} must be prefixed with source id`);
    assert.ok(['mcp-server', 'skill', 'plugin'].includes(c.kind));
    assert.equal(typeof c.description, 'string');
    assert.ok(Array.isArray(c.tags));
  }
}

export function writeSkill(dir: string, name: string, body: string, description = `Test skill ${name}`): string {
  const d = path.join(dir, name);
  fs.mkdirSync(d, { recursive: true });
  fs.writeFileSync(path.join(d, 'SKILL.md'), `---\nname: ${name}\ndescription: ${description}\n---\n\n${body}\n`);
  return d;
}
