### BL-20261202-1745-owner-decisions-and-handoff-restated -- 2026-12-02 -- The owner answers the harness review's five questions, and the handoff's "Start here" is restated with them, the review and the crossing study

Status: `Approved`

Scope or hypothesis: The November 29 "Start here" (BL-20261129-0058-publish-pilot-handoff) predates the harness review (BL-20261129-1745-harness-review) and the crossing study (BL-20261201-1557-crossing-study-procedure, BL-20261202-1007-crossing-study-arm-c-result). On 2026-12-02 the owner asked for a restatement ("Yes, restate it"). At about 17:40 UTC, in the coordinating session, the owner also answered the review's section 8. This entry records the answers and the restatement of docs/HANDOFF.md.

Decisions: Each gives the owner's words, then the session's reading, which the owner can correct.
1. **E5:** "go with grounded proxy users approach". E5 resumes with proxy participants who bring community-grounded tasks, under BL-20261124-1710-executive-proxy-round (docs/pilots/mvp-2026-11-29/build-log/). Counting restarts once main's E5 card is amended.
2. **Cloud step:** "yes, cloud is permitted". It covers public or synthetic material only, within the limits of USD 8 per task and USD 300 for the program. The prepaid ledger is verified outside test mode before first use.
3. **Writer loop's Heavy settings:** "go with your recommendation". The review's B3 fix is approved: one retry with thinking off after a cut-off, reasoning tokens recorded, and a stop or escalation when the same code, field and value repeat on an unchanged draft. The clock, the call allowance and the per-reply cap are unchanged. BL-20261119-1555-owner-fix-writer-bugs-first's "Not approved" is lifted for that retry only.
4. **E5's Heavy floor:** "not necessary". The floor of 15 tool calls or 30 estimated minutes saved is dropped for E5 jobs once the card is amended, and so is the OAJ floor in PLAN.md section 1. The two completed cohorts stay at 0/8.
5. **Pilot to main:** "when everything goes stable and perform well". Not now. Asked separately on 2026-12-03, the owner approved the review's backup push (section 7, item 6): "Yes, push a backup".

Changes: docs/HANDOFF.md ("Start here" only); this file. The November 29 reproduction notes, the pilot record and the November 29 proposal stay below the new text. Above them is a list of the review's four corrections.

Evidence: The figures come from the merged review and crossing-study documents. The repository facts were read on 2026-12-02 at about 17:40 UTC:
- origin had no `pilot/*` branch;
- main's `src/` is unchanged since `ae3e29e`;
- #220 to #239 are open. #240 copied all 22 of their entry files, and four of the pull requests change code.
- One light review checked every claim. It found one major error, an undercount of the copied entries, and six minor ones. All are fixed.
- On 2026-12-03 at 06:33 UTC both pilot branches were pushed to origin unmerged, at `5feda0e` and `103dabf`. A pattern scan of every object the push would publish, and of its commit messages, found no credentials, endpoint addresses, account names, real local paths, binaries or files over 500 kB. The lines the pilot's docs add beyond their copies on main were read in full and hold no personal data, gold or raw traces. This update was checked against `git ls-remote` and the scan's output, not re-reviewed.

Failures or blockers: None.

Limitations and non-claims: Nothing is implemented. The E5 card, the writer loop and the cloud route are unchanged. The pilot branches went to origin as they stood, unreviewed and unmerged; their code was scanned by pattern, not read, and about 230 untracked pilot files remain on one Mac only. The order of the next steps is the session's proposal.

Paid exposure: None.

Next gate: The E5 card amendment, which needs the owner's go to merge. Then a code pull request for the approved writer settings, tried on the local model first.

References: docs/HANDOFF.md; docs/HARNESS_REVIEW_2026-11-29.md; BL-20261129-0058-publish-pilot-handoff; BL-20261129-1745-harness-review; BL-20261201-1557-crossing-study-procedure; BL-20261202-1007-crossing-study-arm-c-result; BL-20261119-1555-owner-fix-writer-bugs-first; BL-20261124-1710-executive-proxy-round (docs/pilots/mvp-2026-11-29/build-log/).
