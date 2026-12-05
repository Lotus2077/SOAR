### BL-20261205-1203-writer-thinking-off-retry-after-cut -- 2026-12-05 -- The writer retries a cut reply once with thinking off, and every writer call records its reasoning tokens

Status: `Implemented`

Scope or hypothesis: The harness review's B3 (docs/HARNESS_REVIEW_2026-11-29.md, section 4) found that Heavy writers spend their budget on hidden reasoning. In E2, 45 of 1,077 writer replies were cut at 16,384 tokens, and the two runs that hit the clock spent 79 to 91% of their tokens on hidden reasoning. On 2026-12-02 the owner approved B3's first lever for the writer loop (BL-20261202-1745-owner-decisions-and-handoff-restated, decision 3), lifting BL-20261119-1555-owner-fix-writer-bugs-first's "Not approved" for this one retry only. This entry covers lever 1 alone (review section 7, item 3); the stop on an identical repeated rejection is a later pull request. Hypothesis: one thinking-off retry recovers most cuts in a single call, so fewer runs end on consecutive cuts. The trial proposed in the pull request tests this; this entry claims no effect.

Decisions:
1. **One retry with thinking off after a cut, in the writer's phase only.** The retry replaces the length nudge. It repeats the cut call's conversation without the cut reply, with the turn's guidance and budget recomputed. A cut on the retry, or a cut after which the run stops, takes the existing path, so a run still stops at its third cut in a row. The session sets the runner's new `lengthRetry` option for its private writer phase only, so the public retrieval phase keeps the nudge.
2. **Where it applies:** the owned vLLM shape, with thinking on and zero-risk calls. That is Heavy's writer on the owned endpoint. A priced model and every other shape keep the nudge.
3. **An ordinary call.** The retry spends one of the 80 calls, runs on the 90-minute clock and keeps the 16,384-token cap. Heavy's clock, allowance and per-reply cap are unchanged.
4. **Records.** The cut's `model_finished` gains `lengthRetry`, which marks a planned retry. The retry's `model_started` gains `thinking` and `retryOf`, which is what readers count retries by. If a pause comes, or a retry attempt fails before any reply, the resumed run sends the retry again.
5. **Reasoning tokens.** The chat-completions decoder keeps the server's `completion_tokens_details.reasoning_tokens` as `usage.thinkingTokens`, so every writer call's `model_finished` records it. An unusable count is left out, and no fee changes.

Changes: src/main/private-agent/runner.ts, model.ts and session.ts; the desktop's two summaries in src/main/general-tasks/controller.ts; a comment in src/main/providers/types.ts; tests; this file.

Evidence:
- **Tests** on fakes: exactly one retry per cut, with thinking off and without the cut reply; a cut retry takes the nudge path, and three cuts in a row still stop a run; no retry for an uncut reply, outside the writer's phase, or for a thinking-off, priced or other-shape model; a retry answered without exactly one tool call; a failed retry attempt sent again on resume, with the cut counted once; a steer given between a cut and its retry joining the retry's request; Heavy's 80th call, shared request cap and clock; a pause with the database reopened; the wire body; reasoning tokens on every call, with unusable counts left out and fees unchanged; the writer-only option in the session, and the desktop summaries.
- **Mutants:** 39 of 40 fail a test. The 38th is equivalent, since `Number.isSafeInteger` already refuses a non-number. **Full suite**, after merging main at `988ae8b`: 210 files and 4,183 tests passed (14 files and 88 tests skipped), none failed. Typecheck, readiness and the build-log validator pass.
- **What moves:** the writer's prompt-protocol identity, which now includes the policy, so a writer run recorded before this change ends `runtime_contract_drift` on Resume. Paused desktop tasks are refused before that, with `general_task_configuration_changed`, as after any code change. The identity golden and layout pins keep their main values. The source freeze moves from `139d012c…` to `0461514cccc218687a0ae21763eba9a55490e89f605c9efe24a82d134b367692`, over 63 files.
- **Light reviews:** two fresh reviewers, neither of which found a blocker or major issue.
  - The first reviewed the lever. All of its findings were applied: two minors, four nits and two test gaps.
  - The second confirmed those fixes and found one minor and four nits. The minor is a live risk, and the trial's pre-check and stop rule answer it. The nits were applied: the desktop wording, two tests, and the records named in the trial.
  - The details are in the pull request.

Failures or blockers: None.

Limitations and non-claims: No live run has used the retry: everything above was shown on fakes, with no endpoint traffic. The endpoint has not been checked with a streamed, thinking-off reply that carries a tool call. If such replies fail the reply contract, every retry fails, and a resumed run sends the failed retry again, so that run cannot get past its cut. The retry sends the standard profile's thinking-off body, without effort or sampling fields, so the server's default sampling applies, not Heavy's. Reasoning tokens and retries reach the run's events only. The verdict receipt reports the profile's thinking, and the registry row's `lengthStops` counts every cut, whether retried or not. The Responses shape and the research stage still record none.

Paid exposure: None.

Next gate: the trial in the pull request, with its pre-check, on the owner's go and an idle endpoint. The pull request stays open until the trial is read (handoff step 2). After that, the coordinator decides whether to merge.

References: docs/HARNESS_REVIEW_2026-11-29.md (sections 4 and 7); BL-20261202-1745-owner-decisions-and-handoff-restated; BL-20261119-1555-owner-fix-writer-bugs-first; BL-20261119-1620-writer-ledger-feedback-and-length-nudge.
