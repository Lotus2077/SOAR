# Documentation index

Files stay where they are, because the build log links to them. This
index says which documents currently govern the project and which are historical
evidence. Historical documents describe their own versions; their "next steps" are
not active requirements.

The planner contract repair is implemented and independently reviewed offline
(BL-20261105-0944): 159 focused tests and both TypeScript checks pass. Both CI jobs passed
for repair commit `181f024`; that record authorized no new live attempt or relaxed acceptance rule. On 2026-11-07 the owner restored zero-fee runs without per-trial named authority (BL-20261107-0650-owner-decisions-review-items-2-5); paid runs keep their gates.

**Start here:** [HANDOFF.md](HANDOFF.md)'s "Start here" section.

## Current

| Document | Role |
| --- | --- |
| [HARNESS_REVIEW_2026-11-29.md](HARNESS_REVIEW_2026-11-29.md) | Review of the desktop agent harness after the pilot's calculated-decision route (v14 to v21) and E5's stock loop failed often. Section 10 answers whether a mature harness such as Pi should be the core: not now, with named triggers to reopen. Every recommendation is `Proposed` (BL-20261129-1745-harness-review) |
| [experiments/crossing-study-2026-12-01.md](experiments/crossing-study-2026-12-01.md) | Same-document crossing study of the pilot's v21 calculated route: which of the host's reader, the local model or the recovery policy limits delivery. Pre-registered rules; `Approved`, with Phase 2 amended to arm C only. In the offline phase the host withheld all 60 gold replies, so the reader binds (BL-20261201-1557-crossing-study-procedure) |
| [experiments/crossing-study-2026-12-01-arm-c-result.md](experiments/crossing-study-2026-12-01-arm-c-result.md) | Phase 2 of the crossing study: the local model's mapping replies scored against the sealed gold under three conditions. Rule 2 fires, because v20's definitions push replies past the output cap; raw tabs in quotes break replies on tab tables; the host accepted none of the 540 replies (BL-20261202-1007-crossing-study-arm-c-result) |
| [experiments/cloud-check-card-2026-12-05.md](experiments/cloud-check-card-2026-12-05.md) | Card for a cloud check in the stock loop: before export, an independent cloud checker binds each consequential sentence to a quoted source, the writer revises at most twice, then the run is held. Ledger verification outside test mode, and a paired trial on a sealed held-out panel with registered pass rules. `Approved` (BL-20261205-1150-cloud-check-card) |
| [PROJECT_REVIEW_2026-11-05.md](PROJECT_REVIEW_2026-11-05.md) | Whole-project review under the owner's 2026-11-05 direction (equal weight on privacy, quality and cost; the new local model; Manus-level research depth). On 2026-11-07 the owner confirmed its goal and cloud-role procedure and approved its zero-fee process entry and E3 and E4 (BL-20261107-0650-owner-decisions-review-items-2-5); the rest stays `Proposed` |
| [experiments/PHASE4_EXPERIMENT_RECORD_2026-11-05.md](experiments/PHASE4_EXPERIMENT_RECORD_2026-11-05.md) | Cross-phase chronology, evidence index, separate accounting totals and current H4/H5 status |
| [PLAN.md](PLAN.md) | The single living plan: phases, decision rules, envelope, owner decisions |
| [plans/PHASE4_API_ONLY_ENDPOINT_CONTINUATION_V1.md](plans/PHASE4_API_ONLY_ENDPOINT_CONTINUATION_V1.md) | Approved API-only Phase 4 route; service qualification accepted, physical server internals unobserved. Current outcome and limits are in PLAN.md and BUILD_LOG.md |
| [plans/PHASE4_API_ONLY_PRELOADED_WRITER_PILOT_V1.md](plans/PHASE4_API_ONLY_PRELOADED_WRITER_PILOT_V1.md) | Final named amendment approved in BL-20261105-0335 and now consumed. Artifacts and mechanical checks completed, but final content review rejected the pilot; H4/H5 remain held. Preserve the original proposed plan bytes and append-only approval/outcome records |
| [plans/PHASE4_RESEARCH_COVERAGE_V4.md](plans/PHASE4_RESEARCH_COVERAGE_V4.md) | Approved integrated-trial design. After the separately approved startup correction, ten requests settled: all 24 sources indexed, then both planning replies rejected. No extraction, writer, accepted artifact or H4/H5 credit; exact rejected fields were not retained |
| [plans/PHASE4_RESEARCH_V4_PRECLAIM_STARTUP_CONTINUATION_V1.md](plans/PHASE4_RESEARCH_V4_PRECLAIM_STARTUP_CONTINUATION_V1.md) | Named continuation approved in BL-20261105-0918 and consumed by the failed planning attempt. Original zero-dispatch startup failure and all historical accounting preserved; global 42 slots / seven claims, no further live authority. Plan bytes remain unchanged; BUILD_LOG records approval, release and outcome |
| [plans/PHASE4_RESEARCH_PLAN_CONTRACT_REPAIR_V1.md](plans/PHASE4_RESEARCH_PLAN_CONTRACT_REPAIR_V1.md) | Planner contract, bounded diagnostics and existing second-call feedback repair; offline implementation and independent verification recorded in BL-20261105-0944. Design bytes unchanged; no new live authority |
| [plans/PRIVATE_WORK_DESIGN_V1.md](plans/PRIVATE_WORK_DESIGN_V1.md) | Private-work design (Proposed): strict privacy profile, admin assistant, research and document review, device |
| [plans/PRIVACY_FILTER_V2_DESIGN.md](plans/PRIVACY_FILTER_V2_DESIGN.md) | Privacy filter v2 direction approved at its defaults on 2026-10-22: synthetic-first stages, no labelled packet before the gates, no paid allocation yet; lenses and change logs under `plans/privacy-filter-v2/` |
| [PROJECT_REVIEW_2026-09-28.md](PROJECT_REVIEW_2026-09-28.md) | Verified whole-project review behind the plan (September state; succeeded by the 2026-11-05 review) |
| [build-log/](build-log/) | The decision and evidence ledger: one file per entry since 2026-11-18 |
| [BUILD_LOG.md](BUILD_LOG.md) | The ledger's frozen archive, to 2026-11-18 |
| [HANDOFF.md](HANDOFF.md) | Start here: the current state, the decisions in force and the next actions (2026-11-07), then the code map and operational boundaries of the general-task runtime (September state) |
| [ARCHITECTURE.md](ARCHITECTURE.md) | Runtime architecture, including legacy paths |
| [MVP_GENERAL_CONSULTANT_SETUP.md](MVP_GENERAL_CONSULTANT_SETUP.md) | Consultant environment setup |
| [MVP_CODING_QUICKSTART.md](MVP_CODING_QUICKSTART.md) | Coding pilot quickstart |
| [PRIVACY_FILTER_RESEARCH.md](PRIVACY_FILTER_RESEARCH.md) | Local privacy-filter assessment (advisory only) |

## Superseded plans and audits

These are kept as history; each was superseded as noted.

- [plans/PHASE4_FLASH_NEXT_MIGRATION_V1.md](plans/PHASE4_FLASH_NEXT_MIGRATION_V1.md)
  retains the earlier migration design and November 2 status snapshot. Later named
  amendments and their BUILD_LOG decisions govern current Phase 4 execution.

- [plans/MVP_PRIVACY_FIRST_AGENT_V1.md](plans/MVP_PRIVACY_FIRST_AGENT_V1.md) (September 11).
  Its goal and trusted-boundary rules still stand. Its Stage B/C/D ladder was
  superseded by PLAN.md on 2026-09-29.
- [plans/MVP_PRIVATE_AGENT_EXECUTION_V1.md](plans/MVP_PRIVATE_AGENT_EXECUTION_V1.md).
  Its execution bounds were superseded by PLAN.md.
- [MVP_COMPLETION_AUDIT.md](MVP_COMPLETION_AUDIT.md) and
  [MVP_READINESS.md](MVP_READINESS.md). These are September 14 audits and the
  readiness history.
- [ROUTING_POLICY.md](ROUTING_POLICY.md) and
  [ROUTING_POLICY_RESEARCH.md](ROUTING_POLICY_RESEARCH.md). These are routing
  history; savings no longer drives design.
- Other files in [plans/](plans/) include historical per-experiment plans and
  amendments. Their original status text may predate later approval or failure;
  consult PLAN.md and the build log (the archive and `build-log/`) before treating one
  as active.
  [adr/](adr/) holds the legacy architecture decisions.

## Experiment reports, September 7-14

The `MVP_*_REPORT.md` files, plus [LOCAL_CAPABILITY_DIAGNOSIS.md](LOCAL_CAPABILITY_DIAGNOSIS.md),
[NATIVE_LOCAL_CALIBRATION.md](NATIVE_LOCAL_CALIBRATION.md) and
[MVP_COMPARISON_SCREEN.md](MVP_COMPARISON_SCREEN.md), are evidence for specific
runs. Each result holds only under the configuration it states. Every
general-task result used the thinking-off, 4,096-token profile.

## History

- [history/README-2026-09-28.md](history/README-2026-09-28.md) is the detailed
  README from before the September 28 cleanup.
- Code removed in that cleanup (the PR6R development canary, the held-out
  evaluator and `run-session-v2`) is kept at tag `archive/router-era-2026-09-28`.

## New documents

Per [PLAN.md](PLAN.md) section 4, don't add a plan and a report for each trial:

- For each batch, add one experiment card.
- Add a registry row for each run.
- Add a build-log entry only for a decision class.
