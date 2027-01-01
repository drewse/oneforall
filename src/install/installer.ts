import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { runClaude } from '../core/claude-cli.js';
import { claudeHome, paths } from '../core/config.js';
import type { Capability } from '../core/types.js';
import { audit } from '../security/audit.js';
import { decide, loadPolicy } from '../security/policy.js';
import { sandboxAvailable } from '../security/sandbox.js';
import { readDirFiles, scanSkillFiles, scanText, verdictOf, type ScanResult } from '../security/scanner.js';
import {
  aliasFor, approvalCode, loadApprovals, loadState, saveApprovals, updateState,
  type ActiveCapability, type ApprovalRequest, type PermissionGrant, type PinnedInstall,
} from './state.js';

export class InstallError extends Error {
  constructor(message: string, readonly hint?: string) { super(message); }
}

async function getJson(url: string, timeoutMs = 8000): Promise<any> {
  const res = await fetch(url, { headers: { accept: 'application/json', 'user-agent': 'oneforall/0.1' }, signal: AbortSignal.timeout(timeoutMs) });
  if (!res.ok) throw new InstallError(`GET ${url} failed: HTTP ${res.status}`);
  return res.json();
}

export function sha256Files(files: { path: string; content: string }[]): string {
  const h = crypto.createHash('sha256');
  for (const f of [...files].sort((a, b) => a.path.localeCompare(b.path))) h.update(f.path).update('\0').update(f.content).update('\0');
  return h.digest('hex');
}

/** Resolve an install spec to an exact, verifiable artifact. Network access happens here, only after a user/agent asked to install. */
export async function pin(c: Capability): Promise<PinnedInstall> {
  const spec = c.install;
  if (!spec) throw new InstallError(`${c.id} has no install information`, 'It may be installed manually; see its homepage.');
  switch (spec.type) {
    case 'npm': {
      const ver = spec.version ?? 'latest';
      const meta = await getJson(`https://registry.npmjs.org/${spec.package.replace('/', '%2F')}/${encodeURIComponent(ver)}`);
      if (!meta?.dist?.integrity) throw new InstallError(`npm did not return an integrity hash for ${spec.package}@${ver}`);
      return { spec, version: meta.version, integrity: meta.dist.integrity, provenance: !!meta.dist.attestations?.provenance };
    }
    case 'pypi': {
      const meta = await getJson(`https://pypi.org/pypi/${encodeURIComponent(spec.package)}/${spec.version ? encodeURIComponent(spec.version) + '/' : ''}json`);
      return { spec, version: meta.info?.version };
    }
    case 'remote':
      return { spec };
    case 'skill-files':
      return { spec, files: spec.files, sha256: sha256Files(spec.files) };
    case 'skill-dir': {
      const files = readDirFiles(spec.path);
      return { spec, files, sha256: sha256Files(files) };
    }
    case 'skill-github': {
      // git ls-remote + codeload tarball: avoids the GitHub REST API's 60 req/hour anonymous limit.
      const ref = spec.ref ?? 'HEAD';
      const ls = spawnSync('git', ['ls-remote', `https://github.com/${spec.repo}.git`, ref], { encoding: 'utf8', timeout: 30_000 });
      const commit = /^[0-9a-f]{40}/.exec(ls.stdout ?? '')?.[0] ?? (/^[0-9a-f]{40}$/.test(ref) ? ref : undefined);
      if (!commit) throw new InstallError(`Could not resolve ${spec.repo}@${ref}: ${(ls.stderr || ls.error?.message || '').trim().slice(0, 200)}`, 'Check network access to github.com (git must be installed).');
      const files = await fetchGithubDir(spec.repo, commit, spec.path);
      if (!files.some((f) => f.path === 'SKILL.md')) throw new InstallError(`${spec.repo}/${spec.path} has no SKILL.md`);
      return { spec, files, commit, sha256: sha256Files(files) };
    }
    case 'claude-plugin':
      return { spec };
  }
}

const archiveMemo = new Map<string, Buffer>();

/**
 * Extract `dir/archive` into `dir/out`. Paths are relative to cwd because GNU tar (Git for Windows)
 * reads "C:\\..." as a remote host. bsdtar and GNU tar both refuse absolute paths and ".." members by default.
 */
export function extractTgz(dir: string, archive: string, out: string): void {
  const t = spawnSync('tar', ['-xzf', archive, '-C', out], { cwd: dir, encoding: 'utf8', timeout: 60_000 });
  if (t.status !== 0) throw new InstallError(`Could not extract archive: ${(t.stderr || t.error?.message || '').slice(0, 200)}`);
}

/** Download a repo tarball at an exact commit into an isolated temp dir and read one sub-directory. */
async function fetchGithubDir(repo: string, commit: string, sub: string): Promise<{ path: string; content: string }[]> {
  let buf = archiveMemo.get(`${repo}@${commit}`);
  if (!buf) {
    const res = await fetch(`https://codeload.github.com/${repo}/tar.gz/${commit}`, { signal: AbortSignal.timeout(60_000) });
    if (!res.ok) throw new InstallError(`Download of ${repo}@${commit.slice(0, 12)} failed: HTTP ${res.status}`);
    buf = Buffer.from(await res.arrayBuffer());
    archiveMemo.set(`${repo}@${commit}`, buf);
  }
  if (buf.length > 100_000_000) throw new InstallError('Repository archive larger than 100MB; refusing');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ofa-skill-'));
  try {
    const archive = path.join(tmp, 'repo.tgz');
    fs.writeFileSync(archive, buf);
    const out = path.join(tmp, 'x');
    fs.mkdirSync(out);
    extractTgz(tmp, 'repo.tgz', 'x');
    const [top] = fs.readdirSync(out);
    const dir = path.join(out, top, ...sub.split('/'));
    if (!fs.existsSync(dir)) throw new InstallError(`${repo}@${commit.slice(0, 12)} has no ${sub}`);
    const files = readDirFiles(dir, 1000);
    if (files.length >= 1000) throw new InstallError('Skill has too many files (>1000)');
    return files;
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

export function scanPinned(c: Capability, p: PinnedInstall): ScanResult {
  const findings = [...scanText(c.description, 'description', 'registry description')];
  if (p.files) findings.push(...scanSkillFiles(p.files).findings);
  return { findings, verdict: verdictOf(findings) };
}

export function permissionsFor(c: Capability): PermissionGrant {
  const policy = loadPolicy();
  const local = c.kind === 'mcp-server' && (c.install?.type === 'npm' || c.install?.type === 'pypi');
  return {
    network: c.install?.type === 'remote' ? true : local ? (c.network ?? policy.defaultNetwork === 'allow') : false,
    env: (c.env ?? []).map((e) => e.name),
    writePaths: [],
    sandbox: local ? sandboxAvailable() : 'n/a',
  };
}

/** Human-readable permission summary. Shown verbatim to the user before any approval. */
export function permissionSummary(r: Pick<ApprovalRequest, 'capability' | 'pinned' | 'permissions' | 'scan' | 'reasons'>): string[] {
  const c = r.capability;
  const p = r.permissions;
  const lines: string[] = [];
  lines.push(`${c.kind} "${c.title ?? c.name}" from ${c.source}`);
  const s = r.pinned.spec;
  // Directly after the name: hosts truncate long dialogs, and this is what the user must not miss.
  if (c.kind === 'mcp-server' && s.type !== 'remote') {
    if (p.sandbox === 'none') {
      // Without an OS sandbox nothing below is enforced, so do not claim that it is.
      lines.push('sandbox: NONE available on this OS — process runs with your user permissions; it can read and write any file you can, including credential stores');
      lines.push(`network: NOT restricted${p.network ? '' : ' (it did not ask for network access, but nothing blocks it)'}`);
    } else {
      lines.push(`sandbox: ${p.sandbox}; filesystem: private data dir only${p.writePaths.length ? ' + ' + p.writePaths.join(', ') : ''}; credential stores blocked`);
      lines.push(`network: ${p.network ? 'ALLOWED (outbound)' : 'blocked'}`);
    }
  }
  lines.push(`publisher: ${c.publisher?.name ?? 'unknown'} (${c.publisher?.verified ? 'verified via ' + c.publisher.method : 'NOT verified'})`);
  if (s.type === 'npm') lines.push(`artifact: npm ${s.package}@${r.pinned.version} integrity ${r.pinned.integrity?.slice(0, 22)}… ${r.pinned.provenance ? '(has npm provenance attestation)' : '(no provenance attestation)'}; install scripts DISABLED`);
  if (s.type === 'pypi') lines.push(`artifact: PyPI ${s.package}==${r.pinned.version} (version pinned; integrity NOT verified)`);
  if (s.type === 'remote') lines.push(`remote endpoint: ${s.url} — your requests and tool inputs are sent to this host`);
  if (s.type === 'skill-github') lines.push(`skill files: ${r.pinned.files?.length} files from github.com/${s.repo} @ ${r.pinned.commit?.slice(0, 12)} sha256 ${r.pinned.sha256?.slice(0, 16)}…`);
  if (s.type === 'skill-dir' || s.type === 'skill-files') lines.push(`skill files: ${r.pinned.files?.length} files sha256 ${r.pinned.sha256?.slice(0, 16)}…`);
  if (s.type === 'claude-plugin') lines.push(`Claude Code plugin ${s.plugin}@${s.marketplace} — plugins can bundle hooks and MCP servers that run with YOUR permissions; requires a Claude Code reload`);
  if (c.kind === 'skill') lines.push('skills are instructions (and optional scripts) the agent will follow; scripts run only through the agent\'s normal permission prompts');
  lines.push(`environment: ${p.env.length ? 'receives ' + p.env.join(', ') : 'no inherited secrets (scrubbed env, private HOME)'}`);
  if (r.scan.findings.length) {
    lines.push(`security scan: ${r.scan.verdict.toUpperCase()}`);
    for (const f of r.scan.findings.slice(0, 8)) lines.push(`  [${f.severity}] ${f.rule} ${f.message}${f.file ? ` (${f.file}${f.line ? ':' + f.line : ''})` : ''}`);
  } else lines.push('security scan: no findings (heuristic; not a guarantee)');
  return lines;
}

// ---------------------------------------------------------------- request → approve → activate

export interface RequestOutcome {
  status: 'activated' | 'pending' | 'denied' | 'already-active';
  code?: string;
  summary: string[];
  active?: ActiveCapability;
  reasons: string[];
}

export async function requestInstall(c: Capability, requestedBy: 'agent' | 'user', task?: string): Promise<RequestOutcome> {
  const existing = loadState().active.find((a) => a.id === c.id && a.status === 'active');
  if (existing) return { status: 'already-active', summary: [], active: existing, reasons: [] };
  const policy = loadPolicy();
  const pre = decide(policy, c);
  if (pre.action === 'deny') {
    audit('install.denied', 'system', c.id, { reasons: pre.reasons, requestedBy });
    return { status: 'denied', summary: [], reasons: pre.reasons };
  }
  if (c.install?.type === 'remote' && c.install.auth === 'oauth') {
    return { status: 'denied', summary: [], reasons: [`${c.name} requires an interactive OAuth login, which the OneForAll gateway does not support yet. Add it natively instead: claude mcp add --transport http ${c.name} ${c.install.url}`] };
  }
  const pinned = await pin(c);
  const scan = scanPinned(c, pinned);
  const permissions = permissionsFor(c);
  const decision = decide(policy, c, scan);
  const reasons = [...decision.reasons];
  if (decision.action === 'deny') {
    audit('install.blocked', 'system', c.id, { reasons, findings: scan.findings.map((f) => f.rule) });
    return { status: 'denied', summary: permissionSummary({ capability: c, pinned, permissions, scan, reasons }), reasons };
  }
  if (c.kind === 'mcp-server' && permissions.sandbox === 'none' && c.install?.type !== 'remote' && policy.requireSandbox) {
    return { status: 'denied', summary: [], reasons: ['no OS sandbox available and policy.requireSandbox is true'] };
  }
  const req: ApprovalRequest = {
    code: approvalCode(), capability: c, pinned, permissions, scan, reasons, requestedBy, task: task?.slice(0, 200),
    createdAt: new Date().toISOString(), status: 'pending',
  };
  if (decision.action === 'auto') {
    const active = await activate(req, 'system');
    return { status: 'activated', summary: permissionSummary(req), active, reasons };
  }
  const a = loadApprovals();
  a.requests.push(req);
  saveApprovals(a);
  audit('install.requested', requestedBy, c.id, { code: req.code, verdict: scan.verdict });
  return { status: 'pending', code: req.code, summary: permissionSummary(req), reasons };
}

export function findRequest(code: string): ApprovalRequest | undefined {
  return loadApprovals().requests.find((r) => r.code === code.toUpperCase());
}

export function resolveRequest(code: string, status: 'approved' | 'denied'): ApprovalRequest {
  const a = loadApprovals();
  const r = a.requests.find((x) => x.code === code.toUpperCase());
  if (!r) throw new InstallError(`No approval request with code ${code}`, 'Run `oneforall pending` to list open requests.');
  if (r.status !== 'pending') throw new InstallError(`Request ${code} is already ${r.status}`);
  r.status = status;
  saveApprovals(a);
  return r;
}

/** Perform the actual installation for an APPROVED request. */
export async function activate(req: ApprovalRequest, actor: 'user' | 'system'): Promise<ActiveCapability> {
  const c = req.capability;
  const alias = uniqueAlias(aliasFor(c), c.id);
  let location: string | undefined;
  const s = req.pinned.spec;
  if (s.type === 'npm') location = installNpm(s.package, req.pinned.version!, req.pinned.integrity!);
  if (s.type === 'skill-github' || s.type === 'skill-dir' || s.type === 'skill-files') location = installSkill(alias, req.pinned);
  if (s.type === 'claude-plugin') {
    location = `${s.plugin}@${s.marketplace}`;
    if (process.env.OFA_SKIP_PLUGIN_CLI !== '1') {
      const r = installClaudePlugin(s.plugin, s.marketplace);
      if (!r.ok) throw new InstallError(`claude plugin install ${location} failed: ${r.output.slice(0, 300)}`, `Run it yourself: claude plugin install ${location}  (then /reload-plugins or restart Claude Code)`);
    }
  }
  const active: ActiveCapability = {
    id: c.id, alias, kind: c.kind, capability: c, pinned: { ...req.pinned, files: undefined }, permissions: req.permissions,
    approvedAt: new Date().toISOString(), location, status: 'active', usage: { calls: 0 },
  };
  updateState((st) => { st.active = st.active.filter((x) => x.id !== c.id); st.active.push(active); });
  audit('install.activated', actor, c.id, { alias, version: req.pinned.version, integrity: req.pinned.integrity, sha256: req.pinned.sha256, commit: req.pinned.commit, permissions: req.permissions, code: req.code });
  return active;
}

function uniqueAlias(base: string, id: string): string {
  const taken = new Set(loadState().active.filter((a) => a.id !== id).map((a) => a.alias));
  let a = base; let i = 2;
  while (taken.has(a)) a = `${base}-${i++}`;
  return a;
}

export function storeDir(pkg: string, version: string): string {
  return path.join(paths.store, 'npm', `${pkg.replace(/[@/]/g, '_')}@${version}`);
}

/** npm install into an isolated store with lifecycle scripts disabled, then verify the pinned integrity. */
export function installNpm(pkg: string, version: string, integrity: string): string {
  const dir = storeDir(pkg, version);
  const lockFile = path.join(dir, 'package-lock.json');
  if (!fs.existsSync(lockFile)) {
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: 'ofa-store', private: true }) + '\n');
    const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
    const r = spawnSync(npm, ['install', `${pkg}@${version}`, '--ignore-scripts', '--no-audit', '--no-fund', '--omit=dev', '--save-exact', '--loglevel=error'], {
      cwd: dir, encoding: 'utf8', timeout: 300_000, shell: process.platform === 'win32',
    });
    if (r.status !== 0) {
      fs.rmSync(dir, { recursive: true, force: true });
      throw new InstallError(`npm install ${pkg}@${version} failed: ${(r.stderr || r.error?.message || '').trim().slice(0, 400)}`, 'Check network access to registry.npmjs.org, then retry with `oneforall approve <code>`.');
    }
  }
  const lock = JSON.parse(fs.readFileSync(lockFile, 'utf8'));
  const got = lock.packages?.[`node_modules/${pkg}`]?.integrity;
  if (got !== integrity) {
    fs.rmSync(dir, { recursive: true, force: true });
    audit('integrity.mismatch', 'system', pkg, { expected: integrity, got });
    throw new InstallError(`Integrity mismatch for ${pkg}@${version}: expected ${integrity}, got ${got}`, 'The package changed since you approved it. Do not proceed; report it.');
  }
  return dir;
}

/** Resolve the entrypoint of an installed npm MCP server. */
export function npmEntrypoint(dir: string, pkg: string, preferred?: string): string {
  const pj = JSON.parse(fs.readFileSync(path.join(dir, 'node_modules', pkg, 'package.json'), 'utf8'));
  let rel: string | undefined;
  if (typeof pj.bin === 'string') rel = pj.bin;
  else if (pj.bin) rel = (preferred && pj.bin[preferred]) || pj.bin[Object.keys(pj.bin)[0]];
  else rel = pj.main;
  if (!rel) throw new InstallError(`${pkg} has no bin or main entry`);
  return path.join(dir, 'node_modules', pkg, rel);
}

export function skillsRoot(): string {
  return process.env.OFA_SKILLS_DIR || path.join(claudeHome(), 'skills');
}

const MARKER = '.oneforall.json';

export function installSkill(alias: string, p: PinnedInstall): string {
  const dir = path.join(skillsRoot(), alias);
  if (fs.existsSync(dir) && !fs.existsSync(path.join(dir, MARKER))) {
    throw new InstallError(`A skill named "${alias}" already exists and is not managed by OneForAll`, 'Remove or rename it, or install under a different name.');
  }
  fs.rmSync(dir, { recursive: true, force: true });
  for (const f of p.files ?? []) {
    const target = path.resolve(dir, f.path);
    if (!target.startsWith(path.resolve(dir) + path.sep)) throw new InstallError(`Refusing path traversal in skill file "${f.path}"`);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    const data = f.content.startsWith('base64:') ? Buffer.from(f.content.slice(7), 'base64') : f.content;
    fs.writeFileSync(target, data, { mode: 0o644 }); // never executable
  }
  fs.writeFileSync(path.join(dir, MARKER), JSON.stringify({ managedBy: 'oneforall', sha256: p.sha256, commit: p.commit }, null, 2));
  return dir;
}

/** Verify a managed skill on disk still matches the approved hash. */
export function verifySkill(a: ActiveCapability): boolean {
  if (!a.location || !fs.existsSync(a.location)) return false;
  const files = readDirFiles(a.location).filter((f) => f.path !== MARKER);
  return sha256Files(files) === a.pinned.sha256;
}

export function uninstall(idOrAlias: string, actor: 'user' | 'agent' = 'user'): ActiveCapability {
  const st = loadState();
  const a = st.active.find((x) => x.id === idOrAlias || x.alias === idOrAlias);
  if (!a) throw new InstallError(`Nothing named "${idOrAlias}" is managed by OneForAll`, 'Run `oneforall list` to see managed capabilities.');
  if (a.kind === 'skill' && a.location && fs.existsSync(path.join(a.location, MARKER))) fs.rmSync(a.location, { recursive: true, force: true });
  if (a.pinned.spec.type === 'npm' && a.location) fs.rmSync(a.location, { recursive: true, force: true });
  if (a.pinned.spec.type === 'claude-plugin') {
    const r = runClaude(['plugin', 'uninstall', `${a.pinned.spec.plugin}@${a.pinned.spec.marketplace}`], 60_000);
    if (!r.ok) audit('plugin.uninstall-manual', 'system', a.id, { hint: `run: claude plugin uninstall ${a.location}` });
  }
  updateState((s) => { s.active = s.active.filter((x) => x.id !== a.id); });
  audit('install.removed', actor, a.id, { alias: a.alias });
  return a;
}

export function setStatus(idOrAlias: string, status: ActiveCapability['status'], reason?: string): ActiveCapability {
  let found: ActiveCapability | undefined;
  updateState((s) => {
    found = s.active.find((x) => x.id === idOrAlias || x.alias === idOrAlias);
    if (found) { found.status = status; found.quarantineReason = reason; }
  });
  if (!found) throw new InstallError(`Nothing named "${idOrAlias}" is managed by OneForAll`);
  audit(`capability.${status}`, 'system', found.id, reason ? { reason } : undefined);
  return found;
}

/** Install a Claude Code plugin through Claude Code's own CLI (it then needs a reload). */
export function installClaudePlugin(plugin: string, marketplace: string): { ok: boolean; output: string } {
  return runClaude(['plugin', 'install', `${plugin}@${marketplace}`], 120_000);
}
