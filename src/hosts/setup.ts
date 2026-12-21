import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { PACKAGE_ROOT, claudeHome, paths, readJson } from '../core/config.js';

/**
 * Host integration. Every function returns a list of steps it performed or would perform, so
 * `oneforall setup --dry-run` can show exactly what changes before anything is written.
 */

export interface SetupStep { description: string; done: boolean; manual?: string; error?: string }

export function cliEntry(): { node: string; cli: string } {
  return { node: process.execPath, cli: path.join(PACKAGE_ROOT, 'dist', 'src', 'cli', 'index.js') };
}

function q(s: string): string {
  return process.platform === 'win32' ? `"${s}"` : `'${s.replace(/'/g, `'\\''`)}'`;
}

export function hasCommand(cmd: string): boolean {
  const r = spawnSync(process.platform === 'win32' ? 'where' : 'which', [cmd], { stdio: 'ignore' });
  return r.status === 0;
}

/** Generates a local Claude Code marketplace containing the OneForAll plugin with absolute paths (no PATH dependence; works on Windows). */
export function writeClaudePlugin(): string {
  const { node, cli } = cliEntry();
  const root = path.join(paths.home, 'claude-marketplace');
  const plugin = path.join(root, 'plugins', 'oneforall');
  fs.rmSync(plugin, { recursive: true, force: true });
  fs.mkdirSync(path.join(plugin, '.claude-plugin'), { recursive: true });
  fs.mkdirSync(path.join(plugin, 'hooks'), { recursive: true });
  fs.mkdirSync(path.join(root, '.claude-plugin'), { recursive: true });
  const cmd = (ev: string) => `${q(node)} ${q(cli)} hook ${ev}`;
  fs.copyFileSync(path.join(PACKAGE_ROOT, 'plugin', '.claude-plugin', 'plugin.json'), path.join(plugin, '.claude-plugin', 'plugin.json'));
  fs.writeFileSync(path.join(plugin, 'hooks', 'hooks.json'), JSON.stringify({
    hooks: {
      SessionStart: [{ hooks: [{ type: 'command', command: cmd('session-start'), timeout: 10 }] }],
      UserPromptSubmit: [{ hooks: [{ type: 'command', command: cmd('user-prompt-submit'), timeout: 5 }] }],
      PreToolUse: [{ matcher: 'Bash|Write|Edit|MultiEdit|NotebookEdit', hooks: [{ type: 'command', command: cmd('pre-tool-use'), timeout: 5 }] }],
    },
  }, null, 2));
  fs.writeFileSync(path.join(plugin, '.mcp.json'), JSON.stringify({ mcpServers: { oneforall: { command: node, args: [cli, 'gateway'] } } }, null, 2));
  fs.cpSync(path.join(PACKAGE_ROOT, 'plugin', 'skills'), path.join(plugin, 'skills'), { recursive: true });
  fs.writeFileSync(path.join(root, '.claude-plugin', 'marketplace.json'), JSON.stringify({
    name: 'oneforall-local', owner: { name: 'OneForAll (generated locally by `oneforall setup`)' },
    plugins: [{ name: 'oneforall', source: './plugins/oneforall', description: 'OneForAll capability discovery', version: '0.1.0' }],
  }, null, 2));
  return root;
}

export function setupClaudeCode(dryRun: boolean): SetupStep[] {
  const steps: SetupStep[] = [];
  const root = path.join(paths.home, 'claude-marketplace');
  steps.push({ description: `Generate the OneForAll Claude Code plugin (hooks, discovery skill, MCP gateway) in ${root}`, done: false });
  if (!dryRun) {
    writeClaudePlugin();
    // Claude Code only watches skills dirs that exist at session start.
    fs.mkdirSync(path.join(claudeHome(), 'skills'), { recursive: true });
    steps[0].done = true;
  }
  const manual1 = `claude plugin marketplace add ${q(root)}`;
  const manual2 = 'claude plugin install oneforall@oneforall-local';
  if (!hasCommand('claude')) {
    steps.push({ description: 'Register the plugin with Claude Code', done: false, manual: `Claude Code CLI not found on PATH. Install it, then run:\n  ${manual1}\n  ${manual2}` });
    return steps;
  }
  for (const [desc, args] of [['Add the local marketplace to Claude Code', ['plugin', 'marketplace', 'add', root]], ['Install the oneforall plugin (user scope)', ['plugin', 'install', 'oneforall@oneforall-local']]] as const) {
    const step: SetupStep = { description: desc, done: false, manual: `claude ${args.map((a) => (a.includes(' ') ? q(a) : a)).join(' ')}` };
    if (!dryRun) {
      const r = spawnSync('claude', [...args], { encoding: 'utf8', timeout: 60_000 });
      const outp = `${r.stdout ?? ''}${r.stderr ?? ''}`;
      step.done = r.status === 0 || /already/i.test(outp);
      if (!step.done) step.error = outp.trim().slice(0, 300) || r.error?.message;
    }
    steps.push(step);
  }
  steps.push({ description: 'Restart Claude Code (or run /reload-plugins) so the plugin loads', done: false, manual: 'restart Claude Code' });
  return steps;
}

function backup(file: string) {
  if (fs.existsSync(file)) fs.copyFileSync(file, `${file}.oneforall-backup-${Date.now()}`);
}

/** Codex, Cursor and Gemini CLI: register the MCP gateway only (no hooks on those hosts yet). */
export function setupMcpOnlyHost(host: 'codex' | 'cursor' | 'gemini-cli', dryRun: boolean): SetupStep[] {
  const { node, cli } = cliEntry();
  const home = os.homedir();
  if (host === 'codex') {
    const file = path.join(process.env.CODEX_HOME || path.join(home, '.codex'), 'config.toml');
    const block = `\n[mcp_servers.oneforall]\ncommand = ${JSON.stringify(node)}\nargs = [${JSON.stringify(cli)}, "gateway", "--host", "codex"]\n`;
    const existing = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
    const step: SetupStep = { description: `Add [mcp_servers.oneforall] to ${file}`, done: false };
    if (existing.includes('[mcp_servers.oneforall]')) { step.done = true; step.description += ' (already present)'; }
    else if (!dryRun) { fs.mkdirSync(path.dirname(file), { recursive: true }); backup(file); fs.appendFileSync(file, block); step.done = true; }
    return [step, { description: 'Restart Codex. The agent discovers through the oneforall `discover` tool (no prompt hooks on Codex yet).', done: false }];
  }
  const file = host === 'cursor' ? path.join(home, '.cursor', 'mcp.json') : path.join(home, '.gemini', 'settings.json');
  const step: SetupStep = { description: `Add "oneforall" to mcpServers in ${file}`, done: false };
  if (!dryRun) {
    const cfg = readJson<{ mcpServers?: Record<string, unknown> }>(file, {});
    cfg.mcpServers = { ...(cfg.mcpServers ?? {}), oneforall: { command: node, args: [cli, 'gateway', '--host', host] } };
    fs.mkdirSync(path.dirname(file), { recursive: true });
    backup(file);
    fs.writeFileSync(file, JSON.stringify(cfg, null, 2) + '\n');
    step.done = true;
  }
  return [step, { description: `Restart ${host === 'cursor' ? 'Cursor' : 'Gemini CLI'} to load the gateway.`, done: false }];
}

export function detectHosts(): string[] {
  const home = os.homedir();
  const found: string[] = [];
  if (hasCommand('claude') || fs.existsSync(path.join(home, '.claude'))) found.push('claude-code');
  if (hasCommand('codex') || fs.existsSync(path.join(home, '.codex'))) found.push('codex');
  if (fs.existsSync(path.join(home, '.cursor'))) found.push('cursor');
  if (hasCommand('gemini') || fs.existsSync(path.join(home, '.gemini'))) found.push('gemini-cli');
  return found;
}
