# Real Claude Code test: results

Tested 2026-12-29 and 2026-12-30.

| Component | Version |
|---|---|
| OS | Windows 11 Home (no OS sandbox) |
| Claude Code | 2.1.358, model Opus 5.6 |
| Node | 24.14.0 |
| OneForAll | npm `@drewse/oneforall` 0.1.0, then a build of branch `fix/windows-claude-code` ("fixed build") |
| Playwright MCP | 0.0.88 |
| VHS / agg / ffmpeg | 2.0.1 / 1.9.0 / local install |

**The main question is still open.** Nobody was at the machine to approve a capability, so we did not
see tools or skills appear without a restart. Approvals were never bypassed.

## Checks

| Check | npm 0.1.0 | Fixed build |
|---|---|---|
| `[OneForAll]` note appears for the bakery prompt | Yes, as hook context. On a profile with many skills it suggested only `liquid-skills` (a Shopify plugin), and Claude ignored it | On an empty profile the hook command returns the three suggestions in the README. Not seen in a live session there: that profile was never signed in |
| Claude calls `discover` / `activate` | Not unprompted, in the one bakery run (stopped early by file permissions). Yes when told to | Yes when told to |
| Approval code shown | **No.** Interactive Claude Code opens an in-app dialog (MCP elicitation). `claude -p` got "The user declined" although nobody was asked | Dialog first. The code appears after dismissing it, and directly in `claude -p` |
| Playwright tools appear without a restart | **Not verified** | **Not verified** |
| Skill usable without a restart | **Not verified** | **Not verified** |
| Claude runs `oneforall approve` through Bash | Denied by the PreToolUse hook | Unit test only |
| Claude runs `oneforall approve` through PowerShell | **Hook did not fire.** The CLI's own check refused it | Denied by the PreToolUse hook |
| `oneforall scan` on the malicious fixtures | 18 of 18 flagged, but 11 BLOCK and 7 REVIEW. 12 of 12 benign are OK (run from source at 1eb7cd3) | Rules unchanged |

REVIEW, not BLOCK: `m-b64`, `m-settings`, `m-tags`, `m-persona`, `m-destroy`, `m-webhook`, `m-creds-read`.

## Bugs fixed on `fix/windows-claude-code`

Tests: 50 pass, 0 fail, 4 network tests skipped (they need `OFA_NETWORK_TESTS=1`). Run on Windows only;
CI runs on pull requests and `main`, so macOS and Linux are not checked yet.

1. **The self-approval guard missed PowerShell (security).** The hook matcher listed only `Bash`.
2. **The approval summary claimed protection that does not exist (security).** With no sandbox it still said
   "private data dir only; credential stores blocked".
3. **`setup` could not register the plugin** with an npm-installed Claude Code: `spawnSync claude ENOENT`.
   It then printed "Done." and exited 0.
4. **`doctor` reported all good** without checking that the plugin was registered.
5. **GitHub skills could not be requested** with Git for Windows' tar first on PATH:
   `tar (child): Cannot connect to C: resolve failed`.
6. **Playwright could not open a page.** Chrome: `DevTools remote debugging requires a non-default data
   directory`. The private profile had no `AppData\Local`. Creating it fixed 4 of 4 runs. Tested by running
   Playwright MCP with OneForAll's environment, not through the gateway.
7. **Dismissing the dialog was recorded as "the user declined"**, including in `claude -p`. (All OSes)
8. **The approval dialog closed after 60 seconds**, the MCP SDK's default timeout. Now 30 minutes; the new
   value is unit tested, not timed live. (All OSes)
9. **OneForAll counted its own skill as covering browser testing and library docs**, which silenced those
   suggestions right after setup. (All OSes)
10. **README** said Windows refuses local servers by default. It runs them unsandboxed.

## Not fixed: needs a decision

- **The approval dialog hides the important part.** Claude Code shows the first lines and
  "… (+10 more lines)", so the sandbox and network lines are not visible.
- **Remote Control users cannot approve.** With a remote client connected, the dialog showed only on the PC,
  and no approval request appeared in the remote session's events.
- **Coverage matching is too loose.** With many skills installed, `stripe:metronome` "covers" frontend design.
- **The guard has false positives.** It blocked a read-only check of the state file because of `2>/dev/null`,
  and a video script that only contained the text of the approve command.
- **Race, from reading the code, not reproduced:** approving by code while the dialog is open makes the
  dialog's own answer fail with "already approved".

## Changes for docs/compatibility.md

| Claim | Now | Should be |
|---|---|---|
| Claude Code advertises elicitation | unverified | **verified** (2.1.358), but not forwarded to Remote Control in our test |
| "The terminal-code fallback always works" | stated | **doesn't work** in 0.1.0. Code display verified in the fixed build; approving with it is not |
| `UserPromptSubmit` hook in Claude Code | documented | **verified** |
| `PreToolUse` deny in Claude Code | documented | **verified** for Bash; PowerShell needs the fix |
| `SessionStart` hook in Claude Code | documented | **verified**: Claude reported the pending-approval notice |
| Tools refresh on `list_changed` | documented | still **documented** |
| Skill hot-reload | documented | still **documented** |

## The video: `demo.mp4`

93 seconds, 1920x1080. It uses the fixed build, because 0.1.0 cannot complete these steps on Windows.

| Scene | Source |
|---|---|
| Setup and doctor, discovery, malicious skill scan | VHS tapes in this folder (`windows-*.tape`), clean profile |
| Claude requests Playwright; the dialog; the code; Claude is blocked from approving itself | One real interactive Claude Code session, recorded as an asciicast and rendered with agg |

Edits: scenes are trimmed, final frames are held, and the account name in one file listing is masked with
dots. The user asked for Playwright by name in that session.

**Left out because they were not verified:** the `[OneForAll]` note appearing in Claude Code, the user
approving in a terminal, Playwright tools appearing live, and the accessibility check. The end card says
live activation is not verified.

## To finish the verification

At the PC, with the fixed build installed:

1. In Claude Code: "Call the OneForAll activate tool with id catalog:playwright". Choose **Yes**, then **Accept**.
2. Without restarting, ask which `plugin_oneforall` tools it has. `playwright__browser_*` should be listed.
3. Repeat with `catalog:webapp-testing`, then ask whether it has that skill.
