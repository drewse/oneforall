# Contributing to OneForAll

Thanks for helping. The project is laid out so you can contribute one piece without needing to
understand the rest.

## Quick start

```bash
git clone <repo> && cd oneforall
npm install
npm test                      # unit + end-to-end (offline, ~15s)
OFA_NETWORK_TESTS=1 npm test  # adds real npm / GitHub / MCP Registry integration tests
npm run bench                 # regenerates BENCHMARKS.md (add -- --network for install/real-skill checks)
node dist/src/cli/index.js explain "your prompt here"
```

Tests never touch your real `~/.oneforall` or `~/.claude`: they use `OFA_HOME` and
`CLAUDE_CONFIG_DIR` under `.ofa-test/`.

## Where things live

| You want to… | Edit | Guide |
|---|---|---|
| Add a capability source (registry, marketplace, ARD, company index) | `src/adapters/` | [docs/writing-an-adapter.md](docs/writing-an-adapter.md) |
| Teach need detection a new kind of task | `src/core/taxonomy.ts` (data only) | see below |
| Add or fix a security rule | `rules/scanner-rules.json` + a malicious **and** a benign sample in `bench/fixtures/security.json` | see below |
| Add a curated catalog entry | `catalog/seed.json` | [docs/contributing-catalog.md](docs/contributing-catalog.md) |
| Support another agent host | `src/hosts/hosts.ts` (capability matrix) + `src/hosts/setup.ts` | [docs/compatibility.md](docs/compatibility.md) |
| Improve the sandbox on an OS | `src/security/sandbox.ts` + probes in `test/gateway.test.ts` | |
| Add benchmark prompts | `bench/tasks*.json` | [bench/README.md](bench/README.md) |

## Ground rules

1. **Never weaken the approval invariant.** No code path may activate a new capability without
   explicit human approval unless the user turned on `autoApproveTrusted` *and* allowlisted it.
   PRs that touch `security/policy.ts#decide` need two maintainer reviews.
2. **Untrusted text stays data.** Anything from a registry, skill or server must go through
   `sanitize()` before an agent sees it, and must never be interpreted as configuration.
3. **External adapters only see `SearchQuery.terms`.** Never send prompts, paths or file contents.
   The test "never sends prompt text to external adapters" must keep passing.
4. **Honest claims.** If you say something works on a host, say how you verified it in
   docs/compatibility.md. Benchmarks are generated, never hand-edited.
5. **Taxonomy changes:** don't tune against `bench/tasks.heldout*.json`. If your change was
   inspired by a held-out miss, say so in the PR. The set then counts as spoiled, and we freeze a new one.
6. **Security rules:** every rule needs a malicious fixture it catches and a benign look-alike it
   doesn't. Check that `npm run bench` shows no new false positives.

## Pull requests

- Keep PRs focused; include tests; run `npm test`.
- Describe user-visible changes in `CHANGELOG.md` under "unreleased".
- By contributing you agree your work is released under the MIT licence.

## Good first issues

See [docs/good-first-issues.md](docs/good-first-issues.md). Each one lists the files involved and
what "done" looks like.

## Conduct

This project follows the [Code of Conduct](CODE_OF_CONDUCT.md).
