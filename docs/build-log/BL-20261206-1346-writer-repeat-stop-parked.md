### BL-20261206-1346-writer-repeat-stop-parked -- 2026-12-06 -- B3's repeat stop is parked: its offline replay reads "Do not ship as built" and shows no benefit on code from #195 on

Status: `Failed`

Scope or hypothesis: This entry records B3's second lever (docs/HARNESS_REVIEW_2026-11-29.md, section 7, item 3; BL-20261202-1745-owner-decisions-and-handoff-restated, decision 3). The writer is warned at the second identical rejection on an unchanged draft and stopped at the third. The lever was built in PR #251 on the owner's go of 2026-12-06 at 09:14 UTC: branch claude/b3-repeat-stop-665825, head 82a3cd1, unmerged, with 33 tests and 89 of 90 mutants killed. The PR description pre-registered its trial. Hypothesis: the stop ends loops like matched-study s05's without ending runs like s12's.

Decisions:
1. **Step 0 ran on the coordinator's word**, given on 2026-12-06 at 13:22 UTC. This session replayed the runner's own rule over the coordinator's byte-checked copies of E2's 28 writer runs and the matched study's 24 starts. The tools were pinned in #251's description at 13:30 UTC, before any result was read.
2. **The coordinator parked the lever** (its option 4) on 2026-12-06 at about 13:45 UTC. This came after Step 0 read `Do not ship as built` under the pre-registered rule and neither pre-registered remedy fit. #251 is closed unmerged, and no live trial runs. For E5's build, B3 means lever 1 alone. Two designs were declined, a notice only and a stop on verdicts only: each would be drawn up after seeing these records, with no shown benefit and an unknown notice effect. An after-the-fact ruling that batch 1 does not bind main was declined too.
3. **Reopen triggers.** Each needs its own pre-registration and go:
   - (a) records on main's code, or on the pilot's route once it reaches main, in which identical rejections recur on an unchanged deliverable;
   - (b) a design whose signal separates s05's loop from s12's progress, such as failing units that do not shrink, rather than an unchanged workspace.

Changes: This file only. The lever's code stays on its branch.

Evidence: Step 0's pre-registered reading is `Do not ship as built`.
- **E2's first batch** (12 runs, on code from before #195): the rule would stop 3 runs. Two of them later submitted. The third, s2 writer-1-2, spent its 80 calls, so that stop saves at most 23. All three stops are on `check_claims` calls refused with `invalid_tool_arguments`, the refusal #195 removed (BL-20261119-1620-writer-ledger-feedback-and-length-nudge). The batch's 41 such refusals are every `check_claims` call it made.
- **E2's second batch and fresh check** (16 runs) and **the matched study** (24 starts) read Keep, with one notice (s24) and no stop. Neither s12 nor s05 is ever warned or stopped: the deliverable changed before every repeat, in s05 across 14 byte-identical finish rejections.
- **No benefit is shown on code from #195 on, or on the pilot's.** These 40 runs, with lever 1's 20 trial runs, give two notices and no stop. The review's s05 loop is out of reach. Its other case, batch 1's 80-call writer, is reached only on code from before #195.

Failures or blockers: The lever failed its pre-registered offline check. Neither pre-registered remedy fits: batch 1's drafts really were unchanged, and a later stop that spares its submitted runs (the sixth) also drops its one stop that saved calls.

Limitations and non-claims: E5's jobs are not covered, since their events are in the owner's app data. Batch 1 ran code from before #195, and the matched study ran the pilot's code and checks. No record carries the lever's `checkFaults`. A replay cannot show a notice's effect. Nothing about the lever is on main or was run live.

Paid exposure: None. No endpoint traffic.

Next gate: The coordinator's merge of this record. The lever reopens only on a trigger in decision 3.

References: PR #251 (its Step 0 result section); docs/HARNESS_REVIEW_2026-11-29.md (sections 4 and 7); BL-20261202-1745-owner-decisions-and-handoff-restated; BL-20261205-1203-writer-thinking-off-retry-after-cut; BL-20261119-1620-writer-ledger-feedback-and-length-nudge; BL-20261126-0705-matched-harness-results (docs/pilots/mvp-2026-11-29/build-log).
