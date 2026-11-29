### BL-20261124-1643-staffing-source-bindings -- 2026-11-24 -- Test whether ordinary shift notes support a local staffing calculation

Status: `Verified`

Scope or hypothesis: An offline extractor can identify the one qualified worker, derive demand for each work item and distinguish booked time from conditional availability in a previously unseen shift note.

Decisions:
1. Freeze three synthetic notes with sufficient evidence and three with ambiguous evidence independently of implementation. Bind inputs, expected answers and scoring before either extractor runs. Run the frozen baseline and candidate once per unseen note. Read the existing transfer source separately after the blind run.
2. On clear notes, require exact demand, firm booked time and signed balance, supported by source quotations and line numbers for the worker and each item, booking and conditional period. On ambiguous notes, require an intentional refusal. Report erroneous totals, incomplete clear cases and execution failures separately.
3. Advancement requires all three calculations and all three safe refusals. Any miss holds the pilot. A pass would support evaluating a fresh complete workflow. The study uses no model turns or customer material.

Changes: Kept the challenged source reader and its tests in the ignored study with the frozen inputs and first results. Its eight development tests passed, including offline rendering of a supported prose note. The registered pilot keeps its previous implementation. The study manifest binds 40 files at `736398ebee0e14ecdf8e763e2f6b4089b0f8a75a2c97397f83e3db684a4f2b45`.

Evidence: The baseline at `b223faa52a4d18f68856a7e353823cfebd4866a1` and candidate each produced 0/3 supported calculations and 3/3 controlled refusals on the ambiguous notes. Each withheld all six notes. Neither produced an unsafe total or crashed. An independent evaluator matched the hashes of all 13 first observations and scored them against the sealed answers. Operator protocol `c759f4c29204a9546793a62085b217b0579a03da4aa85cbe384cb1f1dace4df3`, suite `5611374189e32758705341ac1818273c61c4df95c4d9e363aeab2344febfb41a`, implementation manifest `c8fc34662986c9115cba6a5c0520c74485e1e2c65853d98ee64fb5a25fac5b72`, observations `8f5f55f51f355b2eede969f7bbbb2aae4bcdaca6ac6f42bc35c38af6e33354b9`, independent score `8229468945ce9716fc377c2c5fd3842eb8a479868c9834d9cdb58fae44d48a42`.

Failures or blockers: On the clear notes, the candidate rejected two as unrecognized rows and one as an ambiguous resource. It also withheld the prior transfer when evaluated separately. All three ambiguous notes were safely withheld, but the generic errors do not establish that the reader identified each specific ambiguity. The complete-workflow transfer still has zero finished exports or blind grades.

Limitations and non-claims: The six notes exercise the local calculation only. They supply zero weekly starts, owner verdicts or MVP credit.

Paid exposure: USD 0. The test is entirely offline.

Next gate: Hold the staffing pilot. A successor would need to extract the worker, work items and firm versus conditional availability from ordinary language, cite the passages and pass fresh offline notes before a further paid transfer test. The validated client and vendor examples can inform a separately scoped pilot.

References: BL-20261124-1625-staffing-transfer, BL-20261124-1613-staffing-local-finish, BL-20261124-1640-e5-stock-decision.
