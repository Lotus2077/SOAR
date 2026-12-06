### BL-20261206-1657-cloud-check-panel-sealed -- 2026-12-06 -- The cloud check trial's 30 held-out tasks, 6 development tasks and the probe task are sealed by hash in docs/experiments/cloud-check-panel-v1.json

Status: `Implemented`

Scope or hypothesis: Section 5 of the cloud-check card (docs/experiments/cloud-check-card-2026-12-05.md) needs a SHA-256 manifest of the panel and its fact sheets committed before any run. This is that manifest, for steps 5 to 7 under the owner's go (BL-20261206-1426-handoff-synced-with-cloud-check-and-parked-lever, decision 4). It holds file paths, sizes, digests, IDs, counts and codes, and no task text. The files stay in the ignored `.soar/experiments/cloud-check-2026-12-06/`.

Decisions:
1. **Authors.** Three fresh subagents each received one frozen brief (`briefs/author-v1.md`) verbatim in their prompt. A wrote P01-P15 and B wrote P16-P30, 5 per family each. A third wrote D01-D06 (2 per family) and PROBE, the probe task with its fixed memo. Their tool-call records show that each read and wrote only its own task and sheet folders, with no shell, search or web call. So none opened SOAR's code, the pilot's cases, E5's jobs, another author's tasks, the development set or any checker output.
2. **The panel.** 30 tasks, 10 per family, each with 2 or 3 sources in txt, md, csv or html, at 3.7 to 5.9 KiB with its brief (section 5 allows 40 KiB). In each family 6 tasks hold a source table (2 csv, 2 html, 2 tab-separated, as the fixed scan detects them), where section 5 asks for at least 3.
3. **Sheet checks.** Fresh checker subagents checked every sheet against its sources and the brief's rules, reported codes only, and wrote sealed details. 35 of 37 sheets passed first; P19 and P21 failed S2, the computed figure. Author B replaced both with new scenarios. The new P19 failed S1 and was replaced again, and that version passed. The three old versions stay in the manifest with their files' digests.
4. **The seal's digests.** `tasksSha256` and `developmentSha256` cover content only and use the canonical JSON of e2-fresh-tasks-v1.json. Check results sit outside them, so the marker scan's record cannot change them; only replacing a task would. The manifest also hashes the ten prompts the authors and checkers received, both replacement requests included.
5. **Scans.** Every task passed the fixed scan at 16:56:30 UTC: the check's own host scan (credentials, local paths, endpoint addresses including the local endpoint's host, e-mail), the broker's scanner and the structural rules. The scan with the owner's private markers runs in the owner's shell before this merges. Both print IDs, counts and codes, never task text.

Changes: docs/experiments/cloud-check-panel-v1.json (tasksSha256 `813a5ce6…`, developmentSha256 `649caa79…`); docs/experiments/README.md (one bullet); this file.

Evidence: The generator hashed 160 task files, 37 sheets, the 3 replaced versions, the author brief, 5 checker-details files, 10 prompts and the scan record. A separate script recomputed every digest from the files. One light review of this pull request found no blocker or major finding. Its 3 minor findings and 8 nits are fixed, as the description lists.

Failures or blockers: Three task versions failed their sheet checks and were replaced before the seal (P19 twice, P21 once). No blocker. Replacing a task before the seal is authoring, not a fresh panel, under the go's limits.

Limitations and non-claims: AI subagents wrote the tasks and checked the sheets, and no person has read the panel. No writer or cloud checker has run on these tasks. A sheet check shows that its codes passed, not that a sheet is complete. The first replacement request restated the brief's computed-figure rule, which hinted at the check P19 and P21 had failed (S2); the second restated no rule. The marker scan covers only the markers the owner set.

Paid exposure: None. No cloud-check or endpoint call was made; the authors and checkers ran as subagents on the owner's Claude subscription.

Next gate: The marker scan and its record in the manifest, then the coordinator's merge on green CI, before any run (step 5's probe). Before step 5 the private files are checked against this manifest. After the dry run, the start entry freezes by digest the check's instructions, schema, model, caps and extractor and the author, reader and adjudicator briefs (section 5), and names the decoy set.

References: docs/experiments/cloud-check-card-2026-12-05.md (section 5); BL-20261206-1426-handoff-synced-with-cloud-check-and-parked-lever; docs/experiments/e2-fresh-tasks-v1.json (the form).
