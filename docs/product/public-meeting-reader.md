# Three-town public meeting reader

W01 implements the public navigation in [the three-town plan](https://chatgpt.com/space/page_d2fdb131c1c081919551a51776acfb55). At base `d485be4e`, the anonymous entry rendered the Alpine landing page alone. The existing private board, timeline and session remain separate. [Reader design](https://app.notion.com/p/3efa776a198d815885dac7a4338af97f) and [data relationships](https://app.notion.com/p/445a776a198d81ba97aacbc126b5aa49) inform these choices.

| Address under `#/meetings/{simple,kanban}` | Reader task |
| --- | --- |
| root | Choose Alpine, Sandy City or Anchorage. A listed town does not imply verified coverage. |
| `/:area` | Find the board by name or former name. Distinguish town channels from board accounts and current channels from historical ones. |
| `/:area/:board` | Read coverage dates, gaps, announcements and changes. Simple orders notices by date. Kanban groups by meeting status. |
| `/:area/:board/:meeting` | Check the issuing body, every verified post and corrections. Follow the official agenda order. A special session may have a notice alone. |
| `/:area/:board/:meeting/:appearance` | Inspect a source page or recording time. Distinguish an agenda listing from an independently cited outcome. Follow the matter across boards in chronological order. |

The two modes preserve the same address components and the same full history. The newspaper layout uses serif headlines, text labels for status, visible focus outlines and ruled sections. Narrow screens stack the lanes. Meeting status and recorded actions have separate meanings. An announcement never proves attendance or a vote.

## Delivery boundary

`src/public-main.ts` supplies no edition while public records are unavailable. The landing page links to town discovery. Board, meeting and item pages require an admitted edition. The example records live only in `test/public-meeting-reader.test.ts`. The public module list in `vite.config.ts` excludes the private application.

`src/ui/public-edition.ts` describes display values after publication checks. It is not an import format. Do not cast an API response into this model. The current export cannot establish all required identities. Before enabling data, the producer and consumer must agree on a new version of the public contract, isolated from reviewer receipts.

- Bind an approved revision to each public record and source locator. Validate public URLs and issuer ownership at the time of posting. Include only approved text and channels. Group cross-posts without collapsing distinct direct links.
- Require unique board and meeting IDs across towns and unique appearance IDs within a meeting. Preserve official ordering. Supply ISO calendar dates, local times where known, and the complete history without an age filter. Only reviewed links establish a matter ID.
- Verify the entire candidate before changing the active edition. Keep verified results during failures. Apply withdrawals across active, cached and rollback editions, including withdrawal of the final record. Missing records alone cannot establish withdrawal.

## Remaining work

The authorized publisher must qualify a real release and rollback in private preview before publishing. Keep all ingestion and authorization outside the browser. The existing Worker reserves the reviewer API namespace. Public delivery needs its own approved path. The current Site has no verified public data binding. If D1 is selected, use a logical binding in the existing hosting manifest, schema-only migrations and independent preview data. Apply approved records separately. Preserve compatibility with the previous Worker because schema migrations can outlive failed releases.

Public ingestion, reviewed data, deployment and live acceptance remain separate checks. Verify the original page or timestamp in all three towns on desktop, tablet and phone. Retain the console and package checks for the existing public lane.
