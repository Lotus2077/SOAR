### BL-20261202-1007-crossing-study-arm-c-result -- 2026-12-02 -- Crossing study arm C: rule 2 fires through truncation, tab-table quotes fail the reply interface, and the host accepted no live reply

Status: `Implemented`

Scope or hypothesis: Phase 2 of docs/experiments/crossing-study-2026-12-01.md, under amendment 1. On the v21 route at `f6d41bf`, does per-field mapping accuracy against the sealed gold, on all 60 documents, differ by 10 points or more between three conditions? They are the shipped profile (C1), thinking off (C2) and v20's definitions appended (C3).

Decisions: This run is the one the owner's go of 2026-12-02 covered (BL-20261201-1557-crossing-study-procedure): arm C only, 540 calls at zero fees, after an idle check. Pre-registered rule 2 fires. C1 scored 76.5%, C2 79.6% and C3 57.2%, so C3 is 19.3 points below C1 and 22.4 below C2. So the decoding settings or the reply interface are fixed first. Merging this result needs the owner's go, and none of the next steps in the result's section 8 is approved.

Changes: Adds docs/experiments/crossing-study-2026-12-01-arm-c-result.md and its row in docs/README.md, and points the card's status line to it. No code, setting or earlier entry changes.

Evidence:
- **The run.** 540 of 540 calls completed on 2026-12-02, 06:22 to 09:58 UTC, in 3.40 hours of call time, with no transport error. Admission waited 8 minutes for another client; the idle guard paused nothing after that.
- **Unscored replies,** which score every field wrong: C1 24 (19 at the 8,192 cap, 5 invalid), C2 4 (all invalid), C3 61 (52 and 9). They hold 776 of C3's 847 wrong fields and 296 of C1's 465. Paired document-mean differences, bootstrap 95%: C1 − C3 14.8 points (4.9 to 22.6), C2 − C3 16.1 (5.8 to 24.2), C1 − C2 −1.4 (−6.6 to 3.9).
- **Tab tables.** All 18 invalid replies are tab-table replies with a raw tab inside a JSON string, and all parse once it is escaped. No scored reply escaped a tab.
- **The host.** Its mapping check, run offline on every reply, accepted 0 of 540; 441 stopped at the role-heading check.
- **Post hoc, not pre-registered.** On tasks where both were scored, C3 was 4.7 points above C1. With thinking off, 113 quotes from table rows were not continuous phrases.
- **Review.** One light review is rescoring all 540 replies; this becomes `Verified` only if it reproduces them. The coordinating session's own tally of the run's records, without the gold, matched every count it checked.

Failures or blockers: The connection-check call ran before the harness had its 4.2-hour stop and mid-call yield. Both were added, and tested on a loopback fake, before the other 539 calls; neither changes a request. Arms D and E did not run (amendment 1).

Limitations and non-claims:
- The panel is synthetic and AI-written, with one model and 3 samples; rounds of one condition spread by up to 12 points. Scored-only comparisons are on selected replies.
- No condition varied the cap or the thinking budget, so what they would recover is not measured. No claim about selection, repair, delivery or real requests. Not a qualification gate.

Paid exposure: USD 0. 540 requests to the local model endpoint; zero provider calls.

Next gate: The owner's go to merge this result. Then, each with its own approval: the reader redesign (rule 1), tested offline on the sealed panel; a reply interface that can cite table cells; and a measured output budget (cap and thinking) on this panel, which is new endpoint use.

References: BL-20261201-1557-crossing-study-procedure; BL-20261119-1555-owner-fix-writer-bugs-first; docs/experiments/crossing-study-2026-12-01.md; docs/experiments/crossing-study-2026-12-01-arm-c-result.md; docs/HARNESS_REVIEW_2026-11-29.md.
