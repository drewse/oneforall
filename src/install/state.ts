import crypto from 'node:crypto';
import fs from 'node:fs';
import { paths, readJson, writeJson } from '../core/config.js';
import type { Capability, InstallSpec } from '../core/types.js';
import type { ScanResult } from '../security/scanner.js';

export interface PermissionGrant {
  network: boolean;
  /** Env var NAMES the capability receives (values live in the user's environment / secrets file, never in state). */
  env: string[];
  /** Paths the capability may write to besides its own data dir. */
  writePaths: string[];
  sandbox: 'seatbelt' | 'bwrap' | 'none' | 'n/a';
}

export interface PinnedInstall {
  spec: InstallSpec;
  version?: string;
  integrity?: string;
  sha256?: string;
  commit?: string;
  provenance?: boolean;
  files?: { path: string; content: string }[];
}

export interface ApprovalRequest {
  code: string;
  capability: Capability;
  pinned: PinnedInstall;
  permissions: PermissionGrant;
  scan: ScanResult;
  reasons: string[];
  requestedBy: 'agent' | 'user';
  task?: string;
  createdAt: string;
  status: 'pending' | 'approved' | 'denied' | 'expired';
}

export interface ActiveCapability {
  id: string;
  alias: string;
  kind: Capability['kind'];
  capability: Capability;
  pinned: PinnedInstall;
  permissions: PermissionGrant;
  approvedAt: string;
  /** For MCP servers: hash of the tool definitions at first activation (rug-pull detection). */
  toolsHash?: string;
  /** Where we placed it (skill dir, store dir). */
  location?: string;
  status: 'active' | 'disabled' | 'quarantined';
  quarantineReason?: string;
  usage?: { calls: number; lastUsed?: string };
}

interface StateFile { version: 1; active: ActiveCapability[] }
interface ApprovalsFile { version: 1; requests: ApprovalRequest[] }

export function loadState(): StateFile {
  return readJson<StateFile>(paths.state, { version: 1, active: [] });
}
export function saveState(s: StateFile): void {
  writeJson(paths.state, s);
}
export function updateState(fn: (s: StateFile) => void): StateFile {
  const s = loadState();
  fn(s);
  saveState(s);
  return s;
}

export function loadApprovals(): ApprovalsFile {
  const a = readJson<ApprovalsFile>(paths.approvals, { version: 1, requests: [] });
  const cutoff = Date.now() - 24 * 3600 * 1000; // pending requests expire after 24h
  for (const r of a.requests) if (r.status === 'pending' && Date.parse(r.createdAt) < cutoff) r.status = 'expired';
  return a;
}
export function saveApprovals(a: ApprovalsFile): void {
  a.requests = a.requests.slice(-200);
  writeJson(paths.approvals, a);
}

const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export function approvalCode(): string {
  const bytes = crypto.randomBytes(6);
  return [...bytes].map((b) => ALPHABET[b % ALPHABET.length]).join('');
}

export function aliasFor(c: Capability): string {
  const base = (c.title && c.kind !== 'plugin' ? c.name : c.name).toLowerCase().replace(/^@/, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  const short = base.split('-').filter((x) => !['mcp', 'server', 'io', 'github', 'com'].includes(x)).join('-') || base;
  return short.slice(0, 24);
}

export function approvalsMtime(): number {
  try { return fs.statSync(paths.approvals).mtimeMs; } catch { return 0; }
}
