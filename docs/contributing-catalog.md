# Adding a catalog entry

`catalog/seed.json` is the small, **maintainer-reviewed** list that ranks above unreviewed
registry results. To get an entry in:

1. The project is real, maintained and has a public repository or an official vendor page.
2. `publisher.verified` is `true` only if something verifiable backs it: an npm scope owned by the
   vendor (`npm-scope:@vendor`), an HTTPS endpoint on the vendor's domain (`https-domain:…`), a GitHub
   org (`github-org:…`), or the official plugin marketplace. Otherwise use `false`, with no exceptions.
3. Do **not** put versions in the catalog; versions and integrity are pinned at approval time.
4. `tags` use concept ids from `src/core/taxonomy.ts`. If no concept fits, add one there first.
5. Declare `env` (required secrets) and `network` honestly. They are shown to users at approval.
6. Run `OFA_NETWORK_TESTS=1 npm test` and `npm run bench -- --network`. The installation table
   in BENCHMARKS.md must show your server starting in the sandbox, or explain why it can't
   (e.g. needs a token).

PR description template: what it does, who publishes it, how you verified the publisher, and the bench row.
