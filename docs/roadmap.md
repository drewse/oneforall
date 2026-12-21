# Roadmap

Public and in priority order. Items marked **help wanted** are scoped for external contributors.

## 0.2: make it trustworthy in daily use
- [ ] Run the gateway suite **inside Claude Code** in CI (headless) to move "documented" claims to "verified".
- [ ] Agent-level evaluation: task completion and token use vs. vanilla Claude Code (`bench/agent-eval`). **help wanted**
- [ ] Optional install scripts behind a separate, explicit approval (unblocks native modules and browser downloads).
- [ ] OAuth for remote MCP servers via the MCP SDK auth provider (Sentry, Linear, Notion through the gateway).
- [ ] OS keychain storage for secrets (macOS Keychain, libsecret, Windows Credential Manager). **help wanted**
- [ ] Verify npm provenance attestations with Sigstore, not just their presence.

## 0.3: better understanding, fewer misses
- [ ] Optional local embedding model for need detection (no network; measured against held-out sets).
- [ ] PostToolUse signal: detect capability gaps from tool failures (e.g. "command not found: psql").
- [ ] Community held-out benchmark sets. **help wanted**

## Sources
- [ ] Native Agentic Resource Discovery (ARD) adapter. **help wanted**
- [ ] Plugin marketplace adapter for remote marketplaces not yet added locally. **help wanted**
- [ ] Skill repository index adapter (GitHub topic / curated lists). **help wanted**

## Hosts
- [ ] Codex: verify `list_changed`; Codex skills directory integration. **help wanted**
- [ ] Cursor, Gemini CLI: hooks or equivalent where the host supports them. **help wanted**
- [ ] Windows sandbox (AppContainer / Windows Sandbox / job objects). **help wanted**
- [ ] Replace Seatbelt/bwrap with Anthropic's open-source `sandbox-runtime` where installed (domain-level network allowlists).

## Later
- [ ] Optional local dashboard (capabilities, usage, policy, audit), read-only first.
- [ ] Organisation policy distribution (signed policy bundles).
