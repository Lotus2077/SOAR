### BL-20261205-1131-owner-answers-e5-open-questions -- 2026-12-05 -- The owner answers E5 Amendment 2's open questions, and the first restarted cohort waits for a build with B3 and a cloud check

Status: `Approved`

Scope or hypothesis: Point 10 of E5's Amendment 2 (BL-20261203-0735-e5-card-amendment-2-resume; #245, merged on 2026-12-05 as `6c3eca6`) left six choices open for the owner. On 2026-12-05 the session set them out in the coordinating session as four numbered questions, with lettered options and its own recommendations. At about 11:27 UTC the owner answered: "1b for the cohort weeks, 2 pinned, 3 wait, 4 as recommended". This entry records the answers and syncs the handoff's "Start here" with them.

Decisions: Each gives the owner's words, then the session's reading, which the owner can correct.
1. **The seven-day owner-verdict clock:** "1b for the cohort weeks". The owner declares unavailability for the two cohort weeks, which suspends the clock for them (PLAN.md Phase 4; Amendment 2, point 6). The start entry names the weeks before the first begins. Outside them the clock runs as before.
2. **E5 tooling that is not on main:** "2 pinned". The restart runs on it, pinned by commit or digest in the start entry: the scripts of #220, #225, #228 and #237, and the ignored operator package at v4. Whether #220 to #239 merge or close is still not decided.
3. **The first cohort's build:** "3 wait". No cohort runs on `owner-v0.2.1`. As the session recommended, the first cohort waits for one build with both the approved writer settings (B3; BL-20261202-1745-owner-decisions-and-handoff-restated, decision 3) and a cloud check. A further amendment names that build and the check's card before any job counts (Amendment 2, points 6 and 7).
4. **The smaller choices:** "4 as recommended". The answer check before dispatch stays. Amendment 1's sampled blind grade and weekly decoy stay, instead of the executive round's per-job blind grader and two-judge acceptance. Tier O stays closed for the MVP bar, because 13b's waiver covers 13b's route only (Amendment 1, point 7).

Changes: docs/HANDOFF.md ("Start here" only): the headline, a table of these decisions, the E5 row's last clause, "State on main", next steps 1 to 3 and the weekly paragraph; this file. The E5 card is unchanged: the further amendment in decision 3 carries these answers into it.

Evidence: The owner's words above. The pull request's description quotes the options and recommendations they answer. #246 merged on 2026-12-05 at 11:29 UTC as `7b5063c`, after both checks passed.

Failures or blockers: None.

Limitations and non-claims: No build, job, rehearsal or trial has run. The new build does not exist yet, so the first cohort has no date. "For the cohort weeks" is read as the two weeks the start entry names. "Wait" is read as waiting for one build with both changes, which is what the session's recommendation said. The order of the next steps is the session's proposal.

Paid exposure: None.

Next gate: B3's first lever in a code pull request, then its trial on the local model, which needs an idle endpoint and the owner's go. The cloud check's card, for the owner's go. Then the further amendment that names the build and the card.

References: docs/HANDOFF.md; docs/experiments/e5-card-2026-11-17.md (Amendments 1 and 2); BL-20261202-1745-owner-decisions-and-handoff-restated; BL-20261203-0735-e5-card-amendment-2-resume; BL-20261205-1005-handoff-synced-with-e5-amendment-2; pull requests #245 and #246.
