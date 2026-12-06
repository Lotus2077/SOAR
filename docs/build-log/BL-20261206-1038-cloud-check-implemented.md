### BL-20261206-1038-cloud-check-implemented -- 2026-12-06 -- Build the cloud check off by default, tested only against loopback fakes (cloud-check card, step 2)

Status: `Implemented`

Scope or hypothesis: Step 2 of the approved cloud-check card (docs/experiments/cloud-check-card-2026-12-05.md, section 9; BL-20261205-1150-cloud-check-card): the check, off by default, tested only against loopback fakes. The owner's go was "then go for the next steps", at 09:14 UTC on 2026-12-06, and it covers step 2 only. The check sends nothing, and steps 3 to 9 each still need their own go. `Implemented` covers what the tests on fakes show, and nothing about a real provider.

Decisions:
1. **The check** runs in both of the runner's completion paths, in the writer's context only. It sends one tool-free, strict-JSON request: the brief, the input files, the retained public sources and the deliverable's visible text, extracted in an offline container. The host checks each quote mechanically. A run gets at most 3 calls and 2 revisions, a re-ask counted, and is otherwise held under one of five codes.
2. **Tasks and export.** While the profile is set, every new general task except a 13b review is checked and binds the profile's identity. A missing or changed profile ends a checked task as `configuration_changed`, and an incomplete profile refuses new tasks. Export offers only the passing digest, or the files as they are once an override for that digest is recorded (at most 16).
3. **The ledger follows the coordinator's decision of 2026-12-06, option (a).** Main's `BudgetLedger`, unchanged, runs on its own SQLite file with main's schema and triggers, and `soar.sqlite` is untouched. The file sits in the folder the profile names, which is bound into its identity, so every data folder shares one allocation. **Deviation from the card:** each call, not each run, is one ledger session, because the ledger holds one reservation per session. A call's cap is USD 8, or the task's lower fee cap, less everything reserved or settled for the task. That includes the check's earlier calls and any unsettled reservation, counted at its full amount. A fail-closed integrity check runs before each reservation.
4. **Stops and caps.** An overrun, a failed ledger write or a failed integrity check stops the check's campaign. A scan hit on anything but an e-mail address stops every cloud call, a consultation's included, through one guard. The stop persists, the doctor shows its cause, and only a profile naming a new campaign clears it. An e-mail hit holds only its run. A checked task's fee cap is USD 8 in all, the consultant included, and a lower cap holds.
5. **Receipts** are version 3 with a `cloudCheck` part, and `scripts/registry-row.py` reads them. The arm ends in `-checked` only for a submitted run whose check passed. A held run takes the owner's verdict and ends in `-check-held`, with its held outcome and failing units, so it never reads as checked or passing. The doctor reports the campaign's identity, ceiling, spend, unsettled reservations and remainder. The pull request lists 22 smaller interpretations.

Changes: new src/main/private-agent/cloud-check.ts and cloud-check-extract.ts, and src/main/general-tasks/cloud-check-config.ts and cloud-check-ledger.ts; the runner, session, controller, IPC, preload, renderer, run reasons, bootstrap, doctor and registry script; docs/experiments/README.md; tests; this file. Persisted contracts: the task record, three event types, five run reasons, the session and runner identities, the job policy, one IPC channel, the availability's and task view's check fields, receipt version 3 (`failingUnits`, the `-checked` and `-check-held` arms) and its row, and a new local SQLite file, `cloud-check-ledger.sqlite`, holding main's ledger tables and an append-only stops table. The source freeze moves to `85f2e83f…`.

Evidence:
- On loopback fakes only, 371 new tests pass. One runner test runs a whole check through the real ledger file.
- With `main` at `48c3786`, the full suite passed 4,564 tests in 216 files, and none failed. Both typechecks, both validators and the build pass.
- Three rounds covered 173 mutants of the new logic. 170 fail a test, 2 survivors are equivalent, and 1 pointed at a redundant condition, now removed.
- One light review by a fresh reviewer found no blocker, seven minor findings, six nits and one major finding: the allocation was per data folder. All are applied except word-boundary scan matching. That is left to the coordinator, because it narrows a privacy guard. A confirmation pass on the major finding's fix is pending.

Failures or blockers: Before review, the ledger's tests found that every reservation failed for want of a session row, that a task's second call reused its egress ID, that a new campaign reused its credential ID, and that compressed IPv6 addresses passed the scan. The review found that a throw in the check's setup completed the run unchecked. All are fixed.

Limitations and non-claims:
- Nothing is shown about a real provider: its JSON mode, usage fields and prices, or whether it serves the card's model to an account the broker can bill. Extraction ran under the local Python 3.9 and pypdf, not the shipped image. No packaged build ran, and no allocation was reserved. How well the check binds real deliverables is the trial's question.
- The consultant guard reads the stop only while the check's profile is set, so unsetting the profile lets consultations resume; this is an open question for the coordinator. The doctor, read-only, cannot run main's ledger, so it does not compare main's position with the rows. A failing unit larger than 32 KiB is counted but not shown.
- A textual conflict with the pull request for B3's second lever is expected in the runner.

Paid exposure: None. No cloud or endpoint call was made.

Next gate: The coordinator's merge, on a clean light review and green CI. Then the owner's prepaid account and credential (step 3), and steps 4 to 7, each with a recorded go.

References: docs/experiments/cloud-check-card-2026-12-05.md; BL-20261205-1150-cloud-check-card; BL-20261202-1745-owner-decisions-and-handoff-restated; docs/HARNESS_REVIEW_2026-11-29.md (section 7).
