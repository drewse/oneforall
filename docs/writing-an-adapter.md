# Writing a source adapter

An adapter turns some catalog (a registry, a marketplace, an ARD endpoint, a company index) into
`Capability` records. The engine handles everything else: ranking, scanning, policy, approval,
pinning and activation.

## The interface

```ts
// src/adapters/sdk.ts
export interface SourceAdapter {
  readonly id: string;          // becomes the id prefix: "<id>:<name>"
  readonly external: boolean;   // true if you touch the network → requires user opt-in
  search(q: SearchQuery, signal?: AbortSignal): Promise<Capability[]>;
  list?(): Promise<Capability[]>;
}
export interface SearchQuery {
  concepts: string[];  // taxonomy ids, e.g. ["browser-testing"]
  terms: string[];     // generic words from the taxonomy, e.g. ["playwright"] — the ONLY thing safe to send
  limit: number;
  host: string;        // "claude-code", "codex", ...
}
```

## A complete example (~30 lines)

```ts
import { FileCache } from '../cache/cache.js';
import { tagText } from '../core/taxonomy.js';
import type { Capability } from '../core/types.js';
import { capId, registerAdapter, type SearchQuery, type SourceAdapter } from './sdk.js';

class AcmeAdapter implements SourceAdapter {
  readonly external = true;
  private cache = new FileCache();
  constructor(readonly id: string, private base: string) {}

  async search(q: SearchQuery, signal?: AbortSignal): Promise<Capability[]> {
    const url = `${this.base}/search?q=${encodeURIComponent(q.terms.join(' '))}`;
    let body = this.cache.get<{ items: any[] }>(url, 3600);
    if (!body) {
      body = await (await fetch(url, { signal })).json();
      this.cache.set(url, body);
    }
    return body.items.map((it) => ({
      id: capId(this.id, it.slug), kind: 'mcp-server', name: it.slug, description: it.summary ?? '',
      tags: tagText(`${it.slug} ${it.summary}`), source: this.id,
      install: it.npm ? { type: 'npm', package: it.npm } : undefined,
      publisher: { name: it.owner, verified: false }, // only set verified if YOUR source verified it
    }));
  }
}
registerAdapter('acme', (cfg) => new AcmeAdapter(cfg.id, cfg.url!));
```

Then import your module from `src/core/engine.ts`, and users enable it with:

```bash
oneforall sources add-index ...   # or edit ~/.oneforall/config.json: { "id": "acme", "type": "acme", "url": "...", "enabled": true, "external": true }
```

## Rules

- Respect `external`: local adapters must not do network I/O.
- Use only `q.terms` in requests. A test enforces this for the engine; please add one for your adapter.
- Set `publisher.verified` only when **your source** cryptographically or administratively
  verified the publisher, and fill `method` to say how.
- Don't pin versions; the installer pins at approval time.
- Return `install: undefined` when activation needs user input you don't have (templated URLs, OAuth).
- Cache with `FileCache`, and serve stale data on failure (`getStale`) so discovery works offline.

## Test it

```ts
import { runAdapterContract } from './helpers.js';
test('acme adapter contract', async () => { await runAdapterContract(new AcmeAdapter('acme', 'http://localhost:9999')); });
```

## Mapping ARD

An ARD Entry maps naturally: entry URN → `name`, description → `description`, publisher domain →
`publisher` (verified when the entry is served from that domain over HTTPS), and the declared MCP
endpoint → `install: { type: 'remote', ... }`. A native ARD adapter is tracked in the roadmap.
