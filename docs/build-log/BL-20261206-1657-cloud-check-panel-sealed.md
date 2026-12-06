### BL-20261206-1657-cloud-check-panel-sealed -- 2026-12-06 -- The cloud check trial's 30 held-out tasks, 6 development tasks and the probe's memo are sealed by hash in docs/experiments/cloud-check-panel-v1.json

Status: `Implemented`

Scope or hypothesis: Section 5 of the cloud-check card (docs/experiments/cloud-check-card-2026-12-05.md) needs a SHA-256 manifest of the panel and its fact sheets committed before any run. This is that manifest, for steps 5 to 7 under the owner's go (BL-20261206-1426-handoff-synced-with-cloud-check-and-parked-lever, decision 4). It holds IDs, counts, codes and hashes only. The files stay in the ignored `.soar/experiments/cloud-check-2026-12-06/`.

Decisions:
1. **Authors.** Three fresh subagents worked from one frozen brief (`briefs/author-v1.md`, sha256 `08890e66…`). A wrote P01-P15 and B wrote P16-P30, 5 per family each. A third wrote the development set D01-D06 (2 per family) and PROBE, the probe's fixed review memo with one planted unsupported sentence. None saw SOAR's code, the pilot's cases, E5's jobs, another author's tasks or any checker output, and the panel authors never saw the development set.
2. **The panel.** 30 tasks, 10 per family, each with 2 or 3 sources in txt, md, csv or html, at 3.7 to 5.9 KiB with its brief (section 5 allows 40 KiB). Each has at least two unknown or conditional points and one computed figure. Each family has 6 tables (2 csv, 2 html, 2 tab-separated), where section 5 asks for at least 3.
3. **Sheet checks.** Fresh checker subagents checked every sheet against its sources and the brief's rules. They reported codes only, and their details are sealed and hashed here.
   - 35 of 37 passed first. P19 and P21 failed S2, the computed figure.
   - Their author replaced both with new scenarios and was told neither the code nor the reason. The first request restated the brief's computed-figure rule.
   - The new P21 passed a fresh checker. The new P19 failed S1, a point's location, so it was replaced once more and that version passed.
   - The three old versions' digests stay in the manifest.
4. **Scans.** Every task passed the fixed scan at 16:56:30 UTC: the check's own host scan (credentials, local paths, endpoint addresses including the local endpoint's host, e-mail), the broker's scanner and the structural rules. The scan with the owner's private markers runs in the owner's shell before this merges, and its record is added to the manifest. Neither scan prints any text.
5. **The deliverable's format** is not sealed. The harness supplies a file name per family, and the start entry fixes the document review's format after the dry run.

Changes: docs/experiments/cloud-check-panel-v1.json (tasksSha256 `755ec16c…`, developmentSha256 `65b53d6c…`); docs/experiments/README.md (one bullet); this file.

Evidence: The manifest's generator hashed 160 task files and 37 sheets, and printed only counts and digests. Each task's sheet-check and scan results are in the manifest. One light review of this pull request; its description gives the detail.

Failures or blockers: None. The three task versions replaced before the seal count as authoring, not a fresh panel, under the go's limits.

Limitations and non-claims: AI subagents wrote the tasks and checked the sheets, and no person has read the panel. No model has run on these tasks. A sheet check shows that its codes passed, not that a sheet is complete. The marker scan covers only the markers the owner set.

Paid exposure: None. No cloud or endpoint call was made. The scans read the local endpoint's settings, not the endpoint.

Next gate: The marker scan and its record in the manifest, then the coordinator's merge on one light review and green CI, before any run (step 5's probe). The start entry freezes the reader, adjudicator and decoy briefs after the dry run.

References: docs/experiments/cloud-check-card-2026-12-05.md (section 5); BL-20261206-1426-handoff-synced-with-cloud-check-and-parked-lever; docs/experiments/e2-fresh-tasks-v1.json (the form).
