# SOAR handoff

## Start here

**December 6, 2026 UTC. No SOAR build qualifies for the MVP yet. The owner answered the harness review's five questions on December 2. Since December 5, main's E5 card applies three of them, decisions 1, 2 and 4 (Amendment 2). The same day the owner answered Amendment 2's open questions: the restarted E5 cohort waits for a build with the approved writer settings and a cloud check, so none has begun. Toward that build, B3's first writer lever merged on December 6 after its trial. Its second failed its offline replay and the coordinator parked it, so B3 for the build is the first lever alone. The cloud check, whose card the owner approved on December 5, merged on December 6, off by default. None of its paid steps has started; the owner's 15:20 UTC go on December 6 covers steps 4 to 7 once the prepaid account is ready.** On November 29, v21 exported 0/6 fresh decisions and recovered 0/6 historical failures. The stock E5 cohorts for the weeks beginning November 16 and 23 each finished at 0/8 qualifying jobs. A harness review and a same-document crossing study then explained why. The pilot's host reader withholds documents before the model's reply can count, and the stock loop delivers unsupported claims. [Harness review](HARNESS_REVIEW_2026-11-29.md) · [Crossing study](experiments/crossing-study-2026-12-01.md) · [Arm C result](experiments/crossing-study-2026-12-01-arm-c-result.md) · [v21 desktop results](pilots/mvp-2026-11-29/experiments/grounded-desktop-source-spans-results-2026-11-29.md) · [Stock E5 decision](pilots/mvp-2026-11-29/build-log/BL-20261124-1640-e5-stock-decision.md)

### Decisions recorded on December 2

The owner answered the questions in the review's section 8 on 2026-12-02 at about 17:40 UTC. The third column is the session's reading of each answer, and the owner can correct it. [Entry](build-log/BL-20261202-1745-owner-decisions-and-handoff-restated.md)

| Question | The owner's words | Reading |
| --- | --- | --- |
| What to do with E5, paused since November 29 | "go with grounded proxy users approach" | E5 resumes with proxy participants. They bring community-grounded tasks and give the participant verdict, under the rule the owner set on November 24 ([BL-20261124-1710](pilots/mvp-2026-11-29/build-log/BL-20261124-1710-executive-proxy-round.md)). [Amendment 2](experiments/e5-card-2026-11-17.md#amendment-2-2026-12-03) applies this answer to main's E5 card, approved on the owner's go of December 5 (#245). In the session's reading (its point 2), it takes that round's participants and grounded tasks but not its wholly mocked tasks, and it keeps Amendment 1's sampled blind grade, which the owner confirmed on December 5 (below), instead of the round's per-job blind grader and two-judge acceptance. Counting restarts after the steps in its point 6 (next steps, item 1). |
| Whether to allow a cloud step, which means spending and a new outside destination for public or synthetic material | "yes, cloud is permitted" | A cloud check or cloud writer may run on public or synthetic material only. It stays within the existing limits of USD 8 per task and USD 300 for the program. Before first use, the reviewed mode verifies its prepaid ledger outside test mode (review section 7, item 4). Amendment 2 keeps counted E5 jobs local only: a cloud check or cloud writer joins E5 only by a further amendment that names its build and its card (its point 7). |
| The writer loop's Heavy settings | "go with your recommendation" | The review's recommendation (B3) is approved. After an output cut-off, the loop retries once with thinking off, and it records reasoning tokens. It stops or escalates when the same code, field and value repeat on an unchanged draft. Heavy's 90-minute clock, 80-call allowance and per-reply cap stay as they are. The earlier "Not approved" is lifted for that one retry only ([BL-20261119-1555](build-log/BL-20261119-1555-owner-fix-writer-bugs-first.md)). |
| Whether to keep E5's Heavy floor | "not necessary" | The floor of 15 tool calls or 30 estimated minutes saved is dropped for E5 jobs by Amendment 2, and section 1 of PLAN.md drops the same floor for OAJ (#245). E5's other qualifying conditions stay, and the two completed cohorts stay at 0/8. |
| How and when the pilot branch reaches main | "when everything goes stable and perform well" | Not now. The pilot stays on its own branch until it is stable and performs well. Asked separately, the owner approved the review's backup push (section 7, item 6) on December 3: "Yes, push a backup". Both pilot branches are now on origin, not merged. |

### Decisions recorded on December 5

Amendment 2's point 10 left six choices open for the owner. The session set them out as four numbered questions, with options and its own recommendations, and offered an example reply. On 2026-12-05 at about 11:27 UTC the owner answered in one line, word for word that example: "1b for the cohort weeks, 2 pinned, 3 wait, 4 as recommended". The third column is the session's reading, and the owner can correct it. [Entry](build-log/BL-20261205-1131-owner-answers-e5-open-questions.md)

| Question | The owner's words | Reading |
| --- | --- | --- |
| The seven-day owner-verdict clock | "1b for the cohort weeks" | Option b: the owner declares unavailability for the cohort weeks, which suspends the clock for them (PLAN.md Phase 4). The session reads these as the two consecutive weeks E5 reads, which the start entry names before the first begins. After them, the clock runs as Amendment 2's point 6 sets it. A third cohort week, if one is needed, is not covered without the owner's word. |
| E5 tooling that is not on main | "2 pinned" | The restart runs on that tooling, pinned by commit or digest in the start entry: the scripts of #220, #225, #228 and #237, and the ignored operator package at v4. Much of it was used in both completed weeks (Amendment 2, point 6). Whether #220 to #239 merge or close is still not decided. |
| The first cohort's build | "3 wait" | No cohort runs on `owner-v0.2.1`. As the session recommended, the first cohort waits for one build with both the approved writer settings (B3) and a cloud check. A further amendment names that build and the check's card before any job counts (Amendment 2, points 6 and 7). |
| The smaller choices | "4 as recommended" | The answer check before dispatch stays. Amendment 1's sampled blind grade and weekly decoy stay, instead of the executive round's per-job blind grader and two-judge acceptance. Tier O stays closed for the MVP bar: 13b's waiver does not open it (Amendment 1, point 7). |

Later on December 5 the owner gave two more goes in the coordinating session. At about 19:10 UTC, asked "Start B3's trial on the five E2 tasks?", the owner answered "Yes, start it" ([entry](build-log/BL-20261205-1203-writer-thinking-off-retry-after-cut.md), decision 5). At about 19:15 UTC the owner wrote "Approve the cloud-check card" ([entry](build-log/BL-20261205-1150-cloud-check-card.md)). "State on main" says where each stands.

### Decisions recorded on December 6

On December 6 at 09:14 UTC the owner wrote "then go for the next steps", which started B3's second lever and the cloud check's implementation. The coordinator's decisions in that work are in these entries, and the owner can correct them: which records the second lever's offline replay read, and parking the lever after it failed ([entry](build-log/BL-20261206-1346-writer-repeat-stop-parked.md)); where the cloud check's ledger lives, and how a scan-hit stop reaches a launch without the check's profile, through markers in each data folder that sees it ([entry](build-log/BL-20261206-1038-cloud-check-implemented.md)); and keeping the scan's substring matching, and holding rather than passing a deliverable with no visible text, which #254 reads file by file and the coordinator kept by merging it ([entry](build-log/BL-20261206-1356-cloud-check-no-visible-text-holds.md)).

At 15:20 UTC the owner answered "Yes, go" to the coordinator's question "Go for the cloud check's paid steps 4–7 once your prepaid account is ready?" The coordinator had first asked it at 13:45 UTC, with the four steps and the card's estimate: USD 4 to 24 in all, capped at USD 30, and 3 to 17 hours of endpoint time ([entry](build-log/BL-20261206-1426-handoff-synced-with-cloud-check-and-parked-lever.md), decision 4). In the coordinator's reading, which the owner can correct, this is the go for the cloud check card's steps 4 to 7, as its section 9 sets them: the USD 30 allocation, the ledger verification with one paid call under USD 0.55, the dry run on the 6 development tasks, and the 30-task panel trial, with the endpoint time they need. They run under the card's rules and within its caps, in that order, each only after the one before it passes, and none starts before the owner's step 3 is done. Before each local run the coordinator checks that the endpoint is idle. The go does not cover step 8 (the result's merge), step 9 (the E5 amendment and cohort) or a trial on a fresh panel (sections 5 and 8). Nor does it cover what the card leaves to the owner within steps 4 to 7: a price above the card's, which goes back to the owner, or another model, which needs an amendment (section 2); more than USD 30 in all (section 6); or resuming calls after a stop that needs the owner's go or reconciliation (sections 4 and 5).

### State on main

- **Merged since the November 29 handoff:** the harness review (#241), the crossing study's registration and offline phase (#242), its arm C result (#243), this restatement (#244), E5's Amendment 2 with PLAN.md section 1 (#245), the sync of "Start here" with it (#246), the record of the owner's December 5 answers (#247), the cloud check's card (#248), B3's first writer lever with its trial result (#249), the sync of "Start here" with #248 and #249 (#250), the cloud check's implementation (#252) and its follow-up (#254), the record of B3's parked second lever (#253), and this sync. #249, #252 and #254 change code; the rest are documents. #249 is the first change to main's `src/` since `ae3e29e` (#219, November 21).
- **B3's first lever is on main** (#249, merged on December 6 at 08:28 UTC as `e5f1e47`). After a writer reply is cut off at its token cap, the writer retries the call once with thinking off, and every writer call records its reasoning tokens, in the run's events only. The retry applies only to Heavy's writer on the owned endpoint. If the host refuses the retry's reply, the run falls back at once to main's length nudge; any other failed attempt, including a refusal of the request itself, ends the run as on main, and the resumed run falls back. A token-admission denial of the retry is the exception: neither the fallback nor a resume recovers it (#249). No retry failed in the trial, so the fallback has run only on fakes and a loopback fixture. Its entry is `Verified` for what the trial shows. [Entry](build-log/BL-20261205-1203-writer-thinking-off-retry-after-cut.md)
  - **The trial** ran 20 Heavy runs on five exposed E2 tasks, half with the lever (B) and half without (A), from December 5 at 19:33 to December 6 at 03:12 UTC, at zero fees. B submitted 10 of 10, and each of its 30 cuts was retried once, none cut again or refused. A submitted 8 of 10, and 2 ended at three cuts in a row. Blind gold scoring passed all 10 of B's runs and 7 of A's 8 submitted. The pre-registered rule reads keep with and without run 13, which is flagged: 2 outside requests of unknown source finished on the endpoint during it. Reading the rule both ways is Amendment 1's, set during run 14, after runs 1 to 13's counts were seen but before any gold score existed or the rule was read. The tasks were exposed, so no rate is claimed.
  - **Not pre-registered as a criterion, and read after the runs:** B's runs were longer, at 48.0 calls and 24.6 minutes a run against A's 28.5 and 17.9, and B had more cuts, 30 against 19. So fewer calls spent on cut replies is not shown.
  - **Before the E5 build ships:** the trial ran without the `flash_next_v1` reply contract and without token admission. If the build's launch sets either, one retry call is tested under them first, on an idle endpoint and on the coordinator's word.
- **B3's second lever, the repeat stop, is parked and not on main.** It was built in #251, which closed unmerged. Its record merged on December 6 at 14:15 UTC (#253, `76f3915`), with the status `Failed`. Its pre-registered offline replay of the recorded events of E2's 28 writer runs and the matched study's 24 starts read "do not ship as built". On E2's first batch, which ran code from before #195, the stop would have ended 3 of its 12 runs: two that later submitted, and one that spent its 80 calls, where it would have saved at most 23. Every firing was on a refusal #195 removed. On code from #195 on and on the pilot's, it gave one notice and no stop in 40 runs. It cannot reach the matched study's s05 loop, whose deliverable changed before every repeat of its byte-identical finish rejection. The coordinator parked it. It reopens only on its entry's triggers, each with its own pre-registration and go. [Entry](build-log/BL-20261206-1346-writer-repeat-stop-parked.md)
- **The cloud check is built, off by default, and has sent nothing** (#252, merged on December 6 at 13:43 UTC as `77d8849`; its follow-up #254, at 14:38 UTC as `4d54660`). It runs only while its profile is set in the launch shell. Its ledger is main's, on its own file in the folder the profile names, so every data folder with that profile shares one allocation. A scan hit on anything but an e-mail address stops every cloud call, the consultant's included, until the profile names a new campaign with its own allocation, and the stop is marked in each data folder that sees it. A deliverable file that shows no text holds the run rather than passing it (#254). Both entries are `Implemented` for what tests on loopback fakes show, and nothing about a real provider is shown. [Entry](build-log/BL-20261206-1038-cloud-check-implemented.md) · [Follow-up entry](build-log/BL-20261206-1356-cloud-check-no-visible-text-holds.md)
- **The cloud check's card is approved** (#248, merged on December 5 at 19:29 UTC as `fa75b69`). The approval covers the card's design, rules and caps, the export gate, and sending without a grant for each packet. Its steps 3 to 9 have not started. The paid and endpoint steps each need a go, recorded in an entry before they start. The owner's 15:20 UTC go on December 6 covers steps 4 to 7 of the card's section 9, in order, once the owner's own step 3, the prepaid account and credential, is done (next step 3). [Card](experiments/cloud-check-card-2026-12-05.md) · [Entry](build-log/BL-20261205-1150-cloud-check-card.md)
- **E5 has had no cohort since its pause** at 05:32:49 UTC on November 29. Seven days without an owner verdict triggered the pause, which lifts only under a recorded disposition. The E5 answer above is that disposition. It took effect when Amendment 2 merged on December 5 at 10:02 UTC (`6c3eca6`). Counting has not restarted. The steps in next step 1 come first, and the first cohort waits for a build that does not exist yet, so it has no date.
- **The pilot branches are backed up on origin, not merged.** On December 3 at 06:33 UTC, after a privacy scan, `pilot/executive-proxy-round-one` (v14 to v21, last commit November 29, tip `5feda0e`) and `pilot/executive-client-vendor` (`103dabf`) were pushed as they stood. A fresh clone can fetch them; the v21 notes below predate the push. About 230 untracked operator, audit and control files are still on one Mac only (review section 2).
- **Twenty E5 pull requests from November 21 to 23 are still open:** #220 to #239, six of them drafts.
  - #240 copied all 22 of their build-log entry files into [pilots/mvp-2026-11-29/build-log/](pilots/mvp-2026-11-29/build-log/).
  - Four of them change code that is not on main: #220 (proxy file scan), #225 (material false claims), #228 (checklist glyph) and #237 (desktop evidence check).
  - Amendment 2 carries over to main's card those of their card edits that set a rule for future counted jobs and can hold on main. Its point 1 lists the rest as left out.
  - Whether they merge or close is not decided.

### What the review and the crossing study found

- **Two routes fail in opposite ways** (review sections 1 and 3).
  - **The pilot's calculated route withholds.** What it exported was right: 24 of 27 exports qualified. But it delivered only 27 of 48 fresh tasks, and none of its last 12 starts.
    - Host code does the reading and holds a veto: 7 of 12 v21 starts could not have been delivered by any reply.
    - It was tuned on each version's failures. It grew from about 3 regex literals at v14 to about 405 at v21, while fresh results went 4, 5, 3, 4, 3, 4, 1, 0 out of 6.
  - **The stock agent loop delivers unsupported content.** All 9 judged E5 rejections contained a material false claim.
    - The proxies' jobs were also too small for the Heavy floor: only 4 of 16 starts reached 15 tool calls.
    - In the pilot's trials, a cloud review left zero material errors in 4 of the 5 drafts it reviewed, at USD 0.011 to 0.044 per review.
- **The crossing study** tested v21 at `f6d41bf` on 30 new documents and their 30 swap twins. Their authors never saw SOAR's code.
  - **Phase 1, no model calls.** The host withheld correct, gold-shaped replies for all 60 documents (Wilson 95% interval 89 to 100%, with the originals as the unit). It found role headings in 2 of the 60 documents, and both were wrong. Rule 1 fired: the next build changes the reader, not the prompt.
  - **Phase 2, arm C, 540 local calls at zero fees.** Per-field accuracy was 76.5% as shipped (C1), 79.6% with thinking off (C2) and 57.2% with v20's definitions added (C3). Rule 2 fired: fix the decoding settings or the reply interface first.
    - The rest is post hoc, not pre-registered. Most of C3's loss is replies cut off at the 8,192-token cap while the model was still thinking.
    - All 18 invalid replies were on tab tables, where a raw tab broke the JSON.
    - The host, run offline on every reply, accepted none of the 540.
  - **Limits.** The writing is synthetic and never labels sides with letters, and there is one model and three samples. So it is not an estimate for real requests. The 95% interval for the C1 − C3 gap starts at 9.6 points.
- **On a mature harness such as Pi as the core (`Proposed`):** not now. Keep the in-house loop, and reopen the question on the triggers in review section 10.

### Corrections to the November 29 text below

These come from section 6 of the review.
- **The v21 failure split.** "Four host, one model, one output limit" reflects the order of the checks, not their cause. All six fresh v21 documents fail the host's document-only checks, so no reply could have delivered them.
- **p18** is at least partly host strictness. The host rejects any label that is not string-equal to its own parsed name.
- **The excerpt-offer experiment keeps the host as the reader,** and its excerpts need the layout recognition that failed. Arm A measured that recognition: role headings in 2 of 60 documents, both wrong, and none of the 96 whitespace-table value rows split into cells.
- **The 8,192-token cap with thinking on, on calculated calls,** has no recorded owner decision. Arm C found 19 of the 180 shipped replies cut off at it.

### Next steps (`Proposed`)

The session proposes this order. Steps marked as needing a go need the owner's.
1. **Restart E5 under [Amendment 2](experiments/e5-card-2026-11-17.md#amendment-2-2026-12-03) on a new build.** The owner approved Amendment 2 and #245 merged it on December 5. The owner answered its open questions the same day (above).
   - The first cohort waits for one build with both the approved writer settings (step 2) and a cloud check (step 3). It does not run on `owner-v0.2.1`, where every judged rejection carried a material false claim (review B1).
   - Then, before the first counted start, in order (its point 6): a further amendment that names the build and the cloud check's card, the build at its tag, a ready doctor, one rehearsal, and a start entry (the last two steps are the session's reading). The rehearsal, like every dispatch, runs on an idle endpoint (its point 6), and the session proposes a go before it. The cloud check is first used only after its prepaid ledger is verified outside test mode (its point 7).
   - The start entry pins the build, and E5's tooling that is not on main, by commit or digest. It also names the two cohort weeks, for which the owner has declared unavailability (the session reads "the cohort weeks" as these two), so the seven-day owner-verdict clock is suspended for them.
   - The answer check, the sampled blind grade and the reading that Tier O is closed for the bar all stand.
2. **Build the approved writer-loop settings** (B3) in code pull requests, one lever per trial (review section 7, item 3).
   - The first lever, the thinking-off retry with reasoning-token logging, merged on December 6 after its trial read keep (#249; "State on main").
   - The second, the repeat stop, failed its pre-registered offline replay and is parked (#253; "State on main"), so the build's B3 is the first lever alone. If it reopens on its entry's triggers, it needs its own pre-registration and go, and a trial on the local model before it ships, under PLAN.md's trial-first rule.
   - Before the E5 build ships, its launch is checked for a reply contract or token admission. If it sets either, one retry call is tested under them first, on an idle endpoint and on the coordinator's word.
   - Apart from that launch check, this step is done for the first cohort's build (step 1).
3. **Follow the review's path to the MVP** (section 7, item 4), which the December 2 answers open.
   - Add a cloud check that binds each consequential sentence to a quoted source before export. Consequential means numbers, dates, commitments, authority and actions.
   - Its [card](experiments/cloud-check-card-2026-12-05.md) was approved on December 5 (#248), and its implementation merged on December 6, off by default and sending nothing (#252, #254). Next come the owner's prepaid account and credential, the owner's own step, and then the allocation, the ledger verification, the dry run and the panel trial. The owner gave one go for those four on December 6 ("Decisions recorded on December 6"). Under the card's section 9, each starts only after the one before it passes, and the allocation waits for step 3 and a reconciled program ledger (card, section 4). Before any paid call come the development set, with the probe's fixed deliverable, and the panel: subagents write and check them, the host's packet scan clears each task, and a committed manifest seals the panel, all without fees or endpoint time (card, sections 5 and 6). The card sets no pass rule for the dry run, so one is recorded in an entry before it starts. The trial runs on one build from main at a tag, after a start entry freezes the check by digest. The dry run also counts the scan's false hits and any holds for deliverable files that show no text (#254's entry). If the panel trial passes, its result merges on a go, and a further amendment, on its own go, names the build, the card and the result; only through that amendment does the check join E5 (Amendment 2, point 7; card, section 8). If it fails, one lever changes on a fresh panel, and the owner decides whether the cohort keeps waiting or runs on B3 alone.
   - The first E5 cohort waits for it (step 1). Agree that cohort prospectively, before its first job counts.
4. **Add no patterns to the pilot's calculated route,** which stays on its branch (review section 7, item 1). Rule 1 says the next build changes the reader. The crossing study proposes three steps, in this order:
   1. Redesign the reader and test it offline on the study's panel, with no model calls, after the fixes listed in its section 10. Phase 1 used that panel for diagnosis, so it now serves as a regression panel, not a held-out one.
   2. Decide how a quote crosses a tab, and whether a fact in a table may be cited by cell.
   3. Measure the output budget. This is new endpoint use and needs a go.

Comparisons follow the review's method (section 7, item 5):
- a held-out panel of 25 to 30 documents or more, never used for diagnosis;
- paired comparisons on the same documents, with repeats;
- coverage, delivered precision and false admissions reported separately.

The crossing study's sealed panel, gold and raw replies are outside git, in the canonical checkout's ignored `.soar/experiments/crossing-study-20261201/` folder. They were copied there unopened from the study's worktree on December 5, before its session was archived, and the copy was checked byte for byte ([result section 9](experiments/crossing-study-2026-12-01-arm-c-result.md)).

### Weekly MVP and E5

E5 still needs at least six qualifying jobs across at least three families in each of two consecutive UTC weeks, using each week's first eight starts. A sampled job rejected by the blind grader earns zero weekly credit. Use the product brief's ranking, led by business owners and executives. Attribute the independent blind grade, any actual use and any SOAR-owner verdict separately. Since December 5, Amendment 2 applies three of the December 2 answers. For the weekly reading, two things change: participants are grounded proxy users, and the Heavy floor is dropped. The owner's December 5 answers keep the sampled blind grade and keep Tier O closed for the bar, and the first cohort waits for a new build. Preserve the two completed cohorts, which stay at 0/8. Weekly admission for v21 stays on hold. [E5 card, Amendment 2](experiments/e5-card-2026-11-17.md#amendment-2-2026-12-03) · [E5 card, Amendment 1](experiments/e5-card-2026-11-17.md#amendment-1-2026-11-21) · [Ranked intake](pilots/mvp-2026-11-29/build-log/BL-20261122-0533-e5-ranked-proxy-intake.md)

When E5 resumes, the card's privacy, sampling, daily doctor and idle-host checks apply to every dispatch. Metered proxy work uses prepaid credits at USD 0.04 each under the existing USD 8 task and USD 300 program limits and its specific permissions. [Stock decision and calendar](pilots/mvp-2026-11-29/build-log/BL-20261124-1640-e5-stock-decision.md) · [E5 operating rules](experiments/e5-card-2026-11-17.md) · [Pilot copy of the card (historical)](pilots/mvp-2026-11-29/experiments/e5-card-2026-11-17.md)

### Resume from the measured build (v21)

The November 29 publication (#240) brought the pilot handoff and supporting reports to the main branch. That publication did not change the application. The [supporting studies](pilots/mvp-2026-11-29/experiments/) and [pilot decision records](pilots/mvp-2026-11-29/build-log/) document work on the local branch `pilot/executive-proxy-round-one`. The source measured for v21 is `f6d41bf`, its results commit is `963bf47`, and this handoff was prepared at `3d8f0a2`. To reproduce the study on the original machine, use the pilot worktree and confirm `git merge-base --is-ancestor 963bf47 HEAD` exits 0. Use Node 22.22.2 and pnpm 10.12.4. For operations from main, use its [E5 card](experiments/e5-card-2026-11-17.md).

The v21 report links the registered procedure and lists the expected SHA-256 digests. The ignored study directory in the canonical checkout is `.soar/experiments/grounded-desktop-spans-20261129/`. Compare its `runtime.json`, `fresh-score.json` and `replay-score.json` to the published digests when resuming. Its `repository-check.log` records 4,725 passing tests and 89 skipped. All six rebuilt desktop assets matched registration. The twelve synthetic starts used 15 local model calls, plus one local doctor check, with zero provider fees. Keep sealed criteria, raw runs and grades in the ignored evidence area. [Procedure](pilots/mvp-2026-11-29/experiments/grounded-desktop-source-spans.md) · [Verification entry](pilots/mvp-2026-11-29/build-log/BL-20261129-0038-source-span-desktop-result.md)

### What the pilot established, November 21 to 29

The desktop review route acquired version 2 receipts with the transport waiver. Its redundant receipt draft closed after verification, and the desktop review view and E5 proxy amendment merged. The pilot work below continued on the local branch. [Receipt contract](build-log/BL-20261121-0640-desktop-review-record-and-route.md) · [Receipt draft #211](https://github.com/Lotus2077/SOAR/pull/211) · [E5 amendment #214](https://github.com/Lotus2077/SOAR/pull/214) · [Desktop review #216](https://github.com/Lotus2077/SOAR/pull/216)

| Work | Result that affects the next decision |
| --- | --- |
| Stock desktop and proxy intake, Nov 21–23 | The first five proxy starts yielded 0/5 qualifying jobs. Across the two fixed weeks, nine exports received material rejections, one acceptance fell below the Heavy workload threshold and six starts were void. All 16 starts came from proxies. One selected original in the second week still lacks its blind grade. [Stock decision](pilots/mvp-2026-11-29/build-log/BL-20261124-1640-e5-stock-decision.md) · [Product-brief ranking](pilots/mvp-2026-11-29/build-log/BL-20261122-0533-e5-ranked-proxy-intake.md) |
| Local and cloud writing, Nov 23–24 | The cloud writer won the first client task. The three-task replication produced one clear cloud win and one deciding disagreement. Whole-document cloud review met its threshold on the original drafts. On fresh tasks, reviewers accepted the revised client and vendor documents. Only two of the required three pairs reached grading. A later staffing case stopped when the local finalizer could not recognize the shared worker. [Writer replication](pilots/mvp-2026-11-29/build-log/BL-20261123-1738-e5-three-case-writer-replication.md) · [Whole-document review](pilots/mvp-2026-11-29/build-log/BL-20261124-1448-whole-document-cloud-review.md) · [Fresh review results](pilots/mvp-2026-11-29/build-log/BL-20261124-1511-fresh-executive-cloud-review.md) · [Staffing transfer](pilots/mvp-2026-11-29/build-log/BL-20261124-1625-staffing-transfer.md) |
| Executive pilot and purchasing, Nov 24–26 | Proxies could bring a community-grounded or synthetic writing task and give the participant verdict after freezing its criteria. Both proxies accepted the reviewed documents in the first executive pair. Purchasing work addressed authority, source references, fallback cost, table reconciliation and page fit. A build that recovered both known failures delivered three fresh one-page memos. Both readers accepted one. [Participant kit](pilots/mvp-2026-11-29/pilots/executive-workflows/START-HERE.md) · [First executive pair](pilots/mvp-2026-11-29/build-log/BL-20261124-1710-executive-proxy-round.md) · [Purchasing qualification](pilots/mvp-2026-11-29/build-log/BL-20261125-2328-purchasing-reference-batch.md) |
| Harness and reviewer, Nov 26 | On the same assignments, the full and minimal workflows each earned two dual acceptances in twelve starts, on different tasks. They used 415 and 93 local calls respectively. The local reviewer caught seven of eight planted decision errors and stays advisory. [Matched comparison](pilots/mvp-2026-11-29/experiments/cross-workflow-harness-results-2026-11-26.md) · [Reviewer calibration](pilots/mvp-2026-11-29/experiments/decision-review-shadow-results-2026-11-26.md) |
| Calculation and final writing, Nov 27 | Direct local reasoning, local scripts and cloud-written scripts each calculated 6/6 correctly. Both graders accepted the same 3/6 final answers in each arm. In a separate matched trial with verified inputs, the source-grounded writer earned 6/6 dual acceptances and the original earned 5/6. Obtaining those inputs from ordinary documents remained an end-to-end problem. [Script comparison](pilots/mvp-2026-11-29/experiments/calculation-script-authorship-results-2026-11-27.md) · [Writer comparison](pilots/mvp-2026-11-29/experiments/source-grounded-final-writing-results-2026-11-27.md) |

Each desktop version below received six **different fresh tasks**. The figures are first-attempt passes against a 6/6 gate. Comparing versions on identical documents requires a separate paired test.

| Fresh desktop result | What changed or failed |
| --- | --- |
| [v14 · 4/6](pilots/mvp-2026-11-29/experiments/grounded-desktop-qualification-results-2026-11-28.md) · [v15 · 5/6](pilots/mvp-2026-11-29/experiments/grounded-desktop-confirmation-results-2026-11-28.md) · [v16 · 3/6](pilots/mvp-2026-11-29/experiments/grounded-desktop-gain-rule-results-2026-11-28.md) | All six v14 tasks exported, with errors in research thresholds and a staffing instruction. V15 recovered both on replay and withheld one fresh research decision. V16 exposed a purchasing unit error and two more research holds. |
| [v17 · 4/6](pilots/mvp-2026-11-29/experiments/grounded-desktop-source-roles-results-2026-11-28.md) · [v18 · 3/6](pilots/mvp-2026-11-29/experiments/grounded-desktop-branch-rules-results-2026-11-28.md) · [v19 · 4/6](pilots/mvp-2026-11-29/experiments/grounded-desktop-passages-results-2026-11-28.md) | Binding units, advance/hold conditions and then exact policy passages recovered known failures. Both fresh research tasks withheld in every batch. The [harness audit](pilots/mvp-2026-11-29/experiments/decision-harness-audit-2026-11-28.md) also demonstrated cases where a wrong role or quantity could pass verification. |
| [v20 · 1/6](pilots/mvp-2026-11-29/experiments/grounded-desktop-attribution-results-2026-11-28.md) · [v21 · 0/6](pilots/mvp-2026-11-29/experiments/grounded-desktop-source-spans-results-2026-11-29.md) | V20 added attribution checks and one targeted passage retry. Both readers accepted one staffing export. V21 bound names, values, units and research rules to exact source spans and narrowed the retry to one sentence ID. All twelve native starts withheld. Two historical tasks reached exact arithmetic and stopped at final selection. |

### The November 29 proposal

Written before the review and the crossing study, and never approved. Read it with the corrections above.

Four fresh v21 tasks first failed because the host could not recognize a source role, one because the model cited the wrong demand passage, and one because the model exhausted its output limit before returning a mapping. On previously seen controls, revisions let five of six valid submissions and one valid retry pass. On a second author's unopened documents, **zero of three valid submissions passed**. With every valid submission withheld, the seven paired swapped-fact controls earned no rejection credit. An independent calculation reproduced all numeric reference fields across the twelve native cases. [Control banks, native first attempts and arithmetic audit](pilots/mvp-2026-11-29/experiments/grounded-desktop-source-spans-results-2026-11-29.md)

1. Preflight the references on independently written purchasing, staffing and research documents. For research, record sample sufficiency and the operating action separately. One v21 source required a hold when the sample was too small, while the calculator reported only “insufficient.” Freeze both readings before the comparison.
2. Compare v21's open-ended citations with a route that offers the model excerpts from the actual rows, columns or paragraphs **on the same documents**. Preserve each candidate's original offsets, entity and unit. Let the model flag a missing candidate. Start with the source-span resolver (`src/main/general-tasks/decision-source-spans.ts` in the pilot checkout), research sentence selector (`src/main/general-tasks/research-sentence-rules.ts` in the pilot checkout) and decision verifier (`src/main/general-tasks/span-decision.ts` in the pilot checkout).
3. Score each stage separately. Was the correct evidence offered? Did the model select it? Did the host accept the supported name, value, unit and rule and reject a matched swap? Did the exported answer give the action the source required? Keep exposed replays separate from first-use controls. Preserve each assigned first attempt, including a hold.
4. Use the existing desktop gate for any subsequent pilot qualification. Freeze the build and both graders' criteria before six new normal desktop tasks, two per workflow. All six must deliver, map and calculate correctly, and receive both acceptances. A component pass or corrected replay earns no fresh or weekly credit. [Desktop qualification procedure](pilots/mvp-2026-11-29/experiments/grounded-desktop-qualification.md)

## Earlier project decisions and execution history

The following notes preserve individual experiments, owner decisions and the original lane assignments. References to pilot commits, source files, commands, local evidence and operator packages describe the pilot checkout. Read “next” in these notes relative to the result beside it. For the current checkout, engineering proposal and E5 clock, use [Start here](#start-here).

**November session record.**

- **The measure.** Read each UTC Monday–Sunday week's first eight real job starts in the
  normal app. At least six must be accepted across at least three families in each of two
  consecutive weeks. Eligible community-sourced proxy jobs can supply all eight for now.
  Report owner and proxy counts separately. PLAN.md §1's weekly private job applies once
  Tier O opens for the bar. E5 admits public or synthetic proxy material only.
- **The order.** The owner approved local research in the desktop before the paid experiments
  E3 and E4 (BL-20261118-0418, #155).
- **The state.** E2 and E6 are done and recorded.
  - **Version 21 qualified on 0/6 fresh desktop tasks and recovered 0/6 historical holds.** The new route verifies exact source spans and uses sentence IDs for research retries. On fresh tasks, four first stopped when the host missed a source role, one on a wrong model citation and one at the output limit. Two historical tasks reached exact arithmetic and stopped on final selection. Zero exports reached either grader. A fresh reference also exposed a difference between sample sufficiency and the action required by the source. Keep weekly admission on hold. Compare source selection within host-identified rows, columns or passages with open-ended citation on the same documents, measuring whether the correct choice was offered. [Version 21 results and qualification evidence](pilots/mvp-2026-11-29/experiments/grounded-desktop-source-spans-results-2026-11-29.md)
  - **Version 20 passed 1/6 fresh desktop tasks and 2/3 historical replays.** Both graders accepted one fresh staffing export. Four of the five fresh holds had correct model extractions that the host could not verify. The fifth also contained a model quotation error. On the only native retry, the model repeated its bad passage. The 25/25 reserve controls used the same sentence templates as the primary panel. Keep weekly admission on hold. Next, bind each fact to an exact source span and test the verifier on independently written layouts before starting another desktop batch. [Version 20 results and verifier diagnosis](pilots/mvp-2026-11-29/experiments/grounded-desktop-attribution-results-2026-11-28.md)
  - **Version 19 passed 4/6 fresh native desktop tasks against a 6/6 gate.** Both purchasing and both staffing exports had exact calculations and two accepting verdicts. Both fresh research tasks stopped during mapping. The revised reader passed 14/14 host controls on full protocols and recovered two of the three prior desktop failures. The purchasing mapper extracted both quotes correctly twice when given the original request again. Keep the build outside weekly admission. Across workflows, the verifier can also admit a wrong source role or number. Next, bind consequential values and actions to the correct entity, retain specific failure reasons and compare whole routes on the same new documents. [Version 19 results](pilots/mvp-2026-11-29/experiments/grounded-desktop-passages-results-2026-11-28.md) · [Systematic harness audit](pilots/mvp-2026-11-29/experiments/decision-harness-audit-2026-11-28.md)
  - **Version 18 passed 3/6 on its own fresh cases.** The research reader passed 33 independently frozen wording controls and both historical replays. Both graders accepted one purchasing and two staffing exports. The host withheld both new research policies after the mapper selected them. The other purchasing task returned no quote selections. [Version 18 results](pilots/mvp-2026-11-29/experiments/grounded-desktop-branch-rules-results-2026-11-28.md)
  - **Version 17 passed 4/6 on its own fresh cases.** All three preceding failures passed replay and its independent offline panel passed 39/39. Both readers accepted the four purchasing and staffing exports. Both research cases stopped when the host could not link the advancement threshold to its fallback. These became the two version 18 replays. [Version 17 results](pilots/mvp-2026-11-29/experiments/grounded-desktop-source-roles-results-2026-11-28.md) · [Earlier 3/6 result](pilots/mvp-2026-11-29/experiments/grounded-desktop-gain-rule-results-2026-11-28.md)
  - **The preceding writer-only comparison gained one fresh acceptance.** With verified inputs, both graders accepted 6/6 revised answers and 5/6 original answers on the same fresh tasks. The original research note claimed no action had been taken when the charter recorded only permission. The revised writer renders verified numbers locally and selects exact labels and passages from the source. [Final-writer result](pilots/mvp-2026-11-29/experiments/source-grounded-final-writing-results-2026-11-27.md)
  - **Changing the calculation script author produced no gain on the preceding six cases.** Direct local reasoning, local scripts and cloud scripts each calculated 6/6 exactly. Keep cloud script authoring optional. [Calculation comparison](pilots/mvp-2026-11-29/experiments/calculation-script-authorship-results-2026-11-27.md)
  - **General harness reliability.** The matched desktop workflows each earned two dual acceptances out of twelve. In the follow-up calibration the local reviewer found seven of eight planted decision errors and cleared all eight usable controls. It calculated a payment correctly from sources, then approved a higher transfer in the final memo. Keep the reviewer in shadow mode. Bind final payment instructions to verified payable amounts and recheck on fresh pairs before testing a repair workflow. V13 resolved the historical supplier headings and exposed the next real corrections, a missing charge and an oversized memo. [Reviewer result](pilots/mvp-2026-11-29/experiments/decision-review-shadow-results-2026-11-26.md) · [Purchasing replays](pilots/mvp-2026-11-29/build-log/BL-20261126-1306-supplier-heading-replays.md) · [Matched study](pilots/mvp-2026-11-29/experiments/cross-workflow-harness-results-2026-11-26.md)
  - **Hold the local purchasing build outside the weekly cohort.** Build `478b16f` fixed the two historical examples. All three fresh tasks delivered one-page memos and one earned both acceptances. The rejected memos overstated a fallback window or skipped a cheaper fallback. All three combined their offers in one attachment and took the ordinary-prose path. Address financial-comparison routing for shared attachments and verify derived timing and fallback order before nominating another build. [Fresh decision](pilots/mvp-2026-11-29/build-log/BL-20261125-2328-purchasing-reference-batch.md) · [Previous batch](pilots/mvp-2026-11-29/build-log/BL-20261125-2025-vendor-batch-decision.md) · [Qualification card](pilots/mvp-2026-11-29/experiments/vendor-decision-qualification.md)
  - **E5 decision for the stock desktop.** The first five proxy jobs yielded zero qualifying acceptances against three required. The two weekly cohorts each finished at 0/8 against six required. Across the 16 starts, nine exports were rejected for material errors, one was accepted below the Heavy floor and six starts were void. Fixing delivery alone could not have made either week pass. The owner supplied no jobs in these cohorts, so their own acceptance is still unmeasured. The proxy decision is fixed. December 5 UTC is the earliest formal closing entry under O5. [Decision and evidence](pilots/mvp-2026-11-29/build-log/BL-20261124-1640-e5-stock-decision.md)
  - **Executive pilot accepts proxy participants.** The owner gives each eligible proxy the same participant credit as a person. For each fresh task, freeze its answer and criteria before testing SOAR. Keep the sourcing verdict, independent grade and actual use separately attributed. [Participant guide](pilots/mvp-2026-11-29/pilots/executive-workflows/START-HERE.md) · [Operator card](pilots/mvp-2026-11-29/experiments/executive-prospect-pilot.md)
  - **In the first executive pair, both participants accepted their reviewed documents.** Two proxies brought fresh, community-grounded cases with independently verified answers. The blind graders confirmed both deliveries and accepted one of the two local originals. The local client email added a production commitment, while the local vendor memo got the costs and purchasing authority right. The two cloud reviews cost USD 0.024776 in total. [Pilot result](pilots/mvp-2026-11-29/build-log/BL-20261124-1710-executive-proxy-round.md)
  - **The second executive pair reached the workflow decision.** Across both pairs the reviewed vendor memos qualified twice and the reviewed client emails once. Blind graders accepted one of the four local originals. Vendor memos can proceed in the coordinator-assisted pilot. The shipping reply gave contradictory cutoff instructions after the host applied only part of a cloud correction. Resolve outstanding deadline or authorization corrections and verify the rendered email before expanding that workflow. [Replication and offline diagnosis](pilots/mvp-2026-11-29/build-log/BL-20261124-1724-executive-proxy-replication.md)
  - **Client email delivery now has a separate release check.** The operator binds the source, editor reply and host evidence to the final rendered email. A changed or repaired copy needs an independent reader's decision. Only the verified HTML and its matching receipt go to delivery. The shipping case serves as the regression. [Release check](pilots/mvp-2026-11-29/build-log/BL-20261124-1737-client-delivery-check.md) · [Operator instructions](pilots/mvp-2026-11-29/experiments/executive-prospect-pilot.md#client-release)
  - **The fresh client email passed on its first release decision.** Both the sourcing proxy and blind grader accepted the reviewed email with two minutes of cleanup. The local original promised space the source never guaranteed. Across five jobs, the reviewed documents earned four confirmed acceptances and the local originals earned one blind acceptance. All five had fewer than 15 native tool actions and manual baselines below 30 minutes. [Fresh result](pilots/mvp-2026-11-29/build-log/BL-20261124-1753-fresh-client-release.md)
  - **Vendor decision memos are approved for desktop qualification.** The normal app honored exact cloud-send consent in a synthetic control but exported a deliberately changed quantity after review. Its verdict receipt could not verify the final bytes. The owner approved vendor memos first, retaining the workload threshold and testing a substantial multi-quote purchase. The first reviewed receipt must bind the exact approved packet and delivered memo. [Desktop control](pilots/mvp-2026-11-29/build-log/BL-20261124-1800-desktop-assisted-mvp-baseline.md) · [Approved scope](pilots/mvp-2026-11-29/experiments/e5-assisted-arm-proposal.md)
  - **The cloud reviewer caught the purchasing defects and SOAR withheld the memo.** The mock sourcing proxy and blind grader had independently rejected the same local draft for an unsupported approval and incorrect intermediate calculations despite correct final costs. One prepaid review proposed one edit and raised 11 flags, including both errors. The editing rules withheld the entire memo. No reviewed export reached a participant or grader. The turn cost USD 0.019642 and added zero weekly jobs. [Local result](pilots/mvp-2026-11-29/build-log/BL-20261124-1838-vendor-desktop-purchasing-result.md) · [Review result](pilots/mvp-2026-11-29/build-log/BL-20261125-0638-vendor-prepaid-review-held.md)
  - **The next purchasing build must say what to do after each possible clearance result.** On a fresh offline two-bid case, a writer with manually mapped inputs got both invoices and order authority right. The sourcing proxy and blind grader rejected the memo because it omitted the conditional award and fallback. The verifier caught changes to the final text but accepted an incorrect month assignment and an unsupported clearance status at extraction. Verify the source bindings and both decision branches on fresh material before desktop qualification. [Offline control](pilots/mvp-2026-11-29/build-log/BL-20261125-1232-vendor-memo-offline-control.md)
  - **A fresh purchasing memo passed both readers offline.** The sourcing proxy would use it as delivered. The blind reader accepted it with four minutes of optional polish. The memo gave both contingent awards, signing authority and per-month calculations. The strict verifier withheld on the price wording. The accepted version used two agents' extractions and a third agent's independent reading of the clauses. The maintained command reproduced the graded memo and rejected eight incorrect input mappings and two altered exports. The desktop comparison uses the original sources. This pilot adds zero weekly E5 jobs. [Purchasing qualification](pilots/mvp-2026-11-29/build-log/BL-20261125-1311-purchasing-memo-witnessed.md)
  - **The normal desktop also delivered an accepted purchasing memo on the same case.** The local vendor workflow took 54 seconds and eight tool calls. The sourcing proxy would use its exact export as delivered and the independent reader found no material errors. Separately, one of the two desktop source readers attached an adjacent booking instruction to the signer and the witnessed command withheld. Next, test the ordinary vendor workflow on a fresh, substantial purchase with a frozen answer and participant timing. This comparison adds zero weekly E5 jobs. [Desktop result](pilots/mvp-2026-11-29/build-log/BL-20261125-1328-purchasing-memo-desktop-transfer.md)
  - **A fresh three-bid desktop memo reached the correct decision but both readers required revision.** The sourcing proxy and blind reader found a duplicated cost component in the board table. The 908-word export also exceeded their reading of the one-page brief. The proxy estimated 13 minutes saved against 28 minutes of manual work. The run took nine tool calls, below the other Heavy threshold. Its v3 receipt records the proxy rejection and the qualification registry verified the exact export. Next, make the displayed cost rows reconcile and check the requested page length before another fresh trial. [Fresh trial and timing](pilots/mvp-2026-11-29/build-log/BL-20261125-1445-fresh-three-bid-desktop.md)
  - **The new desktop produced a reconciled, one-page memo on fresh bids. Both readers still required revision.** Version 9 builds each displayed supplier total from the charge rows and checks requested page fit in Chromium. The first two drafts overflowed, and the third fit. Both readers verified all costs and advances. A missing refund condition and unsupported fee wording prevented acceptance. The proxy estimated 16 minutes saved against 27 minutes usual work, and the run used 37 tool calls. The next gate is preserving the source conditions and decision rationale while shortening the document. [Build](pilots/mvp-2026-11-29/build-log/BL-20261125-1643-vendor-cost-table-page-fit.md) · [Fresh trial](pilots/mvp-2026-11-29/build-log/BL-20261125-1703-fresh-cost-page-desktop.md)
  - **The research beta is cut** on the owner's go (#205, #208): `owner-v0.3.0-research-beta.1`
    at 9812bd8, in its own worktree, checked, with its doctor ready. E2's fresh check (#209) met
    the beta's 3-of-4 reading on two fresh tasks, so the beta stays. No beta job has run yet.
  - **E5 first week: 0/8 qualifying, with the first five fixed at 0/5.** Eight proxy starts yielded one raw acceptance below the Heavy floor, four material-content rejections and three voids. All five priority groups are represented among the seven ranked starts. One researcher start predated the change. All three real blind grades agreed with their sourcing proxies. The weekly decoy's original split verdict remains in the sample. The one-sentence generation check helped on the first synthetic dossier. Both versions of the executive memo still recommended an action beyond the authority given (BL-20261122-0855-e5-executive-evidence-check). See BL-20261122-0838-e5-first-eight-and-paired-test.
  - **November 23 E5 finished at 0/8 qualifying jobs.** All eight starts came from first-priority owner/executive workflows sourced by proxies. The SOAR owner supplied zero starts or verdicts. Five sourcing proxies rejected their exports. The old reader's size limit voided two jobs, and the static handoff correctly refused one website containing enabled radio controls. Even a complete blind sample would leave the week below the 6/8 bar. See BL-20261123-0026-e5-second-week-results and BL-20261123-0737-e5-v4-ranked-jobs.
  - **One of two randomly selected originals received a blind grade.** Slot 8's blind grader and sourcing proxy each rejected the deck. Slot 1 keeps its missing grade, which blocks weekly sample certification. Both fresh reviewers rejected the weekly decoy and identified the planted defect. Two rejected real exports met the Heavy floor. One was a staffing website that identified the wrong roles and weeks for action despite an estimated four-minute repair.
  - **Document review** stays on the single sample selected by E6. The desktop route, exports
    and review view reached main through #212, #213 and #216. The beta-folder and
    credential-scan changes are tracked separately in [PR #217](https://github.com/Lotus2077/SOAR/pull/217).
- The current [weekly MVP and owner check](#weekly-mvp-and-owner-check) gives the decision and the calendar after both weeks finished.
- **Not without the owner, each asked by name:** a serving card's adoption commit (Amendment 8,
  item 5); a new outside destination (BL-20261117-0940-owner-direction-decisions-delegated,
  decision 5); #105's residues (BL-20261117-0941-group-a-decided-under-delegation, decision 1).
  The owner approved real private documents for 13b's local review route only, and waived
  PLAN.md §3's Phase 3 preconditions for Tier O for that route (BL-20261121-0611, decision 2);
  other real private data stays the owner's call. The owner's own
  E5 jobs and verdicts, lines in `.env.local`, keys and every step that needs the owner's hands
  are the owner's (BL-20261117-0940, decision 7).

### 1. November 21 checkout and merge record

At this checkpoint, `main` was past 734e702, the merge of #195, only by docs pull requests (#196 to #209 and this
restatement). The main checkout was held at 734e702 for E2's second batch and E6, and at 69ee783
for E2's fresh check. For v21, use the [pilot worktree](#resume-from-the-measured-build).

CI runs on pull requests and on pushes to `main`. These merged from 04:31 UTC on 2026-11-18 to
2026-11-21; the draft #86 is open, and #181 is closed unmerged (§4).

| Area | Pull requests |
| --- | --- |
| The order and the log | #155 (the owner's approval, and E0's Amendment 6), #159 (one file per entry), #157 (source comments cite pull requests) |
| 13a, local research in the desktop | #156 (the design), #158, #160, #162, #164, #168, #170, #175, #185 ("resolved", not "read") |
| E0 and the research protocol | #163 (r3), #166 (the owner's gap decision), #171 (Amendment 7), #172 (the gap), #173 (card-writer options), #176 (the tolerant check), #178 (Amendment 7's result), #180 (Amendment 8), #183 (the re-probe's result), #184 (the adoption), #186 (the r3 runs under the adopted card) |
| E2 | #187 (Amendment 1), #190 (the grading brief), #193 (the first batch's result), #194 (the owner's "Fix first"), #196 (a Correction to it), #198 (Amendment 2, the second batch), #201 (the second batch's result), #206 (Amendment 3, the fresh check), #207 (the fresh tasks), #209 (the fresh check's result) |
| The writer | #195 (ledger feedback and the length nudge) |
| E6 | #177 (the grading brief), #179 (the scorer's re-pin), #197 (the grader start), #199 (the batch state), #202 (the result) |
| The owner's builds | #205 (the owner's answers of 2026-11-20), #208 (E5's rehearsal and the research beta's cut) |
| 13b, document review in the desktop | #203 (the design, `Proposed`) |
| Other | #189, #200 and #204 (the handoff syncs), #191 (criterion 6 restated, on the owner's yes), #192 (a stage-resume design, `Proposed`) |
| Tests and git | #161, #165, #169 and #188 (test timeouts and waits), #167 (the e2e diagnostic), #174 (the git deadline) |

**Values at 734e702.** #195 changed the writer, not the research stage. The earlier values
`0160d8f3…` and `6d6dbf43…` are superseded: no run reads them now.
- the default research protocol hash `4bb74c03…`, and `99bbc0e6…` under the 2026-11-18 card's
  roles with admission, both pinned by tests/unit/research-protocol-adopted-card.test.ts;
- the harness source freeze `86732c63…`, now over 63 files (#195 added one), recomputed on a
  clean tree.

The freeze moved with #195; the protocol hash last moved with #172 and #176. Recompute both
before any run. E2's first batch and E0's r3 runs were made at 2996218 (freeze `0b896d92…`);
E2's second batch and E6 were made at 734e702, and E2's fresh check at 69ee783, whose source is
the same.

### 2. Reading order for the November 21 baseline

1. This section.
2. `AGENTS.md` and `CONTRIBUTING.md`, for the log's layout and rules (#159).
3. docs/PLAN.md §1 for the measure and §4 for the process. Then, in the frozen archive
   `docs/BUILD_LOG.md`, the owner's delegation (BL-20261117-0940) and approval (BL-20261118-0418).
4. The E0 card, docs/experiments/e0-card-2026-11-13.md, with its Amendments 6, 7 and 8, and the
   adopted serving card, docs/experiments/serving-card-2026-11-18.json.
5. 13a's design (BL-20261118-0438-desktop-local-research-13a-design, in the archive) and
   13a.1's entry files. #170's description holds the beta-cut checklist. 13b's design is
   BL-20261120-0646-desktop-document-review-13b-design, and #203's description holds its detail.
6. The E2, E5 and E6 cards (docs/experiments/e2-, e5- and e6-card-2026-11-17.md), E2's
   Amendments 1 to 3, and the grading briefs, docs/experiments/e2-grading-brief.md and
   e6-grading-brief.md.
7. The entry files of 2026-11-19 to 2026-11-21 under `docs/build-log/`, newest first.

### 3. Decided

- **The order of work** (BL-20261118-0418, #155).
  - Item 13 is split. 13a puts the research pipeline and a serving-card reader in the desktop,
    as a beta with no cloud assist. 13b, the staged document review, comes after E6.
  - E3 and E4 stay, as the paid question of whether a cloud assist is worth adding.
  - The gate the session's plan proposes for 13a reaching an owner build: the r3
    re-measurement reaches the packet in at least 2 of 3 runs, and E2's graded runs accept the
    writer.
- **The working rules** (the same entry, decision 5): one entry a pull request, of about 25
  lines, with the detail in the PR's description; a Correction only for a fact that is wrong on
  `main`; no entry ID in a file under `src/` or `scripts/`; cards and amendments under 200 lines;
  the handoff restated at most once a day; harness runs when the owner is not using the endpoint.
- **The log is one file per entry** (#159, BL-20261118-0428-build-log-entry-files).
  `docs/BUILD_LOG.md` is a frozen archive, and no entry is re-stamped. Source comments cite pull
  requests instead of entry IDs (#157, BL-20261118-0438-source-comments-cite-pull-requests).
- **The r3 re-measurement** (#163, BL-20261118-0606-e0-r3-remeasurement-result, `Verified`).
  2 of 3 runs reached the packet, each only through the second repair, which stays. That meets
  the first half of 13a's gate. No card value moved.
- **The owner's two decisions on 2026-11-18:**
  - **One disclosed unresolved chunk.** A packet may stand when one chunk's last reply declared
    its questions unresolved. The gap is disclosed in coverage and the report; an invalid,
    cut-off or refused chunk still ends the run (#166,
    BL-20261118-0639-owner-allows-one-disclosed-unresolved-chunk). Built as #172
    (BL-20261118-0712-research-one-declared-gap, coverage version 5).
  - **The tolerant synthesis check.** The synthesis judge drops an evidence id that is not
    citable or not tagged for its question, and discloses it, instead of refusing the reply
    (coverage version 6). The owner's "go ahead with your decision" is in #176's entry
    (BL-20261118-0905-synthesis-evidence-id-tolerance, decision 6, `Verified`). Its
    confirmation cell gave 10 model syntheses of 10.
- **Amendment 7's fixtures** (#171; the result in #178,
  BL-20261118-0923-e0-amendment-7-fixtures-result, `Verified`): neither registered rule was
  met. Synthesis gave 0, 2 and 3 of 10, and the plan cells 7, 6 and 5 of 10.
- **Amendment 8's values** (#180, the amendment's item 0): synthesis caps become
  [16384, 16384], with thinking on both attempts; the plan row is unchanged.
- **The serving card of 2026-11-18 is adopted** on the owner's "Yes, adopt" (#184,
  BL-20261118-1232-serving-card-2026-11-18-adopted), from Amendment 8's re-probe (#183).
- **E0's r3 runs under the adopted card** (#186,
  BL-20261118-1604-e0-amendment-8-remeasurement-result, `Verified`): 2 of 3 reached the packet,
  each only through the second repair and the one disclosed gap, both with a model synthesis;
  the third ended with two unresolved chunks. The unresolved chunk differed in every run. The
  first half of 13a's gate is met again, and no card value changed.
- **E2's Amendment 1** (#187, BL-20261118-1605-e2-card-amendment-1): E2's runs read the adopted
  card and are made at 2996218, which the amendment names (freeze `0b896d92…`); packet attempts
  carry admission, the second repair, the gap and the tolerant judge; writer-2 runs under
  `--write-bound twelve-call`; a 3-of-4 reading is added for the beta's gate; the card's 3 days
  stand.
- **The desktop speaks of "resolved" passages** (#185): a passage read and left unresolved is
  never called unread.
- **E2's grading brief** (#190, BL-20261119-0552-e2-grading-brief): Phase 2's procedure written
  out. Each bundle goes to a fresh headless grader in a copy outside the repository, with file
  tools only, no project instructions or memory, and writes only to its sheet; a dummy-folder
  check gates the first grader.
- **E2's first batch** (#193, BL-20261119-1454-e2-result, `Verified`): every task's packet came on
  its first attempt. A graded writer-2 run ended at its bound, so Heavy stays (case 1). Writer-1
  had 1 of 4 graded runs accepted and writer-2 2 of 4: no difference shown (p = 1.0). Heavy's 1 of
  4 misses the beta's 3-of-4 reading. The grader accepted 3 of 4 reports in each arm; submitting
  separated them. The decoy was rejected. The blind grader and the gold scorer disagreed on all
  4 r3 runs and on 2 of 4 submitted graded runs; the owner chose "Keep the proxy grader".
- **The owner's "Fix first"** (#194, BL-20261119-1555-owner-fix-writer-bugs-first; two of its
  figures corrected by #196, BL-20261119-1701). Not approved: thinking off after a cut-off, or
  any change to Heavy's clock, calls or per-reply cap.
- **The writer fixes** (#195, BL-20261119-1620-writer-ledger-feedback-and-length-nudge): the
  claims check accepts and ignores arguments, and its failures come back as codes; under the twelve-call bound
  the host checks the ledger once when it first appears; the length nudge says when a cut came
  while reasoning and that write_file replaces the file. Any paused runner task from before it,
  desktop plain tasks included, fails closed on Resume.
- **E2's Amendment 2** (#198, BL-20261119-1702-e2-card-amendment-2): batch `e2-2026-11-19-b2` at
  734e702, its 12 writer runs seeded from the first batch's packets, read as counts of 4. s1 and
  s2 are `exposed`; grading them "on exposed tasks" departs from review rule 3 as worded. Its
  reading supersedes the first batch's for the E3/E4 writer and the beta's gate reading.
  - The amendment let the owner choose a strict or a fresh reading before the first writer run.
    That run started at 17:36 UTC while the owner was away, before #198 merged at 17:57, so the
    owner did not get that choice. The owner keeps point 6's decision, and may still replace
    the reading by an entry of their own, which the session would follow.
- **E6's grader start and batch state** (#197, BL-20261119-1705; BL-20261119-1732): a
  headless grader with a sandboxed shell, confined for user data and with no network; the batch
  at 734e702 under the adopted card, by S-harn's runbook (sha256 `019cb926…`); "fresh at the
  start" read as no change tuned on E6's tasks.
- **E2's second batch** (#201, BL-20261119-2128-e2-batch-2-result, `Verified`): 11 of 12 writer
  runs submitted. s1's writer-2 run 2 ended at its bound with no ledger, so Heavy stays by case 1
  again. Heavy had 4 of 4 graded runs accepted and writer-2 3 of 4 (p 1.0). The beta's 3-of-4
  reading is met on exposed tasks, and the owner decides whether that opens the beta. On r3 the
  grader and the gold disagree on all 8 runs across both batches; on s1 and s2 they agree on all 8.
- **E6's result** (#202, BL-20261120-0233-e6-result, `Verified`): review-1 had 4 of 6 and review-2
  5 of 6 delivered reviews accepted (p 1.0), so the route stays the single sample. Every loop chose
  and delivered sample a on a tie, so question 1 compared single samples. In pd3's second loop the
  repair (8 of 8 defects, accepted) lost on that tie to its draft (6 of 8, rejected). Planted
  defects: 46 against 44 of 48 (p 0.694); no control changed; kind guesses 12 of 24.
- **The owner's answers of 2026-11-20** (#205, BL-20261120-0657-owner-opens-beta-with-fresh-check-and-starts-e5):
  cut the research beta now with a fresh-task check beside it; 8 or more real jobs a week; E5
  today; push the tag `owner-v0.2.1` (pushed).
- **E5's rehearsal and the beta's cut** (#208, BL-20261120-1012-e5-rehearsed-and-research-beta-cut):
  E5's build (`owner-v0.2.1`, c02366a) passed `pnpm check`, its doctor and the owner's rehearsal;
  the beta (`owner-v0.3.0-research-beta.1`, 9812bd8) passed `pnpm check` and its doctor with the
  adopted card. Receipts go to the ignored `.soar/experiments/e5/receipts/` and
  `.soar/experiments/research-beta/receipts/`, and E5's tally to `.soar/experiments/e5/tally.csv`.
- **E2's fresh check** (#206, Amendment 3; #207, the tasks; #209,
  BL-20261120-1317-e2-fresh-check-result, `Verified`): two packets and four Heavy writer runs on
  the fresh tasks s3 and s4. Heavy had 3 of 4 graded runs accepted, which meets the beta's
  reading there, so the beta stays. s4's first grader accepted the decoy, so the reading rests on
  the card's "the owner then grades, or names another grader" and the owner's choice of a second
  grader, who rejected it. The gold gave 7, 7, 6 and 0 of 7. s3's run 1 ended after three replies
  were cut at the 16,384-token cap.
- **13b's design** (#203, BL-20261120-0646-desktop-document-review-13b-design, `Proposed`):
  review-1 in the desktop as an opt-in beta route for one .docx, local only, with a record
  version 5, an export allowlist and a scan of the document's text; 5 to 7 days in six parts.
- **The owner's decisions of 2026-11-21** (BL-20261121-0611-owner-e5-proxy-jobs-and-13b-answers):
  - The owner subsequently chose the sourcing proxy to judge its export against pre-dispatch
    criteria. A fresh blind grader checks the sample. Accepted eligible proxy jobs count
    toward the MVP measure (BL-20261121-1701, BL-20261121-1705).
  - 13b may run on the owner's real private documents, on its local route only; the owner
    waived PLAN.md §3's Phase 3 preconditions for Tier O for 13b ("Waive them for 13b"), accepting
    a plain-HTTP endpoint and an unverified box.
  - 13b's export bundle is the six deliverables E6 graded; the flags file stays in the task's
    record for grading and scoring (the session's choice).
  - One synthetic desktop run is enough before an owner build of 13b, with no E6-style grading.
- **Two other pull requests:** #191 restates criterion 6 of the review's depth bar, on the
  owner's yes; it is an input to E3's and E4's rules. #192 designs resuming a paused research
  stage, `Proposed`; the owner kept the 90-minute clock running through a pause ("Keep it for
  now"); the E2 and E6 windows that held its code closed on 2026-11-20.
- **13a.1 is complete:** #160 (the contract, and the beta flag, off by default), #162 (the
  beta's own user-data folder), #164 (the stage), #168 (the task view), #170 (the gated
  end-to-end case, `Verified`, and the beta-cut checklist) and #175 (the disclosed gap in the
  view).
- **E6.** Its grading brief is `Approved`, as the session's procedural choice (#177,
  BL-20261118-0923-e6-grading-brief). Its scorer is re-pinned after #157 changed one comment
  (#179, the card's Amendment 2).
- **The tests.** The Git-review e2e failures came from the 5 s per-command git deadline, now
  15 s, below the inspection's 20 s (#167, #174). Every test has a 30 s default timeout (#169).
- **Still in force from 2026-11-17:** the owner's delegation (BL-20261117-0940) and the
  session's choices under it (BL-20261117-0941); E5's, E2's and E6's cards, `Approved`. The
  2026-11-17 serving card (BL-20261117-1616) stays as committed; no run reads it now (#184).

### 4. Earlier blockers and subsequent decisions

1. **E5's first weekly reading.** Eight starts supplied zero qualifying jobs. Unsupported commitments and capability claims, two tooling faults, one passive-format refusal and an acceptance below the Heavy floor explain the shortfall. The evidence-check instruction failed to reproduce its benefit on a second dossier. The second week subsequently ran with fresh sampling and a weekly decoy and also scored 0/8. Both cohorts are fixed. [Stock decision](pilots/mvp-2026-11-29/build-log/BL-20261124-1640-e5-stock-decision.md)
2. **13b's code** (lane S-desk), per #203 and the owner's answers of 2026-11-21; then one
   announced synthetic desktop run before an owner build. After that the owner may use it on real
   private documents; the Tier O preconditions are waived for 13b (BL-20261121-0611, decision 2).
3. **Waiting on the owner:** #105's residues (BL-20261117-0941, decision 1); the session's
   readings the owner may replace: s1's kept packet (#193, decision 4) and E6's "fresh at the
   start" (BL-20261119-1732).
4. **The writer's length runaway.** E2's fresh check ended one Heavy run after three replies
   were cut at the 16,384-token cap despite two nudges (#209). It may ground a later writer
   change, under its own entry; none is planned.
5. **The selection rule's tie step.** In every E6 loop both steps chose sample a on a tie, and in
   one loop that kept a rejected draft over an accepted repair. It may ground a later card, "a
   later lever under its own entry"; none is planned.
6. **E3** now has a [proposed closed-corpus research card](pilots/mvp-2026-11-29/experiments/e3-card-2026-11-24.md). Its all-cloud comparison specifies 117 calls, while the headless Heavy driver currently allows 80. E4 still has no card. They stay as the paid research assist question (BL-20261118-0418). A
   reviewer of #191 read E3's frozen f1-f3 briefs, which #191 discloses; this goes to the owner
   with E3's items.
7. **The draft #86** (the Rayline evaluation of 2026-11-13) adds a paragraph inside an earlier
   "Start here", which this one replaces, so that paragraph is re-placed or dropped at its merge.
   Entries on `main` from #90, #91 and #104 cite its entry, BL-20261113-0730, which reaches
   `main` only with #86.

### 5. Previous run order and scoped authorizations

These were the assignments at the time. For current work, see the [proposed engineering comparison](#next-engineering-experiment-proposed) and the [weekly admission decision](#weekly-mvp-and-owner-check).

1. **Check the owner-verdict clock before the next weekly cohort.** The November 23 week has all eight starts. The seven-day owner check falls on November 29 at 05:32:49 UTC. If seven days have passed without an owner verdict, pause E5 and talk with the owner. A declared owner absence pauses the clock. November 30 at 00:00 UTC is the earliest start of the next first-eight cohort, subject to that gate and fresh daily checks. V4 carries the scoped transport approval from BL-20261123-0722-e5-v4-prospective-release. V2 and v3 retain the hold.
   - **Desktop export fixes in draft #237.** The final candidate completed both source reviews in one turn and its staffing export included the calculated table. The scanner withheld that file. Both client drafts asserted an unrecorded request had been logged. The baseline had two material errors and the revised draft had four. Future website intake supplies passive views and visible sections. See BL-20261123-1048-desktop-source-review.
   - **One-case writer comparison in draft #238.** The owner approved one metered writing turn. On the same fresh synthetic client email, both blind readers passed GPT-6.2 Sol with zero material errors and rejected local RM-01 with four. The paid turn settled at USD 0.002048. The direct comparison ran outside the desktop and earned zero E5 credit. Keep the counted build. Replication on fresh tasks would precede a routing proposal. See BL-20261123-1553-e5-one-case-writer-comparison and the E5 card.
   - **Three-case replication in draft #239.** The vendor memo favored Codex, the staffing handoff tied, and readers split on the local client reply. Codex passed every blind grade. One clear win and a deciding disagreement fall short of the registered two-win desktop-pilot threshold. Keep the existing route and inspect unsupported approvals and timing promises in local drafts. All six standalone answers earned zero E5 credit. The three paid turns together cost USD 0.009818. See BL-20261123-1738-e5-three-case-writer-replication.
   - **First local–cloud executive editing pilot, November 24.** The stock desktop produced three synthetic drafts. A prepaid cloud editor revised one designated paragraph in each of the two eligible exports. Blind readers agreed the client reply improved from four material errors to two and the vendor memo from two to one. Notes and tables still contained unsupported claims, so neither finished document passed. The staffing export stayed local after the scanner joined numbers from three table cells into a false IPv4 match. Two edits cost USD 0.008660 combined. Zero cases qualified and zero E5 jobs or owner verdicts were recorded. [Experiment entry](pilots/mvp-2026-11-29/build-log/BL-20261124-1414-local-cloud-collaboration.md)
   - **Whole-document review met the two-case threshold on the same three originals.** A prospectively corrected scanner admitted the original staffing export. Six fresh blind readers graded the local and assisted copies. Both readers accepted the revised client reply and both accepted the revised vendor memo with zero material errors. Both still rejected the staffing handoff because it assigned the entire shortage to one type of work without evidence. No reader found a new material error. Three cloud reviews cost USD 0.052864. The next test is on fresh synthetic executive work, including a staffing decision with known totals and uncertain allocation. These reused jobs earn zero weekly E5 credit. [Experiment entry](pilots/mvp-2026-11-29/build-log/BL-20261124-1448-whole-document-cloud-review.md)
   - **Fresh executive validation completed two of three pairs.** On the client reply and vendor memo, both blind readers rejected the native draft and accepted the cloud-reviewed export with zero remaining material errors. The staffing draft stayed local. A period followed by a line feed in visible text triggered the local-path detector after JSON serialization. Its local draft got the 12-hour shortfall right, guaranteed an unsupported pickup and misstated a line-item calculation. Two reviews cost USD 0.065888. The registered rule required three complete pairs. Fix the serialization false positive offline with tests that still reject real paths, then register a fresh staffing case to test arithmetic and unsupported deadline guarantees. Weekly E5 credit remains zero for this study. [Fresh validation entry](pilots/mvp-2026-11-29/build-log/BL-20261124-1511-fresh-executive-cloud-review.md)
   - **Fresh staffing confirmation delivered both exports.** The serializer correction passed the historical regression and continued to reject genuine paths. Both readers accepted the revised calculations and timing claims but rejected the overall handoff. It omitted the 164-minute net shortage and put the decision after the numbers. The review cost USD 0.013134. The next experiment uses a local source calculation and puts the reviewed decision first. [Staffing confirmation](pilots/mvp-2026-11-29/build-log/BL-20261124-1535-staffing-confirmation.md)
   - **The repaired staffing handoff passed both new blind readers.** A local finishing step moved the reviewed decision to the opening and stated the 164-minute deficit calculated from 754 minutes needed and 590 booked. Both readers rejected the earlier assisted copy and accepted this version. The repair used zero model turns. This establishes one usable handoff on a previously examined case and earns zero weekly E5 credit. The separately authorized unseen case is recorded in the next entry. [Repair and blind grades](pilots/mvp-2026-11-29/build-log/BL-20261124-1613-staffing-local-finish.md)
   - **The unseen staffing test stopped before grading.** One stock local draft and one USD 0.016884 cloud review completed. The deterministic finisher could not recognize a shared resource described as the only person qualified for the work. It produced no finished export. The previous repaired case keeps both of its acceptances. [Transfer result](pilots/mvp-2026-11-29/build-log/BL-20261124-1625-staffing-transfer.md)
   - **Keep staffing out of the local–cloud pilot.** An independent offline check gave the existing reader and a candidate three clear shift notes and three ambiguous ones. Both withheld all six. Neither produced a complete calculation on clear evidence. Client replies and vendor memos remain candidates for a narrower trial. [Offline staffing results](pilots/mvp-2026-11-29/build-log/BL-20261124-1643-staffing-source-bindings.md)
   - For new intake, start with a public request from the highest-ranked customer
   group with a suitable need. The order is (1) high-net-worth business owners and
   executives, including private offices, (2) independent wealth advisers and owner-led
   registered investment advisers, (3) independent consultants and fractional executives,
   (4) boutique law-firm partners, then (5) private-practice direct primary care and
   concierge physicians. Use explicit professional context and never infer a poster's wealth.
   Amendment 1 point 2 records the reserve, co-design, later and channel groups. Apply its
   public/synthetic-only and confidentiality rules. Log the need and freeze the persona's
   acceptance notes. Check the day's price and reserve within USD 8 per task and
   USD 300 total including prior spend. Scan each handoff, run the same-day doctor, confirm an
   idle exclusive endpoint and record the sampling decision at dispatch. The sourcing proxy
   judges the exported work. Keep its `proxy_agent` row and the blind grade attributed separately.
2. **13b's code** by lane S-desk, in the design's six parts, each a pull request with one light
   review, merged on green CI. The gated Playwright case and the synthetic desktop run are
   announced first. An owner build of 13b follows the synthetic run.
3. **The owner's jobs** in E5's build and in the beta, whenever the owner runs them: one at a time
   on an idle endpoint, with no harness run meanwhile (E5's card, O10); the doctor before each
   day's first E5 job; receipts saved to the ignored folders and rowed by reviewed pull requests
   (batch `owner-real-jobs` for E5, `research-beta-1` for the beta).
4. **Lanes.** S-pipe: the research protocol and the writer, and #192's part (a) once owner-job
   evidence exists. S-desk: 13b's code, and #192's part (b). S-harn: the harness, the log's tools,
   the runbooks and any proxy-job tooling E5's amendment needs. S-e1: E2's and E6's fixtures and
   their gold, which only it opens. S-assist: the next failed electron-e2e run, read before
   anyone re-runs it (BL-20261118-0800-git-command-deadline-15s).

### 6. Rules for every step

- **The log** (AGENTS.md, CONTRIBUTING.md, #159). One entry file a pull request, under
  `docs/build-log/`, named by its UTC ID. It may be revised until its pull request merges, and
  must be true then. A file on `main` never changes: a correction is a new `Correction` file.
  Keep `Proposed`, `Approved`, `Implemented`, `Verified` and `Released` distinct.
- **No secrets in Git.** The endpoint's address lives only in the owner's ignored `.env.local`,
  and the keys only in the owner's local configuration. The session never opens `.env.local` and
  never enters a key (BL-20261117-0940, decision 6). Never commit or log an address, a key, a
  local path, an account name, a raw trace or gold; scan each branch's diff for an account name
  or a local path before pushing.
- **Pre-register every experiment,** zero-fee ones included: the card or amendment is committed,
  and reviewed, before the run, and each run gets one registry row. State before a run how its
  counts will be read. A paid run stays inside the USD 300 envelope and USD 8 a task, with a
  cap and a price rechecked that day (BL-20261117-0940, decision 5).
- **Before pushing,** `git fetch`, since other sessions move `origin/main`. Then run
  `pnpm --silent validate:build-log -- --base-ref <the branch point>`, `pnpm typecheck`,
  `pnpm validate:readiness` and the tests for what changed.
- **Before any request to the owned endpoint,** as E0's amendments require:
  - run from the owner's main checkout, at a commit on `main` with a clean tracked tree, and
    record the commit;
  - run `pnpm setup:general` read-only first, and a fixture's `--dry-run` at the same commit; a
    digest that differs from the card's stops the run;
  - check that `NODE_USE_ENV_PROXY` is unset, since the doctor and the fixtures use Node's
    `fetch` (BL-20261116-1017-correction-e0-probes-serving-card-review, decision 4);
  - one thing at a time on the endpoint, in a window announced to the lanes and the owner;
  - afterwards, one row with scripts/registry-row.py and a result entry. Raw replies stay under
    the ignored `.soar/experiments/`.
- **Hold any PR that moves the protocol hash or the source freeze** while a probe window or an
  E-run is open (BL-20261116-1200-host-flags-trimmed-counts-design).
- **The owner's process choices.**
  - Lighter reviews (2026-11-10, made in chat): one reviewer a PR, a skeptic only for a blocker
    or major finding, and privacy findings always checked.
  - Lane PRs (2026-11-13, made in chat), E0 record PRs (BL-20261116-0814-e0-card-amendment-1,
    decision 3) and handoff restatements (BL-20261117-0530-owner-merge-go-handoff-restatements)
    merge with a merge commit once the review is clean and CI is green.
- **The session's practice,** not an owner decision.
  - Since the owner's delegation, the session merges its own and the lanes' pull requests,
    records and amendments included, once the review is clean and CI is green. It records each
    decision in an entry before acting on it and reports it to the owner, and it asks the owner
    by name only for the items under "Not without the owner" (November session record, BL-20261117-0940,
    decision 5; BL-20261118-0418).
  - The owner's permission settings refuse a force-push: bring `main` into a branch with a merge.
    Entry files never conflict, so ready PRs merge in any order.
  - Merge with `gh pr merge N --merge --match-head-commit <sha>`. GitHub auto-merge is not
    usable, because `main` has no required checks.
  - A failed electron-e2e run's printed event summary is read before anyone re-runs it (#167).
    This replaces the earlier rule of one re-run. A run cancelled for want of a macOS runner is
    simply re-run.
  - A finished CI run does not wake the session, and the session does not poll CI: it checks CI
    after its next piece of work. A finished background run does wake it.

### 7. Known limits

- **What is `Verified`:** the r3 results (#163 and #186); 13a.1's gated end-to-end case (#170);
  the tolerant check and its cell (#176); Amendment 7's result (#178); the re-probe (#183); E2's
  two batches (#193, #201) and its fresh check (#209); E6 (#202).
- **Nothing measures research quality yet.** #163 covers no report's quality. The stage's checks
  are not a verdict on content (#178). The desktop stage has run only against loopback endpoints
  with scripted replies, and the gated case once, on one machine, outside CI (#164, #170).
- **Counts, not rates.** E0's r3 runs and E2's batches are a few runs of three tasks, two of them
  exposed for the second batch; E6's 12 runs are on three synthetic files, and E2's fresh check's
  6 runs on two; all ran on one endpoint between 2026-11-18 and 2026-11-20, and they estimate no
  rate (Amendment 8,
  item 6; E2's card). E0's inherited limits are in
  BL-20261116-1357-e0-verified.
- **One paid run since 2026-11-07:** E0's judge labelling on 2026-11-16, USD 0.067876 by the
  tool's ledger (BL-20261116-1013-e0-judge-labelling-and-pin). E2's and E6's graders ran on the
  owner's Claude subscription; no entry since records a fee.
- **The proxy grades are weak evidence.** E2's graders read for about a minute each and
  disagreed with the gold on every r3 run in both batches (#193, #201). E6's graders read for one
  to two minutes, and a repair and its draft went to different graders (#202). E2's fresh check
  needed a second grader after the first accepted the decoy, and its grader and gold disagreed on
  one of four runs (#209).
- **13b's route carries no privacy promise.** The owner waived PLAN.md's Tier O preconditions for
  13b (BL-20261121-0611, decision 2). A private document reaches the owner's box over plain HTTP,
  and the box's logging and egress are unverified (E5's card).
- **The Git-review e2e flake** is diagnosed (run 44260413394: `inspect_git_changes` failed after
  5,609 ms) and its deadline raised (#174). It is not shown gone, against a base rate near 3%
  (BL-20261118-0800-git-command-deadline-15s).
- **The adopted card rests on one probe run,** on the export's synthetic payloads; E0's three r3
  runs, E2's two batches, E6 and E2's fresh check are its live uses so far (#186, #193, #201,
  #202, #209).

## September 2026 record

Reviewed: **2026-09-28**. Latest substantive product experiment: **2026-09-14**.

SOAR has a working general-task prototype and useful safety/accounting machinery.
It has **two independently accepted synthetic desktop examples: a file audit and
an editable three-slide presentation**. Research was rejected; no website has
been accepted. Useful real cloud consultation, ordinary owner usability and
real-private deployment remain unproved. **The MVP is unfinished and unreleased.**

**Superseded next steps (owner approval 2026-09-29,
BL-20260928-1745-owner-answers-plan-approved):** the revised [plan](PLAN.md) now
replaces the next-milestone ordering below. It is based on a verified
[whole-project review](PROJECT_REVIEW_2026-09-28.md) and comes with a
[private work design](plans/PRIVATE_WORK_DESIGN_V1.md). The plan sets out:
- a fair local-versus-cloud test;
- the owner's own verdicts from week one;
- a gated local-only tier for the owner's files.

The rest of this handoff remains accurate as a record of the September state.

This is the current entrypoint for a successor. It consolidates the
[course audit](MVP_COMPLETION_AUDIT.md), [readiness history](MVP_READINESS.md) and
[append-only build log](BUILD_LOG.md). Older reports remain evidence for their
specific versions; their earlier "next" statements are not simultaneous active
requirements. This handoff does not authorize a new live or paid trial.

## Goal and source checkpoint

The owner's goal is to build an MVP, fail fast, learn and iterate on general
end-to-end agentic work. Research, file auditing, website building and editable
PowerPoint creation are initial optimization priorities, not an exhaustive task
taxonomy. Product priorities remain **privacy >= quality > savings > latency**.
See the [privacy-first design](plans/MVP_PRIVACY_FIRST_AGENT_V1.md) and
[execution sequence](plans/MVP_PRIVATE_AGENT_EXECUTION_V1.md).

This handoff describes a **development source checkpoint**, not a released build:

- The September 28 audit began on `main` at `6a32777` (September 2, PR6R A2
  closure documentation), with 20 modified tracked and 227 untracked files. That
  older commit does not contain the general-task implementation.
- The owner subsequently requested commit and push. The publication checkpoint
  includes the accumulated source, tests, runtime definitions and reports, plus
  this handoff. Inspect Git history for the checkpoint's exact revision; the
  initial dirty-file counts above are historical, not its final worktree state.
- Source publication does not establish release readiness. Verification limits
  remain explicit in the publication build-log entry; do not infer green CI or
  a successful full test suite from the existence of a commit.
- `.soar/` contains ignored local receipts, artifacts, snapshots and trial state.
  A repository handoff alone does not transfer them. Preserve them locally and
  retain negative results. Do not use `git clean` to tidy this workspace.

## What exists and what the experiments establish

| Area | Implemented and observed | Remaining evidence gap |
| --- | --- | --- |
| General-task desktop | Goal, optional public/synthetic files, exact public URLs, saved progress, pause/resume/cancel, artifact preview and native export. Scripted actual-app scenarios exercise these boundaries. | Practical setup and reliable owner use across fresh jobs. |
| File audit | One synthetic support report independently accepted; six settled local calls and six tools, exact export and source-derived checks. | Mixed-document coverage and general reliability. |
| Editable slides | One three-slide PPTX independently accepted; 17 settled calls/tools. Source checks, rendered slides and native chart/table/workbook editing were reviewed. | Broader presentation quality and Microsoft PowerPoint compatibility; editing evidence used LibreOffice. |
| Research | Public-source retrieval and report delivery work. First report was rejected for a recommendation presented as a requirement and omitted requested distinctions. | An accepted research output; autonomous source discovery and follow-up. |
| Website | The first delivered candidate and a later exposed repair draft each passed 15/30 checks. Another run produced no HTML; the latest retained an unexported draft. | Any accepted website, correct arithmetic/interactions and reliable delivery. |
| Multi-file delivery | All-output inventory and ZIP export implemented. Historical 132 host checks, both typechecks and build passed. | Renderer assertions never started; normal desktop bundle interaction remains unverified. |
| General-task routing | One local coordinator plus optional one-use, exact-packet consultation; approval, revocation, restart and accounting exercised with scripted responses. | A helpful real consultant run, provider compatibility and quality/cost benefit. |
| Privacy | Permission, isolation, bounded outbound access and conservative unknown-outcome handling have scoped proofs. Laptop privacy-filter development tests completed. | Actual inference deployment, transport/logging/retention and real-private qualification. Current general-task admission is public/synthetic only. |

These are examples and scoped checks, not a held-out success rate. Historical
test counts overlap and must not be summed into one coverage total. Submission,
file existence, ZIP export and independent semantic acceptance are separate facts.

The earlier coding pilot produced real cloud patches and a 36-run comparison:
11/12 Cloud, 10/12 prepared Cloud and 10/12 Hybrid patches were review-acceptable.
Every local stage fell back; Hybrid cost **4.93% more than prepared Cloud**.
Later planner/native-local calibrations and routing research exposed both useful
coding ability and contract/execution failures; they do not prove benefit in the
general-task path. See the [coding comparison](MVP_HYBRID_SCREEN_REPORT.md),
[native calibration](NATIVE_LOCAL_CALIBRATION.md) and
[routing research](ROUTING_POLICY_RESEARCH.md).

OpenAI privacy-filter ran on this laptop in a synthetic development screen:
84.38% sensitive-character coverage, five of twelve mandatory canaries missed,
and three literal-mask utility failures. The 60 sealed confirmation cases remain
unrun following a preflight deadline. It is advisory and cannot authorize
disclosure. See the [privacy-filter assessment](PRIVACY_FILTER_RESEARCH.md).
Do not restart large integrity scans or a new filter comparison as handoff work.

Owned inference is recorded with a zero API-fee declaration. The owner's roughly
USD 3,500 device, electricity, amortization and utilization are not priced into
that field; neither zero fees nor ownership establishes total savings.

## Latest failure: preserve both observations

The final website trial is an infrastructure-confounded incomplete run, not an
evaluated website failure:

1. At 51.084 seconds the driver lost its page. Its early result showed nine
   model requests, eight settled and one unresolved, and `appClosed: true`.
2. A later read-only database audit found that the app had continued: ten
   requests, nine settled, one unknown and nine completed tools. A 14,238-byte
   HTML draft reached a checkpoint; there was no native export or evaluation.
3. The task ended incomplete, with cleanup recorded at 790.141 seconds and the
   execution claim released. The unknown request recorded 737.461 seconds despite
   a configured 300-second timeout. Its overrun cause remains unresolved.
4. The outer driver required forced termination at 1,130.03 seconds; the exact
   leftover app process was subsequently identified and terminated. These are
   historical cleanup observations, not a current process inventory.

On macOS, local-mode SOAR deliberately remains alive after its last window closes.
`GeneralTaskController.close()` requests cooperative pause and awaits active
work. This makes window loss insufficient evidence of process exit; it does not
explain the timeout overrun. Do not replay the unknown request, reuse that trial's
one-use admission, manually settle its ledger or call its draft delivered.

## Code map and operational boundaries

| Responsibility | Entry points |
| --- | --- |
| App/process ownership | [`index.ts`](../src/main/index.ts), [`bootstrap.ts`](../src/main/bootstrap.ts) |
| General-task desktop and IPC | [`GeneralTaskWorkspace.tsx`](../src/renderer/src/GeneralTaskWorkspace.tsx), [`general-tasks-ipc.ts`](../src/main/general-tasks-ipc.ts), [`controller.ts`](../src/main/general-tasks/controller.ts) |
| Task schemas/status | [`general-task-contracts.ts`](../src/shared/general-task-contracts.ts) |
| Durable task loop | [`session.ts`](../src/main/private-agent/session.ts), [`runner.ts`](../src/main/private-agent/runner.ts) |
| Dispatch/permissions/accounting | [`broker.ts`](../src/main/private-agent/broker.ts), [`store.ts`](../src/main/private-agent/store.ts), [`contracts.ts`](../src/main/private-agent/contracts.ts), [`scanner.ts`](../src/main/private-agent/scanner.ts) |
| Execution and saved state | [`sandbox.ts`](../src/main/private-agent/sandbox.ts), [`checkpoints.ts`](../src/main/private-agent/checkpoints.ts), [`observations.ts`](../src/main/private-agent/observations.ts), [`progress.ts`](../src/main/private-agent/progress.ts) |
| Public sources | [`network-resolver.ts`](../src/main/private-agent/network-resolver.ts), [`public-sources.ts`](../src/main/private-agent/public-sources.ts) |
| Research claims ledger | [`claims.ts`](../src/main/private-agent/claims.ts): ledger schema, host quote check (`check_claims` tool and finish check), retained public sources restored by the host under `sources/`; `judgeClaims` is the entailment pass the session runs after submission |
| Recoverable dispatch | [`broker.ts`](../src/main/private-agent/broker.ts) `request()` retry loop and `transport()` failure classification; [`store.ts`](../src/main/private-agent/store.ts) `superseded`/`failed` statuses and `isResolvedDispatch` (owner decision D4) |
| Owner surface | [`controller.ts`](../src/main/general-tasks/controller.ts) projections (`projectAgentText`, `actionDetail`, `reportedIssues`), per-task profile; [`App.tsx`](../src/renderer/src/App.tsx) default surface and Labs gate; [`scripts/setup-general.ts`](../scripts/setup-general.ts) doctor |
| Optional consultation | [`consultant-config.ts`](../src/main/general-tasks/consultant-config.ts), [`consultation.ts`](../src/main/private-agent/consultation.ts), [`consultant-model.ts`](../src/main/private-agent/consultant-model.ts) |
| Bundle construction/export | [`artifact-bundle.ts`](../src/main/general-tasks/artifact-bundle.ts), controller and native-save IPC above |
| Separate coding pilot | [`patch-runs`](../src/main/patch-runs), coding runtime/scripts and renderer |
| Retained investigation/review | [`run-session.ts`](../src/main/agent/run-session.ts), change-review providers and session/event store |

Do not delete the coding and review paths as apparent duplicates: they remain
wired product surfaces with separate permissions and evidence. Their proofs do
not transfer to General task.

Important current constraints:

- One active desktop general task. Budgets come from the configured coordinator
  profile (`SOAR_GENERAL_TASK_PROFILE`, see
  [`profiles.ts`](../src/main/private-agent/profiles.ts)): `standard` is the
  September configuration (20 model calls, 30 tool actions, 15 minutes, 40 session
  requests, thinking off, 4,096 output tokens, 300 s per request); `heavy`, the
  default since 2026-10-06, is 80 calls, 120 tools, 90 minutes, 200 session
  requests, thinking on, 16,384 output tokens, 900 s per request. Resume retains
  the original deadline and counters. Every result recorded before 2026-10-06 was
  measured under `standard`.
- Since 2026-10-06 a reply without exactly one tool call, or one cut at the output
  limit, is nudged (durably, at most 3 or 2 times in a row) instead of ending the
  task, and a command that exceeds its 180 s limit returns exit 124 as an
  observation instead of destroying the workspace. `write_file`, `append_file`
  and `str_replace` write files without shell quoting.
- Docker tools are offline, non-root and isolated. Internet access is a host
  broker capability, not an intrinsic capability of the local model/container.
  Public retrieval permits up to three exact admitted URLs and five fetches,
  64 KiB each. There is no general search/link-following tool.
- The model sees a bounded prefix of fetched sources. The execution-observation
  reader cannot read omitted public-source tails. This is a capability gap, not
  an established cause of the rejected research report.
- The built-in desktop check preserves input hashes and requires a nonempty
  primary file. `independentAcceptance` stays `not_evaluated`; task-specific
  correctness and rendered/interactive quality are evaluated outside the app.
- Export requires stopped execution, confirmed cleanup and matching artifact or
  manifest identities. Inert previews do not exercise website behavior.
- Unknown dispatches, changed runtime/configuration, exhausted budgets and
  unresolved progress can prevent resume. Rebuilding is not permission to resume
  a saved task against different code. No replay of uncertain requests.
- Real-private storage/retention and deletion controls remain unfinished.

## Setup and safe verification

Use **Node 22.22.2 and pnpm 10.12.4** for the established verification path.
The default shell during this handoff selected Node 26; a verified Node 22 binary
was selected explicitly for checks. Do not diagnose its native-module ABI errors
as product failures or persist a developer's absolute runtime path in the repo.

From the repository, after the existing dependencies are installed:

```sh
node --version
pnpm --version
pnpm validate:readiness
pnpm validate:build-log
pnpm typecheck
pnpm exec vitest run tests/unit/private-agent-progress.test.ts --maxWorkers=1
```

For a future bundle change, the focused host suite is:

```sh
pnpm exec vitest run tests/unit/general-task-controller.test.ts tests/unit/general-task-ipc.test.ts tests/unit/general-task-bundle.test.ts --maxWorkers=1
```

These commands do not constitute a release gate. `pnpm check` is broader;
`pnpm check:release-head` requires an appropriate committed, clean exact-head
state. Actual Electron checks require GUI/loopback access and the repository's
serialized wrapper. Do not retry worker-startup timeouts indefinitely or describe
unstarted assertions as passing.

Normal app entrypoint is `pnpm dev`, after intentionally preparing its runtime.
General task needs the configured local coordinator, owned-zero-fee declaration
and an already installed immutable Linux Docker image selected by
`SOAR_GENERAL_TASK_IMAGE_ID`. Readiness does not download it or prove model
connectivity. `pnpm dev:patch` is a separate cloud-only coding launch.

Consultation configuration belongs only to the launching process environment,
using separate `SOAR_GENERAL_CONSULTANT_*` fields. Old coding credentials,
Keychain setup and another Terminal's environment do not automatically carry
over. The [consultant setup guide](MVP_GENERAL_CONSULTANT_SETUP.md) documents safe
entry and `pnpm check:general-consultant`, which checks syntax without printing
values or sending a request. A `ready` result proves neither provider support nor
valid credentials/prices. There is no settings screen for this profile yet.
Keep keys and private endpoints out of commands, logs, tracked files and handoffs.

## Experiment process and next milestone

The strong part is the separation of permissions, accounting, unknown outcomes
and independent acceptance, with failures preserved. The weak part is learning
throughput: repeated wrapper, observation and export qualification has displaced
useful task completion. More host tests cannot answer whether someone can
delegate a job and trust the result.

Proceed in this order; it supersedes older proposed next-step ordering:

1. **Resolve only the blocking operational defect.** Distinguish window loss,
   app-process exit, final persisted task state and container cleanup. Diagnose
   timeout ownership/overrun with a bounded deterministic case. Verify the
   already-built desktop bundle flow once. Stop expanding this work when those
   checks pass; if they cannot be made observable, report the remaining blocker.
2. **Run one fresh representative owner workflow.** Define critical source-based
   requirements before starting. Use the normal app and existing tools, preserve
   the exact exported output, independently check content and format, and record
   owner review and every manual intervention. Use bounded actionable repair
   feedback where supported. File existence is not the success criterion.
3. **Make failure informative.** If infrastructure works but the output fails,
   test one materially different permitted model setting or approved consultation
   hypothesis, or narrow the claimed capability. Do not repeat the same exposed
   task/prompt/profile and call it a fresh evaluation. If infrastructure fails,
   classify that separately and retain uncertainty; do not score model quality.
4. **Extend after useful delivery.** Try a fresh job and the next uncovered task
   family through the same flow. Source discovery and practical setup should
   address observed user needs. Real-private qualification remains a separate
   requirement; public examples do not complete the privacy-first promise.

Success for the next milestone is one useful checked output, an observable
permitted route, exact delivery and explicit intervention/acceptance evidence.
It is not a new router, another filter benchmark or another export framework.
Before gated runtime or spending, inspect the applicable plan and durable
approval; old proposed budgets and one-use trial approvals are not reusable
allowances. This cleanup launched no new experiment.

## Evidence index

Read these scoped reports for detail:

- [Desktop support audit](MVP_GENERAL_TASK_DESKTOP_REPORT.md),
  [research result](MVP_DESKTOP_PUBLIC_RESEARCH_REPORT.md),
  [deck and website results](MVP_DESKTOP_ARTIFACT_DELIVERY_REPORT.md).
- [Website repair](MVP_LOCAL_WEBSITE_REPAIR_REPORT.md),
  [subsequent no-artifact run](MVP_LOCAL_WEBSITE_REPAIR_V2_REPORT.md), and build-log
  entries `BL-20260914-0628-local-website-repair-v3-failed` /
  `BL-20260914-0640-local-website-late-state-correction` for the last trial.
- [Bundle implementation](MVP_ARTIFACT_BUNDLE_REPORT.md),
  [consultation mechanics](MVP_GENERAL_TASK_CONSULTATION_REPORT.md),
  [consultation preparation](MVP_GENERAL_CONSULTATION_TRIAL_PREPARATION_REPORT.md).
- [Privacy boundary](MVP_PRIVATE_AGENT_BOUNDARY_REPORT.md) and
  [privacy-filter assessment](PRIVACY_FILTER_RESEARCH.md).

Local-only receipt pointers below are relative to `.soar/private-agent-evidence/`.
They are intentionally ignored and absent from a clone. Do not commit raw traces,
evaluator gold, generated databases/artifacts or their private configuration.

| Question | Receipt |
| --- | --- |
| Accepted support report | `desktop-general-v1/live-task/acceptance.json` |
| Accepted deck / rejected first website | `artifact-request-recovery-v1/milestone-result.json` |
| Rejected research | `desktop-public-research-v1/live-task/assessment.json` |
| Early website controller loss | `local-website-repair-v3/run/result.json` |
| Later final task state | `local-website-repair-v3/review/failure-audit-v1.json` |
| Bundle host verification and source bindings | `artifact-bundle-v1/implementation-verification.json` |

## September 28 cleanup and verification

Three independent review lanes checked active architecture, retained evidence
and safe cleanup opportunities. A bounded read-only pass rehashed **24 critical
artifacts, receipts and source bindings, all matching**, including ten current
bundle bindings. This confirms their retained identity, not their quality through
a new evaluator run. No later substantive experiment milestone was found.

Cleanup adds this handoff, makes README/current status links explicit, corrects
stale readiness ordering and removes one unused test-only type import. Twenty-one
ignored Python bytecode cache files (925,087 bytes) were removed only after
checking they were untracked and ignored. Production source, provider settings,
persisted contracts, dependencies and `.soar/` evidence were preserved.

Fresh validation under Node 22.22.2:

| Check | Result and boundary |
| --- | --- |
| `pnpm typecheck` | Passed both node/main and web configurations. |
| `pnpm validate:readiness` | Passed metadata checks; 22 research and 20 coding workload records, no high-confidence secret-pattern match. This is not general-task quality or private-deployment qualification. |
| `pnpm validate:build-log` | Passed; 256 entries, including this handoff/cleanup record. |
| Focused `private-agent-progress.test.ts` | Hit a 60-second startup deadline with no output; process terminated. No assertions ran; test verification remains incomplete. |
| Handoff relative links / `git diff --check` | All handoff targets exist; whitespace check passed. |

Historical bundle, desktop and model results above were not rerun. No new
inference, paid request, network fetch, application launch or Docker run was part
of this handoff. Existing renderer startup failures remain unresolved as well.

The subsequent source-publication work is recorded separately in BUILD_LOG.md.
Its Git network operations and broader check attempt do not rerun the historical
product experiments or qualify the outstanding model and privacy claims.

Publication checks on September 28 found no secret/artifact or integration
blocker in the 248-file candidate set. All staged object IDs matched reviewed
bytes; manifest and whitespace checks passed. Readiness, append-only build-log,
both typechecks and native credential-core checks passed. The 36-test loopback
file passed when run with loopback access. A consultant CLI test had a 5-second
overall deadline despite two 15-second child allowances; its deadline is now
40 seconds with the child limits unchanged, and its ten-test file passes.

Broader verification is incomplete: both full-check attempts reached a
300-second cap, with loopback failures in the restricted run and CLI/local-review
fixture failures in the broader unrestricted run. The normal build separately
hit a 180-second cap in its native build step. These failures remain recorded;
the isolated test correction does not establish their resolution. Publication
is a development checkpoint, not full-suite, fresh-build or release verification.
