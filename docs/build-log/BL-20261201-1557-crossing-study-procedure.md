### BL-20261201-1557-crossing-study-procedure -- 2026-12-01 -- Register the crossing study; in its offline phase the v21 host withheld all 60 gold replies

Status: `Verified`

Scope or hypothesis: Which limits delivery on the pilot's v21 calculated-decision route (`f6d41bf`): the host's reader, the local model's accuracy, or the recovery policy? This is step 2 of the harness review's section 7, before more route code. This entry covers the procedure and Phase 1, which is offline. `Verified` applies to the Phase 1 result only.

Decisions: The owner approved Phase 1 on 2026-12-01 at about 15:40 UTC, writing in the coordinating session, verbatim: "start the crossing study". The first pre-registered rule of docs/experiments/crossing-study-2026-12-01.md fired: if gold replies are withheld for 30% or more of positives in any layout stratum, the reader binds, and the next build changes the reader, not the prompt. On 2026-12-02 at about 06:03 UTC the owner answered four questions in the coordinating session, relayed verbatim: Phase 2 endpoint use after an idle check, "Yes, after idle check (Recommended)"; thinking off (C2) as a measurement condition, "Yes, include it (Recommended)"; amendment 1, "Approve (Recommended)"; merging this card on green CI, "Yes, merge on green (Recommended)". So Phase 2 is `Approved` as amendment 1 sets it: arm C only on `f6d41bf`, 540 calls at zero fees, with rule 2 read on all 60 documents. It has not run.

Changes: Adds docs/experiments/crossing-study-2026-12-01.md and its row in docs/README.md. No code, registry row or earlier entry changes. The panel, gold, harness and results stay in the ignored study folder.

Evidence:
- **Panel and gold.** Two author subagents wrote 30 documents and their swap twins with zero tool calls. All 60 author keys agree with the production calculator, and 27 twins change the decision. Before adjudication the two annotators agreed on 580 of 580 field values and 116 of 120 side names; 5 items were adjudicated.
- **Seal.** `3818b905...` was committed at 17:02 UTC, before any arm ran.
- **Arm B.** The production host withheld all 30 originals and all 30 twins (Wilson 95% 89 to 100%, with originals as the unit). 58 documents stop at the document-level heading check. In cp03 and cp03t the host has no candidate for the cash limit at all. So no reply could deliver any of the 60.
- **Arm A.** Headings were found in 2 of 60 documents, both wrongly bound. Unique correct candidates were found for 82 of 100 shared fields; per-side fields need a heading. No research direction, advance or hold sentence was proved. None of the 96 whitespace-table rows was split into cells.
- **Post hoc, not pre-registered.** The arm B pipeline delivered 5 of 6 v21 replay documents with replies citing what the host reads. In six panel documents with only the side labels rewritten into the host's vocabulary, headings were found in five but none was delivered: the field grammar still failed most staffing and research fields.
- **Review.** One light review reproduced arm B for all 60 documents with independent code and found no blocker. Its major finding is fixed in section 10: 50 of the 60 negatives would be refused on a missing quote alone. Its minor findings are fixed too: the table counts, the interval, and the wording on strata, per-side fields and the consistency checks.

Failures or blockers: Because B delivers nothing, rules 2 and 3 have no cases at `f6d41bf`, so amendment 1 drops arms D and E there. Phase 2 sends no request until the endpoint is checked idle, since the owner runs research-beta jobs on it. The thinking-off condition needed the owner's explicit confirmation (harness review, sections 7.2 and A4) because the "Fix first" decision of 2026-11-19 left thinking off after a cut-off "Not approved" (BL-20261119-1555-owner-fix-writer-bugs-first); the answer above confirms it as a measurement condition that changes no shipped setting.

Limitations and non-claims:
- The panel is synthetic and AI-written. It has no letter labels, and its brief's words sit outside the host's vocabulary, so 60 of 60 is not an estimate for real requests.
- Phase 1 measures the host, not the model.
- The negatives earned no rejection credit.
- Not a qualification gate, and no weekly credit.

Paid exposure: USD 0. Zero provider calls and zero requests to the model endpoint.

Next gate: Phase 2 (arm C) after an idle check, reported in a new pull request with one entry, which needs the owner's go to merge. Separately, the reader redesign the rule calls for, tested on this sealed panel.

References: BL-20261129-1745-harness-review; BL-20261119-1555-owner-fix-writer-bugs-first; docs/HARNESS_REVIEW_2026-11-29.md; docs/experiments/crossing-study-2026-12-01.md; docs/pilots/mvp-2026-11-29/experiments/grounded-desktop-source-spans-results-2026-11-29.md.
