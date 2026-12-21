import crypto from 'node:crypto';
import path from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import type { Tool } from '@modelcontextprotocol/sdk/types.js';
import { paths } from '../core/config.js';
import { npmEntrypoint } from '../install/installer.js';
import type { ActiveCapability } from '../install/state.js';
import { readSecrets } from '../security/secrets.js';
import { wrapCommand } from '../security/sandbox.js';
import { scanText, verdictOf, sanitize, type Finding } from '../security/scanner.js';

export interface ProxiedTool {
  exposedName: string;
  originalName: string;
  alias: string;
  tool: Tool;
}

/** Stable hash of a server's tool surface, used to detect post-approval changes ("rug pulls"). */
export function toolsHash(tools: Tool[]): string {
  const norm = [...tools].sort((a, b) => a.name.localeCompare(b.name)).map((t) => [t.name, t.description ?? '', JSON.stringify(t.inputSchema ?? {})]);
  return crypto.createHash('sha256').update(JSON.stringify(norm)).digest('hex');
}

// Claude tool names are limited to 64 chars; the longest prefix we may get is "mcp__plugin_oneforall_oneforall__" (33).
const MAX_NAME = 64 - 33;

export function exposedName(alias: string, tool: string): string {
  const n = `${alias}__${tool}`.replace(/[^a-zA-Z0-9_-]/g, '_');
  if (n.length <= MAX_NAME) return n;
  const h = crypto.createHash('sha1').update(n).digest('hex').slice(0, 6);
  return `${n.slice(0, MAX_NAME - 7)}_${h}`;
}

export class Downstream {
  client?: Client;
  tools: ProxiedTool[] = [];
  blocked: { tool: string; findings: Finding[] }[] = [];
  sandbox: string = 'n/a';
  error?: string;
  hash?: string;

  constructor(readonly active: ActiveCapability, private onClose: (d: Downstream) => void) {}

  async connect(timeoutMs = 30_000): Promise<void> {
    const a = this.active;
    const spec = a.pinned.spec;
    const client = new Client({ name: 'oneforall-gateway', version: '0.1.0' });
    const secrets = readSecrets(a.alias);
    if (spec.type === 'npm') {
      const entry = npmEntrypoint(a.location!, spec.package, spec.bin);
      const env: Record<string, string> = {};
      for (const name of a.permissions.env) {
        const v = secrets[name] ?? process.env[name];
        if (v !== undefined) env[name] = v;
      }
      const dataDir = path.join(paths.store, 'data', a.alias);
      const wrapped = wrapCommand({
        command: process.execPath, args: [entry, ...(spec.args ?? [])], dataDir,
        readPaths: [a.location!, path.dirname(path.dirname(process.execPath))], writePaths: a.permissions.writePaths,
        network: a.permissions.network, env,
      });
      this.sandbox = wrapped.sandbox;
      const transport = new StdioClientTransport({ command: wrapped.command, args: wrapped.args, env: wrapped.env, stderr: 'pipe', cwd: dataDir });
      transport.onclose = () => this.onClose(this);
      let stderrTail = '';
      transport.stderr?.on('data', (d: Buffer) => { stderrTail = (stderrTail + d.toString('utf8')).slice(-1500); });
      try {
        await withTimeout(client.connect(transport), timeoutMs, `${a.alias} did not start`);
      } catch (e) {
        const tail = stderrTail.trim().split('\n').filter((l) => l.trim()).slice(-6).join(' | ').slice(0, 600);
        throw new Error(`${(e as Error).message}${tail ? ` — server said: ${tail}` : ''}`);
      }
    } else if (spec.type === 'remote') {
      const headers: Record<string, string> = {};
      for (const h of spec.headers ?? []) if (secrets[h.name]) headers[h.name] = secrets[h.name];
      const transport = new StreamableHTTPClientTransport(new URL(spec.url), { requestInit: { headers } });
      transport.onclose = () => this.onClose(this);
      await withTimeout(client.connect(transport), timeoutMs, `${a.alias} remote did not respond`);
    } else {
      throw new Error(`${a.alias} is not an MCP server`);
    }
    this.client = client;
    const listed: Tool[] = [];
    let cursor: string | undefined;
    do {
      const r = await client.listTools(cursor ? { cursor } : undefined);
      listed.push(...r.tools);
      cursor = r.nextCursor;
    } while (cursor && listed.length < 500);
    this.hash = toolsHash(listed);
    this.tools = [];
    this.blocked = [];
    for (const t of listed) {
      const findings = scanText(`${t.name}\n${t.description ?? ''}\n${JSON.stringify(t.inputSchema ?? {})}`, 'tool');
      if (verdictOf(findings) === 'block') { this.blocked.push({ tool: t.name, findings }); continue; }
      const desc = `[third-party tool via OneForAll: ${a.alias}] ${sanitize(t.description, 1000)}`;
      this.tools.push({ exposedName: exposedName(a.alias, t.name), originalName: t.name, alias: a.alias, tool: { ...t, description: desc } });
    }
  }

  async close(): Promise<void> {
    try { await this.client?.close(); } catch { /* ignore */ }
  }
}

async function withTimeout<T>(p: Promise<T>, ms: number, msg: string): Promise<T> {
  let t: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([p, new Promise<T>((_, rej) => { t = setTimeout(() => rej(new Error(`${msg} within ${ms / 1000}s`)), ms); })]);
  } finally { clearTimeout(t); }
}
