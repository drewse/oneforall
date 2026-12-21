# Security design

Each control below names the code that implements it and the test that checks it.

## Trust boundaries

```mermaid
flowchart TB
  subgraph Untrusted
    REG["Registry metadata<br/>(names, descriptions)"]
    SKL["Skill files"]
    SRV["MCP server code + tool descriptions + tool outputs"]
    AG["Agent requests<br/>(may be manipulated by any of the above)"]
  end
  subgraph Trusted["Trusted: the human + local policy"]
    U["You (terminal / host approval UI)"]
    POL["~/.oneforall/policy.json"]
  end
  REG -- "scan + sanitize" --> RANK["Ranking"]
  SKL -- "pin commit + hash + scan" --> REQ["Approval request"]
  AG -- "may only REQUEST" --> REQ
  REQ -- "permission summary" --> U
  U -- "approve" --> ACT["Activation"]
  POL --> RANK & REQ
  ACT --> SBX["Sandbox (seatbelt/bwrap)<br/>scrubbed env, private HOME"]
  SRV --> SBX
```

## Controls

| Requirement | Implementation | Verified by |
|---|---|---|
| Explicit approval for untrusted capabilities | `security/policy.ts#decide`: the only path to `auto` is `autoApproveTrusted` + allowlisted + trusted verified publisher + clean scan. All are off by default | `test/security.test.ts` "nothing new is auto-activated by default" |
| The agent cannot approve its own requests | CLI `approve` refuses agent shells (`CLAUDECODE`, Codex/Cursor/Gemini markers) and non-TTY stdin; plugin PreToolUse hook denies `oneforall approve/policy/secret/...` and writes to `~/.oneforall` | `test/gateway.test.ts` "approve refuses to run from an agent shell"; `test/security.test.ts` PreToolUse |
| Human approval inside the host | MCP elicitation when the client advertises it. The agent cannot answer an elicitation | `test/gateway.test.ts` elicitation test |
| Trusted publisher verification | npm scope, MCP Registry namespace (GitHub/DNS-verified by the registry), official plugin marketplace, GitHub org. Verification ≠ safety: weighted below maintainer curation | `test/core.test.ts` registry mapping; bench ranking robustness |
| Version pinning and integrity | npm: exact version + registry `sha512` integrity, re-checked against `package-lock.json` after install, mismatch aborts and deletes. Skills: commit SHA + SHA-256 over all files, re-verified by `doctor`/`inspect`. MCP tools: SHA-256 of definitions pinned on first start | `test/network.test.ts` integrity mismatch; `test/security.test.ts` tampering; `test/gateway.test.ts` rug pull |
| No install-time code execution | `npm install --ignore-scripts` into an isolated store | `installer.ts#installNpm` |
| Sandboxed execution | `security/sandbox.ts`: Seatbelt profile / bwrap. Deny network unless granted, deny reads of ~/.ssh, ~/.aws, ~/.config/gh, keychains, agent configs, OneForAll's own state; writes only to the capability's data dir and temp. A real probe detects a working sandbox | `test/gateway.test.ts` live probes (write escape, TCP connect, env secret) |
| Credential isolation | Scrubbed env (PATH/LANG only) + private HOME on **all** OSes. Per-capability secrets in a 0600 file, passed only to their capability, never logged | `test/security.test.ts` scrubbed env; gateway env probe |
| Allowlists / denylists | `policy.allow` / `policy.deny` globs over id, name, publisher, package. Kinds can be disabled; remote servers can be disabled | `test/security.test.ts` |
| Suspicious instruction detection | `rules/scanner-rules.json` (17 contributable rules) + hidden Unicode (zero-width, bidi, tag characters) + encoded blobs + keyword stuffing. Applied to skills, registry descriptions and tool descriptions | `test/security.test.ts`, `BENCHMARKS.md` |
| Clear permission summaries | `installer.ts#permissionSummary`, shown verbatim at approval | tests assert on its content |
| Audit logs | `security/audit.ts`: hash-chained JSONL; `oneforall audit verify` | `test/security.test.ts` tamper test |
| Revoke / uninstall | `disable`, `remove` (also deletes the store and secrets; only touches files OneForAll manages, verified by a marker file) | `test/security.test.ts` install→uninstall |
| Prevent unauthorized data transfer | External sources receive only taxonomy terms; network denied by default in the sandbox; remote servers show "your inputs are sent to <host>" at approval | `test/core.test.ts` "never sends prompt text to external adapters" |
| Untrusted content stays data | Descriptions sanitized (markup, hidden chars stripped, truncated) and labelled "third-party, untrusted"; descriptions with injection are never shown; proxied tool descriptions prefixed with their origin | `test/security.test.ts` ranking test |

## Known gaps (tracked on the roadmap)

- Tool **outputs** from proxied servers are passed through unscanned. Web content in a browser
  tool will often contain instruction-like text, and blocking it would break legitimate use.
  Outputs are labelled as third-party in the gateway instructions.
- Remote MCP servers run on someone else's machine. We can pin the URL, but not the code.
- No OS keychain integration yet. Secrets live in a 0600 file.
- No signature verification beyond npm provenance *presence*. Sigstore verification of
  provenance attestations is planned.
- Seatbelt is deprecated-but-functional on macOS. Anthropic's `sandbox-runtime` could replace it
  and add domain-level network filtering; that is a roadmap item.
