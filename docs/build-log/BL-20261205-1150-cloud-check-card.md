### BL-20261205-1150-cloud-check-card -- 2026-12-05 -- Propose a cloud check that binds each consequential sentence to a quoted source before export, and its paired trial

Status: `Proposed`

Scope or hypothesis: The stock loop ships unsupported claims: all 9 judged E5 rejections contained a material false claim, and plain tasks pass on structure alone (harness review B1). The card in docs/experiments/cloud-check-card-2026-12-05.md proposes the review's fix (section 7, item 4) under the owner's cloud permission of 2026-12-02 (BL-20261202-1745-owner-decisions-and-handoff-restated, decision 2). The hypothesis is that an independent cloud checker, with bounded revision by the local writer, raises the share of runs that deliver an export free of material false claims. E5's first restarted cohort waits for one build with B3 and this check (BL-20261205-1131-owner-answers-e5-open-questions, in pull request #247).

Decisions: All are proposed and none is approved.
1. **The check.** It runs in the host, after a `finish` passes the container checks and before the run completes. It applies only to tasks the user declared public or synthetic, never to 13b reviews. GPT-6.2 Sol (Standard tier) returns a kind for every unit of the deliverable, and a verbatim quote for each consequential one. The host checks only that each quote occurs in its passage.
2. **Failures.** The writer revises at most twice, so there are at most three check calls per run. The run is then held, and the user may export it as an override that the receipt records.
3. **Ledger.** The check uses main's budget ledger: a USD 8 session cap, and a hard ceiling equal to an allocation reserved first in the shared program ledger. The prepaid ledger is verified in the packaged build with three refusals and one live probe before first use.
4. **Trial.** 30 sealed held-out tasks, two runs each. Each run pairs its first passing draft (A) with its checked final (B). Two blind readers per deliverable apply E5's rule 3b. Five pass rules are registered, and coverage, delivered precision and false admissions are reported separately.
5. **E5.** The check is off by default, and counted jobs stay local only until a further amendment names the build and this card.

Changes: Adds docs/experiments/cloud-check-card-2026-12-05.md (178 lines) and its row in docs/README.md, and this file. No code changes.

Evidence: The card rests on docs/HARNESS_REVIEW_2026-11-29.md (B1, section 7), the pilot's cloud-review entries (BL-20261124-1448, -1511, -1535 and -1613), the pilot branch at `5feda0e`, read only with `git show` and `git grep`, `main` at `7b5063c`, and the E5 card's Amendments 1 and 2. A local simulation sized rule 1: power about 0.80 at a true 30-point gain. The light review is summarised in the pull request.

Failures or blockers: The task brief placed the test-only reviewed mode (`vendor-memo.ts:110-113`) on `main`. It is on the pilot branch, and `main` has neither that file nor a native cloud reviewer. It is not known whether the provider serves this model to an account that the app's broker can bill. If not, the card returns as an amendment.

Limitations and non-claims: Nothing is built, run or approved. The costs (about USD 3 to 12, with USD 30 allocated) and the endpoint time (about 3 to 17 hours) are estimates from the pilot's settled reviews and the November 21 rate card. The trial would not show real users, omissions, private material or E5's outcome.

Paid exposure: None. No cloud or endpoint call was made.

Next gate: The owner's go on the card. Then the implementation pull request, then the account, the allocation, the ledger verification, the dry run and the panel trial, each with a recorded go (card, section 9).

References: docs/experiments/cloud-check-card-2026-12-05.md; docs/HARNESS_REVIEW_2026-11-29.md; docs/experiments/e5-card-2026-11-17.md; BL-20261202-1745-owner-decisions-and-handoff-restated; BL-20261205-1131-owner-answers-e5-open-questions (pull request #247); BL-20261124-1448-whole-document-cloud-review, BL-20261124-1511-fresh-executive-cloud-review, BL-20261124-1535-staffing-confirmation, BL-20261124-1613-staffing-local-finish, BL-20261124-1816-native-vendor-memo and BL-20261124-1820-vendor-prepaid-comparison-cap (docs/pilots/mvp-2026-11-29/build-log/); PLAN.md section 4.
