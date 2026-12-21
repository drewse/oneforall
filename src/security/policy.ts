import { paths, readJson, writeJson } from '../core/config.js';
import type { Capability } from '../core/types.js';
import type { ScanResult } from './scanner.js';

export interface Policy {
  version: 1;
  /** Publishers you trust more. Trust affects ranking and approval UX — never silent installs, unless autoApproveTrusted. */
  trustedPublishers: string[];
  /** Glob patterns over capability ids or names that may be installed with a single approval. */
  allow: string[];
  /** Glob patterns over capability ids, names or publishers that are never offered or installed. */
  deny: string[];
  /** If true, capabilities that are allowlisted AND from a trusted, verified publisher AND scan clean activate without a prompt. Default false. */
  autoApproveTrusted: boolean;
  /** Refuse to launch local MCP servers without an OS sandbox (macOS sandbox-exec / Linux bwrap). */
  requireSandbox: boolean;
  /** Default outbound network for sandboxed servers. Per-capability grants override at approval time. */
  defaultNetwork: 'deny' | 'allow';
  /** Kinds that may be installed at all. */
  kinds: { 'mcp-server': boolean; skill: boolean; plugin: boolean };
  /** Allow remote (HTTP) MCP servers. */
  allowRemote: boolean;
  /** Allow install types that cannot be integrity-checked (e.g. PyPI via uvx). */
  allowUnverifiedIntegrity: boolean;
}

export function defaultPolicy(): Policy {
  return {
    version: 1,
    trustedPublishers: ['anthropics', 'claude-plugins-official', 'modelcontextprotocol', 'microsoft', 'github', 'google', 'upstash', 'sentry', 'stripe', 'supabase', 'linear', 'notion'],
    allow: [],
    deny: [],
    autoApproveTrusted: false,
    requireSandbox: process.platform === 'darwin' || process.platform === 'linux',
    defaultNetwork: 'deny',
    kinds: { 'mcp-server': true, skill: true, plugin: true },
    allowRemote: true,
    allowUnverifiedIntegrity: false,
  };
}

export function loadPolicy(): Policy {
  const p = readJson<Partial<Policy>>(paths.policy, {});
  const d = defaultPolicy();
  return { ...d, ...p, kinds: { ...d.kinds, ...(p.kinds ?? {}) } };
}

export function savePolicy(p: Policy): void {
  writeJson(paths.policy, p);
}

export function globToRegex(glob: string): RegExp {
  return new RegExp('^' + glob.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.') + '$', 'i');
}

function hit(patterns: string[], c: Capability): string | undefined {
  const subjects = [c.id, c.name, c.publisher?.name ?? '', c.install && 'package' in c.install ? c.install.package : ''];
  return patterns.find((g) => subjects.some((s) => s && globToRegex(g).test(s)));
}

export function isDenied(policy: Policy, c: Capability): string | undefined {
  const d = hit(policy.deny, c);
  if (d) return `denied by policy rule "${d}"`;
  if (!policy.kinds[c.kind]) return `capability kind "${c.kind}" disabled by policy`;
  if (c.install?.type === 'remote' && !policy.allowRemote) return 'remote MCP servers disabled by policy';
  if (c.install?.type === 'pypi' && !policy.allowUnverifiedIntegrity) return 'PyPI packages cannot be integrity-pinned yet (set allowUnverifiedIntegrity to permit)';
  if (c.status === 'deprecated' || c.status === 'deleted') return `upstream status is "${c.status}"`;
  return undefined;
}

export function isTrustedPublisher(policy: Policy, c: Capability): boolean {
  return !!c.publisher?.verified && policy.trustedPublishers.some((p) => p.toLowerCase() === c.publisher!.name.toLowerCase()
    || c.publisher!.name.toLowerCase().endsWith('.' + p.toLowerCase()) // reverse-DNS: com.microsoft ~ microsoft
    || c.publisher!.name.toLowerCase() === `io.github.${p.toLowerCase()}`
    || c.publisher!.name.toLowerCase() === `com.${p.toLowerCase()}`);
}

export type Decision =
  | { action: 'deny'; reasons: string[] }
  | { action: 'require-approval'; reasons: string[] }
  | { action: 'auto'; reasons: string[] };

/**
 * The single place that decides whether something may be activated.
 * Invariant: nothing reaches `auto` unless the user explicitly opted in via policy.
 */
export function decide(policy: Policy, c: Capability, scan?: ScanResult): Decision {
  const denied = isDenied(policy, c);
  if (denied) return { action: 'deny', reasons: [denied] };
  if (scan?.verdict === 'block') {
    const rules = scan.findings.filter((f) => f.severity === 'critical').map((f) => f.rule).join(', ');
    // Heuristics cannot tell documentation ABOUT a dangerous pattern from an attack. For a
    // publisher the user trusts, show the findings and let the human decide; otherwise refuse.
    if (!isTrustedPublisher(policy, c)) return { action: 'deny', reasons: [`security scan found critical issues: ${rules}`] };
    return { action: 'require-approval', reasons: [`security scan found critical patterns (${rules}); publisher "${c.publisher!.name}" is trusted, so review them yourself`, 'new capabilities always need your approval'] };
  }
  if (c.installed) return { action: 'auto', reasons: ['already installed by the user'] };
  const reasons: string[] = [];
  const allowlisted = !!hit(policy.allow, c);
  const trusted = isTrustedPublisher(policy, c);
  if (policy.autoApproveTrusted && allowlisted && trusted && scan?.verdict !== 'review') {
    return { action: 'auto', reasons: ['allowlisted, trusted verified publisher, clean scan, autoApproveTrusted=true'] };
  }
  if (!trusted) reasons.push(c.publisher?.verified ? `publisher "${c.publisher.name}" is verified but not in your trusted list` : 'publisher identity is not verified');
  if (scan?.verdict === 'review') reasons.push('security scan has findings that need review');
  reasons.push('new capabilities always need your approval');
  return { action: 'require-approval', reasons };
}

// ---------------------------------------------------------------- trust & typosquatting

export function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  const dp = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let prev = dp[0];
    dp[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = dp[j];
      dp[j] = Math.min(dp[j] + 1, dp[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = tmp;
    }
  }
  return dp[b.length];
}

/** Normalized identifying names: capability name, package name without scope, and the scope itself. */
function idNames(c: Capability): string[] {
  const norm = (x: string) => x.toLowerCase().replace(/^@/, '').replace(/[-_.]?(mcp-server|mcp|server)([-_.]|$)/g, '').replace(/[^a-z0-9]/g, '');
  const pkg = c.install && 'package' in c.install ? c.install.package : '';
  const out = [c.name.split('/').pop() ?? c.name];
  if (pkg) {
    const [scope, rest] = pkg.startsWith('@') ? pkg.slice(1).split('/') : ['', pkg];
    out.push(rest ?? '', scope);
  }
  const raw = [c.name.toLowerCase(), pkg.toLowerCase()].filter((n) => n.length >= 4);
  return [...new Set([...out.map(norm), ...raw].filter((n) => n.length >= 4))];
}

/** Flags a capability whose name is suspiciously close to (but not the same as) a well-known one from a different publisher. */
export function typosquatOf(c: Capability, known: Capability[]): Capability | undefined {
  const mine = idNames(c);
  for (const k of known) {
    if (k.id === c.id || k.kind !== c.kind) continue;
    if ((k.publisher?.name ?? '') === (c.publisher?.name ?? '')) continue;
    const theirs = idNames(k);
    if (mine.some((n) => theirs.includes(n))) continue; // same name: a fork/duplicate, not a lookalike
    for (const n of mine) for (const t of theirs) {
      const d = levenshtein(n, t);
      if (d > 0 && d <= (t.length >= 8 ? 2 : 1)) return k;
    }
  }
  return undefined;
}

/** 0..1 trust signal. Publisher verification dominates; popularity is intentionally NOT used (it is gameable). */
export function trustScore(policy: Policy, c: Capability): number {
  if (c.installed) return 1;
  // Registry namespace verification is cheap (any GitHub account), so it counts less than a
  // maintainer-reviewed catalog entry or a publisher the user explicitly trusts.
  let s = 0.1;
  if (c.publisher?.verified) s += 0.25;
  if (isTrustedPublisher(policy, c)) s += 0.3;
  if (c.signals?.curated) s += 0.25;
  if (c.repository) s += 0.05;
  return Math.min(1, s);
}
