import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { paths, writeJson } from '../core/config.js';

/** Tiny file-backed TTL cache. One JSON file per key; safe across concurrent processes (atomic rename). */
export class FileCache {
  constructor(private dir = paths.cache) {}

  private file(key: string): string {
    return path.join(this.dir, crypto.createHash('sha256').update(key).digest('hex').slice(0, 32) + '.json');
  }

  get<T>(key: string, ttlSeconds: number): T | undefined {
    try {
      const raw = JSON.parse(fs.readFileSync(this.file(key), 'utf8')) as { at: number; key: string; value: T };
      if (raw.key !== key) return undefined;
      if (ttlSeconds >= 0 && Date.now() - raw.at > ttlSeconds * 1000) return undefined;
      return raw.value;
    } catch {
      return undefined;
    }
  }

  /** Return a stale value regardless of TTL (offline fallback). */
  getStale<T>(key: string): T | undefined {
    return this.get<T>(key, -1);
  }

  set(key: string, value: unknown): void {
    writeJson(this.file(key), { at: Date.now(), key, value });
  }

  clear(): number {
    let n = 0;
    try {
      for (const f of fs.readdirSync(this.dir)) if (f.endsWith('.json')) { fs.rmSync(path.join(this.dir, f)); n++; }
    } catch { /* empty */ }
    return n;
  }
}

/** In-process memo keyed by file mtimes: rebuilds only when inputs change. */
export function mtimeKey(files: string[]): string {
  return files.map((f) => { try { return `${f}:${fs.statSync(f).mtimeMs}`; } catch { return `${f}:-`; } }).join('|');
}
