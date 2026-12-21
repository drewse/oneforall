1/ Coding agents get much better with the right tools: a browser, current docs, your DB. Getting them
there is manual, and marketplaces are already full of malicious skills.

I built OneForAll: install once, and your agent discovers what it needs, with your approval. Open source, MIT. 🧵

2/ On each prompt, a ~1 ms local check asks: is there a capability gap nothing installed covers?
Usually the answer is no, and it injects 0 tokens. When there is one, it adds a ~90-token note
with a candidate.

3/ The agent can only *request*. You approve with a one-time code in your own terminal (or the host
UI). Approvals from the agent's shell are refused, and a hook blocks them.

4/ Approved MCP servers are pinned to an npm sha512, installed with scripts disabled, and run under
Seatbelt or bubblewrap: no network unless granted, no ~/.ssh or ~/.aws, private HOME.

5/ They appear live in Claude Code through one gateway and MCP tools/list_changed, with no restart.
If a server later changes its tool definitions, it's quarantined.

6/ The honest numbers: 0% unnecessary suggestions on held-out negatives, but only ~62% recall on
fresh prompts. 5/7 catalog servers start in the sandbox. Task completion vs. a plain agent: not
measured yet.

7/ Writing those benchmarks caught a sandbox rule that silently re-enabled all networking. Tests
that try to escape are worth it.

8/ Looking for contributors: registry and ARD adapters, security rules, Codex, Cursor and Gemini
integrations, Windows sandboxing, and especially prompt sets from people who haven't seen our
taxonomy. https://github.com/drewse/oneforall
