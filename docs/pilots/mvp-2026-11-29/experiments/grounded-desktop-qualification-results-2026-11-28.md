# Desktop qualification of source-grounded decisions

The first build qualified on **4/6** assigned cases. All six desktop tasks exported successfully. Exact operands and exact calculations each scored 5/6. The sourcing proxy accepted 4/6 exports, the independent reader accepted 5/6, and both accepted the same four. The required six-case gate remained open.

| Family | Exact inputs and calculation | Sourcing proxy accepted | Independent reader accepted | Qualified |
| --- | ---: | ---: | ---: | ---: |
| Purchasing | 2/2 | 2/2 | 2/2 | 2/2 |
| Staffing | 2/2 | 1/2 | 2/2 | 1/2 |
| Research | 1/2 | 1/2 | 1/2 | 1/2 |

In research the mapper copied the sample minimum into the gain threshold. The eligible counts, rates and displayed gain were correct. The wrong threshold reversed the recommendation from hold to advance. Both graders rejected that export. In staffing the host calculated the four additional whole blocks correctly and displayed the shortfall in each lane. The sourcing proxy needed the extra blocks split by lane in the handoff. The independent reader accepted the total and the lane-level shortfalls. Preserve both verdicts.

The next build should read each research minimum from its original clause and unit, and display the required additional whole blocks for each staffing lane. Replay these two cases before measuring a new six-case desktop batch.

## What ran

The test operated the built Electron app. For each fresh case the operator typed the decision brief, chose the corresponding calculation in General Task, picked the single text attachment, and used the app's normal create, start, preview and export controls. Automation supplied the native file-dialog choices. The owned local Heavy model received the source material and the selected calculation rule. Evaluator operands, expected results and acceptance criteria stayed outside the app.

The first model request extracts the operands. The host computes the result using integer quantities, separately representing purchase expense and cash due, whole staffing blocks and uncovered minutes, or research eligibility and rate differences. The second model request selects original labels and source passages for the writer. The runner saves the decision in its Docker workspace. The desktop binds the exact answer to the source and both stages before it allows export.

The code commit was `841cf686cc110c9bbf0f28e0a96a8fa6d9b40150`. The build digest was `7e5fa2b34489b9d1ebfb421f5a962543b18f7c3fa595e1f40a578b4cd3e8187d`, and the qualification registration was `8a10d8eb1516e199bfbdf2ebef7dcb26bdeb90869bc5c9785fcf3a1d4ad0720b`. A disposable loopback-model rehearsal verified the picker and export controls before enrollment. The enrolled runs used the rebuilt app with the same bundle digest. [Qualification procedure](grounded-desktop-qualification.md) · [Earlier writer-only comparison](source-grounded-final-writing-results-2026-11-27.md)

All six visible previews, exports and native snapshots matched. The operator recorded 12 settled local-model requests, zero provider fees, 121.772 seconds of cumulative task time and zero E5 weekly starts. The desktop audit digest is `80e5f267509a1e7e732cc2fc6c33f1ebc0d87faa8631d215f7df66fe5ff1426a`. The sealed score is `bc3bf7dca5b9aac6bede2750136cab8f5ceaa0b65f012394fff54d90312ff15f`. The repository check passed all 4,461 executed tests and the production build, with 89 tests skipped.
