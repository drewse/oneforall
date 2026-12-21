import { concept } from '../core/taxonomy.js';
import type { Capability, HostCapabilities, RankedCandidate } from '../core/types.js';
import { isDenied, trustScore, typosquatOf, type Policy } from '../security/policy.js';
import { scanText, verdictOf } from '../security/scanner.js';

const tokenize = (s: string) => s.toLowerCase().match(/[a-z0-9]+/g) ?? [];

/**
 * Okapi BM25 over a small candidate set. Descriptions are truncated so that long,
 * keyword-stuffed descriptions cannot buy relevance (term frequency also saturates via k1).
 */
export function bm25(docs: string[][], query: string[], k1 = 1.2, b = 0.75): number[] {
  const N = docs.length || 1;
  const avg = docs.reduce((s, d) => s + d.length, 0) / N || 1;
  const df = new Map<string, number>();
  for (const d of docs) for (const t of new Set(d)) df.set(t, (df.get(t) ?? 0) + 1);
  const q = [...new Set(query)];
  return docs.map((d) => {
    const tf = new Map<string, number>();
    for (const t of d) tf.set(t, (tf.get(t) ?? 0) + 1);
    let s = 0;
    for (const t of q) {
      const f = tf.get(t);
      if (!f) continue;
      const idf = Math.log(1 + (N - (df.get(t) ?? 0) + 0.5) / ((df.get(t) ?? 0) + 0.5));
      s += idf * ((f * (k1 + 1)) / (f + k1 * (1 - b + (b * d.length) / avg)));
    }
    return s;
  });
}

export const WEIGHTS = { relevance: 0.45, trust: 0.25, compatibility: 0.1, security: 0.1, performance: 0.1 };

export function rankForConcept(conceptId: string, cands: Capability[], opts: { policy: Policy; host: HostCapabilities; known: Capability[] }): RankedCandidate[] {
  const c = concept(conceptId);
  const query = tokenize([...(c?.keywords ?? []), ...(c?.query ?? []), conceptId.replace(/-/g, ' ')].join(' '));
  const docs = cands.map((x) => tokenize(`${x.name} ${x.title ?? ''} ${x.description.slice(0, 300)} ${x.tags.join(' ')}`));
  const raw = bm25(docs, query);
  const max = Math.max(1e-9, ...raw);
  const out: RankedCandidate[] = [];
  cands.forEach((cap, i) => {
    const warnings: string[] = [];
    if (isDenied(opts.policy, cap)) return;
    const support = opts.host.supports[cap.kind];
    if (support === 'unsupported') return;
    if (cap.hosts && !cap.hosts.includes('*') && !cap.hosts.includes(opts.host.id)) return;
    const tagHit = cap.tags.includes(conceptId);
    // Untagged candidates need a very strong lexical match to qualify (max 0.35 < tagged floor 0.55).
    const relevance = tagHit ? 0.55 + 0.45 * (raw[i] / max) : 0.35 * (raw[i] / max);
    if (relevance < 0.3) return;

    const findings = scanText(`${cap.name} ${cap.title ?? ''} ${cap.description}`, 'description');
    const verdict = verdictOf(findings);
    if (verdict === 'block') return; // never surface a description that tries to inject instructions
    let security = verdict === 'review' ? 0.3 : 1;
    for (const f of findings) warnings.push(`${f.rule}: ${f.message}`);
    const squat = typosquatOf(cap, opts.known);
    if (squat) { security = 0; warnings.push(`name resembles "${squat.name}" from a different publisher (possible typosquat)`); }

    const trust = trustScore(opts.policy, cap);
    let compatibility = 1;
    if (cap.env?.some((e) => e.required && e.secret)) { compatibility = 0.75; warnings.push(`needs credentials: ${cap.env.filter((e) => e.required).map((e) => e.name).join(', ')}`); }
    if (!cap.install && !cap.installed) compatibility = 0.2;
    const performance = cap.installed ? 1 : support === 'live' || support === 'hot-reload' ? (cap.kind === 'skill' ? 1 : 0.8) : 0.4;
    const installed = cap.installed ? 0.25 : 0;
    const score = WEIGHTS.relevance * relevance + WEIGHTS.trust * trust + WEIGHTS.compatibility * compatibility
      + WEIGHTS.security * security + WEIGHTS.performance * performance + installed;
    out.push({ capability: cap, concept: conceptId, score: Math.round(score * 1000) / 1000, breakdown: { relevance, trust, compatibility, security, performance, installed }, warnings });
  });
  return out.sort((a, b) => b.score - a.score);
}
