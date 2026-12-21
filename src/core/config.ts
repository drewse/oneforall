import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** Root of the installed package (contains catalog/, rules/, plugin/). */
export const PACKAGE_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');

export function ofaHome(): string {
  return process.env.OFA_HOME || path.join(os.homedir(), '.oneforall');
}

export function claudeHome(): string {
  return process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude');
}

/** Claude Code keeps user-scope MCP servers in ~/.claude.json (or $CLAUDE_CONFIG_DIR/.claude.json). */
export function claudeJsonPath(): string {
  return process.env.CLAUDE_CONFIG_DIR
    ? path.join(process.env.CLAUDE_CONFIG_DIR, '.claude.json')
    : path.join(os.homedir(), '.claude.json');
}

export const paths = {
  get home() { return ofaHome(); },
  get config() { return path.join(ofaHome(), 'config.json'); },
  get policy() { return path.join(ofaHome(), 'policy.json'); },
  get cache() { return path.join(ofaHome(), 'cache'); },
  get store() { return path.join(ofaHome(), 'store'); },
  get state() { return path.join(ofaHome(), 'state.json'); },
  get approvals() { return path.join(ofaHome(), 'approvals.json'); },
  get audit() { return path.join(ofaHome(), 'audit.jsonl'); },
  get history() { return path.join(ofaHome(), 'history.jsonl'); },
  get sessions() { return path.join(ofaHome(), 'sessions'); },
  get metrics() { return path.join(ofaHome(), 'metrics.jsonl'); },
};

export interface SourceConfig {
  id: string;
  type: 'catalog' | 'claude-local' | 'mcp-registry' | 'skills-dir' | 'json-index';
  enabled: boolean;
  /** External sources receive network queries; they must be explicitly enabled by the user. */
  external?: boolean;
  url?: string;
  path?: string;
  ttlSeconds?: number;
}

export interface OfaConfig {
  version: 1;
  /** Hosts OneForAll was set up for. */
  hosts: string[];
  sources: SourceConfig[];
  hook: {
    /** Inject suggestions at prompt time. */
    enabled: boolean;
    /** Minimum need confidence before anything is injected. */
    minConfidence: number;
    /** Hard cap on injected characters per prompt (~4 chars per token). */
    maxChars: number;
  };
  telemetry: false; // there is no telemetry; field exists so nobody has to wonder.
}

export function defaultConfig(): OfaConfig {
  return {
    version: 1,
    hosts: [],
    sources: [
      { id: 'catalog', type: 'catalog', enabled: true },
      { id: 'claude-local', type: 'claude-local', enabled: true },
      {
        id: 'mcp-registry', type: 'mcp-registry', enabled: false, external: true,
        url: 'https://registry.modelcontextprotocol.io', ttlSeconds: 6 * 3600,
      },
    ],
    hook: { enabled: true, minConfidence: 0.55, maxChars: 700 },
    telemetry: false,
  };
}

export function readJson<T>(file: string, fallback: T): T {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8')) as T;
  } catch {
    return fallback;
  }
}

/** Atomic write (tmp + rename) with restrictive permissions. */
export function writeJson(file: string, data: unknown, mode = 0o600): void {
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2) + '\n', { mode });
  fs.renameSync(tmp, file);
}

export function loadConfig(): OfaConfig {
  const def = defaultConfig();
  const cfg = readJson<Partial<OfaConfig>>(paths.config, {});
  // Merge sources by id so new default sources appear after upgrades, but user choices win.
  const byId = new Map(def.sources.map((s) => [s.id, s]));
  for (const s of cfg.sources ?? []) byId.set(s.id, { ...byId.get(s.id), ...s } as SourceConfig);
  return { ...def, ...cfg, hook: { ...def.hook, ...(cfg.hook ?? {}) }, sources: [...byId.values()], telemetry: false };
}

export function saveConfig(cfg: OfaConfig): void {
  writeJson(paths.config, cfg);
}

export function ensureHome(): void {
  for (const d of [paths.home, paths.cache, paths.store, paths.sessions]) fs.mkdirSync(d, { recursive: true, mode: 0o700 });
}
