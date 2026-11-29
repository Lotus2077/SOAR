### BL-20261126-1306-supplier-heading-replays -- 2026-11-26 -- Resolve supplier headings and identify the next real purchasing hold

Status: `Verified`

Scope or hypothesis: Can the desktop bind recognizable supplier headings and give actionable field feedback without losing separate charges, misassigning buyer terms or changing historical contracts?

Decisions: New purchasing starts use v13. Prior versions retain their own projection rules. A heading may identify a unique full supplier or continue a previously identified offer with a unique short name. Ambiguous and competing prices still require correction.

Changes: Bind supported quote headings and shared buyer terms to their original lines. Identify the first invalid ledger field with a bounded repair instruction. On a cited charge line, check recognizable, explicitly priced per-order or per-shipment expenses against their ledger rows. Preserve page, action and cost checks.

Evidence: Both original held terminal drafts first reproduced the v12 reference refusal. In v13 the split draft surfaced its omitted charge on the original line. All fourteen earlier schema refusals identified the invalid coverage field. The bundled draft passed cost projection and decision checks, then its exact projected memo exceeded one physical page. An accepted historical memo reproduced byte-for-byte. Bound replay SHA-256 9cfd410721755dcb3d08ca8366671a4a536ce5a924c6e827e799603664ce66d1.

Failures or blockers: Both original jobs remain undelivered. Neither replay supplies an accepted memo. Independent controls caught understated freight, placeholder zero or included amounts, and a qualification applied to the wrong charge during development. The final checks rejected seven invalid variants and admitted an actual waiver and a legitimate shipment extension.

Limitations and non-claims: The charge rule recognizes specific discrete same-currency fee statements in the cited material. It cannot derive an arbitrary discount, exchange rate or actual shipment count. Historical task access remains subject to the original runtime identity. Fresh buyer qualification is open.

Paid exposure: Offline native projection and stock Chromium page measurement, zero provider calls or fees.

Next gate: Use fresh buyer material to qualify any purchasing build. Preserve the two historical holds, the previously accepted export and the weekly records.

References: BL-20261126-0705-matched-harness-results, BL-20261126-1253-shadow-decision-calibration and BL-20261126-0028-purchasing-route-stability.
