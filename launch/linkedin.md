AI coding agents are only as good as the tools they can reach. Today, getting those tools to them
is manual, and it is becoming a supply-chain risk.

To use a browser for testing, current library docs, or your database, an agent needs an MCP
server, a skill or a plugin. Someone has to find it, install it, configure it, and decide whether
to trust it. Security researchers have already found over a thousand malicious skills in a single
marketplace.

I've been building OneForAll, an open-source (MIT) discovery layer you install once:

→ It reads the task and the project locally, and speaks up only when a capability would clearly
help. On held-out prompts that didn't need anything, it made no unnecessary suggestions.
→ It searches what you already have first, then a curated catalog, then (opt-in) the official MCP
Registry. Only generic category words leave your machine.
→ It ranks candidates on relevance, trust, compatibility and security, and resists keyword stuffing
and typosquats.
→ The agent can only request a capability; a human approves it. Approved servers are pinned,
integrity-checked, installed with scripts disabled, and run in an OS sandbox without access to
credentials.
→ In Claude Code, approved servers appear live in the same session through a single MCP gateway.

What it doesn't do yet: its recall on fresh prompts is about 62%, Windows has no sandbox, and I
haven't yet measured end-to-end task completion against a plain agent. The protocol is published
and the results will be too.

The architecture is modular: registry adapters, security rules, host integrations and benchmarks
can each be contributed independently. If you work on agent tooling or supply-chain security, I'd
value your critique.

Repo: https://github.com/drewse/oneforall
