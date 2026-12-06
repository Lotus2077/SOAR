### BL-20261206-0836-handoff-synced-with-b3-lever-1-and-cloud-card -- 2026-12-06 -- The handoff's "Start here" is synced with B3's first lever, merged after its trial, and the approved cloud-check card

Status: `Implemented`

Scope or hypothesis: Since the last sync (#247, BL-20261205-1131-owner-answers-e5-open-questions), two pull requests merged toward the build that E5's first restarted cohort waits for. #248 (BL-20261205-1150-cloud-check-card) merged on 2026-12-05 at 19:29 UTC as `fa75b69`, after the owner wrote "Approve the cloud-check card". #249 (BL-20261205-1203-writer-thinking-off-retry-after-cut) merged on 2026-12-06 at 08:28 UTC as `e5f1e47`, after its trial, run on the owner's "Yes, start it", read keep. The owner had written, verbatim, "merge it when CI is green" in the coordinating session on 2026-12-06 at about 08:27 UTC, and at about 08:33 UTC asked there for this sync, verbatim: "Yes, update it". It syncs docs/HANDOFF.md's "Start here"; it is not a new restatement.

Decisions:
1. **What changes:** the heading's date, and a sentence on the lever and the card. A paragraph after the December 5 table quotes the owner's two later goes. "State on main" adds #247 to #249, says #249 is main's first change to `src/` since `ae3e29e`, and adds a bullet for the lever, with its fallback, its trial result and how Amendment 1 shaped the reading, and one for the approved card. Next step 2 says the first lever merged, the repeat stop has not started, and the E5 build's launch is checked for a reply contract or token admission, with any test call on the coordinator's word. Next step 3 says the card is approved and lists its next steps, with the pass and fail paths of the card's section 8. In "Resume from the measured build (v21)", "The application on main retains its existing implementation" becomes "That publication did not change the application", since #249 changed it.
2. **What does not change:** the owner's words and the readings in both tables, next steps 1 and 4, "Weekly MVP and E5", the review's corrections and the rest of the kept November 29 text.

Changes: docs/HANDOFF.md ("Start here" only); this file.

Evidence: Read on 2026-12-06 at about 08:35 UTC: #248 merged at 19:29:25 UTC on 2026-12-05 as `fa75b69`; #249 merged at 08:28:05 UTC on 2026-12-06 as `e5f1e47`, after both checks passed on `349d378`; on `main`, `src/`, `scripts/` and `tests/` equal the trial's arm B commit `19a1675`; `git log ae3e29e..e5f1e47 -- src` lists only #249's commits; #220 to #239 are still open, six of them drafts. The trial's figures are copied from BL-20261205-1203-writer-thinking-off-retry-after-cut: its Evidence, its Limitations (run 13's outside requests) and its Paid exposure (zero fees). One light review found no blocker or major issue, three minor ones (the fallback stated too broadly, the launch-check call without the coordinator's word, and the card's pass and fail paths left out) and six nits. All are applied, as is its optional note on the v21 section.

Failures or blockers: None.

Limitations and non-claims: Nothing here builds, runs or tests anything. No E5 job has started or counted since the pause. The trial's limits stay as its entry states them, among them the exposed tasks, no reply contract or token admission, and run 13 flagged. The order of the next steps stays the session's proposal.

Paid exposure: None.

Next gate: B3's second lever, the repeat stop, in its own pull request and trial, with a go. The cloud check's implementation pull request, on review and green CI; then the owner's prepaid account and credential, and the allocation, the ledger verification, the dry run and the panel trial, each with a recorded go (card, section 9). If the trial passes, its result merges on a go and a further E5 amendment names the build, the card and the result; on a fail, the owner decides whether the cohort keeps waiting or runs on B3 alone (card, section 8). Before the E5 build ships, its launch is checked for a reply contract or token admission.

References: docs/HANDOFF.md; docs/experiments/cloud-check-card-2026-12-05.md (section 9); BL-20261205-1203-writer-thinking-off-retry-after-cut; BL-20261205-1150-cloud-check-card; BL-20261205-1131-owner-answers-e5-open-questions; BL-20261205-1005-handoff-synced-with-e5-amendment-2; pull requests #247, #248 and #249.
