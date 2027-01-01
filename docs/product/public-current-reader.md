# Current public meeting reader

This local candidate connects the [public history plan](https://chatgpt.com/space/page_d2fdb131c1c081919551a51776acfb55) to a distinct public-only package. The default Worker has no approval provider. It returns 503 without meeting data. The existing public landing build and protected reviewer Worker keep their own entry points.

## Read contract

The hosting composition must supply a public-only database as `DB`, a binding limited to the emitted `client/` as `ASSETS`, and a trusted, server-only approval provider to `createPublicReader`. The provider must independently validate the current release, contributor approvals, source versions and record digests before returning its exact generation, index SHA-256 and current withdrawal sequence and checkpoint SHA-256. Injected test values exercise this boundary. A database digest or a client's choice cannot grant approval.

Only GET requests for the public HTML, compiled assets and `/public/edition.json` are routed. The latter has no query parameters. Successful reads are non-cacheable. Only `available` carries data. Missing means there is no selected edition. Withdrawn means suppression blocks this selection. Lost proof, drift, malformed rows, database failures and unmet freshness requirements withhold the entire edition as unavailable.

The authoritative schema and coherent selection query come from Government-watchdog backend commit `24044ec8ce74b0b483bd564faf31ed26ba698eb2`, scripts/public_edition_segments.sql and the generated read operation. The build pins both exact byte streams. Coordinate revisions with the producer before updating either pin. For each snapshot the Worker reads the ordered partitions and their withdrawal targets in one database batch. It verifies all bytes against the approved index and reconstructs every target from active source and record revisions. It checks the complete mapped view, refreshes the independent approval and checks a second coherent snapshot before responding. Neither an old selection nor a subset is substituted.

The six-table migration is schema only. A separate trusted publisher must handle guarded writes and maintain withdrawals across pointer changes and rollback. Reject an incomplete schema. When the installed schema is already identical, skip the migration. Reverting the Worker does not undo storage changes. Any rollback target must still enforce current withdrawals and trusted minimums. Otherwise withhold data until a compatible version is ready. No deployed binding or migration is assumed here.

## Resident paths

| Location | Reader experience | Outstanding proof |
| --- | --- | --- |
| `#/meetings/simple` and `#/meetings/kanban` | Town directory, listed dates and explicit gaps | Approved inventory for Alpine, Sandy City and Anchorage |
| Add town ID | Board and channel lists with former names and periods | Complete roster, separate district relationships and dated coverage |
| Add board ID | Date-ordered list or status lanes. Earliest and latest links keep same-day meetings distinct | Complete historical reach and ongoing notices |
| Add meeting ID | Notice, original postings, changes, cancellations and agenda when available | Exact posting chronology against the public originals |
| Add appearance ID | Item, cited outcome, evidence links and reviewed matter chronology across boards | Issuer validation and live page or timestamp destinations |

The reader never infers a vote from an agenda listing. It uses ordinary links and focuses the destination heading. Users can request an update and the foreground page checks each minute. A stable mapped payload keeps the current reading position. A changed or unavailable edition replaces old results. Leaving the page clears the display and resuming requires a new read. These controls cannot retract material already received by a visitor.

## Local checks

Run from the repository root with locked development dependencies. Use an unused external output directory.

```sh
node node_modules/vitest/vitest.mjs run --maxWorkers=1 test/public-preview.test.ts test/public-edition-response.test.ts test/public-meeting-reader.test.ts test/public-lane.test.ts test/public-build-boundary.test.ts test/current-history.test.ts test/public-coverage.test.ts
node node_modules/typescript/bin/tsc --noEmit --target ES2022 --module ESNext --moduleResolution bundler --strict --noUnusedLocals --noUnusedParameters --skipLibCheck --verbatimModuleSyntax --types vite/client,vitest/globals src/public-main.ts server/public-preview.ts local-reader/main.ts test/public-preview.test.ts server/public-history-worker.ts reader-entry/main.ts test/current-history.test.ts test/public-coverage.test.ts
node scripts/build-public-reader.mjs ../reader-check
node scripts/check-no-direct-exposure.mjs --emitted ../reader-check/client
```

The package contains a public client, one server module and a separate schema copy. Keep synthetic fixtures, approval stubs, private credentials, runtime files and reviewer routes outside it. The producer limits a single index to 16 segments, each at most 990,000 bytes. The three-segment exercise cannot establish full archive capacity or hosted limits. No time cutoff is used. Hosted verification still needs an approved source pair, a qualified issuer, an ingestion path, tested persistent rollback, independent release review and uncached desktop, tablet and phone checks at the existing Site.
