# OneForAll

**Install once. Discover everything.**

OneForAll is an open-source capability discovery layer for AI coding agents. You install it once.
When your agent starts a task that would go better with a tool it doesn't have, such as a browser for
end-to-end tests, current docs for a library version, or a Stripe or Sentry integration, OneForAll
notices. It finds a suitable MCP server, skill or plugin and asks **you** to approve it. Then it
activates the capability inside a sandbox. You never have to tell the agent which tool to look for.

It is **local-first** and **security-first**. Nothing installs without your approval. Third-party
servers run in an OS sandbox with no network, no access to your credentials and a private home
directory. Everything is pinned, hashed and written to an audit log.

> **Status: v0.1, early.** The core loop works and is tested end-to-end on macOS. Linux uses
> bubblewrap and is exercised in CI. Windows has no sandbox yet. Read [the limitations](#limitations)
> and [BENCHMARKS.md](BENCHMARKS.md) before relying on it.

```text
you ▸ Build a marketing site for my bakery and make sure it's accessible

[OneForAll] Capabilities that may help with this request (not installed; activation needs the user's approval):
- Accessibility testing: catalog:playwright (mcp-server, Playwright MCP)
- Frontend & UI design: catalog:frontend-design (skill, Frontend design (Anthropic skill))
- Browser automation & E2E testing: catalog:webapp-testing (skill, Web app testing (Anthropic skill))

claude ▸ calls oneforall.activate("catalog:playwright")
        → "Approval required (code K7QX2M). Ask the user to run: oneforall approve K7QX2M"

you (own terminal) ▸ oneforall approve K7QX2M
  mcp-server "Playwright MCP" from catalog
  publisher: microsoft (verified via npm-scope:@playwright)
  artifact: npm @playwright/mcp@0.0.88 integrity sha512-… (has npm provenance attestation); install scripts DISABLED
  sandbox: seatbelt; filesystem: private data dir only; credential stores blocked
  network: ALLOWED (outbound)
  Approve and activate? [y/N] y
✔ Activated playwright

claude ▸ (25 new tools appear in the same session, no restart) playwright__browser_navigate …
```

## Why

Today you find MCP servers, skills and plugins yourself. You also install them, configure them,
remember they exist, and hope they're safe. Researchers have found
[over a thousand malicious skills in a single marketplace](https://labs.cloudsecurityalliance.org/wp-content/uploads/2026/06/CSA_research_note_ai-skill-supply-chain-attacks_20260624-csa-styled.pdf).
They have also shown that keyword stuffing can push malicious entries to the top of search
results. "Let the agent install whatever looks popular" is not an option.

OneForAll automates the tedious parts: noticing the need, finding candidates, ranking them,
pinning a version and wiring it up. It keeps the decision with you and runs the result in a box.

## Install

```bash
npm install -g @drewse/oneforall
oneforall setup
```

`setup` detects your agents and shows every change before it makes it. It also asks whether to
enable official MCP Registry search, which is off by default. For Claude Code it generates a
local plugin (hooks, discovery skill and gateway) and installs it with `claude plugin install`. See
[docs/installation.md](docs/installation.md) for Codex, Cursor and Gemini CLI, and for manual steps.

```bash
oneforall doctor          # verify everything, with fixes for anything broken
```

## How it works

```mermaid
flowchart LR
  subgraph Host["Agent host (Claude Code)"]
    H1["SessionStart hook"]
    H2["UserPromptSubmit hook<br/>local-only, ~1 ms, silent unless a NEW gap"]
    H3["PreToolUse hook<br/>blocks agent self-approval"]
    S["oneforall skill<br/>(when and how to discover)"]
    A(("Agent"))
  end
  subgraph OFA["OneForAll (local)"]
    N["Need detection<br/>task + project stack → concepts"]
    E["Discovery engine"]
    R["Ranking<br/>relevance · trust · compat · security · perf"]
    P["Policy & permissions<br/>allow/deny, trusted publishers"]
    I["Installer<br/>pin · integrity · scan"]
    G["MCP gateway<br/>list_changed · tool pinning"]
    SB["OS sandbox<br/>seatbelt / bwrap · scrubbed env"]
    L[("Cache · state · audit log")]
  end
  subgraph Sources["Sources (adapters)"]
    C1["Bundled curated catalog"]
    C2["Installed: Claude MCP, skills,<br/>plugin marketplaces"]
    C3["Private skill dirs / JSON indexes"]
    C4["Official MCP Registry<br/>(opt-in; taxonomy terms only)"]
  end
  U(["You: oneforall approve"])
  H2 --> N --> E
  A -- "discover / activate" --> G
  G --> E --> R
  E --> C1 & C2 & C3 & C4
  R --> P --> I
  I -- "pending code" --> U
  U -- "approved" --> I
  I --> L
  L -- "state change" --> G
  G --> SB --> D["Downstream MCP servers"]
  I -- "skills" --> SK["~/.claude/skills (hot-reload)"]
```

1. **Understand.** At each prompt, a local pure function (about 20 µs) maps the task and your
   project's manifests to capability *concepts* such as `browser-testing`, `payments-stripe` and
   `accessibility`. Trivial prompts and anything already covered by an installed or native tool
   produce **zero** injected tokens. A suggestion is never repeated within a session. New needs
   later in a long session are still surfaced.
2. **Search, local-first.** OneForAll looks at what you have installed, the curated catalog,
   your private sources and plugin marketplaces you've already added. It queries the official
   MCP Registry only if you enabled it, and then sends **only generic taxonomy terms** such as
   `"playwright"`, never your prompt or code. A test enforces this.
3. **Rank.** BM25 relevance is combined with trust, compatibility, security and performance.
   Installed capabilities win. Descriptions containing injected instructions are never shown to
   the agent. Keyword-stuffed listings and typosquats sink.
4. **Approve.** The agent can only *request* a capability. You approve with an approval prompt
   in the host UI (MCP elicitation, where supported) or with a one-time code in your own
   terminal. The CLI refuses approvals from agent shells, and a PreToolUse hook blocks the agent
   from running them.
5. **Activate.** Approved MCP servers are installed with `npm --ignore-scripts`, checked against
   the integrity hash pinned at approval time and launched in the sandbox through the gateway.
   They appear in the running session through `tools/list_changed`. Their tool definitions are
   pinned. If they change later (a "rug pull"), the server is quarantined. Skills are pinned to a
   commit, hashed, scanned and written to your skills directory. Plugins go through Claude Code's
   own installer and need a reload.

### What activates live, and what doesn't

| Host | MCP servers | Skills | Plugins | Prompt hooks |
|---|---|---|---|---|
| Claude Code ≥ 2.1 | **live** (gateway + `list_changed`) | hot-reload | reload required | yes |
| Codex CLI | after restart | after restart | — | no (agent uses `discover`) |
| Cursor | after reload | — | — | no |
| Gemini CLI | after restart | — | — | no |

We don't fake seamlessness. Details and sources are in [docs/compatibility.md](docs/compatibility.md).

## Security model, in short

- Nothing new activates without explicit human approval unless you opt in. Even then it must be
  allowlisted, from a verified publisher you trust, and scan clean.
- Untrusted text is treated as data. Registry descriptions are scanned and sanitized. Proxied tools
  are labelled third-party. Skills are scanned with contributable rules (`rules/`).
- Version pinning and integrity: npm `sha512` integrity, skill commit and SHA-256, tool-definition
  hashes.
- Sandbox: Seatbelt on macOS, bubblewrap on Linux. Network is denied unless the capability needs
  it. Credential directories are unreadable. Writes are limited to the capability's own directory.
  A scrubbed environment and a private `HOME` apply on **every** OS.
- Credentials are isolated: secrets are stored per capability with 0600 permissions and passed
  only to that capability.
- Audit: a hash-chained, append-only log (`oneforall audit verify`). Anything can be revoked:
  `oneforall disable|remove`.

Read the full threat model in [SECURITY.md](SECURITY.md) and [docs/security.md](docs/security.md).
It includes what this does **not** protect against.

## Commands

```text
oneforall setup | doctor
oneforall discover "<task>" [--external] [--json]   oneforall explain "<task>"
oneforall install <id> | pending | approve <code> | deny <code>
oneforall list | inspect <alias> | disable | enable | reapprove | remove <alias>
oneforall secret set <alias> <NAME>
oneforall scan <skill-dir> | policy ... | sources ... | audit [verify] | history | stats
```

## Benchmarks (honest version)

The full report, with methods and caveats, is in [BENCHMARKS.md](BENCHMARKS.md). It is regenerated
by `npm run bench`. Highlights from the latest run:

- **The prompt hook stays quiet.** It made 0% unnecessary suggestions on held-out negative
  prompts. **Recall is the weak spot**: about 62% on a fresh held-out set, against 96% on the set
  we tuned on. The agent can still call `discover` itself when the hook misses.
- **Cost.** The hook costs about 1 ms in-process. The cold process that Claude Code spawns costs
  about 250 ms. Injected context is about 90 tokens when it fires (on 39% of prompts) and 0
  otherwise. The gateway's tool definitions are a fixed cost of about 480 tokens.
- **Security fixtures.** On our synthetic set, the scanner detected 100% of malicious skills and
  tool descriptions with 0% false positives. On Anthropic's 19 real skills it flagged one, which
  goes to human review rather than being blocked. These fixtures were written by us, so treat the
  numbers as a floor for adversaries, not a ceiling.
- **Installs.** 5 of 7 catalog npm MCP servers install with scripts disabled, pass the integrity
  check and start in the sandbox. Supabase needs a token. mcp-sqlite fails to start in the sandbox.
- **Not measured yet:** task completion rate compared with vanilla Claude Code. The protocol is
  in `bench/agent-eval/`.

## Limitations

- Need detection uses a curated taxonomy and regexes (32 concepts). It generalizes poorly to
  unusual phrasing. An optional local embedding model is on the roadmap.
- Remote MCP servers that need OAuth (Sentry, Linear, Notion) are not proxied yet. Add them natively
  with `claude mcp add --transport http …`. OneForAll tells you this.
- Packages that need install scripts (native modules, browser downloads) may fail under
  `--ignore-scripts`. This is deliberate; an explicit "allow scripts" approval is planned.
- Windows has no OS sandbox. Local servers run with your user permissions, and the approval summary
  says so. Only the environment is scrubbed. Set `requireSandbox true` to refuse them instead.
- OneForAll runs as your user. It defends against untrusted third-party content and accidental
  agent actions. It does not defend against a fully compromised agent with unrestricted shell
  access. See SECURITY.md.

## Contributing

Adapters, security rules, catalog entries, host integrations, benchmark prompts and docs are all
designed as independent contributions. A **held-out benchmark set written by someone other than
the maintainers** is the most valuable contribution right now.
See [CONTRIBUTING.md](CONTRIBUTING.md), [docs/writing-an-adapter.md](docs/writing-an-adapter.md)
and [docs/roadmap.md](docs/roadmap.md).

MIT licensed.
