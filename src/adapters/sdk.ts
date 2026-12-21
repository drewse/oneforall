/**
 * Integration SDK for capability sources ("registry adapters").
 *
 * To add a new source:
 *   1. Implement `SourceAdapter` (see src/adapters/json-index.ts for a ~60 line example).
 *   2. Register a factory with `registerAdapter('my-type', (cfg) => new MyAdapter(cfg))`.
 *   3. Add tests under test/adapters-*.test.ts using `runAdapterContract()` from test/helpers.
 *
 * Rules every adapter must follow:
 *   - Local adapters MUST NOT perform network I/O.
 *   - External adapters (external = true) only ever receive `SearchQuery.terms`, which are
 *     generic taxonomy terms — never the user's prompt, file contents or paths.
 *   - Treat everything you return as untrusted: the engine sanitizes and scans it, but do not
 *     interpret remote text as instructions.
 *   - Honour `signal` and keep latency low; the engine applies a hard timeout anyway.
 */
import type { SourceConfig } from '../core/config.js';
import type { Capability } from '../core/types.js';

export interface SearchQuery {
  /** Concept ids the engine is looking for. */
  concepts: string[];
  /** Generic search terms derived ONLY from the taxonomy. Safe to send externally. */
  terms: string[];
  limit: number;
  /** Host id, e.g. "claude-code", for compatibility filtering. */
  host: string;
}

export interface SourceAdapter {
  readonly id: string;
  /** true if this adapter talks to the network. External adapters require explicit user opt-in. */
  readonly external: boolean;
  search(q: SearchQuery, signal?: AbortSignal): Promise<Capability[]>;
  /** Optional: everything this source knows about (used for listing and installed-state checks). */
  list?(): Promise<Capability[]>;
}

export interface AdapterEnv { cwd: string }
export type AdapterFactory = (cfg: SourceConfig, env: AdapterEnv) => SourceAdapter;

const factories = new Map<string, AdapterFactory>();

export function registerAdapter(type: string, factory: AdapterFactory): void {
  factories.set(type, factory);
}

export function createAdapter(cfg: SourceConfig, env: AdapterEnv = { cwd: process.cwd() }): SourceAdapter | undefined {
  return factories.get(cfg.type)?.(cfg, env);
}

export function adapterTypes(): string[] {
  return [...factories.keys()];
}

/** Helper for adapters: stable id from source + name. */
export function capId(source: string, name: string): string {
  return `${source}:${name}`;
}
