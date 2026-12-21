**Title:** Show HN: OneForAll – capability discovery for coding agents that asks before it installs

**URL:** https://github.com/drewse/oneforall

**Text:**

I built OneForAll because getting the most out of Claude Code meant manually finding and wiring up
MCP servers and skills, while reading research about malicious skills topping marketplace searches.

It's a CLI, a Claude Code plugin and an MCP gateway. On each prompt, a ~1 ms local function decides
whether there's a capability gap, such as e2e browser tests, current library docs or Stripe. If
there is, it suggests a candidate from what you've installed, a small curated catalog or (opt-in)
the official MCP Registry. The agent can only request activation. You approve with a one-time code
in your own terminal or through the host's approval UI. The approved server is pinned to an npm
sha512, installed with scripts disabled, and run under Seatbelt or bubblewrap with no network unless
granted and no access to ~/.ssh or ~/.aws. It appears live through MCP `tools/list_changed`, with no
restart.

Things I'd like feedback on:

- The approval model. The agent runs as you, so this can't stop a fully compromised agent with a
  shell. It refuses approvals from agent shells and uses a PreToolUse hook to block them.
- Need detection is a curated taxonomy. It's quiet (0% unnecessary suggestions on held-out
  negatives) but recall on a fresh held-out set is only ~62%. I'd love a held-out prompt set from
  people who haven't seen the taxonomy.
- Benchmarks include the unflattering parts: 5/7 catalog servers start under the sandbox, and
  there's no task-completion comparison yet.

MIT. macOS is the most tested; Linux uses bwrap; Windows has no sandbox yet.
