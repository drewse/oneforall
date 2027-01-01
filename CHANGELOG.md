# Changelog

## Unreleased

Windows fixes, found by running OneForAll inside Claude Code 2.1.358 on Windows 11:

- Security: the PreToolUse guard now covers Claude Code's `PowerShell` tool. Before, only the CLI's own check stopped self-approval there.
- `setup` finds an npm-installed `claude.cmd`, and exits non-zero when a step fails instead of printing "Done.".
- `doctor` checks that the plugin is registered in Claude Code.
- GitHub skills install when GNU tar (Git for Windows) is first on PATH.
- Dismissing the in-app approval dialog (or running Claude Code non-interactively) no longer counts as "the user declined": the request stays pending and the terminal code is shown.
- Security: without a sandbox, the approval summary no longer claims that file access is limited, credential stores are blocked or the network is blocked.
- The in-app approval dialog stays open for 30 minutes instead of closing after 60 seconds.
- The approval dialog starts with the capability, any scan warning, and the sandbox and network lines. Claude Code cut those off before.
- The PreToolUse guard no longer treats discarding output (`2>/dev/null`, `2>&1`, PowerShell's `2>$null`) as a write to OneForAll's state.
- OneForAll's own skill no longer counts as already covering browser testing and library docs, which silenced those suggestions right after setup.
- Playwright MCP can launch Chrome from the private profile; `TEMP` is private too.

## 0.1.0 — unreleased

First public preview.

- Task-aware need detection (32 concepts, project stack awareness), silent by default.
- Sources: curated catalog, Claude Code local state (MCP, skills, plugins, added marketplaces), private skill directories, JSON indexes, official MCP Registry (opt-in, taxonomy terms only).
- Ranking: BM25 + trust/compatibility/security/performance; installed-first; injection/stuffing/typosquat resistance.
- MCP gateway with live activation via `tools/list_changed`, tool-definition pinning and quarantine.
- Security: approval codes + MCP elicitation, PreToolUse guard, npm integrity pinning with scripts disabled, skill commit+hash pinning, Seatbelt/bubblewrap sandbox, credential isolation, hash-chained audit log, scanner with 17 rules.
- CLI: setup, doctor, discover, explain, install, approve, list, inspect, disable/enable, remove, scan, policy, sources, secret, audit, history, stats.
- Hosts: Claude Code (full), Codex / Cursor / Gemini CLI (gateway only).
