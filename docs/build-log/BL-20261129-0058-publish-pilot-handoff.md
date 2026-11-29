### BL-20261129-0058-publish-pilot-handoff -- 2026-11-29 -- Publish the MVP pilot handoff and supporting reports

Status: `Implemented`

Scope or hypothesis: Make the measured pilot results readable from main and preserve the identities of the code and documents used for qualification.

Decisions: The owner selected “Handoff and supporting reports only.” Publish the handoff and its supporting decision records, results and referenced study procedures in Markdown.

Changes: Updated docs/HANDOFF.md. Placed the local pilot documentation under docs/pilots/mvp-2026-11-29/ and pointed source references to the measured local checkout. The standard E5 card and experiment registry continue to describe the main branch.

Evidence: Pilot code was measured at `f6d41bf`, results were recorded at `963bf47`, and the local handoff was committed at `3d8f0a2`. The documentation branch starts at `ae3e29e` on main.

Failures or blockers: The measured pilot exported zero of six fresh decisions and zero of six replays. Both stock E5 cohorts finished at zero of eight qualifying jobs.

Limitations and non-claims: The archived approvals and test counts describe their individual studies. The application on main has its own source and qualification history.

Paid exposure: Zero provider calls for this publication.

Next gate: Use the handoff to resume the pilot's proposed same-document comparison and to reconcile the separate E5 owner-verdict check.

References: docs/HANDOFF.md and docs/pilots/mvp-2026-11-29/experiments/grounded-desktop-source-spans-results-2026-11-29.md.
