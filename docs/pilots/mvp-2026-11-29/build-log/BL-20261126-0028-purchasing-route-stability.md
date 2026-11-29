### BL-20261126-0028-purchasing-route-stability -- 2026-11-26 -- Replay the effect of attachment packaging and decision checks

Status: `Implemented`

Scope or hypothesis: Did packaging change the purchasing workflow independently of the writer, and did the previous host accept decisions that conflicted with the available evidence?

Decisions: New purchasing records use v12. Historical records keep their original writer and release rules. The three-start qualification still requires three paired acceptances.

Changes: Read priced alternatives in shared sources, bind a numbered passage to its named supplier, and show the writer one complete source-linked example. Check clearly comparable cutoff intervals and explicit fallback-order contradictions in the action text. Preserve buyer-specified exceptions and allow uncertain cases to reach independent judgment. Classify a final decision hold as terminal, consistent with the other purchasing holds.

Evidence: All three historical inputs switched cost routing in v11 when the identical quote bytes were split between files. V12 chose the comparison in all six presentations. All three authentic pairs of supplier headings now resolve and cross-supplier assignments fail. The decision check withheld both previously rejected actions and passed their diagnostic corrections and the untouched accepted memo. Decision replay SHA-256 `4562bb795eab18f97a495161ae1c52b5ef2e61f06d3294dfde273099f0628aae`.

Failures or blockers: V11 could submit a 28-hour interval for two cutoffs 20 hours apart and direct a buyer to a costlier fallback. The replay isolates those checks from the separately tested cost projection.

Limitations and non-claims: The five scripted Electron scenarios exercised desktop mechanics. One forced a shared-quote draft through repair and export. Qualified buyers have yet to judge fresh v12 outputs. Weekly positions and the earlier rejections stand.

Paid exposure: Offline replays and scripted local fixtures, zero cloud dispatches or provider charges.

Next gate: Preserve this candidate for the registered purchasing study. A purchasing result alone cannot establish general harness reliability.

References: BL-20261125-2328-purchasing-reference-batch, BL-20261125-2312-purchasing-lines-and-fallback and docs/experiments/vendor-decision-qualification.md.
