### BL-20261125-1643-vendor-cost-table-page-fit -- 2026-11-25 -- Build supplier totals from the displayed charges and check the requested page

Status: `Implemented`

Scope or hypothesis: The November 25 trustee memo selected the correct bid but double-counted a bundled charge in its displayed rows and overflowed one page. Can the desktop catch both issues before delivery?

Decisions:
1. New vendor tasks use persisted task version 9. For a requested financial comparison the writer supplies a single cost breakdown with component identifiers and selected source filenames. The host calculates each column and its total in integer minor units. It keeps deposits separate and identifies unknown prices.
2. When one page is requested, Chromium lays out the final plain text at 11 points on portrait US Letter or the requested A4, with 0.75-inch margins. The writer can respond to a failed check within the original task budget. A changed reviewed output must pass the page check too.

Changes: Preserve the writer checkpoint and derive the customer-facing comparison from it. Bind the rendered document to the native export and existing v3 receipt. Review-size limits apply to the actual outgoing text. A deadline expiring after durable local submission permits the terminal verification to finish, and user cancellation still wins. Version 8 preserves its original task rules.

Evidence: The original rejected export overflows in the native page check. Re-expressing the historical table with a bundled fee repeated as a separate component triggers a hold. Entering the bundle once reproduces all three independently checked totals. Native layout tests exercise soft wrapping, manual line breaks, A4 and Letter.

Failures or blockers: The check can detect repeated declared component identifiers. Reading which services a supplier actually bundled, identifying eligible offers and assigning authority still require source interpretation.

Limitations and non-claims: The exported file remains plain text. Pagination refers to the documented print layout. Different paper sizes, fonts or margins in the recipient's editor can change the layout. These regression controls supply no participant verdict.

Paid exposure: Zero metered provider calls for development and controls.

Next gate: Run one newly frozen three-bid case in the identified candidate build. Record the first terminal outcome, both verdicts on any delivery and the participant's timing separately from the historical negative control.

References: BL-20261125-1445-fresh-three-bid-desktop and BL-20261125-1328-purchasing-memo-desktop-transfer.
