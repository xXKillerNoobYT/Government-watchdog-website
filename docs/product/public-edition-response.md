# Read a verified public edition

The [meeting reader](public-meeting-reader.md) displays one approved public edition. This local adapter in `server/public-edition.ts` translates the three-town schema 3 projection into the display fields. It has no connection to the hosted Site, the reviewer Worker or a database. Its only dependency is a trusted server function `readCurrentPublicEdition()`. Never construct that callback from a request body, a query parameter, a browser cache or a file selected by the reader.

## Select before mapping

The backend selects a complete candidate using independently qualified approval of the exact release, records, stable IDs, revisions, matters, source versions and locators. The consumer must independently verify the release. Selection also checks the current durable withdrawal history and its minimum checkpoint. The mapper has no signing or approval capability. It checks field boundaries and references and rejects an incompatible response in full. The public verification time is display metadata.

| Selection | What a resident may see |
| --- | --- |
| available | Only the selected edition. The response preserves each record ID and revision ID, cited versions, official channels, dates and gaps. |
| missing | No edition has been supplied. A directory without a record cannot prove no meeting occurred. |
| withdrawn | The authoritative selection reports a withdrawal with no eligible replacement. Remove previous entries, links and outcomes. |
| unavailable | No trustworthy selection can be made. Display an availability message without disclosing the failure details. |

When importing an update fails, the selector can keep serving the last verified edition only if that edition still passes the current withdrawal check. If item A and item B share a PDF, withdrawal of A's revision disqualifies the old edition. A separately approved replacement can retain B and its page. The adapter cannot repair the release by deleting A locally. Historical IDs shown in a correction describe lineage and supply no active citation.

## Local contract test

`publicEditionResponse` accepts only GET for `/public/edition.json`. It returns JSON with `Cache-Control: no-store`. An unavailable result returns 503. The other three selection states return 200. No write route or fallback exists. The tests invoke the handler in memory and pass its result to the two reader modes. Run the following from the website repository.

```sh
node node_modules/vitest/vitest.mjs run --maxWorkers=1 test/public-edition-response.test.ts test/public-meeting-reader.test.ts
```

The test selector supplies invented inputs. It cannot establish independent authorization, a durable withdrawal, a working host or real source correspondence. Before integration, pair the precise producer and independent consumer fixtures, test persisted selection across restart and rollback, and verify withdrawal during an in-flight read. Any public serving package must remain isolated from protected assets and sessions. Keep storage and verification server-side. The existing public entry stays disconnected until that path is qualified.
