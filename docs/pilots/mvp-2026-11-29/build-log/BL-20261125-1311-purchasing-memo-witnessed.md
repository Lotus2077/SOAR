### BL-20261125-1311-purchasing-memo-witnessed -- 2026-11-25 -- Two readers accepted the first fresh memo with both purchasing decisions

Status: `Verified`

Scope or hypothesis: Can an executive act on a two-supplier, two-month purchase when a cheaper bid still needs clearance? The previous memo got both totals right and omitted the decision after each clearance outcome.

Decisions:
1. The sourcing proxy sealed the answer and criteria before testing. A separate reader checked the expected result against the four original files. Two other agents independently extracted the source facts. Their identities were bound before rendering, preserving their original fact mappings.
2. A third agent independently read the four sources and recorded the meaning of the pricing, clearance and signing clauses. This alternative was registered before running the stricter verifier or generating a memo. Only one memo reached the two judges.

Changes: Add the offline command `scripts/purchasing-witnessed-memo.py`. It checks both readings against the independently pinned source packet and witness, recalculates each monthly charge, names the buyer's next action and gives the award and signing authority for both outcomes. Its verification mode compares the delivered file byte for byte.

Evidence: The sourcing proxy accepted the memo as delivered, with two minutes of optional polish. The blind reader accepted it with four minutes of optional polish. Both found the costs and decisions correct. The maintained command reproduced the graded memo (`6816552a…`), rejected eight incorrect input mappings and rejected both altered exports. Six command regression tests passed. Sealed offline result `3b48c5667e2ae22cb96e7e0911dbf3706be1ddda0c565f6a358a8dc02fe918c2`.

Failures or blockers: The first, stricter verifier withheld the memo because it could not interpret the quote wording. Preserve that attempt and its 15 passing development tests. The independent witness supplied the semantic reading used in the accepted memo.

Limitations and non-claims: One synthetic case in the executive pilot. Separate agents supplied all three source readings. The participant was the sourcing proxy. Human use and end-to-end desktop delivery remain unmeasured by this trial. Zero weekly E5 jobs.

Paid exposure: Zero metered calls or charges for this trial.

Next gate: Run two isolated source-only readings in the stock desktop, apply the same verifier to their actual exports, and independently grade any memo released. Separately grade the stock desktop's ordinary purchasing memo on the same packet.

References: BL-20261125-1232-vendor-memo-offline-control, BL-20261125-0638-vendor-prepaid-review-held and docs/experiments/executive-prospect-pilot.md.
