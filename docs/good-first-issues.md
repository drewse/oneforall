# Good first issues

Ready to open as GitHub issues at launch. Each lists the files involved and what "done" means.

1. **Add 20 prompts to a new held-out benchmark set.** Write `bench/tasks.heldout-<yourname>.json`
   *without* reading `src/core/taxonomy.ts`. Done: the file is merged and BENCHMARKS.md gains a column. (No code.)
2. **Scanner rule: detect `npx -y <unpinned package>` in skills.** Files: `rules/scanner-rules.json`,
   `bench/fixtures/security.json`. Done: a malicious fixture is caught, a benign pinned `npx pkg@1.2.3` is not.
3. **`oneforall policy explain <id>`**: show why a capability would be allowed or denied.
   Files: `src/cli/index.ts`, `src/security/policy.ts`. Done: the output lists each rule evaluated; a unit test covers it.
4. **Catalog: add a well-known MCP server you use** following docs/contributing-catalog.md. Done: the bench install row is green.
5. **`oneforall history --json`** and `stats --json` for scripting. Files: `src/cli/index.ts`. Done: valid JSON output with a test.
6. **Taxonomy concept: "email" (sending/reading email via MCP)**. Files: `src/core/taxonomy.ts`,
   `bench/tasks.json`. Done: five positive and five negative dev prompts pass, and held-out numbers don't drop.
7. **Docs: Codex walkthrough with screenshots** in `docs/hosts/codex.md`.
8. **Detect `bwrap` AppArmor failure and print the exact fix in `doctor`.** Files: `src/security/sandbox.ts`, `src/cli/index.ts`.
9. **Windows: make `oneforall doctor` explain the missing sandbox and link to the roadmap item.**
10. **JSON Schema for `catalog/seed.json`** plus validation in CI. Files: `catalog/schema.json`, a test.
