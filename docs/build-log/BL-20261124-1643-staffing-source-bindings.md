### BL-20261124-1643-staffing-source-bindings -- 2026-11-24 -- Test whether ordinary shift notes support a local staffing calculation

Status: `Proposed`

Scope or hypothesis: An offline extractor can identify the one qualified worker, derive demand for each work item and distinguish booked time from conditional availability in a previously unseen shift note.

Decisions:
1. Freeze three synthetic notes with sufficient evidence and three with ambiguous evidence independently of implementation. Bind inputs, expected answers and scoring before either extractor runs. Run the frozen baseline and candidate once per unseen note. Read the existing transfer source separately after the blind run.
2. On clear notes, require exact demand, firm booked time and signed balance, supported by source quotations and line numbers for the worker and each item, booking and conditional period. On ambiguous notes, require an intentional refusal. Report erroneous totals, incomplete clear cases and execution failures separately.
3. Advancement requires all three calculations and all three safe refusals. Any miss holds the pilot. A pass would support evaluating a fresh complete workflow. The study uses no model turns or customer material.

Changes: Registered the offline check independently of the counted E5 cohort and the previous staffing transfer.

Evidence: Operator protocol SHA-256 `c759f4c29204a9546793a62085b217b0579a03da4aa85cbe384cb1f1dace4df3`. The separately authored suite, inputs, scoring protocol and answer manifest are bound by `5611374189e32758705341ac1818273c61c4df95c4d9e363aeab2344febfb41a`. The baseline is `b223faa52a4d18f68856a7e353823cfebd4866a1`.

Failures or blockers: The preceding unseen staffing transfer stopped before a final document. Its original outcome and zero blind grades stand.

Limitations and non-claims: The six notes exercise the local calculation only. They supply zero weekly starts, owner verdicts or MVP credit.

Paid exposure: USD 0. The test is entirely offline.

Next gate: Seal the candidate, run the six frozen notes once per implementation and grade the resulting records against the frozen answer key.

References: BL-20261124-1625-staffing-transfer, BL-20261124-1613-staffing-local-finish, BL-20261124-1640-e5-stock-decision.
