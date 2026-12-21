# Agent-level evaluation protocol (not yet run)

Goal: measure whether OneForAll actually helps an agent. Claims about task completion will only
appear in BENCHMARKS.md after this has been run and published, whatever the result.

## Design

- **Tasks**: 20 small repositories with a task each, where a capability plausibly matters, plus
  10 where none does (control). Examples: "add an e2e test for the signup form", "fix the
  contrast issues", "migrate to library vX". Each has an automated checker (a test suite or script).
- **Arms**:
  1. vanilla Claude Code;
  2. Claude Code + OneForAll (approval auto-accepted by a scripted human, to isolate discovery quality);
  3. Claude Code with all catalog servers preinstalled (the "install everything" baseline).
- **Runs**: 3 per task per arm, headless (`claude -p`), same model, fresh `HOME`s.
- **Metrics**: checker pass rate; total input/output tokens (from the usage report); wall time;
  number of capabilities activated; unnecessary activations on control tasks.
- **Reporting**: raw transcripts are archived and per-task results published, including losses.

Cost is roughly 20×3×3 agent runs. Volunteers with API credits who can run a shard are very welcome.
