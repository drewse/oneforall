# Reddit drafts

Post to each community separately, a few days apart, and follow each sub's self-promotion rules
(check the sidebar; some require a flair or a ratio of non-promotional activity). Answer comments
yourself.

---

## r/ClaudeAI

**Title:** I made an open-source plugin that finds MCP servers/skills for Claude Code when a task needs them — and makes you approve each one

Body:

Claude Code got noticeably better for me once it had Playwright, Context7 and the frontend-design
skill. But I kept forgetting what to install for which task, and I don't love giving random
marketplace servers access to my machine.

OneForAll is a plugin + CLI:
- On each prompt, a local check (~1 ms, no network) looks for a capability gap. If there is one, it
  adds a ~90-token note listing a candidate. Most prompts get nothing.
- Claude can request activation; **you** approve with `oneforall approve CODE` in your own
  terminal. It refuses approvals coming from Claude's shell.
- Approved MCP servers run sandboxed (no network unless granted, no ~/.ssh or ~/.aws) and show up
  in the same session through the gateway. No restart.

Honest limitations: recall of the detector is ~62% on held-out prompts (it's conservative), OAuth
remote servers aren't supported yet, and Windows has no sandbox. Benchmarks with all the misses are
in the repo.

Repo: https://github.com/drewse/oneforall. Feedback very welcome, especially on prompts where it stayed silent and shouldn't have.

---

## r/mcp

**Title:** An MCP gateway that adds servers at runtime via tools/list_changed, with sandboxing, integrity pinning and rug-pull detection

Body (technical):

- One gateway server is registered with the client. Approved downstream servers (npm or remote)
  are proxied as `<alias>__<tool>`, and `notifications/tools/list_changed` is sent when the set changes.
- npm servers: exact version + registry sha512, `npm install --ignore-scripts` into an isolated
  store, integrity re-checked from the lockfile.
- Launch under Seatbelt/bwrap: deny network unless granted, deny credential dirs, writes only to a
  private data dir, scrubbed env, private HOME.
- Tool descriptions are scanned for poisoning; flagged tools are dropped. The tool-definition hash
  is pinned on first start, and the server is quarantined if it changes.
- Discovery from the official registry sends only taxonomy terms.

I'd love reviews of the sandbox profiles, and adapters for other registries/ARD. Repo: https://github.com/drewse/oneforall

---

## r/opensource

**Title:** OneForAll: MIT-licensed, local-first capability discovery for AI coding agents, looking for contributors

Short intro + "good first issues" link + the held-out-benchmark ask. Keep it about the project and how to contribute.

---

## r/commandline

**Title:** `oneforall`: a CLI to discover, approve, sandbox and audit the tools your coding agent uses

Lead with the CLI: `discover`, `explain`, `approve` (shows a permission summary), `inspect`,
`audit verify`, `doctor`. Include one asciinema/VHS recording.
