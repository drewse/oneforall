import fs from 'node:fs';
import path from 'node:path';
import '../adapters/local.js';
import '../adapters/remote.js';
import { createAdapter, type SourceAdapter } from '../adapters/sdk.js';
import { hostCapabilities } from '../hosts/hosts.js';
import { loadState } from '../install/state.js';
import { rankForConcept } from '../ranking/rank.js';
import { loadPolicy, type Policy } from '../security/policy.js';
import { loadConfig, paths, type OfaConfig } from './config.js';
import { detectProject } from './context.js';
import { detectNeeds } from './needs.js';
import { concept } from './taxonomy.js';
import type { Capability, DetectedNeed, HostCapabilities, ProjectContext, RankedCandidate } from './types.js';

export interface DiscoverOptions {
  limit?: number;
  /** Also query external sources the user enabled (default true). Set false for the latency-critical hook path. */
  external?: boolean;
  /** Restrict to these concepts instead of detecting from text. */
  concepts?: string[];
  minConfidence?: number;
}

export interface ConceptResult {
  need: DetectedNeed;
  /** Already satisfied by something installed or native → no discovery needed. */
  coveredBy?: string;
  candidates: RankedCandidate[];
}

export interface DiscoveryResult {
  context: ProjectContext;
  needs: DetectedNeed[];
  results: ConceptResult[];
  sourcesQueried: string[];
  sourceErrors: { source: string; error: string }[];
  ms: number;
}

const onPath = (bin: string): boolean =>
  (process.env.PATH ?? '').split(path.delimiter).some((d) => d && ['', '.exe', '.cmd'].some((e) => fs.existsSync(path.join(d, bin + e))));

export class DiscoveryEngine {
  readonly config: OfaConfig;
  readonly policy: Policy;
  readonly host: HostCapabilities;
  private adapters: SourceAdapter[];
  private ctx?: ProjectContext;
  /** Every capability surfaced in this process, so `activate` can resolve ids from earlier results. */
  readonly seen = new Map<string, Capability>();

  constructor(readonly opts: { cwd?: string; host?: string; config?: OfaConfig; policy?: Policy; adapters?: SourceAdapter[] } = {}) {
    this.config = opts.config ?? loadConfig();
    this.policy = opts.policy ?? loadPolicy();
    this.host = hostCapabilities(opts.host ?? 'claude-code');
    const cwd = opts.cwd ?? process.cwd();
    this.adapters = opts.adapters ?? this.config.sources.filter((s) => s.enabled).map((s) => createAdapter(s, { cwd })).filter((a): a is SourceAdapter => !!a);
  }

  context(): ProjectContext {
    return (this.ctx ??= detectProject(this.opts.cwd ?? process.cwd()));
  }

  analyze(task: string): DetectedNeed[] {
    return detectNeeds(task, this.context());
  }

  /** Is this need already met by the host's native tools or by something installed? */
  coverage(need: DetectedNeed, installed: Capability[]): string | undefined {
    const hit = installed.find((c) => c.tags.includes(need.concept));
    if (hit) return hit.id;
    for (const n of concept(need.concept)?.native ?? []) {
      const m = /^Bash\((.+)\)$/.exec(n);
      if (m ? onPath(m[1]) : this.host.id === 'claude-code') return `native:${n}`;
    }
    return undefined;
  }

  async installed(): Promise<Capability[]> {
    const local = this.adapters.find((a) => a.id === 'claude-local');
    const out = (await local?.list?.())?.filter((c) => c.installed) ?? [];
    for (const a of loadState().active) if (a.status === 'active') out.push({ ...a.capability, installed: true });
    return out;
  }

  async discover(task: string, o: DiscoverOptions = {}): Promise<DiscoveryResult> {
    const t0 = performance.now();
    const limit = o.limit ?? 3;
    const minConf = o.minConfidence ?? 0;
    const needs = o.concepts?.length
      ? o.concepts.filter((id) => concept(id)).map((id) => ({ concept: id, label: concept(id)!.label, confidence: 1, reasons: ['requested explicitly'] }))
      : this.analyze(task).filter((n) => n.confidence >= minConf);
    const sourcesQueried: string[] = [];
    const sourceErrors: { source: string; error: string }[] = [];
    if (!needs.length) return { context: this.context(), needs, results: [], sourcesQueried, sourceErrors, ms: performance.now() - t0 };

    const installed = await this.installed();
    const activeIds = new Set(installed.map((c) => c.id));
    const conceptIds = needs.map((n) => n.concept);
    const terms = [...new Set(conceptIds.flatMap((id) => concept(id)?.query ?? []))];
    const q = { concepts: conceptIds, terms, limit: 20, host: this.host.id };

    const use = this.adapters.filter((a) => o.external !== false || !a.external);
    const all: Capability[] = [];
    await Promise.all(use.map(async (a) => {
      sourcesQueried.push(a.id);
      try {
        const res = await withTimeout(a.search(q), a.external ? 2500 : 1000, a.id);
        all.push(...res);
      } catch (e) {
        sourceErrors.push({ source: a.id, error: (e as Error).message });
      }
    }));
    for (const c of all) if (activeIds.has(c.id)) c.installed = true;
    const merged = dedupe([...all, ...installed]);
    const known = merged.filter((c) => c.signals?.curated || c.installed);

    const results: ConceptResult[] = needs.map((need) => {
      const coveredBy = this.coverage(need, installed);
      const pool = merged.filter((c) => c.tags.includes(need.concept) || c.description.toLowerCase().includes(need.concept.split('-')[0]));
      const candidates = rankForConcept(need.concept, pool, { policy: this.policy, host: this.host, known }).slice(0, limit);
      for (const c of candidates) this.seen.set(c.capability.id, c.capability);
      return { need, coveredBy, candidates };
    });
    const ms = performance.now() - t0;
    recordHistory({ ts: new Date().toISOString(), concepts: conceptIds, top: results.map((r) => r.candidates[0]?.capability.id ?? null), ms: Math.round(ms) });
    return { context: this.context(), needs, results, sourcesQueried, sourceErrors, ms };
  }
}

function dedupeKey(c: Capability): string {
  const s = c.install;
  if (s?.type === 'npm' || s?.type === 'pypi') return `${s.type}:${s.package}`;
  if (s?.type === 'remote') return `remote:${s.url.replace(/\/$/, '')}`;
  if (s?.type === 'claude-plugin') return `plugin:${s.plugin}@${s.marketplace}`;
  return `${c.kind}:${c.name.toLowerCase()}`;
}

/** Same artifact from several sources: keep the most trustworthy record, union the tags. */
export function dedupe(caps: Capability[]): Capability[] {
  const m = new Map<string, Capability>();
  const rank = (c: Capability) => (c.installed ? 4 : 0) + (c.signals?.curated ? 2 : 0) + (c.publisher?.verified ? 1 : 0);
  for (const c of caps) {
    const k = dedupeKey(c);
    const cur = m.get(k);
    if (!cur) { m.set(k, c); continue; }
    const [keep, drop] = rank(c) > rank(cur) ? [c, cur] : [cur, c];
    m.set(k, { ...keep, tags: [...new Set([...keep.tags, ...drop.tags])], installed: keep.installed || drop.installed });
  }
  return [...m.values()];
}

async function withTimeout<T>(p: Promise<T>, ms: number, label: string): Promise<T> {
  let t: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([p, new Promise<T>((_, rej) => { t = setTimeout(() => rej(new Error(`${label} timed out after ${ms}ms`)), ms); })]);
  } finally {
    clearTimeout(t);
  }
}

function recordHistory(entry: Record<string, unknown>): void {
  try {
    fs.mkdirSync(paths.home, { recursive: true, mode: 0o700 });
    fs.appendFileSync(paths.history, JSON.stringify(entry) + '\n', { mode: 0o600 });
  } catch { /* history is best-effort */ }
}
