#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { FileCache } from '../cache/cache.js';
import { claudeHome, ensureHome, loadConfig, ofaHome, paths, readJson, saveConfig } from '../core/config.js';
import { DiscoveryEngine } from '../core/engine.js';
import { CONCEPTS } from '../core/taxonomy.js';
import { formatDiscovery, Gateway, VERSION } from '../gateway/server.js';
import { runHook } from '../hosts/claude-hooks.js';
import { HOSTS } from '../hosts/hosts.js';
import { detectHosts, setupClaudeCode, setupMcpOnlyHost, type SetupStep } from '../hosts/setup.js';
import {
  activate, findRequest, InstallError, permissionSummary, requestInstall, resolveRequest, setStatus, uninstall, verifySkill,
} from '../install/installer.js';
import { loadApprovals, loadState, updateState } from '../install/state.js';
import { audit, readAudit, verifyAudit } from '../security/audit.js';
import { loadPolicy, savePolicy } from '../security/policy.js';
import { sandboxAvailable } from '../security/sandbox.js';
import { readDirFiles, scanSkillFiles } from '../security/scanner.js';
import { deleteSecrets, secretNames, setSecret } from '../security/secrets.js';
import { agentShell, ask, askSecret, bold, confirm, cyan, dim, fail, green, info, isInteractive, ok, red, table, warn, yellow } from './ui.js';

const HELP = `${bold('oneforall')} ${VERSION} — Install once. Discover everything.

${bold('Setup')}
  setup [--host <id>] [--dry-run] [--yes]   Interactive setup (claude-code | codex | cursor | gemini-cli)
  doctor                                    Diagnose the installation

${bold('Discover')}
  discover "<task>" [--external] [--json]   What would help with this task?
  explain "<task>"                          Show how the task was understood (no search)

${bold('Manage capabilities')}
  install <id>                              Request a capability yourself (you approve it here)
  pending                                   Approval requests made by your agent
  approve <code> | deny <code>              Review and decide a request
  list                                      Capabilities managed by OneForAll
  inspect <alias|id>                        Details, permissions, integrity, usage
  disable|enable <alias>                    Temporarily turn a capability off/on
  reapprove <alias>                         Accept changed tool definitions after review
  remove <alias>                            Uninstall and revoke
  secret set <alias> <NAME> | secret rm <alias>

${bold('Security & sources')}
  scan <skill-dir>                          Scan a skill for suspicious instructions
  policy [show | trust <publisher> | allow <glob> | deny <glob> | set <key> <value>]
  sources [list | enable <id> | disable <id> | add-dir <id> <path> | add-index <id> <url>]
  audit [verify]                            Show / verify the tamper-evident audit log
  history | stats                           Discovery history and hook performance
  cache clear

${bold('Internals')}
  gateway [--host <id>]                     Run the MCP gateway (stdio) — started by your agent
  hook <session-start|user-prompt-submit|pre-tool-use>   Lifecycle hook entry (reads JSON on stdin)
`;

function flag(args: string[], name: string): boolean {
  const i = args.indexOf(name);
  if (i >= 0) { args.splice(i, 1); return true; }
  return false;
}
function opt(args: string[], name: string): string | undefined {
  const i = args.indexOf(name);
  if (i >= 0 && args[i + 1]) { const v = args[i + 1]; args.splice(i, 2); return v; }
  return undefined;
}

async function readStdin(): Promise<string> {
  if (process.stdin.isTTY) return '';
  const chunks: Buffer[] = [];
  for await (const c of process.stdin) chunks.push(c as Buffer);
  return Buffer.concat(chunks).toString('utf8');
}

function requireHuman(action: string): void {
  const agent = agentShell();
  if (agent) throw new InstallError(`Refusing to ${action} from inside ${agent}'s shell.`, 'Approvals must come from you. Open your own terminal and run the same command there.');
  if (!isInteractive()) throw new InstallError(`Refusing to ${action} without an interactive terminal.`, 'Run this command yourself in a terminal.');
}

function printSteps(steps: SetupStep[]) {
  for (const s of steps) {
    if (s.error) fail(`${s.description}\n    ${dim(s.error)}${s.manual ? `\n    Run manually: ${s.manual}` : ''}`);
    else if (s.done) ok(s.description);
    else if (s.manual) warn(`${s.description}\n    ${s.manual}`);
    else info(s.description);
  }
}

async function cmdSetup(args: string[]) {
  const dry = flag(args, '--dry-run');
  const yes = flag(args, '--yes') || flag(args, '-y');
  let hosts = opt(args, '--host')?.split(',');
  ensureHome();
  console.log(bold('OneForAll setup') + dim(` (home: ${ofaHome()})`));
  if (!hosts) {
    const found = detectHosts();
    info(`Detected agents: ${found.length ? found.map((h) => HOSTS[h].displayName).join(', ') : 'none'}`);
    hosts = found.length ? found : ['claude-code'];
    if (isInteractive() && !yes) {
      const a = await ask(`Set up for which agents? [${hosts.join(',')}] `);
      if (a) hosts = a.split(',').map((s) => s.trim());
    }
  }
  const cfg = loadConfig();
  const reg = cfg.sources.find((s) => s.id === 'mcp-registry')!;
  if (isInteractive() && !yes && !dry) {
    console.log(`\n${bold('Privacy choice')}: discovery is local-first. Optionally, OneForAll can also search the official MCP Registry`);
    console.log(dim('(registry.modelcontextprotocol.io). Only generic category words (e.g. "playwright", "postgres") are sent —'));
    console.log(dim('never your prompts, code or file names. You can change this later: oneforall sources enable|disable mcp-registry'));
    reg.enabled = await confirm('Enable official MCP Registry search?', false);
  } else if (flag(args, '--enable-registry')) reg.enabled = true;
  let failed = false;
  for (const h of hosts) {
    if (!HOSTS[h] || h === 'generic') { fail(`Unknown host "${h}". Known: ${Object.keys(HOSTS).filter((x) => x !== 'generic').join(', ')}`); continue; }
    console.log(`\n${bold(HOSTS[h].displayName)}`);
    const steps = h === 'claude-code' ? setupClaudeCode(true) : setupMcpOnlyHost(h as 'codex' | 'cursor' | 'gemini-cli', true);
    if (dry) { printSteps(steps); continue; }
    if (isInteractive() && !yes) {
      for (const s of steps) console.log(`  - ${s.description}`);
      if (!(await confirm('Apply these changes?', true))) { warn('Skipped.'); continue; }
    }
    const applied = h === 'claude-code' ? setupClaudeCode(false) : setupMcpOnlyHost(h as 'codex' | 'cursor' | 'gemini-cli', false);
    printSteps(applied);
    if (applied.some((s) => s.error)) failed = true;
    for (const n of HOSTS[h].notes) console.log(dim(`  note: ${n}`));
    if (!cfg.hosts.includes(h)) cfg.hosts.push(h);
  }
  if (!dry) {
    saveConfig(cfg);
    if (!fs.existsSync(paths.policy)) savePolicy(loadPolicy());
    audit('setup', 'user', undefined, { hosts, registry: reg.enabled });
    if (failed) { console.log(`\n${red('Setup is incomplete.')} Run the commands marked "Run manually" above, then \`oneforall doctor\`.`); process.exitCode = 1; return; }
    console.log(`\n${green('Done.')} Try: ${cyan('oneforall discover "build a landing page and test it in a browser"')}`);
  }
}

async function cmdDiscover(args: string[], explainOnly = false) {
  const json = flag(args, '--json');
  const external = flag(args, '--external');
  const task = args.join(' ').trim();
  if (!task) throw new InstallError('Describe the task, e.g. oneforall discover "add Stripe checkout and e2e tests"');
  const engine = new DiscoveryEngine({});
  if (explainOnly) {
    const ctx = engine.context();
    console.log(bold('Project context') + dim(` (${ctx.cwd})`));
    console.log(`  languages: ${ctx.languages.join(', ') || '-'}; frameworks: ${ctx.frameworks.join(', ') || '-'}; stack concepts: ${ctx.stackConcepts.join(', ') || '-'}`);
    const needs = engine.analyze(task);
    console.log(bold('\nDetected needs'));
    if (!needs.length) console.log(dim('  none — OneForAll would stay silent for this prompt'));
    const min = loadConfig().hook.minConfidence;
    for (const n of needs) console.log(`  ${n.confidence >= min ? green('●') : dim('○')} ${n.label} ${dim(`(${n.concept}) ${n.confidence}`)}  ${dim(n.reasons.join('; '))}`);
    console.log(dim(`\n● = above the hook threshold (${min}); only those are suggested automatically.`));
    return;
  }
  if (external) { const cfg = engine.config; if (!cfg.sources.some((s) => s.external && s.enabled)) warn('No external source is enabled (oneforall sources enable mcp-registry). Searching local sources only.'); }
  const r = await engine.discover(task, { external: true, limit: 3 });
  if (json) { console.log(JSON.stringify(r, null, 2)); return; }
  console.log(formatDiscovery(r, 'claude-code').replace(/^Results are third-party.*\n/, ''));
  console.log(dim(`\n${Math.round(r.ms)} ms · sources: ${r.sourcesQueried.join(', ')}`));
}

async function reviewAndDecide(code: string) {
  requireHuman('approve capabilities');
  const r = findRequest(code);
  if (!r) throw new InstallError(`No request with code ${code}`, 'Run `oneforall pending`.');
  if (r.status !== 'pending') throw new InstallError(`Request ${code} is already ${r.status}.`);
  console.log(bold(`\nReview: ${r.capability.title ?? r.capability.name}`) + dim(`  (${r.capability.id})`));
  if (r.task) console.log(`${dim('agent says:')} ${r.task}`);
  for (const l of permissionSummary(r)) console.log(`  ${l.startsWith('  [critical') || l.startsWith('  [high') ? red(l) : l}`);
  if (r.scan.verdict === 'review') warn('The scan found issues that need your judgement. Read them before approving.');
  if (!(await confirm(bold('Approve and activate?')))) {
    resolveRequest(code, 'denied');
    audit('install.declined', 'user', r.capability.id, { code });
    warn('Denied. The agent will be told to continue without it.');
    return;
  }
  const req = resolveRequest(code, 'approved');
  audit('install.approved', 'user', r.capability.id, { code, via: 'cli' });
  const a = await activate(req, 'user');
  ok(`Activated ${bold(a.alias)}${a.location ? dim(` → ${a.location}`) : ''}`);
  const mode = HOSTS['claude-code'].supports[a.kind];
  if (a.kind === 'mcp-server') info(mode === 'live' ? 'A running OneForAll gateway picks this up within ~1s and announces the new tools (no restart).' : 'Restart your agent to load it.');
  if (a.kind === 'skill') info('Skill installed into your skills directory; Claude Code hot-reloads it.');
  if (a.kind === 'plugin') info('Run /reload-plugins in Claude Code (or restart) to load the plugin.');
  const missing = (a.capability.env ?? []).filter((e) => e.required && !secretNames(a.alias).includes(e.name) && !process.env[e.name]);
  for (const m of missing) warn(`Needs ${m.name}: oneforall secret set ${a.alias} ${m.name}`);
}

async function cmdInstall(args: string[]) {
  const id = args[0];
  if (!id) throw new InstallError('Usage: oneforall install <id>  (ids come from `oneforall discover`)');
  const engine = new DiscoveryEngine({});
  await engine.discover('', { concepts: CONCEPTS.map((c) => c.id), external: true, limit: 100 });
  const cap = engine.seen.get(id);
  if (!cap) throw new InstallError(`Unknown capability "${id}"`, 'Run `oneforall discover "<task>"` and copy an id from the results.');
  const out = await requestInstall(cap, 'user');
  if (out.status === 'denied') throw new InstallError(`Not allowed: ${out.reasons.join('; ')}`);
  if (out.status === 'already-active') { ok(`${id} is already active as ${out.active!.alias}`); return; }
  if (out.status === 'activated') { ok(`Activated ${out.active!.alias}`); return; }
  await reviewAndDecide(out.code!);
}

function cmdPending() {
  const p = loadApprovals().requests.filter((r) => r.status === 'pending');
  if (!p.length) { info('No pending requests.'); return; }
  console.log(table([[bold('code'), bold('capability'), bold('kind'), bold('scan'), bold('requested')],
    ...p.map((r) => [cyan(r.code), r.capability.id, r.capability.kind, r.scan.verdict === 'ok' ? green('ok') : yellow(r.scan.verdict), r.createdAt.slice(0, 16).replace('T', ' ')])]));
  console.log(dim('\nReview one with: oneforall approve <code>'));
}

function cmdList() {
  const st = loadState();
  if (!st.active.length) { info('OneForAll manages no capabilities yet. Try `oneforall discover "<task>"`.'); return; }
  console.log(table([[bold('alias'), bold('kind'), bold('status'), bold('version'), bold('calls'), bold('source id')],
    ...st.active.map((a) => [bold(a.alias), a.kind, a.status === 'active' ? green(a.status) : yellow(a.status), a.pinned.version ?? a.pinned.commit?.slice(0, 8) ?? '-', String(a.usage?.calls ?? 0), dim(a.id)])]));
}

function cmdInspect(args: string[]) {
  const a = loadState().active.find((x) => x.alias === args[0] || x.id === args[0]);
  if (!a) throw new InstallError(`Not managed: ${args[0]}`, 'Run `oneforall list`.');
  console.log(bold(a.alias) + dim(`  ${a.id}`));
  for (const l of permissionSummary({ capability: a.capability, pinned: a.pinned, permissions: a.permissions, scan: { findings: [], verdict: 'ok' }, reasons: [] }).slice(0, -1)) console.log(`  ${l}`);
  console.log(`  status: ${a.status}${a.quarantineReason ? ` (${a.quarantineReason})` : ''}; approved ${a.approvedAt}; calls ${a.usage?.calls ?? 0}${a.usage?.lastUsed ? `, last ${a.usage.lastUsed}` : ''}`);
  if (a.location) console.log(`  location: ${a.location}`);
  if (a.toolsHash) console.log(`  tool-definitions hash: ${a.toolsHash.slice(0, 16)}…`);
  if (a.kind === 'skill') console.log(`  integrity on disk: ${verifySkill(a) ? green('matches approved sha256') : red('MODIFIED since approval')}`);
  const secrets = secretNames(a.alias);
  if (secrets.length) console.log(`  secrets configured: ${secrets.join(', ')}`);
}

function cmdReapprove(args: string[]) {
  requireHuman('re-approve capabilities');
  const a = loadState().active.find((x) => x.alias === args[0]);
  if (!a) throw new InstallError(`Not managed: ${args[0]}`);
  updateState((s) => { const x = s.active.find((y) => y.alias === a.alias); if (x) { x.toolsHash = undefined; x.status = 'active'; x.quarantineReason = undefined; } });
  audit('capability.reapproved', 'user', a.id);
  ok(`${a.alias} re-enabled; its current tool definitions will be pinned on next start.`);
}

async function cmdSecret(args: string[]) {
  const [sub, alias, name] = args;
  if (sub === 'set' && alias && name) {
    requireHuman('store secrets');
    const v = await askSecret(`Value for ${name} (input hidden): `);
    if (!v) throw new InstallError('Empty value; nothing stored.');
    setSecret(alias, name, v);
    audit('secret.set', 'user', alias, { name }); // never the value
    ok(`Stored ${name} for ${alias} (0600, only passed to ${alias}).`);
  } else if (sub === 'rm' && alias) { deleteSecrets(alias); audit('secret.removed', 'user', alias); ok(`Removed secrets for ${alias}`); }
  else throw new InstallError('Usage: oneforall secret set <alias> <NAME> | oneforall secret rm <alias>');
}

function cmdScan(args: string[]) {
  const dir = path.resolve(args[0] ?? '.');
  const files = fs.statSync(dir).isDirectory() ? readDirFiles(dir) : [{ path: path.basename(dir), content: fs.readFileSync(dir, 'utf8') }];
  const r = scanSkillFiles(files);
  const colour = r.verdict === 'ok' ? green : r.verdict === 'review' ? yellow : red;
  console.log(`${bold('verdict')}: ${colour(r.verdict.toUpperCase())}  ${dim(`${files.length} file(s)`)}`);
  for (const f of r.findings) console.log(`  ${(f.severity === 'critical' || f.severity === 'high' ? red : yellow)(`[${f.severity}]`)} ${f.rule} ${f.message} ${dim(`${f.file ?? ''}${f.line ? ':' + f.line : ''}`)}${f.excerpt ? `\n      ${dim(JSON.stringify(f.excerpt))}` : ''}`);
  if (r.verdict === 'block') process.exitCode = 2;
}

function cmdPolicy(args: string[]) {
  const [sub, a, b] = args;
  const p = loadPolicy();
  if (!sub || sub === 'show') { console.log(JSON.stringify(p, null, 2)); return; }
  requireHuman('change the security policy');
  if (sub === 'trust' && a) p.trustedPublishers = [...new Set([...p.trustedPublishers, a])];
  else if (sub === 'untrust' && a) p.trustedPublishers = p.trustedPublishers.filter((x) => x !== a);
  else if (sub === 'allow' && a) p.allow = [...new Set([...p.allow, a])];
  else if (sub === 'deny' && a) p.deny = [...new Set([...p.deny, a])];
  else if (sub === 'set' && a && b !== undefined) {
    const cur = (p as unknown as Record<string, unknown>)[a];
    if (cur === undefined || typeof cur === 'object') throw new InstallError(`Unknown or non-scalar policy key "${a}"`);
    (p as unknown as Record<string, unknown>)[a] = typeof cur === 'boolean' ? b === 'true' : b;
  } else throw new InstallError('Usage: oneforall policy [show | trust <publisher> | untrust <publisher> | allow <glob> | deny <glob> | set <key> <value>]');
  savePolicy(p);
  audit('policy.changed', 'user', undefined, { sub, a, b });
  ok('Policy updated.');
}

function cmdSources(args: string[]) {
  const [sub, id, val] = args;
  const cfg = loadConfig();
  if (!sub || sub === 'list') {
    console.log(table([[bold('id'), bold('type'), bold('enabled'), bold('network')], ...cfg.sources.map((s) => [s.id, s.type, s.enabled ? green('yes') : dim('no'), s.external ? yellow('external') : 'local'])]));
    return;
  }
  if ((sub === 'enable' || sub === 'disable') && id) {
    const s = cfg.sources.find((x) => x.id === id);
    if (!s) throw new InstallError(`Unknown source ${id}`);
    s.enabled = sub === 'enable';
  } else if (sub === 'add-dir' && id && val) cfg.sources.push({ id, type: 'skills-dir', enabled: true, path: path.resolve(val) });
  else if (sub === 'add-index' && id && val) cfg.sources.push({ id, type: 'json-index', enabled: true, url: val, external: /^https?:/.test(val) });
  else throw new InstallError('Usage: oneforall sources [list | enable <id> | disable <id> | add-dir <id> <path> | add-index <id> <url-or-file>]');
  saveConfig(cfg);
  audit('sources.changed', 'user', undefined, { sub, id });
  ok('Sources updated.');
}

function cmdAudit(args: string[]) {
  if (args[0] === 'verify') {
    const v = verifyAudit();
    if (v.ok) ok(`Audit log intact (${v.entries} entries, hash chain verified).`);
    else { fail(`Audit log chain broken at entry ${v.brokenAt} of ${v.entries}.`); process.exitCode = 1; }
    return;
  }
  for (const e of readAudit().slice(-40)) console.log(`${dim(e.ts.replace('T', ' ').slice(0, 19))} ${e.actor.padEnd(6)} ${bold(e.event)} ${e.capability ?? ''} ${dim(e.details ? JSON.stringify(e.details).slice(0, 120) : '')}`);
}

function cmdStats() {
  const lines = (() => { try { return fs.readFileSync(paths.metrics, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)); } catch { return []; } })();
  const hook = lines.filter((l) => l.hook === 'UserPromptSubmit' && typeof l.ms === 'number');
  if (!hook.length) { info('No hook metrics yet.'); return; }
  const ms = hook.map((h) => h.ms).sort((a, b) => a - b);
  const p = (q: number) => ms[Math.min(ms.length - 1, Math.floor(q * ms.length))];
  const injected = hook.filter((h) => h.injectedChars > 0);
  console.log(`prompts seen: ${hook.length}; suggestions injected: ${injected.length} (${Math.round((100 * injected.length) / hook.length)}%)`);
  console.log(`hook latency (in-process): p50 ${p(0.5)} ms, p95 ${p(0.95)} ms`);
  console.log(`tokens injected (≈chars/4): total ${Math.round(injected.reduce((s, h) => s + h.injectedChars, 0) / 4)}, avg per injection ${injected.length ? Math.round(injected.reduce((s, h) => s + h.injectedChars, 0) / 4 / injected.length) : 0}`);
}

function cmdHistory() {
  const lines = (() => { try { return fs.readFileSync(paths.history, 'utf8').split('\n').filter(Boolean).slice(-30).map((l) => JSON.parse(l)); } catch { return []; } })();
  if (!lines.length) { info('No discovery history yet.'); return; }
  for (const h of lines) console.log(`${dim(String(h.ts).replace('T', ' ').slice(0, 19))} ${h.concepts.join(', ')} → ${(h.top as (string | null)[]).filter(Boolean).join(', ') || dim('nothing')} ${dim(`${h.ms}ms`)}`);
}

async function cmdDoctor() {
  let problems = 0;
  const check = (label: string, good: boolean, detail: string, fix?: string) => {
    if (good) ok(`${label}: ${detail}`); else { problems++; fail(`${label}: ${detail}${fix ? `\n    fix: ${fix}` : ''}`); }
  };
  const [major] = process.versions.node.split('.').map(Number);
  check('node', major >= 20, process.versions.node, 'Install Node.js 20 or newer');
  check('home', fs.existsSync(paths.home), paths.home, 'oneforall setup');
  const cfg = loadConfig();
  check('config', true, `hosts: ${cfg.hosts.join(', ') || 'none'}; sources: ${cfg.sources.filter((s) => s.enabled).map((s) => s.id).join(', ')}`);
  const sb = sandboxAvailable();
  const policy = loadPolicy();
  check('sandbox', sb !== 'none' || !policy.requireSandbox, sb === 'none' ? 'no OS sandbox available' : sb, process.platform === 'linux' ? 'install bubblewrap (apt install bubblewrap); on Ubuntu 24.04+ unprivileged user namespaces may also need enabling (see docs/compatibility.md)' : 'set policy requireSandbox false to allow unsandboxed servers (not recommended)');
  if (cfg.hosts.includes('claude-code') || fs.existsSync(path.join(paths.home, 'claude-marketplace'))) {
    const pluginDir = path.join(paths.home, 'claude-marketplace', 'plugins', 'oneforall');
    check('claude plugin', fs.existsSync(path.join(pluginDir, 'hooks', 'hooks.json')), pluginDir, 'oneforall setup --host claude-code');
    const registered = Object.keys(readJson<{ plugins?: Record<string, unknown> }>(path.join(claudeHome(), 'plugins', 'installed_plugins.json'), {}).plugins ?? {}).find((k) => k.startsWith('oneforall@'));
    check('claude plugin registered', !!registered, registered ?? 'not installed in Claude Code', 'oneforall setup --host claude-code (or: claude plugin install oneforall@oneforall-local)');
    try {
      const hooks = readJson<{ hooks: Record<string, { hooks: { command: string }[] }[]> }>(path.join(pluginDir, 'hooks', 'hooks.json'), { hooks: {} });
      const cmd = hooks.hooks.UserPromptSubmit?.[0]?.hooks[0]?.command ?? '';
      const cli = /'([^']+index\.js)'|"([^"]+index\.js)"/.exec(cmd);
      const target = cli?.[1] ?? cli?.[2];
      check('hook target', !!target && fs.existsSync(target), target ?? 'not found', 'Re-run `oneforall setup` after moving or reinstalling OneForAll');
    } catch { /* reported above */ }
  }
  // End-to-end hook self-test (in-process).
  const t0 = performance.now();
  const out = await runHook('user-prompt-submit', JSON.stringify({ session_id: `doctor-${Date.now()}`, prompt: 'write end-to-end playwright tests for the login page', cwd: process.cwd() }));
  check('hook self-test', true, `${out ? 'suggestion produced' : 'no suggestion (capability already installed?)'} in ${Math.round(performance.now() - t0)} ms`);
  const v = verifyAudit();
  check('audit log', v.ok, v.ok ? `${v.entries} entries, chain intact` : `chain broken at entry ${v.brokenAt}`, 'Inspect ~/.oneforall/audit.jsonl; something modified it');
  for (const a of loadState().active) {
    if (a.kind === 'skill') check(`skill ${a.alias}`, verifySkill(a), verifySkill(a) ? 'integrity ok' : 'files changed since approval', `oneforall remove ${a.alias} && reinstall`);
    if (a.kind === 'mcp-server' && a.pinned.spec.type === 'npm') check(`server ${a.alias}`, !!a.location && fs.existsSync(a.location), a.location ?? 'missing', `oneforall remove ${a.alias} and install again`);
    if (a.status === 'quarantined') check(`quarantine ${a.alias}`, false, a.quarantineReason ?? '', `oneforall inspect ${a.alias}; then oneforall reapprove ${a.alias} or remove it`);
  }
  if (cfg.sources.find((s) => s.id === 'mcp-registry')?.enabled) {
    try {
      const t = performance.now();
      const res = await fetch('https://registry.modelcontextprotocol.io/v0/servers?limit=1', { signal: AbortSignal.timeout(4000) });
      check('mcp registry', res.ok, `HTTP ${res.status} in ${Math.round(performance.now() - t)} ms`);
    } catch (e) { check('mcp registry', false, (e as Error).message, 'Check network/proxy; discovery falls back to cached and local results'); }
  }
  console.log(problems ? `\n${red(`${problems} problem(s) found.`)}` : `\n${green('Everything looks good.')}`);
  if (problems) process.exitCode = 1;
}

async function main() {
  const [cmd, ...args] = process.argv.slice(2);
  switch (cmd) {
    case undefined: case 'help': case '--help': case '-h': console.log(HELP); return;
    case 'version': case '--version': case '-v': console.log(VERSION); return;
    case 'hook': { process.stdout.write(await runHook(args[0] ?? '', await readStdin())); return; }
    case 'gateway': { await new Gateway({ host: opt(args, '--host') ?? 'claude-code' }).start(); return; }
    case 'setup': return cmdSetup(args);
    case 'discover': return cmdDiscover(args);
    case 'explain': return cmdDiscover(args, true);
    case 'install': return cmdInstall(args);
    case 'pending': return cmdPending();
    case 'approve': if (!args[0]) throw new InstallError('Usage: oneforall approve <code>'); return reviewAndDecide(args[0]);
    case 'deny': { const r = resolveRequest(args[0] ?? '', 'denied'); audit('install.declined', 'user', r.capability.id, { code: r.code }); ok('Denied.'); return; }
    case 'list': case 'ls': return cmdList();
    case 'inspect': return cmdInspect(args);
    case 'disable': setStatus(args[0], 'disabled', 'disabled by user'); ok(`Disabled ${args[0]}`); return;
    case 'enable': requireHuman('enable capabilities'); setStatus(args[0], 'active'); ok(`Enabled ${args[0]}`); return;
    case 'reapprove': return cmdReapprove(args);
    case 'remove': case 'uninstall': { const a = uninstall(args[0] ?? '', 'user'); deleteSecrets(a.alias); ok(`Removed ${a.alias} and revoked its secrets.`); return; }
    case 'secret': return cmdSecret(args);
    case 'scan': return cmdScan(args);
    case 'policy': return cmdPolicy(args);
    case 'sources': return cmdSources(args);
    case 'audit': return cmdAudit(args);
    case 'stats': return cmdStats();
    case 'history': return cmdHistory();
    case 'cache': if (args[0] === 'clear') { ok(`Cleared ${new FileCache().clear()} cache entries.`); return; } break;
    case 'doctor': return cmdDoctor();
  }
  throw new InstallError(`Unknown command "${cmd}"`, 'Run `oneforall help`.');
}

main().catch((e: Error & { hint?: string }) => {
  fail(e.message);
  if (e.hint) console.error(`  ${dim(e.hint)}`);
  if (process.env.OFA_DEBUG) console.error(e.stack);
  process.exitCode = 1;
});
