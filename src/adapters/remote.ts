import { FileCache } from '../cache/cache.js';
import type { SourceConfig } from '../core/config.js';
import { tagText } from '../core/taxonomy.js';
import type { Capability, InstallSpec } from '../core/types.js';
import { capId, registerAdapter, type SearchQuery, type SourceAdapter } from './sdk.js';

const UA = 'oneforall/0.1';

async function fetchJson(url: string, signal?: AbortSignal, timeoutMs = 4000): Promise<unknown> {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), timeoutMs);
  signal?.addEventListener('abort', () => ctl.abort(), { once: true });
  try {
    const res = await fetch(url, { headers: { accept: 'application/json', 'user-agent': UA }, signal: ctl.signal, redirect: 'error' });
    if (!res.ok) throw new Error(`${url} -> HTTP ${res.status}`);
    const len = Number(res.headers.get('content-length') ?? 0);
    if (len > 5_000_000) throw new Error('response too large');
    return await res.json();
  } finally {
    clearTimeout(t);
  }
}

// ---------------------------------------------------------------- official MCP Registry

interface RegistryServer {
  name: string; title?: string; description?: string; version?: string; websiteUrl?: string;
  repository?: { url?: string };
  packages?: { registryType?: string; identifier?: string; version?: string; transport?: { type?: string };
    environmentVariables?: { name: string; description?: string; isSecret?: boolean; isRequired?: boolean }[] }[];
  remotes?: { type?: string; url?: string; headers?: { name: string; description?: string; isSecret?: boolean }[]; variables?: unknown }[];
}
interface RegistryEntry { server: RegistryServer; _meta?: Record<string, { status?: string; isLatest?: boolean; publishedAt?: string }> }

/**
 * Adapter for the official MCP Registry (https://registry.modelcontextprotocol.io, API v0).
 * Namespace ownership (io.github.<user>/..., <reverse-domain>/...) is verified by the registry
 * itself at publish time — we surface that as publisher verification, which says WHO published
 * a server, not whether its code is safe.
 */
export class McpRegistryAdapter implements SourceAdapter {
  readonly external = true;
  private cache = new FileCache();
  constructor(readonly id: string, private base = 'https://registry.modelcontextprotocol.io', private ttl = 6 * 3600) {}

  async search(q: SearchQuery, signal?: AbortSignal): Promise<Capability[]> {
    const out = new Map<string, Capability>();
    const terms = [...new Set(q.terms)].slice(0, 4);
    await Promise.all(terms.map(async (term) => {
      const url = `${this.base.replace(/\/$/, '')}/v0/servers?search=${encodeURIComponent(term)}&limit=20&version=latest`;
      let body = this.cache.get<{ servers?: RegistryEntry[] }>(url, this.ttl);
      if (!body) {
        try {
          body = (await fetchJson(url, signal)) as { servers?: RegistryEntry[] };
          this.cache.set(url, body);
        } catch {
          body = this.cache.getStale(url) ?? { servers: [] }; // offline: serve stale
        }
      }
      for (const e of body.servers ?? []) {
        const c = this.toCapability(e);
        if (c && !out.has(c.id)) out.set(c.id, c);
      }
    }));
    return [...out.values()];
  }

  toCapability(e: RegistryEntry): Capability | undefined {
    const s = e.server;
    if (!s?.name) return undefined;
    const meta = e._meta?.['io.modelcontextprotocol.registry/official'];
    if (meta && meta.isLatest === false) return undefined;
    const status = (meta?.status ?? 'active') as Capability['status'];
    let install: InstallSpec | undefined;
    let env: Capability['env'];
    const npm = s.packages?.find((p) => p.registryType === 'npm' && (p.transport?.type ?? 'stdio') === 'stdio');
    const pypi = s.packages?.find((p) => p.registryType === 'pypi');
    const remote = s.remotes?.find((r) => (r.type === 'streamable-http' || r.type === 'sse') && r.url && !/\{/.test(r.url));
    if (npm?.identifier) {
      install = { type: 'npm', package: npm.identifier, version: npm.version };
      env = npm.environmentVariables?.map((v) => ({ name: v.name, description: v.description, secret: v.isSecret, required: v.isRequired }));
    } else if (remote?.url) {
      install = { type: 'remote', url: remote.url, transport: remote.type as 'streamable-http' | 'sse', headers: remote.headers?.map((h) => ({ name: h.name, description: h.description, secret: h.isSecret })) };
    } else if (pypi?.identifier) {
      install = { type: 'pypi', package: pypi.identifier, version: pypi.version };
      env = pypi.environmentVariables?.map((v) => ({ name: v.name, description: v.description, secret: v.isSecret, required: v.isRequired }));
    }
    const ns = s.name.split('/')[0];
    return {
      id: capId(this.id, s.name), kind: 'mcp-server', name: s.name, title: s.title, description: s.description ?? '',
      tags: tagText(`${s.name} ${s.title ?? ''} ${s.description ?? ''}`), source: this.id, version: s.version,
      publisher: { name: ns, verified: true, method: ns.startsWith('io.github.') ? 'mcp-registry:github-namespace' : 'mcp-registry:domain-namespace' },
      repository: s.repository?.url, homepage: s.websiteUrl, install, env, status, network: !!remote,
      signals: { publishedAt: meta?.publishedAt }, hosts: ['*'],
    };
  }
}

// ---------------------------------------------------------------- generic JSON index (private registries, ARD-style catalogs)

/**
 * A minimal adapter for any HTTPS or file JSON index: `{ "capabilities": [ <Capability-like> ] }`.
 * This is the recommended way for companies to publish a private, curated capability list.
 * Entries in Agentic Resource Discovery (ARD) `application/ard+json` documents can be mapped to
 * this shape; native ARD support is on the roadmap (docs/roadmap.md).
 */
export class JsonIndexAdapter implements SourceAdapter {
  readonly external: boolean;
  private cache = new FileCache();
  constructor(readonly id: string, private url: string, private ttl = 3600) {
    this.external = /^https?:/i.test(url);
  }
  async list(signal?: AbortSignal): Promise<Capability[]> {
    let body = this.cache.get<{ capabilities?: Partial<Capability>[] }>(this.url, this.ttl);
    if (!body) {
      try {
        if (this.external) body = (await fetchJson(this.url, signal)) as { capabilities?: Partial<Capability>[] };
        else body = JSON.parse((await import('node:fs')).readFileSync(this.url.replace(/^file:\/\//, ''), 'utf8'));
        this.cache.set(this.url, body);
      } catch {
        body = this.cache.getStale(this.url) ?? { capabilities: [] };
      }
    }
    return (body?.capabilities ?? []).filter((c) => c.name && c.kind).map((c) => ({
      ...(c as Capability), id: capId(this.id, c.name!), source: this.id,
      tags: c.tags?.length ? c.tags : tagText(`${c.name} ${c.description ?? ''}`), description: c.description ?? '',
      publisher: { name: c.publisher?.name ?? this.id, verified: false, method: 'json-index' }, // index cannot self-assert verification
    }));
  }
  async search(q: SearchQuery, signal?: AbortSignal): Promise<Capability[]> {
    return (await this.list(signal)).filter((c) => c.tags.some((t) => q.concepts.includes(t)));
  }
}

registerAdapter('mcp-registry', (cfg: SourceConfig) => new McpRegistryAdapter(cfg.id, cfg.url, cfg.ttlSeconds));
registerAdapter('json-index', (cfg: SourceConfig) => new JsonIndexAdapter(cfg.id, cfg.url ?? cfg.path ?? '', cfg.ttlSeconds));
