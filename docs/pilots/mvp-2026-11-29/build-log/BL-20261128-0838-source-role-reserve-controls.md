### BL-20261128-0838-source-role-reserve-controls -- 2026-11-28 -- Reserve tests found a price attributed to the wrong supplier

Status: `Verified`

Scope or hypothesis: Evaluate the revised research reader and the unchanged purchasing reader on independent reserve controls and a supplemental challenge using the actual purchasing wire format.

Decisions: Keep commit `fe2b9a5` outside desktop dispatch. Retain the first-use scores and the original four purchasing controls that the interface cannot express.

Changes: Scored both panels without exposing them to the builders before the candidate freeze.

Evidence: The candidate was correct on 42 of 48 exercised controls, from 52 assigned. Research was correct on 24/27. Purchasing was correct on 18/21 exercised across the panels.

Failures or blockers: Five supported decisions were withheld. One purchasing decision used a price quoted by another supplier in the selected supplier’s section and recommended the wrong award.

Limitations and non-claims: These diagnostic runs used supplied selections and no live model. No desktop replay or fresh task had started.

Paid exposure: Zero provider fees.

Next gate: Resolve the ownership of each quoted pack price and recognize the purpose of the research condition in either clause order. Use new independently sealed and fully expressible controls before desktop dispatch.

References: BL-20261128-0833-source-role-first-controls and sealed combined score `3d42dfad466b92ea2a5a278eb78e576ebbe239643bab1f17a7ed6e6155bed64b`.
