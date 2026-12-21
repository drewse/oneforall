## What and why

## How I tested it
- [ ] `npm test`
- [ ] `npm run bench` (if touching taxonomy, ranking or rules). Paste relevant numbers:

## Checklist
- [ ] Nothing new can activate without human approval by default
- [ ] Untrusted text is sanitized before an agent sees it; external adapters only receive taxonomy terms
- [ ] Compatibility claims say how they were verified (docs/compatibility.md)
- [ ] Not tuned against `bench/tasks.heldout*.json` (or I've said so)
- [ ] CHANGELOG.md updated for user-visible changes
