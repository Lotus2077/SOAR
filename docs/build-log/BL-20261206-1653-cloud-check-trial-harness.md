### BL-20261206-1653-cloud-check-trial-harness -- 2026-12-06 -- Add the cloud check's probe and trial harness in scripts/, and record the dry run's pass rule (tested on fakes only)

Status: `Implemented`

Scope or hypothesis: The harness for steps 5 to 7 of the cloud-check card (docs/experiments/cloud-check-card-2026-12-05.md, section 9), under the owner's go recorded in BL-20261206-1426-handoff-synced-with-cloud-check-and-parked-lever. It has two scripts in `scripts/`, with unit tests, and makes no change under `src/`. Step 5's probe makes one live call or one of three refusals. Steps 6 and 7's trial runner builds the general-task controller headless, as the app's bootstrap does, and runs a registered plan one run at a time on an idle endpoint. `Implemented` covers only what the tests on fakes show. Nothing here has run live, called a provider or the endpoint, or started the container.

Decisions:
1. The dry run's (step 6) pass rule, accepted by the coordinator. The 6 development tasks each run once, one at a time, on an idle endpoint. All seven conditions must hold. If one fails, nothing more runs, and a fix or a repeat needs the coordinator's word; a repeat is paid from the USD 30.
   1. Machinery: every run ends with a complete record. Every run that reached a passing verification keeps both arms. Arm A's digest equals the first check's deliverable digest. The readers' text extracts from every kept deliverable.
   2. Drafts: at least 5 of the 6 runs reach a passing verification.
   3. Revision path: at least one run returns failing units, and its revised deliverable is checked again.
   4. Holds: at most one infrastructure hold, and it is not a model mismatch. Its one flagged rerun ends without one. No run ends `check_unreadable` or `check_too_large`.
   5. Replies: every reply parses, with at most one re-ask in the dry run. No reply is cut off at the 32,768-token cap.
   6. Scan: no hit on anything but an e-mail address, and every hit is counted.
   7. Cost and ledger: no overrun and no ledger mismatch. Each call settles at its usage. The mean check spend is at most USD 0.40 per run. The provider's record matches the ledger before any panel run.
2. Both scripts read the check's profile from the process's own environment only, never from a settings file (the coordinator's constraint).
3. Each kept arm gets a `units.json` beside its files: the check's own segmentation of those files, with the check's unit IDs. It never goes in the record (the coordinator's requirement).
4. Where the card and the note left a choice open, the harness takes the conservative option. The pull request lists each one as a question for the coordinator.

Changes: scripts/cloud-check-harness.ts (shared helpers), scripts/cloud-check-probe.ts (step 5), scripts/cloud-check-trial.ts (steps 6 and 7), tests/unit/cloud-check-{harness,probe,trial}.test.ts, and this file.

Evidence: `pnpm -s typecheck` passes. 45 unit tests pass (7 harness, 10 probe, 28 trial), on loopback fakes, a fake controller and a fake extraction. Both scripts load under `node --import tsx`, and each refuses invalid arguments with a fixed code. The build-log and readiness validators pass. Review: none yet; one light review comes before the push.

Failures or blockers: None in the tests. The harness enforces conditions 1, 2, 4, 5 and 6 as early stops, and from condition 7 the overrun, the ledger and the settlement at usage. The coordinator judges condition 3, the mean spend and the provider's record after the dry run.

Limitations and non-claims: These are untested here: the production host, the container extraction behind `units.json`, the `/metrics` reads, the sleep inhibitor and a real provider. The probe's live mode and the trial's first window are their first proof. The served tier is not read back, so the probe confirms it from the provider's record.

Paid exposure: None. No call was made, and the tests use loopback fakes only.

Next gate: The light review and the merge, then the build tag. Then the owner's step 3 and step 4's allocation come before step 5's probe, each on the coordinator's word.

References: docs/experiments/cloud-check-card-2026-12-05.md; BL-20261206-1426-handoff-synced-with-cloud-check-and-parked-lever; BL-20261206-1038-cloud-check-implemented; BL-20261206-1356-cloud-check-no-visible-text-holds.
