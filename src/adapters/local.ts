import fs from 'node:fs';
import path from 'node:path';
import { PACKAGE_ROOT, claudeHome, claudeJsonPath, readJson, type SourceConfig } from '../core/config.js';
import { tagText } from '../core/taxonomy.js';
import type { Capability } from '../core/types.js';
import { capId, registerAdapter, type SearchQuery, type SourceAdapter } from './sdk.js';

/** Parse the YAML-ish frontmatter of a SKILL.md (name/description only; no YAML dependency). */
export function parseFrontmatter(md: string): Record<string, string> {
  const m = /^---\r?\n([\s\S]*?)\r?\n---/.exec(md);
  const out: Record<string, string> = {};
  if (!m) return out;
  const lines = m[1].split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const kv = /^([A-Za-z0-9_-]+):\s*(.*)$/.exec(lines[i]);
    if (!kv) continue;
    let v = kv[2].trim();
    if (v === '|' || v === '>' || v === '>-' || v === '|-') {
      const block: string[] = [];
      while (i + 1 < lines.length && /^\s+/.test(lines[i + 1])) block.push(lines[++i].trim());
      v = block.join(' ');
    }
    out[kv[1]] = v.replace(/^["']|["']$/g, '');
  }
  return out;
}

function matches(c: Capability, q: SearchQuery): boolean {
  return c.tags.some((t) => q.concepts.includes(t));
}

// ---------------------------------------------------------------- catalog (bundled, curated)

interface SeedEntry extends Omit<Capability, 'id' | 'source'> {}

export class CatalogAdapter implements SourceAdapter {
  readonly external = false;
  private items?: Capability[];
  constructor(readonly id = 'catalog', private file = path.join(PACKAGE_ROOT, 'catalog', 'seed.json')) {}
  async list(): Promise<Capability[]> {
    if (!this.items) {
      const seed = readJson<{ capabilities: SeedEntry[] }>(this.file, { capabilities: [] });
      this.items = seed.capabilities.map((e) => ({
        ...e, id: capId(this.id, e.name), source: this.id, status: 'active', signals: { ...(e.signals ?? {}), curated: true },
      }));
    }
    return this.items;
  }
  async search(q: SearchQuery): Promise<Capability[]> {
    return (await this.list()).filter((c) => matches(c, q));
  }
}

// ---------------------------------------------------------------- Claude Code local state

/**
 * Reads what is already installed or available locally in Claude Code: MCP servers (user,
 * project, plugin), skills (user, project, plugin) and plugins in already-added marketplaces.
 * Pure filesystem reads; no network.
 */
export class ClaudeLocalAdapter implements SourceAdapter {
  readonly external = false;
  constructor(readonly id = 'claude-local', private cwd = process.cwd()) {}

  async search(q: SearchQuery): Promise<Capability[]> {
    return (await this.list()).filter((c) => matches(c, q));
  }

  async list(): Promise<Capability[]> {
    const out: Capability[] = [];
    const home = claudeHome();
    const push = (c: Omit<Capability, 'id' | 'source' | 'tags'> & { tags?: string[] }) => {
      const tags = c.tags ?? tagText(`${c.name} ${c.title ?? ''} ${c.description}`);
      out.push({ ...c, tags, id: capId(this.id, `${c.kind}/${c.name}`), source: this.id });
    };

    // MCP servers: ~/.claude.json (user + per-project) and ./.mcp.json
    const cj = readJson<{ mcpServers?: Record<string, unknown>; projects?: Record<string, { mcpServers?: Record<string, unknown> }> }>(claudeJsonPath(), {});
    const servers = { ...(cj.mcpServers ?? {}), ...(cj.projects?.[this.cwd]?.mcpServers ?? {}), ...(readJson<{ mcpServers?: Record<string, unknown> }>(path.join(this.cwd, '.mcp.json'), {}).mcpServers ?? {}) };
    for (const [name, def] of Object.entries(servers)) {
      push({ kind: 'mcp-server', name, description: describeServer(def), installed: true, hosts: ['claude-code'] });
    }

    // Skills: user + project
    for (const dir of [path.join(home, 'skills'), path.join(this.cwd, '.claude', 'skills')]) {
      for (const s of readSkillsDir(dir)) push({ kind: 'skill', name: s.name, description: s.description, installed: true, hosts: ['claude-code'] });
    }

    // Installed plugins (+ the skills and MCP servers they bundle)
    const installed = readJson<{ plugins?: Record<string, { installPath?: string; version?: string }[]> }>(path.join(home, 'plugins', 'installed_plugins.json'), {});
    const installedNames = new Set<string>();
    for (const [key, entries] of Object.entries(installed.plugins ?? {})) {
      installedNames.add(key);
      const entry = Array.isArray(entries) ? entries[0] : undefined;
      const [pname] = key.split('@');
      const manifest = entry?.installPath ? readJson<{ description?: string }>(path.join(entry.installPath, '.claude-plugin', 'plugin.json'), {}) : {};
      push({ kind: 'plugin', name: key, description: manifest.description ?? pname, installed: true, version: entry?.version, hosts: ['claude-code'] });
      if (entry?.installPath) {
        for (const s of readSkillsDir(path.join(entry.installPath, 'skills'))) push({ kind: 'skill', name: `${pname}:${s.name}`, description: s.description, installed: true, hosts: ['claude-code'] });
        const pm = readJson<{ mcpServers?: Record<string, unknown> }>(path.join(entry.installPath, '.mcp.json'), {});
        for (const [n, d] of Object.entries(pm.mcpServers ?? {})) push({ kind: 'mcp-server', name: `${pname}:${n}`, description: describeServer(d), installed: true, hosts: ['claude-code'] });
      }
    }

    // Plugins available in marketplaces the user already added (cached locally by Claude Code).
    const mdir = path.join(home, 'plugins', 'marketplaces');
    for (const mkt of safeReaddir(mdir)) {
      const mf = readJson<{ name?: string; plugins?: { name: string; description?: string; version?: string; category?: string }[] }>(path.join(mdir, mkt, '.claude-plugin', 'marketplace.json'), {});
      const mname = mf.name ?? mkt;
      for (const p of mf.plugins ?? []) {
        const key = `${p.name}@${mname}`;
        if (installedNames.has(key)) continue;
        push({
          kind: 'plugin', name: key, title: p.name, description: p.description ?? p.name, version: p.version,
          publisher: { name: mname, verified: mname === 'claude-plugins-official', method: mname === 'claude-plugins-official' ? 'official-marketplace' : 'user-added-marketplace' },
          install: { type: 'claude-plugin', marketplace: mname, plugin: p.name }, installed: false, hosts: ['claude-code'],
        });
      }
    }
    // OneForAll's own skill describes the needs it can discover ("browser testing, library docs, ...").
    // Listing it would make OneForAll report those needs as already covered by itself.
    return out.filter((c) => !/^oneforall([:@]|$)/.test(c.name));
  }
}

function describeServer(def: unknown): string {
  const d = def as { command?: string; args?: string[]; url?: string; type?: string };
  if (d?.url) return `remote MCP server ${d.url}`;
  return `MCP server: ${[d?.command, ...(d?.args ?? [])].filter(Boolean).join(' ')}`.slice(0, 200);
}

function safeReaddir(dir: string): string[] {
  try { return fs.readdirSync(dir); } catch { return []; }
}

export function readSkillsDir(dir: string): { name: string; description: string; dir: string }[] {
  const out: { name: string; description: string; dir: string }[] = [];
  for (const d of safeReaddir(dir)) {
    const f = path.join(dir, d, 'SKILL.md');
    try {
      const fm = parseFrontmatter(fs.readFileSync(f, 'utf8'));
      out.push({ name: fm.name || d, description: fm.description || '', dir: path.join(dir, d) });
    } catch { /* not a skill */ }
  }
  return out;
}

// ---------------------------------------------------------------- private skills directories

/** A local or network-mounted directory of skills (e.g. a company's private skills monorepo checkout). */
export class SkillsDirAdapter implements SourceAdapter {
  readonly external = false;
  constructor(readonly id: string, private dir: string) {}
  async list(): Promise<Capability[]> {
    return readSkillsDir(this.dir).map((s) => ({
      id: capId(this.id, s.name), kind: 'skill', name: s.name, description: s.description, source: this.id,
      tags: tagText(`${s.name} ${s.description}`), install: { type: 'skill-dir', path: s.dir },
      publisher: { name: this.id, verified: false, method: 'local-directory' }, hosts: ['*'], status: 'active',
    }));
  }
  async search(q: SearchQuery): Promise<Capability[]> {
    return (await this.list()).filter((c) => matches(c, q));
  }
}

registerAdapter('catalog', (cfg: SourceConfig) => new CatalogAdapter(cfg.id, cfg.path));
registerAdapter('claude-local', (cfg: SourceConfig, env) => new ClaudeLocalAdapter(cfg.id, env.cwd));
registerAdapter('skills-dir', (cfg: SourceConfig) => new SkillsDirAdapter(cfg.id, cfg.path ?? '.'));
