# Ecosystem research and feasibility (December 2026)

This is the audit that shaped OneForAll's design. Claims marked **verified** were exercised by
this repository's tests or benchmarks; **documented** means taken from the vendor's docs and
not yet independently verified here.

## 1. Claude Code's native extension points

| Mechanism | What it gives us | Dynamic? | Status |
|---|---|---|---|
| **MCP servers** (`claude mcp add`, `.mcp.json`, plugin `.mcp.json`) | Tools, resources, prompts | Adding a *new server* needs a reload; an *existing* server can change its tools at runtime with `notifications/tools/list_changed`, which Claude Code ≥ 2.1.0 honours | documented ([MCP docs](https://code.claude.com/docs/en/mcp)); earlier versions ignored it ([issue history](https://claudeissues.com/issue/13646-bug-mcp-tool-list-not-refreshed-on-notifications-tools-list-changed-event)) |
| **MCP Tool Search** | Claude Code defers MCP tool definitions and loads them on demand when many tools exist | Built-in | documented. OneForAll *relies on* this instead of re-implementing tool-level lazy loading |
| **Skills** (`SKILL.md`, `~/.claude/skills`, `.claude/skills`) | Instructions + scripts loaded progressively (only name/description up front) | Hot-reload of added/edited skills in watched dirs; a skills dir created mid-session needs a restart | documented ([skills docs](https://code.claude.com/docs/en/skills)) |
| **Plugins** (marketplaces, `claude plugin install`) | Bundles of skills, hooks, MCP servers, agents, commands | Needs `/reload-plugins` or restart | documented |
| **Hooks** (SessionStart, UserPromptSubmit, PreToolUse, PostToolUse, Stop, ...) | Inject `additionalContext`; allow/deny tool calls | Yes | documented; OneForAll's hook handlers are tested against the JSON contract |
| **Elicitation** (MCP `elicitation/create`) | Ask the *human* a structured question through the host UI | Depends on client support | OneForAll uses it when the client advertises the capability, else falls back to a terminal approval code |

**Feasibility conclusion.** The only way to activate a brand-new MCP capability *without a
restart* is to already be connected: OneForAll registers **one** gateway MCP server at setup;
approved downstream servers are proxied through it and announced via `list_changed`.
**Verified** end-to-end with a real MCP client and a real npm MCP server
(`test/gateway.test.ts`, `test/network.test.ts`). Skills are activated by writing to the watched
skills directory (documented hot-reload). Plugins are honestly reported as reload-required.

## 2. The official MCP Registry

- `registry.modelcontextprotocol.io`, REST `GET /v0/servers?search=…&limit=…&version=latest`.
- `server.json` schema: `packages[]` (npm, pypi, oci, nuget…) with transport and environment
  variables, `remotes[]` (streamable-http / sse), `repository`, `_meta` with `status` and `isLatest`.
- **Namespace verification**: `io.github.<user>/…` via GitHub auth, `<reverse-domain>/…` via DNS/HTTP.
  This proves *who* published, not that code is safe; a GitHub account is cheap, so OneForAll gives
  namespace verification less weight than a maintainer-curated catalog entry (this was a benchmark
  finding, see BENCHMARKS.md).
- Many entries are remote-only with templated URLs (`https://{region}…`) or require OAuth; those
  cannot be activated unattended and are shown without an install action.
- **Verified**: adapter tested against live search (`test/network.test.ts`).

## 3. Agent Skills and skill repositories

- `SKILL.md` + frontmatter (`name`, `description`, optional `allowed-tools`) is now read by
  Claude Code, Codex and others; progressive disclosure keeps unused skills cheap.
- Repositories: `anthropics/skills` (19 skills at time of writing), plugin marketplaces such as
  `anthropics/claude-plugins-official` (hundreds of plugins), many community repos.
- **Risk is real and measured by others**: researchers report >1,000 malicious skills in one
  marketplace and ~5% of 42k crawled skills with high-severity malicious patterns; adversarial
  keyword stuffing can push malicious skills into top retrieval results
  ([CSA research note](https://labs.cloudsecurityalliance.org/wp-content/uploads/2026/06/CSA_research_note_ai-skill-supply-chain-attacks_20260624-csa-styled.pdf),
  [Tencent](https://matrix.tencent.com/en/2026/04/24/we-scanned-50000-skills-the-threat-persists)).
  Popularity-driven selection is gameable, so OneForAll does not use download counts as trust.

## 4. Agentic Resource Discovery (ARD)

- Announced June 2026 (Apache-2.0), with IETF individual drafts
  (`draft-bu-dawn-ard-architecture-00`, `draft-bu-dawn-ard-discovery-00`). Model: *ARD Entries* in
  `application/ard+json`, domain-anchored URNs, `POST /search`, `POST /explore`, `GET /agents`.
  Deliberately decouples discovery from execution ([announcement](https://developers.googleblog.com/en/announcing-the-agentic-resource-discovery-specification/), [draft](https://datatracker.ietf.org/doc/html/draft-bu-dawn-ard-architecture-00)).
- **Decision**: ARD is young and drafts are individual submissions. OneForAll's `SourceAdapter`
  maps cleanly onto ARD search, and the `json-index` adapter already accepts mapped entries.
  A native ARD adapter is a roadmap item and a good community contribution — we did not implement
  an unverified client against a moving draft.

## 5. Gateways, routers, marketplaces, discovery engines

| Project | What it does well | Gap OneForAll addresses |
|---|---|---|
| Docker MCP Gateway | Containers per server, secrets via Docker Desktop, dynamic tool discovery | Requires Docker; no task-aware discovery or skills/plugins |
| MetaMCP, IBM ContextForge, Microsoft MCP Gateway, Bifrost, agentgateway | Aggregation, auth, enterprise routing | Operator-configured; agents don't discover *new* capabilities from a task |
| MCPProxy | BM25 tool discovery across configured servers | Searches tools you already configured; no install/approval pipeline |
| Smithery and other marketplaces | Large catalogs, one-click installs | Install flows don't sandbox or pin; trust is popularity-based |
| Claude Code Tool Search | Context-efficient loading of *configured* tools | Doesn't find or install new ones |

(Sources: [Docker](https://www.docker.com/blog/docker-mcp-gateway-secure-infrastructure-for-agentic-ai/), [MetaMCP](https://github.com/metatool-ai/metamcp), [landscape overview](https://dev.to/algis/the-mcp-gateway-landscape-in-2026-where-mcpproxy-fits-mjk).)

**Positioning**: OneForAll is not another aggregator. It is the *discovery → approval →
sandboxed activation* loop, driven by the task, across MCP servers, skills and plugins, and it
reuses each platform's own mechanisms (MCP, SKILL.md, plugin marketplaces, Tool Search).

## 6. Other agents

| Host | MCP | Skills | Hooks | OneForAll v0.1 support |
|---|---|---|---|---|
| Codex CLI | `~/.codex/config.toml` `[mcp_servers.*]` ([docs](https://developers.openai.com/codex/mcp)) | `SKILL.md` folders, `skills.config` | limited | gateway registered by `setup`; activation needs a restart (mid-session `list_changed` unverified) |
| Cursor | `~/.cursor/mcp.json` | — | — | gateway only; reported not to act on `list_changed` mid-session ([forum](https://forum.cursor.com/t/mcp-notifications-tools-list-changed-not-acted-on-mid-session/161459)) |
| Gemini CLI | `settings.json` `mcpServers`, extensions | — | — | gateway only |

The core (`src/core`, `src/adapters`, `src/ranking`, `src/security`, `src/install`) has no host
dependencies; hosts are capability matrices plus setup code (`src/hosts`).

## 7. Licence

MIT. Nothing in the research argued otherwise: every dependency is MIT/Apache-2.0
(`@modelcontextprotocol/sdk` is MIT), and MIT keeps adapter/rule contributions friction-free.
