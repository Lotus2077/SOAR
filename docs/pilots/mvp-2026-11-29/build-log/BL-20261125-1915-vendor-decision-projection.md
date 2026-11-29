### BL-20261125-1915-vendor-decision-projection -- 2026-11-25 -- Keep commercial wording and decision evidence through page fitting

Status: `Implemented`

Scope or hypothesis: A one-page purchasing decision needs the actual price, conditions and purchasing rationale in the delivered text. A correct total alone can still support a wrong award.

Decisions: Version new vendor tasks so prior task records retain their original writer instructions and export semantics. Keep the native v3 receipt and the explicit local or opt-in reviewed route.

Changes: Build the financial comparison from source-backed commercial labels. Protect buyer criteria and material supplier wording through page fitting. Preserve internal coverage keys for reconciliation. Display supplier evidence to the buyer.

Evidence: Focused controller regressions replay historical v8 and v9 records, including the prior 382-byte v9 export and receipt. New controls exercise repairs, release, restart and exact exported bytes.

Failures or blockers: Engineering review found cases where truncated labels, omitted caps or amended amounts could produce an incorrect recommendation. The prospective qualification still has to establish what a buyer actually receives.

Limitations and non-claims: Evidence taken from a supplier file still requires attribution to the correct offer. Interpretation of natural-language terms remains part of the purchasing decision.

Paid exposure: Development and validation use local code and synthetic controls.

Next gate: Record one source revision and runtime for the three independently prepared requests. Read the frozen build decision after the three positions terminate.

References: BL-20261125-1910-vendor-decision-batch, BL-20261125-1703-fresh-cost-page-desktop and docs/experiments/vendor-decision-qualification.md.
