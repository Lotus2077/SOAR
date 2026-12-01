### BL-20261201-1557-crossing-study-procedure -- 2026-12-01 -- Register the same-document crossing study of the v21 calculated route

Status: `Proposed`

Scope or hypothesis: Which limits delivery on the pilot's v21 calculated-decision route (`f6d41bf`): the host's reader, the local model's accuracy, or the recovery policy? This is step 2 of the harness review's section 7, before more route code. Documentation only.

Decisions: The owner approved Phase 1 on 2026-12-01 at about 15:40 UTC, writing in the coordinating session, verbatim: "start the crossing study". That go covers Phase 1 as briefed, all offline: this procedure, the panel and its sealed gold, arms A and B, and the harness for arms C to E. It is not the go for Phase 2. The procedure in docs/experiments/crossing-study-2026-12-01.md stays `Proposed`, with three pre-registered decision rules: the reader binds if gold replies are withheld for 30% or more of positives in any layout stratum; decoding or the reply interface comes first if per-field accuracy differs by 10 points or more between conditions; the bounded re-ask is adopted only if it recovers at least 50% of model-first failures with zero new false admissions on twins.

Changes: Adds docs/experiments/crossing-study-2026-12-01.md and its row in docs/README.md. No code, card, registry row or earlier entry changes.

Evidence: The procedure was written before the panel was sealed and before any arm ran. The authors' and annotators' briefs are fixed by their SHA-256 digests in the procedure's section 9. Both author subagents returned their documents with zero tool calls. All 60 author keys agree with the production calculator, and 27 of the 30 twins change the decision. Four documents carry one derived input; their handling was registered before the seal. Before adjudication the two annotators agreed on 580 of 580 field values, units, sides and sentences, 80 of 80 rule roles, 20 of 20 rule values, 116 of 120 side names and 60 of 60 required actions; 5 items were adjudicated. The seal, made at 17:02 UTC before any arm ran, is `3818b9058fa17161109516b07b5a38ff3d327ace4834ca5bf8524b9ee8169a2a`.

Failures or blockers: Phase 2 (arms C to E) needs the owner's go for endpoint use and an endpoint checked idle, since the owner runs research-beta jobs on it. Arm C's thinking-off condition needs the owner's explicit confirmation as well (harness review, sections 7.2 and A4): the owner's "Fix first" decision of 2026-11-19 left thinking off after a cut-off "Not approved" (BL-20261119-1555-owner-fix-writer-bugs-first). Merging this card also needs the owner's go, since no standing go-ahead covers cards. E5 counting has been paused since 2026-11-29 05:32:49 UTC.

Limitations and non-claims: The panel is synthetic and written by AI authors to the calculators' two-option shape. It measures no real user, request or routing fit. One local model with 3 samples per condition. Not a qualification gate and no weekly credit.

Paid exposure: USD 0. Zero provider calls and zero requests to the model endpoint.

Next gate: Seal the panel and gold and commit the seal digest before arms A and B run; then the go for Phase 2.

References: BL-20261129-1745-harness-review; BL-20261119-1555-owner-fix-writer-bugs-first; docs/HARNESS_REVIEW_2026-11-29.md; docs/experiments/crossing-study-2026-12-01.md; docs/pilots/mvp-2026-11-29/experiments/grounded-desktop-source-spans-results-2026-11-29.md.
