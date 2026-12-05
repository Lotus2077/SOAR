### BL-20261205-1203-writer-thinking-off-retry-after-cut -- 2026-12-05 -- The writer retries a cut reply once with thinking off, and every writer call records its reasoning tokens

Status: `Implemented`

Scope or hypothesis: The harness review's B3 (docs/HARNESS_REVIEW_2026-11-29.md, section 4) found that Heavy writers spend their budget on hidden reasoning: 45 of E2's 1,077 writer replies were cut at 16,384 tokens, and its two clock-outs were 79 to 91% hidden tokens. On 2026-12-02 the owner approved B3's first lever (BL-20261202-1745-owner-decisions-and-handoff-restated, decision 3), lifting BL-20261119-1555-owner-fix-writer-bugs-first's "Not approved" for this one retry only. This is lever 1 alone (review section 7, item 3); the stop on an identical repeated rejection is a later pull request. Hypothesis: one thinking-off retry recovers most cuts in one call, so fewer runs end on consecutive cuts. The trial proposed in the pull request tests it; this entry claims no effect.

Decisions:
1. **One retry with thinking off after a cut.** It replaces the length nudge for that cut. It repeats the cut call's conversation without the cut reply, with the turn's guidance and budget line recomputed. A cut on the retry, or a cut after which the run stops, takes the existing path, so a run still stops at its third cut in a row.
2. **Where it applies:** a model with thinking on whose calls are zero-risk at the broker, which is Heavy on the owned endpoint. Never a priced model, and never the Anthropic shape, which refuses thinking off.
3. **An ordinary call:** the retry spends one of the 80 calls, runs on the 90-minute clock and keeps the 16,384-token cap. Heavy's clock, allowance and per-reply cap are unchanged.
4. **Records:** a retry's `model_started` gains `thinking` and `retryOf`, and the cut's `model_finished` gains `lengthRetry`. A pause between a cut and its retry leaves the retry for the resumed run.
5. **Reasoning tokens:** the chat-completions decoder keeps the server's `completion_tokens_details.reasoning_tokens` as `usage.thinkingTokens`, so every writer call's `model_finished` records it. An unusable count is left out, and no fee changes.

Changes: src/main/private-agent/runner.ts and model.ts; a comment in src/main/providers/types.ts; tests, with the writer's prompt-protocol pins re-pinned; this file.

Evidence:
- **Tests** on fakes: exactly one retry per cut, with thinking off and the cut reply left out; a cut retry takes the nudge path, and three cuts still stop a run; no retry for an uncut reply, a thinking-off, priced or Anthropic-shape model; Heavy's 80th call and its shared request cap; the clock; a pause and a reopened database; the retry's wire body; reasoning tokens on every call, streamed or not, with unusable counts left out and fees unchanged.
- **Mutants:** 26 of 27 fail a test, one of them only after an assertion was added; the 27th is equivalent, since `Number.isSafeInteger` already refuses a non-number. **Full suite:** 210 files and 4,178 tests passed (14 files and 88 tests skipped), none failed. Typecheck, readiness and the build-log validator pass.
- **What moves:** the session prompt protocol, whose nudges now include the retry policy: golden `a1327cf7…` to `284b32f8…`, with the layout-1 pins re-pinned. Any paused runner task, desktop tasks included, therefore ends `runtime_contract_drift` on Resume instead of continuing under the new policy. The source freeze moves from `139d012c…` to `0570d0522e843400b9422e7626664b7c67ae0604ff3fad74331fae17b5b68aea`, over 63 files. The research protocol does not move.

Failures or blockers: None.

Limitations and non-claims: No live run has used the retry: everything above was shown on fakes, with no endpoint traffic. The retry sends the standard profile's thinking-off body, without effort or sampling fields, so the server's default sampling applies, not Heavy's. Reasoning tokens reach the run's events, not the verdict receipt or the registry row. The Responses shape and the research stage still record none.

Paid exposure: None.

Next gate: one light review and CI; then the coordinator's merge. The trial in the pull request needs the owner's go and an idle endpoint.

References: docs/HARNESS_REVIEW_2026-11-29.md (sections 4 and 7); BL-20261202-1745-owner-decisions-and-handoff-restated; BL-20261119-1555-owner-fix-writer-bugs-first; BL-20261119-1620-writer-ledger-feedback-and-length-nudge.
