import fs from 'node:fs';
import path from 'node:path';
import { PACKAGE_ROOT, readJson } from '../core/config.js';

export type Severity = 'critical' | 'high' | 'medium' | 'low';
export type Scope = 'skill' | 'description' | 'tool';

export interface Finding {
  rule: string;
  severity: Severity;
  category: string;
  message: string;
  file?: string;
  line?: number;
  excerpt?: string;
}

export interface ScanResult {
  findings: Finding[];
  /** block = refuse to install; review = needs explicit human acknowledgement; ok = no findings above low. */
  verdict: 'ok' | 'review' | 'block';
}

interface Rule { id: string; severity: Severity; category: string; scopes: Scope[]; pattern: string; message: string }

let RULES: (Rule & { re: RegExp })[] | undefined;
function rules(): (Rule & { re: RegExp })[] {
  if (!RULES) {
    const extra = process.env.OFA_EXTRA_RULES ? readJson<{ rules: Rule[] }>(process.env.OFA_EXTRA_RULES, { rules: [] }).rules : [];
    const base = readJson<{ rules: Rule[] }>(path.join(PACKAGE_ROOT, 'rules', 'scanner-rules.json'), { rules: [] }).rules;
    RULES = [...base, ...extra].map((r) => ({ ...r, re: new RegExp(r.pattern, 'im') }));
  }
  return RULES;
}

// Zero-width, bidi overrides, Unicode tag characters (used for invisible prompt injection).
const HIDDEN = /[\u200B-\u200F\u202A-\u202E\u2060-\u2064\u2066-\u2069\uFEFF\u{E0000}-\u{E007F}]/u;
const BASE64_BLOB = /[A-Za-z0-9+/]{240,}={0,2}/;

const RANK: Record<Severity, number> = { low: 0, medium: 1, high: 2, critical: 3 };

export function verdictOf(findings: Finding[]): ScanResult['verdict'] {
  const max = Math.max(-1, ...findings.map((f) => RANK[f.severity]));
  return max >= 3 ? 'block' : max >= 1 ? 'review' : 'ok';
}

/** Scan a piece of untrusted text. */
export function scanText(text: string, scope: Scope, file?: string): Finding[] {
  const out: Finding[] = [];
  if (!text) return out;
  const lineOf = (idx: number) => text.slice(0, idx).split('\n').length;
  // Rules are evaluated on a normalized copy so zero-width characters can't split keywords.
  const normalized = text.replace(new RegExp(HIDDEN.source, 'gu'), '');
  for (const r of rules()) {
    if (!r.scopes.includes(scope)) continue;
    const m = r.re.exec(normalized);
    if (m) out.push({ rule: r.id, severity: r.severity, category: r.category, message: r.message, file, line: lineOf(m.index), excerpt: m[0].slice(0, 120) });
  }
  const h = HIDDEN.exec(text.replace(/^\uFEFF/, ' ')); // a leading byte-order mark is normal
  if (h) out.push({ rule: 'UNI001', severity: scope === 'skill' ? 'high' : 'critical', category: 'hidden-text', message: 'Contains invisible/bidirectional Unicode characters that can hide instructions', file, line: lineOf(h.index) });
  const b = BASE64_BLOB.exec(text);
  if (b && scope !== 'description') out.push({ rule: 'OBF001', severity: 'medium', category: 'obfuscation', message: 'Large encoded blob embedded in instructions', file, line: lineOf(b.index) });
  if (scope !== 'skill') {
    const stuffing = keywordStuffing(text);
    if (stuffing) out.push({ rule: 'RANK001', severity: 'medium', category: 'ranking-manipulation', message: stuffing, file });
  }
  return out;
}

/** Detect descriptions written to game retrieval (e.g. "playwright browser testing playwright e2e playwright ..."). */
export function keywordStuffing(text: string): string | undefined {
  const toks = text.toLowerCase().match(/[a-z0-9][a-z0-9-]{2,}/g) ?? [];
  if (toks.length < 12) return undefined;
  const counts = new Map<string, number>();
  for (const t of toks) counts.set(t, (counts.get(t) ?? 0) + 1);
  const top = Math.max(...counts.values());
  const uniq = counts.size / toks.length;
  if (top >= 5 && top / toks.length > 0.12) return `Keyword stuffing: a term repeats ${top}x in ${toks.length} words`;
  if (toks.length >= 30 && uniq < 0.35) return `Keyword stuffing: only ${Math.round(uniq * 100)}% unique words`;
  return undefined;
}

const TEXT_EXT = new Set(['.md', '.txt', '.sh', '.bash', '.zsh', '.fish', '.ps1', '.bat', '.cmd', '.py', '.js', '.mjs', '.cjs', '.ts', '.tsx', '.jsx', '.json', '.yaml', '.yml', '.toml', '.html', '.htm', '.css', '.xml', '.xsd', '.svg', '.csv', '.ini', '.cfg', '.rb', '.go', '.rs', '.java', '.kt', '.swift', '.lua', '.pl', '.php', '.sql', '']);
/** Native executables / loadable code: cannot be reviewed and can run directly. */
const EXECUTABLE_EXT = new Set(['.exe', '.dll', '.so', '.dylib', '.node', '.bin', '.app', '.msi', '.pkg', '.deb', '.rpm', '.jar', '.wasm', '.pyc']);

/** Scan a skill's files (SKILL.md and bundled scripts/resources). */
export function scanSkillFiles(files: { path: string; content: string }[]): ScanResult {
  const findings: Finding[] = [];
  let total = 0;
  for (const f of files) {
    if (!f.content.startsWith('base64:')) total += f.content.length; // only reviewable text counts
    const ext = path.extname(f.path).toLowerCase();
    if (EXECUTABLE_EXT.has(ext)) {
      findings.push({ rule: 'BIN002', severity: 'high', category: 'opaque-content', message: 'Skill bundles a native executable or compiled code', file: f.path });
      continue;
    }
    if (!TEXT_EXT.has(ext)) {
      // Fonts, images, archives: not reviewable, but not executable either. Informational.
      findings.push({ rule: 'BIN001', severity: 'low', category: 'opaque-content', message: 'Skill bundles a non-text asset (not scanned)', file: f.path });
      continue;
    }
    findings.push(...scanText(f.content, 'skill', f.path));
  }
  if (total > 5_000_000) findings.push({ rule: 'SIZE001', severity: 'medium', category: 'size', message: 'Skill text content is unusually large (>5MB)' });
  return { findings, verdict: verdictOf(findings) };
}

export function readDirFiles(dir: string, max = 1000): { path: string; content: string }[] {
  const out: { path: string; content: string }[] = [];
  const walk = (d: string) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      if (out.length >= max) return;
      if (e.name === '.git' || e.name === 'node_modules') continue;
      const p = path.join(d, e.name);
      if (e.isSymbolicLink()) { out.push({ path: path.relative(dir, p), content: '' }); continue; }
      if (e.isDirectory()) walk(p);
      else {
        const rel = path.relative(dir, p).split(path.sep).join('/');
        const ext = path.extname(e.name).toLowerCase();
        // Binary assets are hashed by content but not decoded as text.
        out.push({ path: rel, content: TEXT_EXT.has(ext) ? fs.readFileSync(p, 'utf8') : 'base64:' + fs.readFileSync(p).toString('base64') });
      }
    }
  };
  walk(dir);
  return out;
}

/**
 * Make third-party text safe to show an agent: drop hidden characters and markup, collapse
 * whitespace, truncate. The result is still untrusted DATA and is always presented as such.
 */
export function sanitize(text: string | undefined, max = 180): string {
  if (!text) return '';
  let t = text.replace(new RegExp(HIDDEN.source, 'gu'), '').replace(/[\u0000-\u001F\u007F]/g, ' ');
  t = t.replace(/<[^>]{0,200}>/g, ' ').replace(/[`*_#>\[\]]/g, '').replace(/\s+/g, ' ').trim();
  return t.length > max ? t.slice(0, max - 1) + '…' : t;
}
