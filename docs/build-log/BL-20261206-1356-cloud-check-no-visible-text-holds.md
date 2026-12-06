### BL-20261206-1356-cloud-check-no-visible-text-holds -- 2026-12-06 -- Hold a checked deliverable that shows no visible text, rather than passing it with no call (cloud-check follow-up)

Status: `Implemented`

Scope or hypothesis: A follow-up to BL-20261206-1038-cloud-check-implemented, on the coordinator's decision of 2026-12-06 about its interpretation 12, under which a deliverable with no visible text passed with no call. The check stays off by default and sends nothing. This must land before step 6, the dry run, of the cloud-check card (docs/experiments/cloud-check-card-2026-12-05.md, section 9). `Implemented` covers what the tests on fakes show.

Decisions:
1. **No visible text holds.** Each deliverable file that reaches the check must show visible text. A file with none, or a deliverable with no file to read, holds the run as `check_unreadable` with the cause `no_visible_text`, naming the blank files, before any scan, reservation or call. The host's own checks have passed, so such bytes point to a gap in the extraction (an empty file, or text only inside images), and an arm ending in `-checked` must mean that a checker read the content. A PDF with no text already held, as `format` (`no_text`).
2. **Per file.** The decision named a deliverable whose files extract to no visible text. This reads it per file, since otherwise a deck whose text is only inside images would pass beside a readable note. Holding only when every file is blank would be a one-line change.
3. **m7 stays as built.** The coordinator decided on 2026-12-06 to keep substring matching of the scan's private markers and local host, with no word-boundary matching: a false hit costs a new campaign, a miss a disclosure. The dry run counts false hits, and word-boundary matching is reconsidered only if they come.

Changes: src/main/private-agent/cloud-check.ts (the hold), src/main/general-tasks/controller.ts (its note and the run reason's text), tests and this file. Persisted contracts: the `cloud_check_verdict` event no longer records a pass with the cause `no_units`; it records a `check_unreadable` hold with the cause `no_visible_text` and `unreadable` entries, and such a run's receipt takes the `-check-held` arm, with null failing units, not `-checked`. Run reasons and the receipt's version are unchanged. The source freeze moves to `b5e811ec…`.

Evidence:
- On loopback fakes only, 4 new tests and 2 extended ones pass, and the test of the old pass is gone. The core check holds a blank deliverable, one of only the claims ledger or of no file, and a blank deck beside a readable note. The runner ends such a run as `check_unreadable` at a finish and at the allowance's end. The controller's note and the held receipt, `-check-held` with null failing units, are checked.
- With `main` at `77d8849`, the full suite passed 4,586 tests in 217 files, and none failed. Both typechecks, both validators and the build pass.
- 13 mutants of the new branch each fail a test. They drop the hold or either of its cases, count whitespace or another file's text as visible, change its code, cause or named files, restore the old pass, move the hold after the scan, or drop its note.
- One light review by a fresh reviewer is pending; its outcome is recorded here before the merge.

Failures or blockers: None.

Limitations and non-claims: Nothing is shown about a real provider, or about how often real deliverables hold for no visible text, which is the dry run's question. A file whose only text is invisible characters other than whitespace still counts as showing text. A source with no visible text holds the run only when it is a PDF, as before.

Paid exposure: None. No cloud or endpoint call was made.

Next gate: The coordinator's merge, on a clean light review and green CI, before step 6. Steps 3 to 9 each still need their own go.

References: BL-20261206-1038-cloud-check-implemented; docs/experiments/cloud-check-card-2026-12-05.md; pull request #252 (its interpretation 12).
