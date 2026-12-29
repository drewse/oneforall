# Introducing OneForAll: capability discovery for coding agents that asks before it installs

Coding agents get much better when they have the right tools: a browser to test what they built,
current docs for the library version you use, or access to your database or error tracker. Getting
those tools means finding an MCP server, skill or plugin, installing it, configuring it,
remembering it exists, and hoping it isn't malicious. That last part is not hypothetical:
researchers have found over a thousand malicious skills in a single marketplace, and keyword
stuffing can push bad entries to the top of search results.

**OneForAll** is an open-source (MIT) layer you install once. When a task would benefit from a
capability your agent doesn't have, it notices, finds candidates, ranks them, and asks **you** to
approve one. The approved capability runs in an OS sandbox and appears in the running session.

## What works today (v0.1)

- **Task-aware, quiet by default.** A local function reads your prompt and your project's
  manifests, and speaks up only when there's a new gap nothing installed already covers. On
  held-out prompts where no tool was needed, it made 0% unnecessary suggestions. A suggestion
  costs about 90 tokens; staying quiet costs zero.
- **Local-first search.** It checks your installed MCP servers, skills and plugin marketplaces, a
  small maintainer-curated catalog, and your private skill directories. Official MCP Registry
  search is opt-in and receives only generic category words, never your prompt (a test enforces this).
- **Live activation in Claude Code.** One gateway MCP server proxies approved servers and announces
  them with `tools/list_changed`, so new tools appear without a restart. Skills use Claude Code's
  hot-reload. Plugins honestly need a reload.
- **Security as the core.** Nothing new installs without your approval. The agent can only
  request; approvals from agent shells are refused and blocked by a hook. npm packages are pinned
  to an exact sha512 and installed with scripts disabled. Skills are pinned to a commit and hash.
  Servers run under Seatbelt (macOS) or bubblewrap (Linux) with no network unless granted, no
  access to ~/.ssh, ~/.aws or keychains, a scrubbed environment and a private HOME. If a server's
  tool definitions change after you approved it, it is quarantined. Everything goes into a
  hash-chained audit log.

## What doesn't work yet, and the numbers

- **Recall is the weak spot.** On a fresh held-out prompt set, need detection recalled about 62% of
  needs, against 96% on the set we tuned on. It's a curated taxonomy with regexes; it misses
  unusual phrasing. The agent can still call `discover` itself when it hits a gap.
- **5 of 7** catalog npm servers install with scripts disabled and start in the sandbox. One needs
  a token; one fails to start under our restrictions.
- OAuth-based remote servers aren't proxied yet. Windows has no sandbox yet.
- **We haven't measured task completion against vanilla Claude Code yet.** The protocol is published,
  and we'll publish the results whatever they show.

Writing honest benchmarks found real bugs. A sandbox test showed that a Seatbelt `local ip` rule we
had copied silently re-enabled all networking. A real-skills scan showed our scanner flagged 13 of
Anthropic's 19 skills; after fixes it flags one, which goes to human review instead of being blocked.

## Try it

```bash
npm i -g @drewse/oneforall
oneforall setup
oneforall doctor
```

## Help wanted

Adapters (Agentic Resource Discovery, other marketplaces, company indexes), security rules, host
integrations (Codex, Cursor, Gemini CLI, Windows sandboxing), and above all **a benchmark prompt
set written by someone who hasn't seen our taxonomy**. See CONTRIBUTING.md and the roadmap.
