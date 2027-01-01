import fs from 'node:fs';
import path from 'node:path';
import { loadConfig, ofaHome, paths, readJson, writeJson } from '../core/config.js';
import { DiscoveryEngine } from '../core/engine.js';
import { loadApprovals, loadState } from '../install/state.js';
import { sanitize } from '../security/scanner.js';

/**
 * Claude Code lifecycle hook handlers. Contract: read one JSON object on stdin, write a JSON
 * object (or nothing) on stdout, exit 0. Hooks must be fast and must never break the session:
 * every handler swallows its own errors.
 */

interface HookInput { session_id?: string; cwd?: string; prompt?: string; tool_name?: string; tool_input?: Record<string, unknown>; source?: string }

interface SessionState { suggested: string[]; prompts: number; at: number }

function sessionFile(id: string): string {
  return path.join(paths.sessions, `${id.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 80) || 'default'}.json`);
}

function metric(entry: Record<string, unknown>) {
  try { fs.appendFileSync(paths.metrics, JSON.stringify({ ts: Date.now(), ...entry }) + '\n', { mode: 0o600 }); } catch { /* best-effort */ }
}

export async function onSessionStart(input: HookInput): Promise<object | undefined> {
  const id = input.session_id ?? 'default';
  fs.mkdirSync(paths.sessions, { recursive: true, mode: 0o700 });
  if (input.source !== 'resume' && input.source !== 'compact') writeJson(sessionFile(id), { suggested: [], prompts: 0, at: Date.now() } satisfies SessionState);
  // Housekeeping: drop session files older than 7 days.
  try {
    for (const f of fs.readdirSync(paths.sessions)) {
      const p = path.join(paths.sessions, f);
      if (Date.now() - fs.statSync(p).mtimeMs > 7 * 86400_000) fs.rmSync(p);
    }
  } catch { /* ignore */ }
  const notes: string[] = [];
  const pending = loadApprovals().requests.filter((r) => r.status === 'pending').length;
  const quarantined = loadState().active.filter((a) => a.status === 'quarantined');
  if (pending) notes.push(`${pending} OneForAll capability request(s) await the user's approval (user runs \`oneforall pending\`).`);
  for (const q of quarantined) notes.push(`OneForAll quarantined "${q.alias}": ${q.quarantineReason}. Do not use it.`);
  if (!notes.length) return undefined; // zero tokens in the common case
  return { hookSpecificOutput: { hookEventName: 'SessionStart', additionalContext: notes.join('\n') } };
}

/**
 * Runs on every user prompt. Local-only (no network), bounded work, and silent unless there is
 * a confident, NEW, uncovered capability gap. This is what keeps OneForAll from wasting tokens.
 */
export async function onUserPromptSubmit(input: HookInput): Promise<object | undefined> {
  const t0 = performance.now();
  const cfg = loadConfig();
  if (!cfg.hook.enabled || !input.prompt) return undefined;
  const id = input.session_id ?? 'default';
  const sess = readJson<SessionState>(sessionFile(id), { suggested: [], prompts: 0, at: Date.now() });
  sess.prompts++;
  const engine = new DiscoveryEngine({ cwd: input.cwd, config: cfg });
  const res = await engine.discover(input.prompt, { external: false, minConfidence: cfg.hook.minConfidence, limit: 1 });
  const fresh = res.results.filter((r) => !r.coveredBy && r.candidates.length && !sess.suggested.includes(r.need.concept)).slice(0, 3);
  let out: object | undefined;
  let chars = 0;
  if (fresh.length) {
    const lines = ['[OneForAll] Capabilities that may help with this request (not installed; activation needs the user\'s approval):'];
    for (const r of fresh) {
      const c = r.candidates[0].capability;
      lines.push(`- ${r.need.label}: ${c.id} (${c.kind}, ${sanitize(c.title ?? c.name, 50)})`);
    }
    lines.push('If one would clearly improve the result, call the OneForAll `activate` tool with its id (or `discover` for alternatives). Otherwise ignore this note.');
    let ctx = lines.join('\n');
    if (ctx.length > cfg.hook.maxChars) ctx = ctx.slice(0, cfg.hook.maxChars - 1) + '…';
    chars = ctx.length;
    sess.suggested.push(...fresh.map((r) => r.need.concept));
    out = { hookSpecificOutput: { hookEventName: 'UserPromptSubmit', additionalContext: ctx } };
  }
  writeJson(sessionFile(id), sess);
  metric({ hook: 'UserPromptSubmit', ms: Math.round((performance.now() - t0) * 10) / 10, needs: res.needs.length, injectedChars: chars });
  return out;
}

const APPROVAL_CMD = /\b(oneforall|ofa)(\.(?:js|cmd|ps1))?["']?\s+(approve|reapprove|trust|policy|secret|enable)\b|\bdist\/src\/cli\/index\.js\s+(approve|reapprove|trust|policy|secret|enable)\b/i;

/** PowerShell cmdlets and aliases that write, move or delete (PowerShell is case-insensitive). */
const PS_WRITE = /\b(?:(?:Set|Add|Clear)-Content|Out-File|Tee-Object|(?:Remove|Move|Copy|Rename|New|Set)-Item|Set-Acl|icacls|del|erase|ri|mi|ci|ni|sc|ac|clc|move|copy|ren|WriteAll\w+)\b/i;

/** Redirects that only discard output or merge streams. The lookahead keeps real files such as `>/dev/nullx` or `>&1x` out. */
const BASH_DISCARD = /[\d&]?>{1,2}[ \t]*\/dev\/null(?=$|[\s;|&)])|\d?>&\d(?=$|[\s;|&)])/g;
/** `$null` is a constant in PowerShell, but an ordinary variable in Bash. */
const PS_DISCARD = /[\d*]?>{1,2}[ \t]*\$null(?=$|[\s;|&)])|[\d*]>&1(?=$|[\s;|&)])/gi;

/**
 * PreToolUse guard: the agent must not approve its own capability requests or edit OneForAll's
 * policy, state or secrets. (Defense in depth: the CLI itself also refuses approvals from
 * non-interactive / agent shells.)
 */
export async function onPreToolUse(input: HookInput): Promise<object | undefined> {
  const deny = (reason: string) => ({ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: reason } });
  const ti = input.tool_input ?? {};
  const home = path.resolve(ofaHome());
  if (input.tool_name === 'Bash' || input.tool_name === 'PowerShell') {
    const cmd = String(ti.command ?? '');
    if (APPROVAL_CMD.test(cmd)) return deny('OneForAll approvals and policy changes must be made by the user in their own terminal, not by the agent.');
    const lower = cmd.toLowerCase();
    const touchesState = cmd.includes(home) || lower.includes('.oneforall') || (process.platform === 'win32' && lower.includes(home.toLowerCase()));
    const effective = cmd.replace(input.tool_name === 'PowerShell' ? PS_DISCARD : BASH_DISCARD, ' ');
    const writes = /(>|\brm\b|\bmv\b|\bcp\b|\bsed\b|\btee\b|\bchmod\b|\bln\b|\bpython|\bnode\b)/.test(effective) || (input.tool_name === 'PowerShell' && PS_WRITE.test(cmd));
    if (touchesState && writes) return deny('The agent may not modify OneForAll state (~/.oneforall).');
  }
  if (['Write', 'Edit', 'MultiEdit', 'NotebookEdit'].includes(input.tool_name ?? '')) {
    const fp = String(ti.file_path ?? ti.notebook_path ?? '');
    if (fp && path.resolve(fp).startsWith(home + path.sep)) return deny('The agent may not modify OneForAll state (~/.oneforall).');
  }
  return undefined;
}

export async function runHook(event: string, stdin: string): Promise<string> {
  let input: HookInput = {};
  try { input = stdin.trim() ? JSON.parse(stdin) : {}; } catch { return ''; }
  try {
    const handler = { 'session-start': onSessionStart, 'user-prompt-submit': onUserPromptSubmit, 'pre-tool-use': onPreToolUse }[event];
    if (!handler) return '';
    const out = await handler(input);
    return out ? JSON.stringify(out) : '';
  } catch (e) {
    metric({ hook: event, error: (e as Error).message });
    return ''; // never break the user's session
  }
}
