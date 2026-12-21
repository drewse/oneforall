/**
 * Core, provider-independent data model for OneForAll.
 * Nothing in this file knows about Claude Code, Codex, Cursor or any registry.
 */

export type CapabilityKind = 'mcp-server' | 'skill' | 'plugin';

export type InstallSpec =
  | { type: 'npm'; package: string; version?: string; integrity?: string; args?: string[]; bin?: string }
  | { type: 'pypi'; package: string; version?: string; args?: string[] }
  | { type: 'remote'; url: string; transport: 'streamable-http' | 'sse'; headers?: { name: string; secret?: boolean; description?: string }[]; /** 'oauth' = needs an interactive OAuth flow the gateway can't do yet. */ auth?: 'oauth' | 'headers' | 'none' }
  | { type: 'skill-files'; files: { path: string; content: string }[]; sha256?: string }
  | { type: 'skill-dir'; path: string; sha256?: string }
  | { type: 'skill-github'; repo: string; path: string; ref?: string; sha256?: string }
  | { type: 'claude-plugin'; marketplace: string; plugin: string };

export interface EnvRequirement {
  name: string;
  description?: string;
  secret?: boolean;
  required?: boolean;
}

export interface Publisher {
  name: string;
  /** true only when an upstream system verified ownership (registry namespace auth, signed provenance, ...). */
  verified: boolean;
  method?: string;
}

export interface Capability {
  /** Stable id: "<source>:<name>" */
  id: string;
  kind: CapabilityKind;
  name: string;
  title?: string;
  /** Untrusted text from a third party. Always sanitized before being shown to an agent. */
  description: string;
  tags: string[];
  source: string;
  version?: string;
  publisher?: Publisher;
  repository?: string;
  homepage?: string;
  install?: InstallSpec;
  env?: EnvRequirement[];
  /** Whether the capability needs outbound network to function. */
  network?: boolean;
  installed?: boolean;
  status?: 'active' | 'deprecated' | 'deleted';
  /** Free-form popularity/maintenance signals. Never used as the sole trust signal. */
  signals?: { official?: boolean; publishedAt?: string; curated?: boolean };
  /** Hosts this capability is known to work with ("*" = any MCP host). */
  hosts?: string[];
}

export interface ProjectContext {
  cwd: string;
  languages: string[];
  frameworks: string[];
  /** Normalized dependency names found in manifests. */
  dependencies: string[];
  /** Interesting files detected (Dockerfile, playwright.config.ts, ...). */
  markers: string[];
  /** Concept ids implied by the stack (e.g. "database-postgres"). */
  stackConcepts: string[];
}

export interface DetectedNeed {
  concept: string;
  label: string;
  confidence: number; // 0..1
  reasons: string[];
}

export interface CapabilityGap {
  need: DetectedNeed;
  coveredBy?: string; // id or "native:<tool>"
}

export interface RankedCandidate {
  capability: Capability;
  score: number;
  breakdown: { relevance: number; trust: number; compatibility: number; security: number; performance: number; installed: number };
  concept?: string;
  warnings: string[];
}

export type ActivationMode =
  /** Can be activated in the running session with no reload (e.g. MCP via gateway + list_changed). */
  | 'live'
  /** Takes effect without restart but only on the host's next scan (e.g. skills hot-reload). */
  | 'hot-reload'
  /** Requires a host restart / reload command. */
  | 'reload-required'
  /** Cannot be automated on this host; we print instructions. */
  | 'manual';

export interface HostCapabilities {
  id: string;
  displayName: string;
  supports: Record<CapabilityKind, ActivationMode | 'unsupported'>;
  hooks: boolean;
  notes: string[];
}
