# Benchmarks

`npm run bench` (offline) and `npm run bench -- --network` (adds real installs and real-skill
scans) regenerate `../BENCHMARKS.md` and `results.json`. Never edit those by hand.

## Data sets

| File | Role | Rule |
|---|---|---|
| `tasks.json` | dev set, used while tuning the taxonomy | optimistic by construction |
| `tasks.heldout.json` | held-out #1, first-run result frozen in `results.heldout-v1-first-run.json` | spoiled (it informed a tuning pass) |
| `tasks.heldout-2.json` | held-out #2 | never tune against it |
| `fixtures/security.json` | synthetic malicious and benign skills and tool descriptions | every new rule needs both kinds |

**The most useful contribution** is a held-out set written by someone who hasn't read the taxonomy.
Name it `tasks.heldout-<handle>.json`, add `"frozen": "<date>"`, and open a PR. We'll add a
column. If the numbers go down, that's the point.

## What is measured, and how

- *Need detection*: precision and recall over concepts above the hook threshold, the
  unnecessary-discovery rate (spoke up on a negative prompt), and positives with at least one correct concept.
- *Selection*: top-1 against acceptable ids, local sources only, with nothing installed.
- *Latency*: in-process hook calls, and a cold `node` process per prompt (what Claude Code pays).
- *Tokens*: characters of injected context ÷ 4. This is a heuristic, not a tokenizer.
- *Security*: detection, block and false-positive rates on the fixtures; ranking robustness
  with adversarial listings (keyword-stuffed, injected, typosquat) placed next to each catalog entry.
- *Network*: scanner verdicts on `anthropics/skills`; catalog npm servers installed with
  scripts disabled, integrity-checked and started in the sandbox.

Agent-level evaluation is described in `agent-eval/README.md` and has **not** been run yet.
