# Reviewed copies of a public notice

The [reader](public-current-reader.md) shows one meeting with each distinct posting. Someone checking a changed meeting time can compare what each source says without counting repeated announcements as independent confirmations.

## Display decisions

| Page | Simple and Kanban | Remaining acceptance |
| --- | --- | --- |
| Town | The directory keeps approved current and historic channel periods separate. | Complete board inventory and real channel evidence in all three towns |
| Board | Meeting identity preserves separate sessions on the same date. Notices have status, gaps and direct source links. One grouped announcement occupies a single section inside its existing meeting. | Native keyboard travel, long labels, narrow widths and zoom |
| Meeting | A pending agenda is distinct from a cancellation. The revision history and later packet retain separate citations. A grouped posting keeps its own account, date and factual detail when cited. A reviewed distribution link adds no new factual support. | Real revised packets, disagreements, unavailable links and historical archive checks |
| Item and matter | Cross-post groups apply only to the meeting notice. Each appearance and action keeps its own source and locator, independent of other appearances. | Live original page and recording checks across boards and years |

Source disagreements must come from reviewed details and gaps. No vote-counting, timestamp comparison or automatic merging determines which assertion is true. An ordinary missing group leaves direct citations separate. An uncited catalog post stays hidden unless its exact version belongs to an approved group anchored in the meeting's direct citations. No group means no implied membership.

## Server integration

The detached authority is the same server-only callback as the segmented reader. It may additionally return `postReviews` as a list of reviews with these fields.

- `generation`, `indexSha` and `partitionSha` are the exact selected release and C1 bytes. This binding includes every original URL and active version.
- `groups` contains only the independently approved projection from backend commit `9703c929688337532131d7742613d82203b2755b`. Each row has `groupId`, `meetingId`, `meetingRevisionId`, `issuerId` and `sourceVersionIds`.
- `issuers` contains qualified bindings with `edition_sha256`, `issuer_id` and `source_version_id`. Do not obtain these from browser input or infer identity from an account label.

The caller must qualify each record, binding and group before supplying the projection. The server checks association with the exact selected partition before it combines meetings. An invalid supplied projection withholds the response. A change during the read also withholds the old response. The client receives only a local grouping label and mapped public sources. It receives no detached approval objects. A repeated citation of one exact posting contributes one link.

A withdrawn active source makes its edition ineligible. The producer must supply a newly approved replacement excluding that source, with updated meeting and affected group approvals. Never remove a link from an old edition and call the remainder current. Without a valid replacement, the old withdrawal still applies.

## Local verification

```sh
node node_modules/vitest/vitest.mjs run --maxWorkers=1 test/current-history.test.ts test/public-meeting-reader.test.ts test/public-edition-response.test.ts test/reviewed-posts.test.ts test/public-postings.test.ts
node node_modules/typescript/bin/tsc --noEmit --target ES2022 --module ESNext --moduleResolution bundler --strict --noUnusedLocals --noUnusedParameters --skipLibCheck --verbatimModuleSyntax --types vite/client,vitest/globals src/public-main.ts server/public-preview.ts local-reader/main.ts test/public-preview.test.ts server/public-history-worker.ts reader-entry/main.ts test/current-history.test.ts test/public-coverage.test.ts test/public-postings.test.ts test/reviewed-posts.test.ts
node scripts/build-public-reader.mjs ../new-public-output
node scripts/check-no-direct-exposure.mjs --emitted ../new-public-output/client
```

The tests use isolated synthetic inputs. The build has no production issuer, real approvals or publishable records. Preserve the existing Sites identity, protected Worker and separate deployment gates.
