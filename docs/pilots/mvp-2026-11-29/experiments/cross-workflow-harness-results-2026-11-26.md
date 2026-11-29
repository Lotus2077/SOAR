# What the desktop harness changed across four workflows

On November 26 the current SOAR workflows delivered usable work on two of twelve starts. A minimal write-and-export workflow also did so twice. The successes came from different tasks. The current workflows used 415 local model calls and 134.8 minutes of active dispatch time. The minimal workflow used 93 calls and 13.4 minutes. Neither configuration qualifies for a general rollout on this evidence.

## What the readers could use

The primary comparison repeated the same separate attachments twice per workflow and arm. The packaging check used the same bytes combined into one attachment, once per arm. Each count below requires acceptance by both the sourcing proxy and the independent reader. A missing delivery earns zero acceptances and has no reader verdict.

| Task | Current, separate (of 2) | Minimal, separate (of 2) | Current, combined (of 1) | Minimal, combined (of 1) | Local calls across all three, current / minimal |
| --- | ---: | ---: | ---: | ---: | ---: |
| Client email | 0 | 0 | 0 | 0 | 42 / 21 |
| Staffing decision | 0 | 1 | 0 | 1 | 45 / 21 |
| Purchasing memo | 1 | 0 | 0 | 0 | 223 / 22 |
| Research report | 1 | 0 | 0 | 0 | 105 / 29 |

Across the eight primary pairs, current won two, minimal won one and five tied. Across the four packaging pairs, minimal won one and three tied. Every tied pair had zero accepted deliveries. Identical-input repeats changed the acceptance outcome in three of eight workflow-and-arm combinations, covering current purchasing, current research and minimal staffing. Every combined-attachment outcome matched at least one separate-attachment repeat. This sample cannot establish a packaging effect on acceptance.

| Across all starts | Current | Minimal |
| --- | ---: | ---: |
| Starts / screened deliveries | 12 / 10 | 12 / 12 |
| Accepted by sourcing proxy / independent reader | 4 / 2 | 2 / 2 |
| Accepted by both | 2 | 2 |
| Delivered with a material issue identified by either reader | 8 | 10 |
| Undelivered / demonstrated mistaken holds | 2 / 0 | 0 / 0 |
| Local model calls / tool calls | 415 / 344 | 93 / 93 |
| Active dispatch minutes | 134.8 | 13.4 |

The two reader disagreements were both current staffing outputs. Each received a sourcing-proxy acceptance and an independent rejection. All 44 grades on 22 exports retain their own attribution. The remaining two starts reached their cap with an intermediate purchasing ledger that still required conversion into a customer memo. There was no intact, independently accepted final candidate in either hold. The active-time figures exclude idle-host waits, preflight and grading. The 24 admission probes are separate from the workload. Provider fees were USD 0.

## What went wrong between the source and the export

- **Client email.** Both readers rejected all six. The core quantities and deadlines usually survived, while the prose introduced unsupported promises, conditions or offers. One minimal email reversed sender and recipient. Two current emails exposed internal drafting notes. Five current readbacks produced two repair requests and three final approvals. One repair corrected an arrival promise. Another readback explicitly endorsed an invented access condition. The writer had already recorded the correct operating facts in a bundled run before it added new requirements in the customer-facing text.
- **Staffing.** Two minimal deliveries earned both acceptances. In a current repeat, the reviewer twice requested that a capacity table be called manual because it could not see evidence of calculation. The native trace showed the calculation ran and the table matched. The repair left an unsupported booking and a coverage error in the export. The sourcing proxy accepted it and the independent reader rejected it. This is a concrete case where the reviewer needed access to the existing tool receipt and a check of what the final instruction would ask someone to do.
- **Purchasing.** The current route produced the only memo both readers accepted and the only memo that physically fit the requested page. Its other two starts exhausted all 80 calls. In the first held run, 17 attempts to finish met 14 rejections for the structured cost record, one for a source filename and two for supplier references. An intermediate draft also reversed a unit-price comparison. In the bundled hold, the source contained the quoted charges. An offline replay changed only the two supplier headings in a copy of the source to stand-alone names. Changing one heading moved the rejection to the other supplier. Changing both let the identical draft pass the cost-record check. The resulting hypothetical memo never received a buyer grade. The minimal route delivered three times in seven or eight calls. All three exceeded one page. Two also reversed the unit-price comparison, and the combined-attachment memo was rejected solely for length.
- **Research.** The current route passed once and failed on the identical repeat. An unsupported causal inference in the prose escaped a check that graded a milder timing claim in the writer's ledger. On a different export the post-submission judge flagged two substantive support problems, after the report had already been submitted. The accepted report also received four partial-support flags. A rule that blocks every partial flag would have withheld the one usable report.

These traces establish several ways the harness contributes to instability. A host can repeatedly reject an intermediate representation, a reviewer can direct repair toward the wrong issue, and an evidence check can inspect a weaker claim than the one the customer reads. The simpler path also produced material errors. Both arms used the same writer. The experiment compared whole workflows and cannot apportion the failures among model capability, domain prompts and individual checks.

## Next engineering milestone

Test whether a reviewer can tell a correct decision from a materially wrong one **before giving it authority to block delivery**. Start with two new source packets in each of the four workflows. Freeze the answer and criteria independently. For each packet, prepare a usable export and a twin with one material defect. Keep the references, the defect and the identity of the twin hidden from the reviewer.

Give the reviewer the brief, original source passages, relevant tool receipts and the exact final export. Require it to identify the affected action, the passage or omission, the source evidence and the consequence for the reader. Keep deterministic arithmetic and physical page checks. Track failure to produce an export separately. For purchasing, replay the two holds against a source-reference resolver that accepts uniquely identified supplier headings, still rejects ambiguous headings and tells the writer exactly which entry needs correction.

The proposed calibration gate is eight of eight material defects found and localized, with zero of eight usable twins flagged for a material correction. A passing result would justify testing one targeted repair against the current route on fresh paired tasks, with independent grading of the final bytes and the same resource ceiling. Calibration alone earns zero qualification credit.

## Evidence and scope

The [registered study](cross-workflow-harness-comparison.md) fixed four synthetic executive tasks, role-specific references, 24 positions, attachment bytes, order and runtime before the first generation. Both arms used the native desktop controller, the same owned Heavy model, file tools, sandbox, privacy scanner, export path and ceilings of 80 total model calls, 120 tool calls and 90 minutes per start. Native routing, context preparation, specialized instructions, validation and repair varied with the arm. File-dialog interaction was outside the study. One reader sourced the cases and the other derived independent answers. Both graded the exact masked bytes with the same original source documents. Purchasing graders also received the measured physical page-fit result.

The four briefs represent four distinct requests. Repeats and packaging variants reuse those requests. Graders could potentially recognize a style across masked outputs. The client brief requested `client-reply.html` while the registered output was `reply.html`. The staffing brief requested `staffing-handoff.html` while the registered output was `staffing.html`. The conflicts were identical in both arms. No grader cited a filename as a material issue. Align typed and configured names before the next experiment. These diagnostic starts add zero to the E5 weekly cohorts and leave fresh purchasing qualification open.

The tested source commit was `f49ae62`. The registered manifest SHA-256 was `294e9157a5b677aa878c2ee819594dad829272f160871b5f22ee3e22feadc52e`. The concatenated 24 native audit receipts, in slot order, hash to `796c99c6e6211b954054371ea4dd1efd4f39335f2df2ed56c51920dd09291dc2`. The sealed score table hashes to `74eb53ad6c2e7b703755e962fd7e603de7bb797946919d64e92288a582f21bfa`. An independent reconstruction from the native records and grade receipts matched every row and pair. Its report hashes to `9921ba22b5c50a2ed89b82c8e12c60c21e93089fdfdb529a99b950c418c5c964`. Source material, references, checkpoints and individual grades stay in the operator's private experiment area.
