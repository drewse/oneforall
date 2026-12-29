import { spawnSync } from 'node:child_process';

/** Characters that are inert inside a double-quoted cmd.exe argument. Everything else is refused, not escaped. */
const CMD_SAFE = /^[\p{L}\p{N} _.,:;@\\/()+~=#-]*$/u;

/** Builds the cmd.exe command line, or returns undefined if an argument could be interpreted by the shell. */
export function claudeCmdLine(args: readonly string[]): string | undefined {
  if (!args.every((a) => CMD_SAFE.test(a) && !a.endsWith('\\'))) return undefined;
  return ['claude', ...args.map((a) => `"${a}"`)].join(' ');
}

/**
 * Run the `claude` CLI. On Windows an npm-installed Claude Code is a `claude.cmd` shim, which
 * Node can only start through a shell. Plugin and marketplace names are third-party data, so
 * arguments the shell could interpret are refused instead of being passed on.
 */
export function runClaude(args: readonly string[], timeout: number): { ok: boolean; output: string } {
  let r = spawnSync('claude', [...args], { encoding: 'utf8', timeout });
  if (process.platform === 'win32' && (r.error as NodeJS.ErrnoException | undefined)?.code === 'ENOENT') {
    const line = claudeCmdLine(args);
    if (!line) return { ok: false, output: 'arguments contain characters that are not safe to pass through cmd.exe' };
    r = spawnSync(line, { encoding: 'utf8', timeout, shell: true });
  }
  return { ok: r.status === 0, output: `${r.stdout ?? ''}${r.stderr ?? ''}`.trim() || r.error?.message || '' };
}
