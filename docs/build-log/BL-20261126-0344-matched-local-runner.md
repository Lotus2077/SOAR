### BL-20261126-0344-matched-local-runner -- 2026-11-26 -- Run both study arms through the same desktop controller

Status: `Implemented`

Scope or hypothesis: Isolate the contribution of the current workflow while keeping the writer, physical file handling and local execution comparable.

Decisions: Use a separate Electron experiment process with the production controller, sandbox, broker and artifact export. In the minimal arm select the generic Heavy task. An injected test option makes that route available for compact HTML. Normal app callers retain the existing selection.

Changes: Bind each position to the frozen study, source commit, application identity, worker bundle and input digests. An experiment-local broker admission check limits both arms to 80 total local model requests across roles and rejects external destinations. Both inherit the Heavy tool and time budgets. Record terminal state, native checkpoints, workload and export identity.

Evidence: An offline Electron fixture admitted the eightieth local reservation, refused the next reservation before transport and rejected a nonlocal destination. The production input scanner accepted all preregistered source representations. The sourcing proxy and an independent reader separately sealed references for all four tasks.

Failures or blockers: Any unexpected runtime, identity or accounting failure pauses dispatch for reconciliation. A completed task is never replaced.

Limitations and non-claims: This measures desktop orchestration and the native export controller. It excludes user interaction with file dialogs. Equal outer ceilings allow the current workflow to spend a different share of its allowance on preparation, validation or repair.

Paid exposure: Local-only. Readiness probes are recorded separately. No cloud arm.

Next gate: Pin the tested runtime and operators, execute the registered positions on the idle host, and grade each screened delivery blind.

References: BL-20261126-0339-matched-harness-comparison and docs/experiments/cross-workflow-harness-comparison.md.
