# Host compatibility: what is real

Each claim is labelled **verified** (exercised by our tests against real software) or
**documented** (taken from the vendor's docs and not yet verified by us). Please open a PR when
you verify or disprove something.

## Claude Code

| Capability | Mechanism | Activation | Evidence |
|---|---|---|---|
| MCP servers | One `oneforall` gateway server registered at setup; approved servers are proxied and announced with `notifications/tools/list_changed` | **live**, no restart | Gateway behaviour **verified** with the official MCP TypeScript client (`test/gateway.test.ts`, `test/network.test.ts`). Claude Code ≥ 2.1.0 refreshing tools on `list_changed` is **documented**; we have not yet run this suite inside Claude Code in CI |
| Skills | Written to `~/.claude/skills/<alias>` | hot-reload | **documented**. The watcher only covers directories that existed at session start; `setup` creates `~/.claude/skills` if missing, and you restart Claude Code once after setup anyway |
| Plugins | `claude plugin install <plugin>@<marketplace>` | `/reload-plugins` or restart | **documented** |
| Hooks | `SessionStart`, `UserPromptSubmit` (`additionalContext`), `PreToolUse` (`permissionDecision: deny`) | n/a | JSON contract **verified** in unit tests. All three **verified** by hand in Claude Code 2.1.358 on Windows 11, including `PreToolUse` denials for Bash and PowerShell. Version 0.1.0 does not guard PowerShell |
| Tool names | `mcp__plugin_oneforall_oneforall__<alias>__<tool>` via the plugin (or `mcp__oneforall__…` with manual `claude mcp add`); `<alias>__<tool>` is capped at 31 characters so the full name stays within 64 (long names get a hash suffix) | | **verified** (unit) |
| Elicitation approvals | Used if the client advertises `elicitation` | | **verified** with the SDK client, and Claude Code 2.1.358 shows the dialog (**verified** by hand). If it is dismissed, or Claude Code runs non-interactively, the terminal code is shown (**verified** by hand; version 0.1.0 wrongly reports that the user declined). Completing an approval inside Claude Code is **not verified** |

Notes:
- **Remote Control**: in our test with Claude Code 2.1.358, the approval dialog appeared only on the
  computer running Claude Code, not in the remote client. Approve at that computer.
- **Remote (HTTP) servers through the gateway**: header-based auth (e.g. GitHub, Stripe with a key stored via `oneforall secret set`) is implemented but **not yet verified** against the real services, because that needs credentials. OAuth-only servers (Sentry, Linear, Notion) are shown as *manual* with the exact `claude mcp add --transport http …` command.
- With many tools, Claude Code's MCP Tool Search defers proxied tool definitions. OneForAll relies
  on that instead of adding its own lazy loading on top.
- Plugin-bundled MCP servers get longer tool-name prefixes. `setup` therefore ships the gateway
  inside the generated plugin, and we budget 31 characters for `<alias>__<tool>`.

## Codex CLI

- `setup --host codex` appends `[mcp_servers.oneforall]` to `~/.codex/config.toml` (backup first).
- Restart Codex after approving a new capability. Mid-session `list_changed` handling is **not verified**.
- No hooks. The agent discovers through the `discover` tool. Skill activation writes to
  `OFA_SKILLS_DIR`; point it at your Codex skills directory.

## Cursor

- `setup --host cursor` adds `oneforall` to `~/.cursor/mcp.json`.
- Cursor has been reported not to act on `list_changed` mid-session, so toggle the server or reload.

## Gemini CLI

- `setup --host gemini-cli` adds `oneforall` to `~/.gemini/settings.json` → `mcpServers`. Restart after activation.

## Operating systems

| OS | Sandbox | Status |
|---|---|---|
| macOS | Seatbelt (`sandbox-exec`) | **verified** (dev machine; all probes pass) |
| Linux | bubblewrap. On Ubuntu ≥ 23.10, unprivileged user namespaces may be blocked by AppArmor; `sandboxAvailable()` runs a real probe and reports `none` if blocked. Fix: `sudo sysctl kernel.apparmor_restrict_unprivileged_userns=0` or an AppArmor profile for bwrap | CI matrix |
| Windows | **none**. Environment scrubbing + private HOME only. `requireSandbox` defaults to false on Windows and every approval shows "sandbox: NONE" | CI matrix (unit tests) |
