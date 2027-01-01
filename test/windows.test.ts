import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { isolate } from './helpers.js';
import { claudeCmdLine } from '../src/core/claude-cli.js';
import { ofaHome } from '../src/core/config.js';
import { approvalMessage } from '../src/gateway/server.js';
import { onPreToolUse } from '../src/hosts/claude-hooks.js';
import { setupClaudeCode, writeClaudePlugin } from '../src/hosts/setup.js';
import { extractTgz, permissionSummary } from '../src/install/installer.js';
import { scrubbedEnv } from '../src/security/sandbox.js';

// Regressions found by running OneForAll inside Claude Code 2.1.358 on Windows 11.
const env = isolate('windows');

test('hooks: PreToolUse guards the PowerShell tool as well as Bash', async () => {
  const denied = async (command: string) => !!(await onPreToolUse({ tool_name: 'PowerShell', tool_input: { command } }));
  assert.ok(await denied('oneforall approve K7QX2M'));
  assert.ok(await denied('& oneforall.cmd approve K7QX2M'));
  assert.ok(await denied('OneForAll policy set autoApproveTrusted true'));
  assert.ok(await denied('Set-Content $HOME\\.oneforall\\policy.json "{}"'));
  assert.ok(await denied(`remove-item "${path.join(ofaHome(), 'state.json')}"`));
  assert.ok(!(await denied('Get-Content $HOME\\.oneforall\\config.json')));
  assert.ok(!(await denied('oneforall discover "x"')));
  assert.ok(!(await denied('npm test')));
});

test('hooks: discarding output is not a write, but every other redirect still is', async () => {
  const denied = async (tool_name: string, command: string) => !!(await onPreToolUse({ tool_name, tool_input: { command } }));
  for (const c of ['cat ~/.oneforall/state.json 2>/dev/null', 'ls ~/.oneforall >/dev/null 2>&1', 'ls ~/.oneforall &> /dev/null; echo ok']) assert.ok(!(await denied('Bash', c)), c);
  for (const c of ['Get-Content $HOME\\.oneforall\\state.json 2>$null', 'Get-ChildItem $HOME\\.oneforall *> $null']) assert.ok(!(await denied('PowerShell', c)), c);
  for (const c of [
    'echo {} 2>/dev/null > ~/.oneforall/policy.json',
    'echo {} >~/.oneforall/policy.json 2>&1',
    'rm ~/.oneforall/state.json 2>/dev/null',
    'echo {} >/dev/null/../../root/.oneforall/policy.json',
    'null=~/.oneforall/policy.json; echo {} >$null',
    'cd ~/.oneforall; echo x >&1x',
  ]) assert.ok(await denied('Bash', c), c);
  for (const c of [
    '"{}" > $HOME\\.oneforall\\policy.json 2>$null',
    'Remove-Item $HOME\\.oneforall\\state.json 2>$null',
    'cd $HOME\\.oneforall; "{}" > $nullx',
  ]) assert.ok(await denied('PowerShell', c), c);
});

test('hooks: both the generated and the bundled plugin match the PowerShell tool', () => {
  const generated = path.join(writeClaudePlugin(), 'plugins', 'oneforall', 'hooks', 'hooks.json');
  for (const f of [generated, path.join('plugin', 'hooks', 'hooks.json')]) {
    const { hooks } = JSON.parse(fs.readFileSync(f, 'utf8'));
    assert.ok(hooks.PreToolUse[0].matcher.split('|').includes('PowerShell'), f);
  }
});

test('claude CLI: arguments that cmd.exe could interpret are refused', () => {
  assert.equal(claudeCmdLine(['plugin', 'install', 'a@b']), 'claude "plugin" "install" "a@b"');
  assert.ok(claudeCmdLine(['plugin', 'marketplace', 'add', 'C:\\Users\\Zoë Smith\\.oneforall\\claude-marketplace']));
  for (const bad of ['x&calc', 'x|y', '%PATH%', 'a"b', 'a^b', 'a>b', 'a\nb', '!x!', 'trailing\\']) assert.equal(claudeCmdLine(['plugin', 'install', bad]), undefined, bad);
});

test('setup: finds an npm-installed claude.cmd on Windows', { skip: process.platform !== 'win32' }, () => {
  const bin = path.join(env.root, 'fake bin');
  fs.mkdirSync(bin, { recursive: true });
  fs.writeFileSync(path.join(bin, 'claude.cmd'), '@echo off\r\necho %*>>"%~dp0calls.txt"\r\n');
  const key = Object.keys(process.env).find((k) => k.toLowerCase() === 'path')!;
  const saved = process.env[key];
  process.env[key] = `${bin};${process.env.SystemRoot}\\System32`;
  try {
    const steps = setupClaudeCode(false);
    assert.deepEqual(steps.filter((s) => s.error), []);
    assert.match(fs.readFileSync(path.join(bin, 'calls.txt'), 'utf8'), /"plugin" "marketplace" "add"[\s\S]*"oneforall@oneforall-local"/);
  } finally { process.env[key] = saved; }
});

test('installer: extracts archives with whichever tar is on PATH', () => {
  const dir = path.join(env.root, 'tgz');
  fs.mkdirSync(path.join(dir, 'src', 'skill'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'x'));
  fs.writeFileSync(path.join(dir, 'src', 'skill', 'SKILL.md'), 'hello');
  assert.equal(spawnSync('tar', ['-czf', 'repo.tgz', 'src'], { cwd: dir }).status, 0);
  extractTgz(path.resolve(dir), 'repo.tgz', 'x');
  assert.equal(fs.readFileSync(path.join(dir, 'x', 'src', 'skill', 'SKILL.md'), 'utf8'), 'hello');
});

test('sandbox: private profile is usable by Chrome on Windows, and TEMP stays private', { skip: process.platform !== 'win32' }, () => {
  const data = path.join(env.root, 'data');
  const e = scrubbedEnv(data, {});
  assert.ok(fs.existsSync(path.join(data, 'AppData', 'Local')));
  assert.equal(e.TEMP, path.join(data, 'tmp'));
  assert.equal(e.TMP, e.TEMP);
});

test('approval summary: claims no file or network protection when there is no sandbox', () => {
  const summary = (sandbox: 'none' | 'seatbelt') => permissionSummary({
    capability: { id: 'x:y', kind: 'mcp-server', name: 'y', description: '', tags: [], source: 'x' },
    pinned: { spec: { type: 'npm', package: 'y' }, version: '1.0.0', integrity: 'sha512-x' },
    permissions: { network: false, env: [], writePaths: [], sandbox }, scan: { findings: [], verdict: 'ok' }, reasons: [],
  }).join('\n');
  assert.doesNotMatch(summary('none'), /credential stores blocked|private data dir only|network: blocked/);
  assert.match(summary('none'), /NONE available/);
  assert.match(summary('seatbelt'), /credential stores blocked[\s\S]*network: blocked/);
  // Claude Code cuts the dialog off after about three lines.
  for (const sb of ['none', 'seatbelt'] as const) {
    const top = approvalMessage(summary(sb).split('\n'), 'test').split('\n');
    assert.match(top[0], /activate mcp-server "y" from x$/);
    assert.match(top[1], /^sandbox: /);
    assert.match(top[2], /^network: /);
  }
});

test('approval dialog: the heading shows a scan verdict, and a title cannot push lines out of view', () => {
  const lines = approvalMessage(['mcp-server "a\n\n\nb" from x', 'sandbox: NONE', 'security scan: REVIEW']).split('\n');
  assert.equal(lines[0], 'OneForAll: the agent wants to activate [security scan: REVIEW] mcp-server "a b" from x');
  assert.equal(lines[1], 'sandbox: NONE');
});
