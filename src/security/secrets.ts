import fs from 'node:fs';
import path from 'node:path';
import { paths, readJson, writeJson } from '../core/config.js';

/**
 * Per-capability secrets, stored in ~/.oneforall/secrets.json with 0600 permissions.
 * Each capability only ever receives its own entries. Values are never logged, never shown
 * to the agent, never written to the audit log.
 * (OS keychain integration is on the roadmap.)
 */

const file = () => path.join(paths.home, 'secrets.json');

export function readSecrets(alias: string): Record<string, string> {
  return readJson<Record<string, Record<string, string>>>(file(), {})[alias] ?? {};
}

export function setSecret(alias: string, name: string, value: string): void {
  const all = readJson<Record<string, Record<string, string>>>(file(), {});
  all[alias] = { ...(all[alias] ?? {}), [name]: value };
  writeJson(file(), all, 0o600);
  try { fs.chmodSync(file(), 0o600); } catch { /* windows */ }
}

export function deleteSecrets(alias: string): void {
  const all = readJson<Record<string, Record<string, string>>>(file(), {});
  delete all[alias];
  writeJson(file(), all, 0o600);
}

export function secretNames(alias: string): string[] {
  return Object.keys(readSecrets(alias));
}
