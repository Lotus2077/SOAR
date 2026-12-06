### BL-20261206-1038-cloud-check-implemented -- 2026-12-06 -- Build the cloud check off by default, tested only against loopback fakes (cloud-check card, step 2)

Status: `Implemented`

Scope or hypothesis: Step 2 of the approved cloud-check card (docs/experiments/cloud-check-card-2026-12-05.md, section 9; BL-20261205-1150-cloud-check-card): the check, off by default, tested only against loopback fakes. It sends nothing, and steps 3 to 9 each still need their own go. `Implemented` covers what the tests on fakes show, and nothing about a real provider.

Decisions:
1. **The check** runs in both of the runner's completion paths, in the writer's context only. It sends one tool-free, strict-JSON request: the brief, the input files, the retained public sources and the deliverable's visible text, extracted in an offline container. The host checks each quote mechanically. A run gets at most 3 calls and 2 revisions, a re-ask counted, and is otherwise held under one of five codes.
2. **Tasks.** While the profile is set, every new general task is checked except 13b reviews, and binds the profile's identity. A missing or changed profile ends a checked task as `configuration_changed`, and an incomplete one refuses new tasks.
3. **Export** offers only the passing digest, or the files as they are once an override for that digest is recorded (at most 16). Preview is not gated.
4. **Ledger:** main's `BudgetLedger`, unchanged, on its own file. Each call is one session capped at USD 8 less the task's other exposure, under the allocation. An overrun, a scan hit on anything but an e-mail address, or a failed ledger write stops later checks. The coordinator was asked at 09:21 UTC to confirm this shape, and no answer had come when the pull request opened.
5. **Receipts** are version 3, with an arm ending in `-checked` and a `cloudCheck` part, and `scripts/registry-row.py` reads them. The pull request lists 18 smaller interpretations of the card.

Changes: new src/main/private-agent/cloud-check.ts and cloud-check-extract.ts, and src/main/general-tasks/cloud-check-config.ts and cloud-check-ledger.ts; the runner, session, controller, IPC, preload, renderer, run reasons, bootstrap, doctor and registry script; tests; this file. Persisted contracts: the task record, three event types, five run reasons, the session and runner identities, the job policy, receipt version 3 and its row, one IPC channel, and a new local SQLite file. The source freeze moves to `661b17c8…`.

Evidence: On loopback fakes only, 333 new tests pass, 324 of them in six new files; one runner test runs a whole check through the real ledger file. With `main` at `48c3786`, the full suite passed 4,526 tests in 216 files and none failed, and both typechecks, both validators and the build pass. 79 of 81 mutants fail a test, and the 2 that survive are equivalent. One light review by a fresh reviewer is pending.

Failures or blockers: Before review, the ledger's tests found that every reservation failed for want of a session row, that a task's second call reused its egress ID, that a new campaign reused its credential ID, and that compressed IPv6 addresses passed the scan. All four are fixed.

Limitations and non-claims: Nothing is shown about a real provider: its JSON mode, usage fields, prices, or whether it serves the card's model to an account the broker can bill. Extraction ran under the local Python 3.9 and pypdf, not the shipped image. No packaged build ran, and no allocation was reserved. How well the check binds real deliverables is the trial's question. A textual conflict with the pull request for B3's second lever is expected in the runner.

Paid exposure: None. No cloud or endpoint call was made.

Next gate: The coordinator's merge, on a clean light review and green CI. Then the owner's prepaid account and credential (step 3), and steps 4 to 7, each with a recorded go.

References: docs/experiments/cloud-check-card-2026-12-05.md; BL-20261205-1150-cloud-check-card; BL-20261202-1745-owner-decisions-and-handoff-restated; docs/HARNESS_REVIEW_2026-11-29.md (section 7).
