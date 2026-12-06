### BL-20261206-0947-writer-repeated-rejection-stop -- 2026-12-06 -- The writer is warned at the second identical rejection on an unchanged draft and stopped at the third

Status: `Implemented`

Scope or hypothesis: The harness review's B3 (docs/HARNESS_REVIEW_2026-11-29.md, section 4) found that only identical failing shell commands are counted. Matched-study s05 spent its 80 calls while 14 rejections were byte-identical, and one E2 writer spent 80 calls on identical schema-only refusals. On 2026-12-02 the owner approved B3 (BL-20261202-1745-owner-decisions-and-handoff-restated, decision 3), including "a stop or escalation when the same code, field and value repeat on an unchanged draft", with the clock, the call allowance and the per-reply cap unchanged. This entry covers that second lever only (review section 7, item 3). The coordinator relayed the owner's go for the code on 2026-12-06 at about 09:20 UTC. Hypothesis: a stop tied to an unchanged draft ends loops like s05's without ending runs like s12's, the one purchasing memo both readers accepted, which needed 14 finish attempts.

Decisions:
1. **A rejection** is a host verdict that the same action on the same workspace would get again: a failed finish (missing artifacts or failed checks), a failing `check_claims`, an edit the sandbox refused, or one of nine fixed refusal codes. Host faults are not counted, and neither are failed commands, which the execution-progress stop already counts.
2. **The same rejection on an unchanged draft** has the same tool, the same arguments and a byte-identical result. A verdict on the workspace leaves the arguments out. The draft is the checkpoint's whole content, so a change to any file resets every count. A rejection whose capture failed is not counted.
3. **Warn at two, stop at three.** The second gets one host notice naming the tool, the earlier calls, and the repeated codes and fields. The third ends the loop the way a spent allowance does. The frozen draft gets one check where the allowance's end would give one. The run ends `completed` if it passes, or `incomplete` with the new terminal reason `repeated_identical_rejection`.
4. **Records, replay and resume.** Both are recorded on the rejection's `tool_finished` as `repeatedRejection`. The notice is a pure function of that record, and a resumed run counts from the same events. A stop that a pause interrupted gets its one check on resume, without a model call. The desktop names the notice, the stop, the check and the reason.
5. **Where.** The session sets the runner's new `repeatedRejectionStop` option for its private writer phase only, as for lever 1. Unlike lever 1, it applies on every model shape: lever 1's shape limit exists for its thinking-off request, and lever 2 sends the model nothing new. The policy is bound into the writer's prompt protocol.
6. **The trial is pre-registered in the pull request's description and has not run.** It waits for the owner's go.

Changes: src/main/private-agent/repeated-rejection.ts (new), runner.ts and session.ts; src/main/general-tasks/run-reasons.ts and controller.ts; tests; this file.

Evidence: On fakes only. There are 27 new tests. 70 of 72 mutants fail a test, and the 2 that survive are equivalent. The first pass's 5 gaps now have tests. The full suite passed SUITE. Replaying the rule over the events of lever 1's 20 trial runs on the five E2 tasks finds 22 rejections in 11 runs and one identical pair on an unchanged draft, so one notice and no stop. REVIEW

Failures or blockers: None.

Limitations and non-claims: Nothing has run live. The five E2 tasks barely exercise the rule, so a trial on them can show no harm but not a benefit. s05's route and inputs are on the unmerged pilot branch. A change to a scratch file resets the count. A pass after a stop is reported as `critical_checks_passed_at_allowance`. Paused writer tasks resume into `runtime_contract_drift`. The records reach the run's events and its reason only. The cloud check (BL-20261205-1150-cloud-check-card) is not on `main`. Its failing finish results would count as rejections, and whichever pull request merges second settles that.

Paid exposure: None. No endpoint traffic.

Next gate: The coordinator's merge, on a clean light review and green CI. The trial needs the owner's go and the task set the owner chooses.

References: docs/HARNESS_REVIEW_2026-11-29.md (sections 4 and 7); BL-20261202-1745-owner-decisions-and-handoff-restated; BL-20261205-1203-writer-thinking-off-retry-after-cut; BL-20261119-1620-writer-ledger-feedback-and-length-nudge; BL-20261126-0705-matched-harness-results (docs/pilots/mvp-2026-11-29/build-log); BL-20261205-1150-cloud-check-card.
