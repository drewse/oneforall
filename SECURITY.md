# Security policy

OneForAll's purpose is to make capability discovery *safer* than doing it by hand, so we treat
security reports as the highest priority.

## Reporting a vulnerability

**Please do not open a public issue.** Use GitHub's private vulnerability reporting
("Security" tab → "Report a vulnerability") on this repository. Include a reproduction, the
version (`oneforall --version`), OS, and the host agent. We aim to acknowledge within 3 working
days and to ship a fix or mitigation for high-severity issues within 14 days, crediting you
unless you prefer otherwise.

In scope, for example:

- Any way for an agent, a registry entry, a skill or an MCP server to get a capability activated
  **without the human's approval**.
- Sandbox escapes from a OneForAll-launched server (reading credential stores, writing outside its
  data dir, network when denied, inherited secrets).
- Bypassing integrity checks (npm integrity, skill hashes, tool-definition pinning).
- Getting prompt text, file contents or paths sent to an external discovery source.
- Tampering with the audit log in a way `oneforall audit verify` does not detect (other than a full rewrite; see below).
- Scanner bypasses for **realistic** malicious skills. These are welcome as regular PRs with a fixture, unless they reveal a systemic issue.

## Threat model (summary)

Full version: [docs/security.md](docs/security.md).

**Assets.** Your credentials, source code, prompts, machine integrity, and your control over
what runs.

**Adversaries we defend against**

1. A malicious or compromised **third-party capability**: a skill with harmful instructions, an MCP
   server whose code or tool descriptions are hostile, or a typosquat.
2. Hostile **registry content**: descriptions written to hijack the agent or to game ranking.
3. A **confused or manipulated agent** that tries to approve its own requests or loosen policy.
4. **Post-approval changes**: a package or server that changes after you approved it.

**Explicit non-goals (v0.1)**

- A fully compromised agent with unrestricted shell access as your OS user. It can do anything
  you can, including editing OneForAll's files. We raise the bar (PreToolUse guard, CLI refusing
  agent shells and non-TTY approvals), but we cannot stop it. Use your agent's own permission system.
- Malicious behaviour *inside the allowed envelope*. A server you approved with network access can
  send whatever you send it to its own backend. Approve network access deliberately.
- The audit log is tamper-**evident**, not tamper-proof: someone with write access can rewrite the
  entire chain.
- The heuristic scanner is a speed bump, not a guarantee. It will miss novel attacks.
- Windows has no OS sandbox in v0.1. Only environment scrubbing and a private HOME apply.

## Supported versions

Only the latest minor release receives security fixes during 0.x.
