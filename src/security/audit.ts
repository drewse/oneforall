import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { paths } from '../core/config.js';

/**
 * Append-only, hash-chained audit log (JSON Lines). Each entry commits to the previous
 * entry's hash, so edits or deletions in the middle are detectable with `oneforall audit verify`.
 * This is tamper-EVIDENT, not tamper-proof: anyone with write access can rewrite the whole file.
 */

export interface AuditEntry {
  ts: string;
  event: string;
  actor: 'user' | 'agent' | 'system';
  capability?: string;
  details?: Record<string, unknown>;
  prev: string;
  hash: string;
}

function lastHash(file: string): string {
  try {
    const data = fs.readFileSync(file, 'utf8').trimEnd();
    if (!data) return 'genesis';
    const last = data.slice(data.lastIndexOf('\n') + 1);
    return (JSON.parse(last) as AuditEntry).hash;
  } catch {
    return 'genesis';
  }
}

function digest(e: Omit<AuditEntry, 'hash'>): string {
  return crypto.createHash('sha256').update(JSON.stringify([e.ts, e.event, e.actor, e.capability ?? null, e.details ?? null, e.prev])).digest('hex');
}

export function audit(event: string, actor: AuditEntry['actor'], capability?: string, details?: Record<string, unknown>): AuditEntry {
  const file = paths.audit;
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  const base = { ts: new Date().toISOString(), event, actor, capability, details, prev: lastHash(file) };
  const entry: AuditEntry = { ...base, hash: digest(base) };
  fs.appendFileSync(file, JSON.stringify(entry) + '\n', { mode: 0o600 });
  return entry;
}

export function readAudit(): AuditEntry[] {
  try {
    return fs.readFileSync(paths.audit, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l) as AuditEntry);
  } catch {
    return [];
  }
}

export function verifyAudit(): { ok: boolean; entries: number; brokenAt?: number } {
  const entries = readAudit();
  let prev = 'genesis';
  for (let i = 0; i < entries.length; i++) {
    const { hash, ...rest } = entries[i];
    if (rest.prev !== prev || digest(rest) !== hash) return { ok: false, entries: entries.length, brokenAt: i + 1 };
    prev = hash;
  }
  return { ok: true, entries: entries.length };
}
