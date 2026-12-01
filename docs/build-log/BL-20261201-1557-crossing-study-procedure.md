### BL-20261201-1557-crossing-study-procedure -- 2026-12-01 -- Register the same-document crossing study of the v21 calculated route

Status: `Proposed`

Scope or hypothesis: Which limits delivery on the pilot's v21 calculated-decision route (`f6d41bf`): the host's reader, the local model's accuracy, or the recovery policy? This is step 2 of the harness review's section 7, before more route code. Documentation only.

Decisions: None taken. The procedure in docs/experiments/crossing-study-2026-12-01.md is `Proposed`, with three pre-registered decision rules: the reader binds if gold replies are withheld for 30% or more of positives in any layout stratum; decoding or the reply interface comes first if per-field accuracy differs by 10 points or more between conditions; the bounded re-ask is adopted only if it recovers at least 50% of model-first failures with zero new false admissions on twins.

Changes: Adds docs/experiments/crossing-study-2026-12-01.md and its row in docs/README.md. No code, card, registry row or earlier entry changes.

Evidence: The procedure was written before the panel was sealed and before any arm ran. The two authors' brief and assignments are fixed by their SHA-256 digests in the procedure's section 9.

Failures or blockers: Phase 2 (arms C to E) needs an idle endpoint and the owner's or coordinator's go. The thinking-off condition also needs the owner's confirmation (harness review, A4). E5 counting has been paused since 2026-11-29 05:32:49 UTC.

Limitations and non-claims: The panel is synthetic and written by AI authors to the calculators' two-option shape. It measures no real user, request or routing fit. One local model with 3 samples per condition. Not a qualification gate and no weekly credit.

Paid exposure: USD 0. Zero provider calls and zero requests to the model endpoint.

Next gate: Seal the panel and gold and commit the seal digest before arms A and B run; then the go for Phase 2.

References: BL-20261129-1745-harness-review; docs/HARNESS_REVIEW_2026-11-29.md; docs/experiments/crossing-study-2026-12-01.md; docs/pilots/mvp-2026-11-29/experiments/grounded-desktop-source-spans-results-2026-11-29.md.
