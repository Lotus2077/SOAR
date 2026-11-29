### BL-20261129-1745-harness-review -- 2026-11-29 -- Record the harness review and the answer on a mature harness core

Status: `Proposed`

Scope or hypothesis: The owner asked for a review of systematic design flaws in the agent harness, because the agentic workflow failed often in the recent experiments. The owner then asked whether a mature harness such as Pi should be its core. Documentation only.

Decisions: None taken. `Proposed` covers every recommendation in docs/HARNESS_REVIEW_2026-11-29.md, including:
1. Freeze the calculated-decision route, then run a same-document crossing study before more code.
2. Change one lever per trial.
3. Put the MVP questions in its section 8 to the owner.
4. Ask Codex to push the pilot branch to origin after a privacy scan.
5. Keep the in-house loop as the core, and reopen that question on four named triggers.

Changes: Adds docs/HARNESS_REVIEW_2026-11-29.md and its row in docs/README.md. No code, plan, card, registry row or earlier entry changes. HANDOFF.md is unchanged; the review's section 6 lists the corrections it needs.

Evidence: Read-only passes over the pilot's measured source `f6d41bf`, main at `3a590b1` and the local run records. A second, adversarial pass re-checked the findings against the code and the run records, and the recorded v21 replies were replayed offline through the production pilot code. Five further checks tested the answer on Pi. One light review of this change found no blocker. Its major finding, that the cloud review's results were stated too strongly, is fixed, and so are its five minor findings. Headline figures: fresh results of 4, 5, 3, 4, 3, 4, 1 and 0 of 6 for v14 to v21; 7 of 12 v21 starts undeliverable by any reply; 9 of 9 judged E5 rejections with a material false claim; and 57 of 68 recent failures that no change of loop core could have prevented.

Failures or blockers: The pilot branch has no upstream. E5 counting has been paused since 2026-11-29 05:32:49 UTC, pending the owner.

Limitations and non-claims: No model request, endpoint probe, application run or test run took place. The v21 comparisons are single samples at temperature 1. No experiment has varied the loop core, so the Pi answer is an inference. The Pi facts are as read on 2026-11-29; nothing was installed or run. The pilot's code references point to a commit that is not on origin.

Paid exposure: USD 0. Zero provider calls and zero requests to the model endpoint.

Next gate: The owner's decisions in the review's section 8. The crossing study then needs an idle endpoint and the coordinator's go, and its thinking-off condition also needs the owner's confirmation.

References: BL-20261129-0058-publish-pilot-handoff; docs/HARNESS_REVIEW_2026-11-29.md; docs/HANDOFF.md; docs/PLAN.md; docs/pilots/mvp-2026-11-29/experiments/grounded-desktop-source-spans-results-2026-11-29.md.
