### BL-20261128-0628-grounded-desktop-corrections -- 2026-11-28 -- Bind the research minima to evidence and show staffing blocks per lane

Status: `Implemented`

Scope or hypothesis: Prevent sample-count and gain-threshold substitution and deliver a directly usable per-lane staffing request.

Decisions: Introduce version 15 for new calculated tasks. Preserve version 14 wire semantics, stored decisions and export verification.

Changes: Research mapping now selects original threshold excerpts. The host checks verbatim evidence and threshold context and reads the numeric sample floor and gain with its unit. Staffing renders the additional whole blocks per lane alongside their shortfalls.

Evidence: Regression tests cover basis points, percentage-point conversion, measured values outside a rule clause, changed excerpts, a count used as a gain, and the two-lane block split. Historical request and answer bytes still reproduce.

Failures or blockers: Verbatim text and units do not guarantee that the right protocol was selected. Score source extraction and actual exported decisions separately.

Limitations and non-claims: The preceding 4/6 result is retained. The corrected route must pass both its replay evaluation and an independent fresh qualification before any release claim.

Paid exposure: Zero provider fees. The existing local-only desktop qualification and admission checks apply.

Next gate: Score both original-case replays, then run six fresh masked decisions through the same build and report all positions.

References: BL-20261128-0624-grounded-desktop-first-result and docs/experiments/grounded-desktop-confirmation.md.
