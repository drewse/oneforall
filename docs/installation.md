# Installation

Requirements: Node.js ≥ 20 and git (for skill installs). On Linux, `bubblewrap` is needed for sandboxing.

```bash
npm install -g @drewse/oneforall
oneforall setup
oneforall doctor
```

## What `setup` changes

Run `oneforall setup --dry-run` to see the plan without writing anything.

| Host | Changes |
|---|---|
| Claude Code | Creates `~/.oneforall/claude-marketplace/` (a local plugin marketplace with absolute paths, so no PATH dependence), then runs `claude plugin marketplace add <dir>` and `claude plugin install oneforall@oneforall-local`. Restart Claude Code once afterwards |
| Codex | Appends `[mcp_servers.oneforall]` to `~/.codex/config.toml` (backup written next to it) |
| Cursor | Adds `oneforall` to `~/.cursor/mcp.json` (backup written) |
| Gemini CLI | Adds `oneforall` to `~/.gemini/settings.json` (backup written) |

It also writes `~/.oneforall/config.json` and `policy.json`, and asks one privacy question:
whether to enable official MCP Registry search (default **no**).

Non-interactive: `oneforall setup --host claude-code --yes [--enable-registry]`.

### Alternative: install the plugin from GitHub

The repository is also a Claude Code marketplace. Its plugin calls the `oneforall` binary on your PATH:

```text
/plugin marketplace add drewse/oneforall
/plugin install oneforall@oneforall
```

### Manual setup (if you don't want `setup` to touch anything)

```bash
claude mcp add --scope user oneforall -- oneforall gateway
```

Then copy `plugin/skills/oneforall` to `~/.claude/skills/` and add the hooks from
`plugin/hooks/hooks.json` to `~/.claude/settings.json`.

## Day to day

```bash
oneforall pending                 # what your agent asked for
oneforall approve <code>          # review the permission summary, then y/N
oneforall list / inspect <alias>  # what's active, versions, hashes, usage
oneforall secret set github Authorization   # hidden input, stored 0600
oneforall disable <alias> / remove <alias>
oneforall history / stats / audit verify
```

## Configuration files (`~/.oneforall`, override with `OFA_HOME`)

| File | Purpose |
|---|---|
| `config.json` | sources, hook threshold (`hook.minConfidence`, default 0.55) and budget (`hook.maxChars`) |
| `policy.json` | trusted publishers, allow/deny, sandbox and network defaults (`oneforall policy show`) |
| `state.json` | managed capabilities (pinned versions, hashes, permissions) |
| `approvals.json` | pending/decided requests (expire after 24h) |
| `audit.jsonl` | hash-chained audit log |
| `secrets.json` | per-capability secrets (0600) |
| `store/` | isolated npm installs and per-capability data dirs |

## Troubleshooting

Run `oneforall doctor` first. It tests the hook end-to-end, the sandbox, the plugin wiring, the audit
chain and every managed capability, and prints a fix for each failure.

| Symptom | Fix |
|---|---|
| `hook target: not found` | You moved or reinstalled OneForAll: rerun `oneforall setup` |
| `sandbox: no OS sandbox available` (Linux) | `apt install bubblewrap`; see docs/compatibility.md for Ubuntu AppArmor |
| New MCP tools don't appear | Claude Code < 2.1 ignores `list_changed`: upgrade, or restart the session |
| A capability shows `quarantined` | Its tool definitions changed after approval: `oneforall inspect <alias>`, then `reapprove` or `remove` |
| `Refusing to approve … from inside Claude Code` | Working as intended: run the command in your own terminal |
| A server fails to start | The error includes the server's own stderr. Many need a token (`oneforall secret set …`) or install scripts (not supported yet) |

Uninstall: `oneforall remove <alias>` for each capability, then `claude plugin uninstall oneforall@oneforall-local`,
`npm rm -g oneforall`, and `rm -rf ~/.oneforall`.
