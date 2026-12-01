### BL-20261201-1557-crossing-study-procedure -- 2026-12-01 -- Register the crossing study; in its offline phase the v21 host withheld all 60 gold replies

Status: `Proposed`

Scope or hypothesis: Which limits delivery on the pilot's v21 calculated-decision route (`f6d41bf`): the host's reader, the local model's accuracy, or the recovery policy? This is step 2 of the harness review's section 7, before more route code. This entry covers the procedure and Phase 1, which is offline.

Decisions: The owner approved Phase 1 on 2026-12-01 at about 15:40 UTC, writing in the coordinating session, verbatim: "start the crossing study". That go covers Phase 1 only. The procedure in docs/experiments/crossing-study-2026-12-01.md stays `Proposed`. Its first pre-registered rule fired: if gold replies are withheld for 30% or more of positives in any layout stratum, the reader binds and the next build changes the reader, not the prompt. Its section 10 proposes an amendment for Phase 2, which is not approved.

Changes: Adds docs/experiments/crossing-study-2026-12-01.md and its row in docs/README.md. No code, registry row or earlier entry changes. The panel, gold, harness and results stay in the ignored study folder.

Evidence:
- **Panel and gold.** Two author subagents wrote 30 documents and their swap twins with zero tool calls. All 60 author keys agree with the production calculator, and 27 twins change the decision.
- **Annotators.** Before adjudication the two annotators agreed on 580 of 580 field values and 116 of 120 side names. 5 items were adjudicated.
- **Seal.** `3818b905...` was committed at 17:02 UTC, before any arm ran.
- **Arm B.** The production host withheld all 60 positives (Wilson 95% 94 to 100%), in every stratum: 58 at the role-heading check and 2 after binding the wrong lines.
- **Arm A.** Headings were found in 2 of 60 documents, both wrongly bound. Unique correct candidates were found for 82 of 100 shared fields and 6 of 480 per-side fields. No research direction, advance or hold sentence was proved. Whitespace tables were split for 0 of 116 fields.
- An instrumentation copy agreed with production on 120 of 120 checks.
- **Post hoc, not pre-registered.** The arm B pipeline delivered 5 of 6 v21 replay documents with replies that cite what the host reads. In six panel documents with only the side labels rewritten into the host's vocabulary, headings were found in five, but none was delivered: the per-field checks still failed most staffing and research fields.

Failures or blockers: Phase 2 needs the owner's go for endpoint use and an endpoint checked idle, since the owner runs research-beta jobs on it. Arm C's thinking-off condition needs the owner's explicit confirmation as well (harness review, sections 7.2 and A4): the owner's "Fix first" decision of 2026-11-19 left thinking off after a cut-off "Not approved" (BL-20261119-1555-owner-fix-writer-bugs-first). Because B delivers nothing, rules 2 and 3 have no cases at `f6d41bf`. Merging this card needs the owner's go.

Limitations and non-claims:
- The panel is synthetic, written by AI authors to the calculators' two-option shape. It measures no real user, request or routing fit.
- Phase 1 measures the host, not the model.
- The 60 negatives earned no rejection credit, because every positive was also withheld.
- Not a qualification gate, and no weekly credit.

Paid exposure: USD 0. Zero provider calls and zero requests to the model endpoint.

Next gate: The owner's decisions on Phase 2: the go, thinking off, and amendment 1. Separately, the reader redesign the rule calls for.

References: BL-20261129-1745-harness-review; BL-20261119-1555-owner-fix-writer-bugs-first; docs/HARNESS_REVIEW_2026-11-29.md; docs/experiments/crossing-study-2026-12-01.md; docs/pilots/mvp-2026-11-29/experiments/grounded-desktop-source-spans-results-2026-11-29.md.
