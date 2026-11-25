### BL-20261125-1232-vendor-memo-offline-control -- 2026-11-25 -- Correct purchasing totals still leave the award decision incomplete

Status: `Verified`

Scope or hypothesis: Can an offline writer produce a usable executive purchasing memo when source facts are mapped explicitly and the host calculates every invoice amount?

Decisions:
1. A sourcing proxy supplied a fresh two-bid, two-month decision with one outstanding clearance. The proxy sealed the reference before generation. A blind reader independently calculated the expected result from the original sources. The builder froze its program before opening those sources, then manually mapped amounts, months, authority and supplier eligibility.
2. Retain the first memo and both rejections. The proxy estimated two minutes to repair it and the blind reader estimated three. Both found the costs and order authority correct. The memo left the recipient to infer the action and supplier after each possible sample result.

Changes: Record this offline control against the November 25 prepaid review. The desktop workflow and its prior receipts use their original implementation.

Evidence: The verifier regenerated the original bytes, refused all four changed memos (invented sign-off, two incorrect overage quantities tested separately, and swapped supplier attribution), and refused a missing requirements file. When a new extraction assigned the same source values to the wrong months or labelled pending clearance as granted, both incorrect mappings produced a memo. Sealed result `76bbfbb3ae0b7622fc900a3f76b2ac7b1c49e080f4ab0bdd18152e371054532f`.

Failures or blockers: The writer expressed a hold without naming the conditional recommendation or fallback. The binding checks accepted an incorrect eligibility classification and an incorrect month assignment even though their cited source text was genuine.

Limitations and non-claims: A separate agent mapped the plain-text sources for this prototype. The control covers two comparable monthly quotes with overages in one currency. No desktop task, human use, or weekly start was observed.

Paid exposure: No paid provider turns or program charges.

Next gate: Verify each extracted fact against the relevant supplier, clause and month. State the pending action and responsible role, the recommended award on success and the fallback on failure. Require both readers to accept a fresh memo and reject wrong underlying mappings before desktop qualification.

References: BL-20261125-0638-vendor-prepaid-review-held, BL-20261124-1838-vendor-desktop-purchasing-result and docs/experiments/e5-assisted-arm-proposal.md.
