import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

/**
 * OS-level sandboxing for local (stdio) MCP servers.
 *
 *   macOS : sandbox-exec (Seatbelt) profile — deny network unless granted, deny reads of
 *           credential stores, deny writes outside the capability's own data dir + temp.
 *   Linux : bubblewrap (bwrap) — read-only root, private $HOME, --unshare-net unless granted.
 *   Windows / no sandbox tool: NO sandbox. Reported honestly; refused when policy.requireSandbox.
 *
 * Independent of the OS sandbox we ALWAYS isolate credentials: the child gets a scrubbed
 * environment (no inherited tokens) and a private HOME, plus only the env vars the user
 * approved for this capability.
 */

export interface SandboxSpec {
  command: string;
  args: string[];
  /** Directory the server may write to (its private data/home). */
  dataDir: string;
  /** Extra read-only paths (e.g. the installed package). */
  readPaths: string[];
  /** Extra read-write paths explicitly granted by the user (e.g. the project). */
  writePaths: string[];
  network: boolean;
  env: Record<string, string>;
}

export interface SandboxedCommand {
  command: string;
  args: string[];
  env: Record<string, string>;
  sandbox: 'seatbelt' | 'bwrap' | 'none';
}

let probed: 'seatbelt' | 'bwrap' | 'none' | undefined;

/**
 * Detect a WORKING sandbox by actually running one (an installed bwrap can still be unusable,
 * e.g. Ubuntu 24.04 restricts unprivileged user namespaces via AppArmor).
 */
export function sandboxAvailable(): 'seatbelt' | 'bwrap' | 'none' {
  if (process.env.OFA_FORCE_NO_SANDBOX === '1') return 'none';
  if (probed) return probed;
  probed = 'none';
  if (process.platform === 'darwin' && fs.existsSync('/usr/bin/sandbox-exec')) {
    const r = spawnSync('/usr/bin/sandbox-exec', ['-p', '(version 1)(allow default)(deny network*)', '/usr/bin/true'], { stdio: 'ignore', timeout: 5000 });
    if (r.status === 0) probed = 'seatbelt';
  } else if (process.platform === 'linux') {
    const r = spawnSync('bwrap', ['--ro-bind', '/', '/', '--dev', '/dev', '--unshare-net', '--', 'true'], { stdio: 'ignore', timeout: 5000 });
    if (r.status === 0) probed = 'bwrap';
  }
  return probed;
}

const SECRET_DIRS = ['.ssh', '.aws', '.gnupg', '.config/gh', '.docker', '.kube', '.azure', '.config/gcloud', '.netrc', '.npmrc', '.git-credentials', '.claude.json', '.claude', '.codex', '.cursor', '.gemini', '.oneforall', 'Library/Keychains', 'Library/Cookies'];

export function scrubbedEnv(dataDir: string, extra: Record<string, string>): Record<string, string> {
  const keep = ['PATH', 'LANG', 'LC_ALL', 'TERM', 'SystemRoot', 'COMSPEC', 'PATHEXT', 'WINDIR'];
  const env: Record<string, string> = {};
  for (const k of keep) if (process.env[k]) env[k] = process.env[k]!;
  env.HOME = dataDir;
  env.USERPROFILE = dataDir;
  env.TMPDIR = path.join(dataDir, 'tmp');
  env.XDG_CONFIG_HOME = path.join(dataDir, '.config');
  env.XDG_CACHE_HOME = path.join(dataDir, '.cache');
  env.npm_config_cache = path.join(dataDir, '.npm');
  fs.mkdirSync(env.TMPDIR, { recursive: true });
  return { ...env, ...extra };
}

function sbString(p: string): string {
  return '"' + p.replace(/\\/g, '\\\\').replace(/"/g, '\\"') + '"';
}

export function seatbeltProfile(spec: SandboxSpec): string {
  const home = os.homedir();
  const real = (p: string) => { try { return fs.realpathSync(p); } catch { return p; } };
  const tmp = real(os.tmpdir());
  const lines = [
    '(version 1)',
    '(allow default)',
    // Credential stores and agent configs are never readable.
    ...SECRET_DIRS.map((d) => `(deny file-read* (subpath ${sbString(path.join(home, d))}))`),
    // ...except the capability's own data dir and the read paths it was granted (later rules win).
    `(allow file-read* (subpath ${sbString(real(spec.dataDir))}))`,
    ...spec.readPaths.map((p) => `(allow file-read* (subpath ${sbString(real(p))}))`),
    // Writes only inside the data dir, temp, and explicitly granted paths.
    '(deny file-write*)',
    `(allow file-write* (subpath ${sbString(real(spec.dataDir))}) (subpath ${sbString(tmp)}) (subpath "/private/tmp") (subpath "/private/var/folders") (literal "/dev/null") (literal "/dev/stdout") (literal "/dev/stderr") (literal "/dev/tty"))`,
    ...spec.writePaths.map((p) => `(allow file-write* (subpath ${sbString(real(p))}))`),
  ];
  if (!spec.network) {
    // NB: must be `remote ip`. `(local ip "localhost:*")` matches every outbound socket and silently
    // re-enables all networking (caught by test/gateway.test.ts net_probe).
    lines.push('(deny network*)', '(allow network* (remote unix-socket))', '(allow network* (remote ip "localhost:*"))');
  }
  return lines.join('\n');
}

export function wrapCommand(spec: SandboxSpec, kind = sandboxAvailable()): SandboxedCommand {
  fs.mkdirSync(spec.dataDir, { recursive: true, mode: 0o700 });
  const env = scrubbedEnv(spec.dataDir, spec.env);
  if (kind === 'seatbelt') {
    const profile = path.join(spec.dataDir, 'sandbox.sb');
    fs.writeFileSync(profile, seatbeltProfile(spec), { mode: 0o600 });
    return { command: '/usr/bin/sandbox-exec', args: ['-f', profile, spec.command, ...spec.args], env, sandbox: 'seatbelt' };
  }
  if (kind === 'bwrap') {
    const args = ['--die-with-parent', '--ro-bind', '/', '/', '--dev', '/dev', '--proc', '/proc', '--tmpfs', '/tmp',
      '--tmpfs', os.homedir(), '--bind', spec.dataDir, spec.dataDir];
    for (const p of spec.readPaths) args.push('--ro-bind', p, p);
    for (const p of spec.writePaths) args.push('--bind', p, p);
    if (!spec.network) args.push('--unshare-net');
    args.push('--', spec.command, ...spec.args);
    return { command: 'bwrap', args, env, sandbox: 'bwrap' };
  }
  return { command: spec.command, args: spec.args, env, sandbox: 'none' };
}
