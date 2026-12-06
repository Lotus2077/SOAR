### BL-20261206-1356-cloud-check-no-visible-text-holds -- 2026-12-06 -- Hold a checked deliverable that shows no visible text, rather than passing it with no call (cloud-check follow-up)

Status: `Implemented`

Scope or hypothesis: A follow-up to BL-20261206-1038-cloud-check-implemented, on the coordinator's decision of 2026-12-06 about its interpretation 12, under which a deliverable with no visible text passed with no call. The check stays off by default and sends nothing. This must land before step 6, the dry run, of the cloud-check card (docs/experiments/cloud-check-card-2026-12-05.md, section 9). `Implemented` covers what the tests on fakes show.

Decisions:
1. **No visible text holds.** Each deliverable file that reaches the check must show visible text, or the run holds as `check_unreadable` with the cause `no_visible_text`, naming the blank files, before any reservation or call. A deliverable with no file to read holds before any extraction, and one with no text in any file before the scan. A blank file beside files with text holds after the scan, so the scan and its stop still see every text the old code scanned. The host's own checks have passed, so a file with no text is empty or holds its text where the extraction cannot read it, and no file that no checker read may end under an arm ending in `-checked`. A PDF with no text already held, as `format` (`no_text`).
2. **Per file.** The decision named a deliverable whose files extract to no visible text. This reads it per file, since otherwise a deck whose text is only inside images would pass beside a readable note. So a stray empty or whitespace-only file in `output/` beside a readable report holds the run too, as a stray image already does through `format`, and the dry run counts such holds. Holding only when every file is blank would be a one-line change.
3. **m7 stays as built.** The coordinator decided on 2026-12-06 to keep substring matching of the scan's private markers and local host, with no word-boundary matching: a false hit costs a new campaign, a miss a disclosure. The dry run counts false hits, and word-boundary matching is reconsidered only if they come.

Changes: src/main/private-agent/cloud-check.ts (the hold), src/main/general-tasks/controller.ts (its note and the run reason's text), the task view's label, tests and this file. Persisted contracts: the `cloud_check_verdict` event no longer records a pass with the cause `no_units`; it records a `check_unreadable` hold with the cause `no_visible_text` and `unreadable` entries, and such a run's receipt takes the `-check-held` arm, with null failing units, not `-checked`. Run reasons and the receipt's version are unchanged. A `no_units` pass recorded by a build at 77d8849 would still be reused for its unchanged deliverable; none exists, since the check has never run outside tests. The source freeze moves to `de6f6451…`.

Evidence:
- On loopback fakes only, 4 new tests and 2 extended ones pass, and the test of the old pass is gone. The core check holds a blank deliverable, one of only the claims ledger or of no file (before any extraction), and a blank deck beside a readable note, after a scan that still stops on a hit in the note. The runner ends such a run as `check_unreadable` at a finish and at the allowance's end. The controller's note, the run reason's text and the held receipt, `-check-held` with null failing units, are checked.
- Merged with `main` at `76f3915`, the full suite passed 4,586 tests in 217 files, and none failed. Both typechecks, both validators and the build pass.
- 28 mutants over two rounds each fail a test: 13 of the first build and 15 after the review's fixes. They drop the hold or any of its cases, count whitespace or another file's text as visible, change its code, cause, order or named files, restore the old pass, or drop its note or the run reason's text.
- One light review by a fresh reviewer found no blocker or major finding, two minor findings and five nits, all applied. Minor: text the extractor cannot read beside text it can stays unread (a limitation below), and a blank file beside readable ones skipped the scan, which the scan's stop and the dry run's false-hit count would miss; the scan now runs first there. Nits: the run reason's text is pinned, the task view's label updated, a deliverable with no file to read holds before extraction, the entry names stray blank files and old `no_units` passes, and the description's reason for leaving sources alone is corrected.

Failures or blockers: None.

Limitations and non-claims: Nothing is shown about a real provider, or about how often real deliverables hold for no visible text, which is the dry run's question. The gate is per file, not per content: in a file with some text, what the extractor does not read stays unread, such as images, charts, SmartArt, comments, headers and footers, scanned pages beside text pages, or a deck's image-only slides beside text notes. A file whose only text is invisible characters other than whitespace counts as showing text. A source with no visible text holds the run only when it is a PDF, as before, and the `format` hold still comes before the scan.

Paid exposure: None. No cloud or endpoint call was made.

Next gate: The coordinator's merge, on a clean light review and green CI, before step 6. Steps 3 to 9 each still need their own go.

References: BL-20261206-1038-cloud-check-implemented; docs/experiments/cloud-check-card-2026-12-05.md; pull request #252 (its interpretation 12).
