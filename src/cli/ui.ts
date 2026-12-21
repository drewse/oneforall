import readline from 'node:readline';

const useColor = !process.env.NO_COLOR && process.stdout.isTTY;
const c = (code: number) => (s: string) => (useColor ? `\x1b[${code}m${s}\x1b[0m` : s);
export const bold = c(1);
export const dim = c(2);
export const red = c(31);
export const green = c(32);
export const yellow = c(33);
export const cyan = c(36);

export const ok = (s: string) => console.log(`${green('✔')} ${s}`);
export const warn = (s: string) => console.log(`${yellow('!')} ${s}`);
export const fail = (s: string) => console.error(`${red('✖')} ${s}`);
export const info = (s: string) => console.log(`${cyan('•')} ${s}`);

export function isInteractive(): boolean {
  return !!process.stdin.isTTY && !!process.stdout.isTTY;
}

/** True when we're likely being run by an AI agent's shell tool rather than a human. */
export function agentShell(): string | undefined {
  if (process.env.CLAUDECODE === '1' || process.env.CLAUDE_CODE_ENTRYPOINT) return 'Claude Code';
  if (process.env.CODEX_SANDBOX || process.env.CODEX_SANDBOX_NETWORK_DISABLED || process.env.CODEX_MANAGED_BY_NPM) return 'Codex';
  if (process.env.CURSOR_AGENT) return 'Cursor agent';
  if (process.env.GEMINI_CLI) return 'Gemini CLI';
  return undefined;
}

export async function ask(question: string): Promise<string> {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  try {
    return await new Promise((res) => rl.question(question, (a) => res(a.trim())));
  } finally {
    rl.close();
  }
}

export async function confirm(question: string, def = false): Promise<boolean> {
  if (!isInteractive()) return false;
  const a = (await ask(`${question} ${def ? '[Y/n]' : '[y/N]'} `)).toLowerCase();
  if (!a) return def;
  return a === 'y' || a === 'yes';
}

/** Read a secret without echoing it. */
export async function askSecret(question: string): Promise<string> {
  if (!isInteractive()) {
    // Allow piping: `printf %s "$TOKEN" | oneforall secret set ...`
    const chunks: Buffer[] = [];
    for await (const ch of process.stdin) chunks.push(ch as Buffer);
    return Buffer.concat(chunks).toString('utf8').trim();
  }
  process.stdout.write(question);
  return new Promise((resolve) => {
    let buf = '';
    const stdin = process.stdin;
    stdin.setRawMode(true);
    stdin.resume();
    const onData = (d: Buffer) => {
      const s = d.toString('utf8');
      for (const ch of s) {
        if (ch === '\r' || ch === '\n') { stdin.setRawMode(false); stdin.pause(); stdin.off('data', onData); process.stdout.write('\n'); resolve(buf); return; }
        if (ch === '\u0003') { process.stdout.write('\n'); process.exit(130); }
        if (ch === '\u007f') buf = buf.slice(0, -1); else buf += ch;
      }
    };
    stdin.on('data', onData);
  });
}

export function table(rows: string[][]): string {
  const strip = (s: string) => s.replace(/\x1b\[[0-9;]*m/g, '');
  const w = rows[0]?.map((_, i) => Math.max(...rows.map((r) => strip(r[i] ?? '').length))) ?? [];
  return rows.map((r) => r.map((cell, i) => cell + ' '.repeat(Math.max(0, w[i] - strip(cell).length))).join('  ')).join('\n');
}
