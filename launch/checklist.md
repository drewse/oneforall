# Pre-launch checklist (for the maintainer)

Status as of 2026-12-21. Items marked ✅ were done in the build session; ☐ needs you.

## Repository
- ☑ Repo owner set to drewse; placeholders replaced.
- ☐ Set a maintainer contact for the Code of Conduct and enable **private vulnerability reporting** (Settings → Security).
- ☐ `git commit` (nothing has been committed yet) and push; check that CI passes on all 9 matrix cells. Windows and Linux have **not** been run yet; expect some fixes there.
- ☐ Create the issues listed in `docs/good-first-issues.md` with the `good first issue` label.
- ☐ Enable Discussions; pin a "held-out benchmark sets wanted" thread.

## Verification still owed
- ☐ Install Claude Code ≥ 2.1 on a machine and run the real flow once: setup → prompt → approve → tools appear live. This turns the "documented" rows in docs/compatibility.md into "verified" (Claude Code wasn't installed where this was built).
- ☑ Confirm whether Claude Code advertises MCP elicitation (for in-UI approvals). It does (2.1.358), but the dialog did not reach a Remote Control client.
- ☐ Try one header-authenticated remote server (GitHub MCP with a token).

## Release
- ☐ `npm publish` (name `oneforall` was free on npm on 2026-12-20; check again). Consider `--provenance` from CI.
- ☐ Tag v0.1.0 and paste `launch/announcement.md` into the release notes.
- ☐ Record the demo (launch/demo/storyboard.md; `vhs launch/demo/terminal.tape` for the GIF).
- ☐ Deploy `site/` (GitHub Pages works as-is: a single static file).

## Announce (in this order, spaced out)
- ☐ Show HN → r/mcp → r/ClaudeAI → LinkedIn/X → r/opensource. Reply to comments yourself.
