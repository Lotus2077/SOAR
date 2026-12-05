### BL-20261205-1005-handoff-synced-with-e5-amendment-2 -- 2026-12-05 -- The handoff's "Start here" is synced with E5's Amendment 2, which the owner approved and #245 merged

Status: `Implemented`

Scope or hypothesis: The restatement of 2026-12-02 (BL-20261202-1745-owner-decisions-and-handoff-restated, #244) said E5 could resume once its card was amended. On 2026-12-05 the owner gave the go for that amendment ("Yes, merge on green"). #245 merged at 10:02 UTC as `6c3eca6` (BL-20261203-0735-e5-card-amendment-2-resume), and the owner asked for this sync ("Yes, sync it"). It syncs docs/HANDOFF.md's "Start here"; it is not a new restatement.

Decisions:
1. **What changes:** the heading's date and state. The E5 and Heavy-floor rows of the December 2 table cite Amendment 2 instead of a pending amendment, the E5 row with its point 2 reading, and the cloud row adds its point 7 limit. "State on main" adds #244 and #245; it says the pause's disposition took effect at the merge but counting has not restarted, and that Amendment 2 carries over those of the open pull requests' card rules that can hold on main. Next step 1 becomes preparing the restart, with Amendment 2's ordered steps, its open questions for the owner, the seven-day consequence and its caveat on the build. Next step 3 says a cloud check joins E5 only by a further amendment. "Weekly MVP and E5" says three answers now apply, and links main's card instead of the pilot's historical copy. The crossing study's storage line says where its data now lives.
2. **What does not change:** the owner's words, the readings of rows 3 and 5, next steps 2 and 4, the review's corrections and the kept November 29 text. Rows 1, 2 and 4 keep their readings and add what Amendment 2 does with them.

Changes: docs/HANDOFF.md ("Start here" only); this file.

Evidence: Read on 2026-12-05 at about 10:05 UTC: #245 merged at 10:02:33 UTC as `6c3eca6`, after both CI checks passed on `cfc772a`; Amendment 2 and its entry say `Approved` on `main`; main's `src/` is unchanged since `ae3e29e`; #220 to #239 are still open, six of them drafts. One light review found one major issue (links that still pointed at the pilot's historical copy of the card), four minor ones and three nits. All are applied, and the reviewer confirmed the fixes; its one further nit, on this entry's wording, is applied too. Before the crossing study's session was archived on 2026-12-05, its ignored `.soar/experiments/crossing-study-20261201/` folder (2,138 files, 47,660 KB) was copied unopened into the canonical checkout, and a byte-for-byte comparison found no difference; this storage update was not re-reviewed.

Failures or blockers: None.

Limitations and non-claims: No E5 job has started or counted since the pause. Nothing here builds, runs or tests anything. The order of the next steps stays the session's proposal.

Paid exposure: None.

Next gate: The restart steps of Amendment 2's point 6, in order: the build at its tag, a ready doctor, the rehearsal and the start entry (the last two are the session's reading). The rehearsal runs on an idle endpoint, and the session proposes a go before it. The owner's answers to its point 10 may change these steps.

References: docs/HANDOFF.md; docs/experiments/e5-card-2026-11-17.md (Amendment 2); BL-20261202-1745-owner-decisions-and-handoff-restated; BL-20261203-0735-e5-card-amendment-2-resume; pull requests #244 and #245.
