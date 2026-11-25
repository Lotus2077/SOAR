### BL-20261125-2312-purchasing-lines-and-fallback -- 2026-11-25 -- Resolve purchasing references by supplier and carry the cost into the fallback instruction

Status: `Implemented`

Scope or hypothesis: Can the normal desktop resolve a buyer or supplier reference without repeated transcription and detect a missing price in the action that the buyer must take?

Decisions: Use persisted v11 for new vendor tasks. Keep earlier writer contracts and exports reproducible. Preserve the protected cost comparison during a prose-only page repair. Qualification still uses three fresh starts on one pinned local build under the existing card.

Changes: The writer can specify physical source lines, a range or a unique excerpt. The host uses the supplier section and reports the failing field and candidate lines on ambiguity. For identifiable priced fallbacks the release check examines the action paragraph for the amount, applicable basis and supported operational terms. It also checks the reviewed version.

Evidence: The historical reference repair required one additional line selection. The resulting projection was 3,467 bytes and overflowed. A second offline repair removed redundant prose, kept the same protected comparison digest and fit at 2,727 bytes. The previously accepted missing-price memo and a wrong-price variant were both held. Restoring the source price yielded a 2,488-byte v11 memo that independently fit one page.

Failures or blockers: Equal component coverage still matters. A line number outside a supplier's section cannot substantiate its fee. Correct source selection alone did not resolve the historical page overflow.

Limitations and non-claims: These two repaired examples are offline engineering controls. They received no new participant grades. Mechanical action checks cover recognizable references, currency and commercial wording; independent readers assess the actual decision.

Paid exposure: Zero provider calls for historical replay and layout controls.

Next gate: Run the frozen three-case supplementary qualification on the clean candidate build through the normal local Heavy desktop. Count each native start and grade exact deliveries separately.

References: BL-20261125-2305-purchasing-failure-replays, BL-20261125-2025-vendor-batch-decision and docs/experiments/vendor-decision-qualification.md.
