### BL-20261125-2305-purchasing-failure-replays -- 2026-11-25 -- Reproduce the source-reference and fallback-price failures before changing the writer

Status: `Verified`

Scope or hypothesis: Reproduce both failures from the frozen purchasing qualification on the exact v10 code and saved drafts before fixing them or running new tasks.

Decisions: Keep all three original outcomes. Use the second and third cases as separate engineering controls. Apply the existing three-of-three, two-reader rule to the fresh qualification.

Changes: Replayed the five held finishes and the accepted native projection that produced the third memo. Retained digest-bound diagnostic records with the operator.

Evidence: The five second-slot drafts reproduced the five original refusal codes in order. The unchanged host re-rendered the third-slot draft to the exact delivered bytes. The input specified the fallback price and the export omitted it. Both original readers rejected that export.

Failures or blockers: The second task exhausted its allowance. A source reference can fail solely because a correct excerpt ends before the physical line ends. A memo can pass the native export checks and still omit a price the buyer needs for a fallback.

Limitations and non-claims: These are historical replays. They establish reproducibility and contribute zero new participant verdicts or weekly starts.

Paid exposure: Offline replay of saved synthetic material. Zero model dispatches.

Next gate: Replay the corrected source selection, including ambiguous and wrong-supplier references. Check the corrected fallback on the exact prior draft and a wrong-price control. Pin one corrected desktop build for three fresh tasks.

References: BL-20261125-2025-vendor-batch-decision and docs/experiments/vendor-decision-qualification.md.
