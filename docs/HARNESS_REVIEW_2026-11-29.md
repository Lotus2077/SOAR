# SOAR harness review, 2026-11-29

Reviewed: **2026-11-29**, on `main` at `3a590b1` and on the pilot's measured source `f6d41bf`.
Status: **review complete. Every recommendation is `Proposed`** and takes effect only when the owner records a decision (BL-20261129-1745-harness-review).

The owner asked for this review because the agentic workflow failed often in the recent experiments. Section 10 answers the owner's follow-up question: should a mature harness such as Pi be the core?

Scope: the desktop agent harness as the recent experiments measured it.
- The pilot's calculated-decision route: desktop v14 to v21 on the local branch `pilot/executive-proxy-round-one`, measured source `f6d41bf`. That branch is not on origin.
- The stock agent loop that main users run, which E5 measured at `owner-v0.2.1`.

This was a read-only review. It sent no request to the model endpoint, ran no test or application, and opened no grader key or sealed criterion. The only repository change is this document, its row in [README.md](README.md) and its build-log entry. [HANDOFF.md](HANDOFF.md) is unchanged; section 6 lists the corrections it needs.

## 1. Bottom line

- **Two designs, two opposite failures.** The recent failures come from two different designs.
  - The pilot's calculated route **withholds.** When it exports, it is right: 24 of 27 exports qualified. But it delivered only 27 of 48 fresh tasks, and none of the last 12 starts.
  - The stock agent loop **delivers wrong content.** All 9 judged E5 rejections contained a material false claim. Job size also capped both E5 weeks.
- **The calculated route's core flaw is architectural: host code does the reading and holds a veto.** Hand-written English patterns must recognise every role, value, unit and rule in a document before the model's citations count. They cover only the layouts seen during development. On a new document, the task is withheld before the model's answer matters: 7 of 12 v21 starts could not have been delivered by any reply.
- **Three things turn that coverage gap into a total failure:**
  - each stage gets one model sample, and the first rejection ends the task;
  - the reply format changed in four versions without a live-model check, and v21 made it harder for the model;
  - the failure is reported as one generic sentence that blames the model.
- **The development loop amplified it.** Each version was tuned on the previous version's failures. Its replays then recovered, while six new tasks found new gaps. The decision modules grew from about 3 regex literals at v14 to about 405 at v21. Over the same versions, fresh results went 4, 5, 3, 4, 3, 4, 1, 0 out of 6. Six tasks per version are unlikely to show an improvement anyway.
- **The stock loop's core flaw is missing checks.** Nothing between draft and delivery checks whether consequential statements are supported. The local model cannot reliably check its own claims. No shipped route has the cloud check that removed most of these errors in the pilot's own trials.

## 2. Where things stand

- **Codex's merged work since Nov 21.**
  - #218: E5 proxy verdict attribution.
  - #219: review-form limits.
  - Its redundant receipt draft #211 is closed.
  - On Nov 29, #240 published the pilot handoff with 120 supporting documents.
  - The 13b document-review parts (#212, #213, #216) came from the lane sessions.
  - Main's `src/` has not changed since `ae3e29e`.
- **Codex's local pilot branch.** It holds 131 commits that change 49 source and script files, about 9,400 lines. They cover:
  - the E5 proxy cohorts (0/8 and 0/8);
  - the executive and purchasing pilots;
  - the writer and calculation studies;
  - a matched comparison of the full and minimal workflows;
  - eight desktop versions of the calculated-decision route. Fresh results were 4, 5, 3, 4, 3, 4, 1, 0 of 6, and v21 also scored 0 of 6 on replays.
- **E5 counting is paused** since 2026-11-29 05:32:49 UTC. Seven days passed without an owner verdict (local record `.soar/experiments/e5-proxy/counting-pause-20261129-owner-verdict.json`). Resuming needs an owner discussion and a recorded disposition.
- **The pilot exists in one local checkout only.** Neither `pilot/executive-proxy-round-one` nor `pilot/executive-client-vendor` has an upstream, and origin has no `pilot/*` branch. About 230 untracked operator, audit and control files are also local only.

## 3. Two routes, two failure patterns

| | Pilot calculated route (v14 to v21) | Stock agent loop (E5) |
|---|---|---|
| Who runs it | Only the experiments, on an unpushed branch | Main users; E5 ran `owner-v0.2.1` |
| Shape | Fixed pipeline of 2 or 3 model calls and 0 tool calls | Agent loop with 6 to 25 tool calls |
| Typical failure | Withholds: 21 of 24 fresh failures | Delivers unsupported content: 9 of 9 rejections |
| When it delivers | Right 24 of 27 times | 1 of 10 judged exports accepted, below the Heavy floor |
| Main cause | Host reader's coverage, plus no recovery | Local writer, structure-only delivery check, small jobs |

A fix for one route does not carry over to the other. The earlier reports sometimes discuss them together as one "agentic workflow".

## 4. Systematic flaws

Each severity applies to the route named. "Verified" means a second, adversarial reviewer re-checked the claims against the code and the run records. The corrections from that pass are included. Code paths beginning `src/` refer to the pilot's measured source `f6d41bf` unless marked "main". Main's references are at `3a590b1`.

### A. Calculated-decision route (pilot v14 to v21)

**A1. Host code is the reader, and it can veto a document before the model's answer matters.** Critical. Verified.
- **The model supplies no values.** For each field it returns only a sentence ID and a quote (`src/main/general-tasks/decision-source-spans.ts:660-713`).
- **Role headings come first.** The host requires a recognised role heading for each side, computed from the document alone (`:662-665`; the throw is at `:244`). Headings exist only in closed forms (`:121-185`, `:224-236`):
  - six staffing words;
  - eight research words, or A/B letters;
  - for purchasing, A/B letters or two "Name sells … pack" rows.
- **Table columns are seen only in rows containing `|` or a tab** (`:96-97`).
- **Fields need a host candidate.** A field passes only if two things hold (`:672-689`):
  - the cited span contains a value that the host's keyword classifier assigned to that field;
  - no other candidate for that field anywhere in the document has a different value.
  The stored value is then the host's own (`:686-713`).
- **Labels must equal the host's parsed name** (`:287-299`).
- **The host withholds the answer it already has.** For research, the host computes the unique alternative rule sentence and then withholds it by design (`research-sentence-rules.ts:111-127`).

Evidence:
- **v21, reproduced offline with the production code (real zod).**
  - 5 of 6 fresh documents fail the role-heading check whatever the reply says.
  - Together with p19's unbindable fields and a spurious conflict on replay r16, that makes 7 of 12 starts undeliverable by any reply.
  - All 6 replay documents pass. These are the documents the patterns had been corrected on.
- **Fields.** On fresh documents the host had no candidate for 35 of 52 fields. On replays it had a candidate for all 56.
- **Generality probe.** Three ordinary new layouts were each withheld, given correct model-shaped replies: a whitespace-aligned table, roles stated in prose, and a different heading word. That is 6 of 6 withheld across both families tested. Eight other forms passed.
- **v15 to v21.**
  - In 13 of 21 fresh withholds, the host refused model evidence that the results docs record as correct.
  - A host gap was present in 20 of 21.
  - Fresh research qualified 0 of 12 from v16 on.
- **The same design appeared first in the vendor-memo route** (Nov 25–26, about 4 to 190 patterns in 43 hours).
  - Its heading binding vetoed a correct draft until both supplier headings were reworded.
  - Its routing regex sent all 3 fresh one-attachment memos down the unchecked prose path.

It is not the whole story:
- **The model also erred decisively in 11 of 12 v21 starts** (see A3).
- **The strict host did block real errors.** Earlier, looser builds rendered 9 of 9 constructed defects: a wrong supplier, a wrong lane, a changed number.
- **A surface-form grammar can be general or safe, not both.** This one falsely withholds new layouts and falsely admits swapped real labels.

Fix direction:
- **Stop adding patterns.** Measure the host's recall on independently written layouts first (section 7).
- **Then move reading to the model, with mechanical host checks:**
  - the quote occurs verbatim;
  - the number parses from the quote;
  - a unit token is present;
  - the arithmetic and consistency checks hold.
- **Add the missing outcome and controls.** Add an explicit "unsupported, ask the user" outcome, and test with swap twins. Do not simply relax the current gates.

**A2. Every rejection is terminal: one sample per stage, no feedback.** Major. Verified.
- **The call cap equals the stage count:** 2, or 3 for research (`src/main/private-agent/calculation-writing.ts:36-38`). The runner refuses any other value (`runner.ts:369-372`), although the Heavy profile allows 80 calls and 90 minutes.
- **Each stage is one sample** at temperature 1 with thinking on.
- **Any reply error ends the run** (`runner.ts:722-731`, `run-reasons.ts:33`).
- **The fact check keeps nothing.** It throws on the first failing field (`decision-source-spans.ts:669-714`).
- **The only re-ask is one research sentence ID.** It is sent without the reason or the previous answer (`span-decision.ts:65-68`).
- **Measured cost.** All 29 non-deliveries in v14 to v21 stopped after one or two model calls. The v21 runs used 0.2 to 1.7% of their time allowance.
- **Limit.** A field-level re-ask could plausibly have rescued 5 of the 12 v21 starts, all of them replays the developer had already seen. It could rescue none of the 6 fresh ones, which failed on the document side. Live field-named re-asks succeeded 0 of 2.
- **Fix direction.**
  - Validate every field, report every failure, and keep the verified fields.
  - Allow 1 or 2 bounded re-asks that give the field, the code and the offending span. Do not give the host's answer, which would only teach the model the verifier.
  - Score first attempts separately.

**A3. The reply format changed in four versions without a live-model check, and v21 regressed it.** Major. Verified. These are single samples at temperature 1, so part of the difference may be noise.
- **Nothing tested the model on a new contract before the batch.** Controls feed ideal, model-shaped replies straight to the host, and the unit tests cover only the host. A harder reply contract was therefore first tried on fresh tasks.
- **What v21 asked for.**
  - A sentence ID and a quote for each of 8 to 15 fields.
  - Labels equal to hidden host names.
  - It also dropped v20's per-field definitions.
- **v20 to v21 on byte-identical documents:**
  - direction 3/3 to 0/3;
  - units 2/2 to 1/2;
  - rule citations 10/12 to 6/12;
  - mapping output tokens roughly doubled.
- **Where v21's model errors fall.** They concentrate on rule IDs (10 of 16 wrong or missing), labels (4 of 4) and purchasing units (3 of 4). Ordinary facts were right in 104 of 108.
- **Fix direction.**
  - Before any batch, test a new reply contract on the live model, with repeats, on fixed documents.
  - Write the acceptance rules into the prompt and into the schema's field descriptions.

**A4. Model-call settings are not set per purpose.** Minor on this route, major in the writer loops (B3). Verified.
- **The settings.** Strict JSON extraction runs on the agent loop's Heavy settings: thinking "medium", temperature 1, top_p 0.95, top_k 20, capped at 8,192 tokens (`runner.ts:653-655`, `profiles.ts:37-38`, `model.ts:437-440`).
- **The serving card says otherwise.** Its extract role uses thinking off at 2,048 tokens. Its strict-JSON probe saw 0 of 60 truncations with thinking off, against 4 of 60 with thinking on (P10 in docs/experiments/serving-card-2026-11-18.md, 20 calls for each of three roles). Only the research route reads the card.
- **A length cut ends the task** (`calculation-writing.ts:118`).
- **Reasoning is not recorded.** The server reports reasoning tokens, but the client drops them (`model.ts:209-210`, `broker.ts:149-156`).
- **Impact here.** v21 r19, cut at 8,192 tokens with no content, is the only length failure in 68 runs. The host could not have read its document anyway.
- **Governance.**
  - The 8,192 cap came in with commit `841cf68`, and no owner decision for it is recorded.
  - The owner's recorded gate is "Not approved: thinking off after a cut-off, or any change to Heavy's clock, calls or per-reply cap", from the E2 "Fix first" decision.
  - It is unclear whether that gate covers this route. Confirm with the owner before changing either setting.

**A5. Failures collapse into one code and one sentence that blames the model, and the order of checks hides the cause.** Major, because it slows every diagnosis. Verified.
- **Every calculated non-delivery looks the same.** Each stores `calculation_reply_invalid` and shows the same sentence (`src/main/general-tasks/controller.ts:145`, `runner.ts:730`): "The selected rule could not produce a source-grounded decision from the local model's replies."
- **The specific code is mostly lost.**
  - Since v20, an internal event carries a code from a 29-code allowlist.
  - Codes outside the list collapse to the generic one: 3 of 18 did.
  - The app never shows the code.
  - No field or candidate count is kept.
- **The recorded reason is the first check that failed, not the cause.** Checks stop at the first exception, in a fixed order.
- **Consequence for the handoff.** The handoff splits v21's six fresh failures as 4 host, 1 model and 1 output limit. That split understates host blocking: all six fresh documents fail the document-only checks, so no reply could have delivered them.
- **Fix direction.**
  - Record every failure with its stage, field, code and candidate count.
  - Give each class its own user message: "document layout not understood", "citation rejected", "output cut off".
  - Run the document-only checks before spending a model call.

### B. Stock agent loop (what main users run, and what E5 measured)

**B1. Unsupported claims ship.** Delivery is gated on structure only. The local model cannot check its own claims. No shipped route has the cloud check that removed most of them in trials. Critical for the MVP. Verified, with the root cause restated.
- **Plain desktop tasks** need only `desktop_artifact_structure`: the inputs are unchanged and the target file is non-empty (main `src/main/general-tasks/controller.ts:546-549`).
- **The research ledger check is weak** (`claims.ts:367-396`).
  - It verifies that quotes are present and that citation IDs match.
  - It never matches ledger sentences to the report: 130 of 839 E2 ledger sentences do not occur in their own report.
  - It never examines uncited sentences.
- **The semantic checks come too late.** Entailment and host flags run after submission and decide nothing (`session.ts:524-529`, `host-flags.ts:10-16`).
- **E5.** None of the 10 judged exports had a semantic check. All 9 rejections were material false claims: about 3 invented commitments, 5 strengthened paraphrases and 1 count error.
- **Checks built from the same local model add little.**
  - The pilot's local source review approved all 6 matched-study exports that both readers then rejected.
  - The local entailment judge rated 8 of 10 planted unsupported claims "partial". Its recall on claims that are not established was 0.45.
- **A cloud review removed most of these errors cheaply in the pilot's own trials** (BL-20261124-1448-whole-document-cloud-review and BL-20261124-1511-fresh-executive-cloud-review, in docs/pilots/mvp-2026-11-29/build-log/).
  - In two trials, 4 of the 5 reviewed drafts had zero material errors after review. Client emails went from 5 to 0 and from 7–9 to 0, and vendor memos from 2–3 to 0 and from 2–5 to 0.
  - Both readers still rejected the first trial's revised staffing report, for an allocation the sources did not support. The fresh trial delivered only 2 of its 3 pairs, because a scanner fault kept the staffing case from the cloud.
  - Each cloud review cost USD 0.011 to 0.044. (Cloud writer turns in the earlier comparisons cost USD 0.002 to 0.005.)
- **No shipped route has that cloud check.**
  - The app's reviewed mode runs only when `NODE_ENV === "test"`, with a loopback fixture (`src/main/general-tasks/vendor-memo.ts:110-113`).
  - E3 is still Proposed.
  - Counted E5 jobs run local-only by rule.
- **Fix direction.** Before export, bind each consequential sentence to a quoted source, using an independent checker. Consequential means numbers, dates, commitments, authority and actions. On public or synthetic material, an independent checker means a cloud step, which needs the owner.

**B2. E5's Heavy floor could not be met by the jobs it received, and the loop stops as soon as a file exists.** Critical for the MVP measure. Verified.
- **The floor.** A job counts only if it has 15 or more tool calls or saves 30 or more minutes (E5 card, Amendment 1).
- **The jobs were small** (`.soar/experiments/e5-proxy/jobs/*/final/tally.json`):
  - only 4 of 16 starts reached 15 tool calls;
  - no minutes-saved estimate exceeded 20.
- **The loop stops early.** Across the 10 judged runs it used 6 to 17 model calls, with a median of about 2 minutes, because the structure check passes as soon as a file exists.
- **Both weeks were unpassable whatever the content quality.** The stock decision record says that even if every void had qualified, each week could have reached at most 3/8.
- **Fix direction.**
  - The owner decides whether to source Heavy-sized jobs or to change the floor.
  - Separately, make the loop's stop condition depend on what the brief asks for.

**B3. Writer loops spend their budget on hidden reasoning and on repeating the same rejected step.** Major. Verified.
- **Output cut-offs in E2.**
  - 45 of 1,077 writer replies were cut at 16,384 tokens, 16% of all output.
  - 2 of 33 runs ended on consecutive cut-offs.
  - The two 90-minute clock-outs were 79 to 91% hidden tokens.
  - The loop discards a cut reply and stops after three in a row (`runner.ts:744-752`).
- **Identical rejections are not counted.** Only identical failing shell commands are (`progress.ts:86-89`).
  - Matched-study s05 spent its 80 calls while 14 rejections were byte-identical.
  - One E2 writer spent 80 calls on identical schema-only refusals, before #195 added codes.
- **Stalls and timeouts get no retry.** Calls to the zero-fee local model are not retried after a stall or timeout (`store.ts:69-78`), and the reason `model_unavailable` mislabels them.
- **Fix direction.**
  - Set call settings per purpose: after a cut-off, retry once with thinking off, and record reasoning tokens.
  - In loops, stop or escalate on the same code, field and value with an unchanged draft. A plain repeated-rejection stop would have killed s12, the only purchasing memo both readers accepted, which needed 14 finish attempts.
  - Changes to the writer's Heavy settings need the owner.

### C. Development and evaluation process

**C1. The development loop tests on the same documents it tunes on.** Major, and an amplifier of A1. Verified.
- **Eight builds in about 18 hours.** Each build's new patterns encode the wording of the previous batch's failures, confirmed with git blame. For example:
  - r07's "reaches or exceeds" became `2f26a39`;
  - r15's "that exact gain" became `8f1aafc`.
- **Corrections came minutes before the native freeze.** Each one was committed about 3 minutes after its first-use control result, and 1 to 2 minutes before the native freeze.
- **v21's native batch was frozen 41 seconds after its independent reserve failed 0/3.** The procedure allowed this as a diagnostic.
- **The tests and controls reuse seen material.**
  - Unit fixtures copy failed sentences: 89 of 468 are near-verbatim, and 90 more are close matches.
  - The tests contain one pipe table and no whitespace tables.
  - v20's "reserve" controls shared 48 of 48 sentence skeletons with the primary bank.
- **Replays rerun only the previous version's failures.** In v15 to v20 they recovered 12 of 14 (research 9 of 11), while fresh tasks passed 20 of 36 (research 1 of 12).
- **Every test on independently written documents failed:** v20's three post-hoc documents (0/3), v21's independent reserve (0/3), and the fresh batches.
- **PLAN.md's own rules were not followed.**
  - Its trial-first rule says that after a failed trial the next trial changes one model-side or route lever. It allows host work only after two infrastructure-invalidated trials, time-boxed to half a day.
  - It rules out per-trial plan-plus-report pairs and says each PR runs CI.
  - The pilot was mostly host grammar work, kept a procedure and results pair per version, and never went through a PR or CI. The full test suite did run locally.

**C2. The gate cannot show improvement, and the calculated route could not move E5 even if it passed.** Major. Verified.
- **The gate.** One first attempt on six new synthetic tasks of about 1 KB each, scored all-or-nothing at 6/6.
- **Probability of passing.** P(6/6) is 0.26 at a true per-task success rate of 0.8, and 0.53 at 0.9.
- **Power.** Comparing two versions on six tasks each gives 14% power to detect a rise from 0.5 to 0.8.
- **What the scores show.** v14 to v19 (4, 5, 3, 4, 3, 4) fit a single rate of about 0.64. The drops at v20 and v21 are real, but they are confounded with new layouts: 0 of 42 earlier fresh sources had column layouts, against 3 of 6 in v21.
- **A withhold, a wrong export and a crash all score 0.**
- **It cannot earn E5 credit.** The route makes 0 tool calls by construction, so a passing job could reach the Heavy floor only through an estimate of 30 minutes saved. Comparable purchasing memos were estimated at 13 and 16 minutes.

**C3. The measured system is not the shipped one, and the pilot exists on one machine.** Major risk. Verified.
- **What main users get.** The stock loop, with its structure-only delivery check. The research and document-review betas are off by default.
- **None of v8 to v21 is on main.**
- **E5 measured an older build.** It ran `owner-v0.2.1`, whose runner, controller and session differ from main by +425/-118 lines. No cohort has measured main's current loop.
- **The pilot has no backup.** Its branch has no upstream and nothing on origin.
- **Merging will be expensive.** Every experiment became a persisted task version: 21 versions, with 57 version-dependent lines in the controller.

**C4. The measurement tools were not checked before use, and no real user was involved.** Minor on its own, but context for every number above.
- **Evaluator faults voided 4 of 16 E5 starts.** The causes were scanner false positives on CSS escapes and a 30,000-byte reader cap. They were patched case by case.
- **Grader reliability.**
  - r3's grader disagreed with the gold answers 8 of 8 times and was kept by an owner decision.
  - A grader accepted the decoy in E2's fresh check.
- **No real users.**
  - AI proxies wrote, used and judged every task.
  - The v14 to v21 tasks were written to the calculators' exact two-option shape, so routing fit and coverage of real requests are unmeasured.
  - The owner supplied no job or verdict in either E5 week.

**Latent flaw, not yet observed: the decision rule is hard-coded.**
- **The rules are fixed in code.** For purchasing: the lower expense, then the lower cash, then option A. The route then writes "Recommended under the stated selection rule" whether or not the source states that rule (`calculated-decision.ts:236-238`, `:312`).
- **The shape is fixed too.** Schemas allow exactly two options, and the user picks the family by hand, with no check that the task fits.
- **A probe shows the risk.** When the source states a different rule, the route delivers the wrong supplier "under the stated selection rule".
- **This goes live as soon as A1's gates relax.** An explicit "rule not supported" outcome must come first.

## 5. What works and should be kept

- **Exact local arithmetic:** 6/6 in each of the three calculation-authorship arms.
- **What the calculated route delivers is right:** 24 of 27 exports qualified.
- **The model's fact citations:** where the host can parse a document, they agree with the host on 68 of 70 fields.
- **The source-grounded writer with verified inputs:** 6/6 dual acceptances, against 5/6 for the original.
- **The local shadow reviewer** found 7 of 8 planted decision errors and cleared all 8 clean controls. It stays advisory.
- **Cloud review** left zero material errors in 4 of the 5 drafts it reviewed, for one to four cents per review. It did not repair an unsupported staffing allocation.
- **The strict host blocked real errors.** Any relaxation needs swap-twin controls.
- **The matched study's lesson.** The full workflow tied a minimal one, 2/12 against 2/12, at 4.5 times the calls and 10 times the active time. The added checks moved failures around rather than removing them.

## 6. Corrections to the current handoff

- **The v21 failure split.** The "Next engineering experiment" section and the v21 Decision split the six fresh failures as 4 host, 1 model and 1 output limit. That split reflects the order of the checks, not their cause. All six fresh v21 documents, r19 included, fail the document-only host checks, so no reply could have delivered them.
- **p18.** The v21 results list it as a model citation error. The host rejects any label that is not string-equal to its own parsed name, so the failure is at least partly host strictness.
- **The proposed next experiment keeps the host as the reader.** In it, the host offers excerpts by row, column or paragraph. That needs exactly the layout recognition that failed: `cells()` requires `|` or a tab. Measure that recall first.
- **The 8,192-token cap.** No owner decision is recorded for the cap, with thinking on, on calculated calls. The owner's "Not approved" gate was written for the E2 writer.

## 7. Recommended next steps

1. **Freeze the calculated route.** Add no patterns until step 2 reports.
2. **Run a same-document crossing study before any more code.** It needs no provider fees, about 1 to 3 hours of local endpoint time, an idle endpoint and the coordinator's go. Arm C's thinking-off condition also needs the owner's confirmation (see A4).
   - **Panel.** 30 documents (10 per family), each with a matched swap twin in which a role, value or unit is swapped.
     - Two authors write them who never see SOAR's code, fixtures or failed cases.
     - Layout quota per family: 3 multi-sentence prose, 2 pipe tables (one with an empty corner cell), 2 whitespace-aligned tables, 1 tab table, 1 bulleted or numbered list, and 1 name-before-role form.
     - Two annotators freeze per-field gold answers.
   - **Arms,** all on production `f6d41bf`:
     - **A, host only.** Recall of headings, candidates and rule grammar. 0 model calls.
     - **B, gold replies through the host.** The false-hold rate on correct documents and the false-admit rate on twins. 0 model calls.
     - **C, live model replies scored against gold.** 3 samples per document under each of three conditions: the shipped settings, thinking off, and v21's prompt plus v20-style field definitions.
     - **D, the same replies through the host,** end to end.
     - **E, a bounded re-ask.** Where B passes and D fails, one re-ask giving the field, the code and the span. Run it on the twins too.
   - **Pre-registered rules:**
     - If B withholds 30% or more of correct documents in any layout stratum, the reader is the binding constraint, and the next build changes the reader, not the prompt.
     - If C's per-field accuracy differs by 10 points or more between conditions, fix the decoding settings or the reply interface first.
     - Adopt E only if it recovers at least 50% of the failures where the model erred first, with zero new admissions on twins.
   - Arm A also settles whether the handoff's excerpt-offer route is viable.
3. **Then change one lever per trial, in this order:**
   - the reading boundary (A1), with an "unsupported, ask the user" outcome;
   - the shared recovery policy (A2, B3);
   - per-purpose call settings and reasoning-token logging (A4, B3);
   - field-level diagnostics and user messages (A5).
4. **For the MVP itself (owner decisions):**
   - A cloud check or cloud writer on public and synthetic material. The reviewed mode must first verify its prepaid ledger outside test mode.
   - Binding consequential sentences to sources before export, with an independent checker.
   - Reconciling the Heavy floor with the jobs that proxies actually bring.
5. **Method from now on:**
   - a fixed held-out panel of 25 to 30 documents or more per comparison, with layout quotas and independent authors, never used for diagnosis;
   - paired comparisons on the same documents, with repeats;
   - coverage, delivered precision and false admissions reported separately;
   - a regression panel of earlier passes;
   - PLAN.md's trial-first rule.
6. **Preserve the pilot.** Ask Codex to push `pilot/executive-proxy-round-one` to origin after a privacy scan, and decide how it reaches main before the next build.

## 8. Decisions for the owner

- E5 is paused until you discuss it and a disposition is recorded.
- Whether to allow a cloud step: spending, and a new outside destination for public or synthetic material.
- Whether to change the writer loop's Heavy settings (thinking after a cut-off, the caps). These are currently "Not approved".
- Whether to keep E5's Heavy floor as it is, given the jobs proxies bring.
- How and when the pilot branch reaches main.

## 9. How this review was done, and its limits

**Method.**
- **First pass.** Seven read-only reviewers covered the decision route, the runtime, the research pipeline and writers, the failure records, the method, the raw runs and the design intent. A synthesizer ranked their findings.
- **Second pass.** Nine skeptics re-checked each claim against the code and the run records, and a completeness critic looked for gaps.
- **Offline replays.** These ran the production pilot code, with real zod, on the recorded v21 replies and on new generic documents.
- The passes changed no repository file, sent no endpoint request, and opened no grader key or sealed criterion.

**Limits.**
- The v21 model comparisons are single samples at temperature 1.
- The owner supplied no jobs, so every rate comes from proxy or synthetic tasks.
- Reasoning text is not recorded.
- The vendor route was audited only for the host-veto pattern.
- No cohort has measured main's current loop.
- No one has tested a cloud reader on the failing mapping stage.

## 10. Addendum: should a mature harness such as Pi be the core?

The owner asked this after reading the review. It was answered the same day from two further passes. Five read-only investigations covered the current facts on Pi, the alternatives and the published evidence, an inventory of SOAR's loop, a re-attribution of the recorded failures, and the project's own rules. Five checks then tried to break the draft answer: two re-read the outside sources, one re-counted the failure records, one tested Pi's loop against the broker rules, and one argued for adopting.

**Answer (`Proposed`).** Not now, and not as a fix for the recent failures. Keep the in-house loop as the core. Reopen the question on the triggers below, because the loop is weak on long jobs, and long jobs are the only ones the MVP counts.

### Why not now

**The recent failures are mostly not loop failures.** Of 68 failures in the weekly jobs, the matched comparison and the pilot route, 57 could not have been prevented by any change of loop core.

| Cause | Failures |
| --- | ---: |
| The pilot's host reader refused the document (in 13 the model's evidence was right) | 22 |
| The model wrote unsupported or wrong content, with nothing in the harness to blame (14 with the full source in view; 9 weekly jobs presumed, as they have no per-call record) | 23 |
| Errors induced by the current route's own added instructions, tool, reviewer or pipeline | 5 |
| Loop mechanics plausibly contributed | 11 |
| Outside the app, or the measure's own rules | 7 |

Only one of the 11 has positive evidence that better loop handling would have delivered it. The same kinds of content error appear when the local model writes in a single turn with no tools.

**SOAR's rules exclude what makes a harness mature.** Every request must reach the broker as finished bytes before it is sent, every attempt is a ledger row, replay is byte for byte, and compaction may not clear lineage. A harness's own retries, compaction and sessions would have to be switched off or rewritten. The coding pilot's borrowed loop (mini-swe-agent, September) needed exactly that. Its action format then failed on the local model (0 of 6), and its worker is still recorded as bypassing the broker.

**Pi's stable layer lacks the mechanics that matter here.** Read at version 1.7.0 (2026-11-27), from its repository (https://github.com/earendil-works/pi, MIT; formerly badlogic/pi-mono) and the npm registry's `@earendil-works` packages.
- The small embeddable loop (pi-agent-core, about 2,550 lines) has no retry, compaction, overflow handling, turn cap, stall or repetition detection, or persistence. It gives a host the hooks to build them.
- No Pi package continues a reply cut at the output cap, and none detects stalls or repeated actions.
- Retry, compaction and skills live in the coding-agent package, which keeps file-based sessions and has no storage adapter. The application framework (pi-durable) is labelled experimental.
- Pi has no permission system or sandbox, by design. That is neutral for SOAR, which must own that layer whatever the core.
- It released 24 times in three months. Breaking changes are listed in 9 of the model-API package's last 24 releases, patch releases included.

**The fit check.** Pi's loop can sit behind the broker if the host supplies the model call itself. Used that way it would replace between a few tens and about 150 lines of sequencing and fix none of the five loop weaknesses in the inventory. It would add about 80 packages to an app with 10 runtime dependencies, and it would need a new build, a new cohort and a moved source freeze.

### What is right in the question

- **The loop is thin where MVP-sized jobs live.** Of 22 loop mechanisms, 6 are present, 13 partial and 3 absent. In the records with long runs, loop-level stops lead. All 9 non-submissions in E2's 33 runs ended on one. In October's fair test, 6 of 14 local failures were budget or time exhaustion, and the cloud model itself ended 2 of 3 research runs at the 80-call cap.
- **The recent jobs could not have shown a loop problem.** Inputs were under 2 KB and the weekly jobs took 6 to 17 model calls. A counted job needs 15 or more actions or 30 minutes saved.
- **Tool design costs calls.** The write tools refuse the workspace path that the prompt points to (16 refusals in 24 runs). There is no plain file-read tool. In one run the 8 KiB cap on a tool result hid, from the model's own readback, the passage both graders rejected.
- **The harness system did produce a large share of the failures:** 27 of the 68. They came from task-specific host code layered on the loop (the host reader and the current route's additions), not from the loop core.

### Published evidence

It is mixed, mostly on coding tasks, and mostly from single runs.
- One controlled study with local Qwen models on vLLM found two harnesses within about 5 points of each other and a third up to 9 points behind. Across its models, a harness swap flipped about as many task outcomes as a rerun (Liu and Han, "What Does a Harness Buy? Tokens, Mostly", arXiv 2610.04433v2, a preprint).
- One benchmark of 274 general workflow tasks scored a local Qwen3.8-27B at 58 to 65 under five harnesses, and at 26 to 34 under two whose tools did not fit the model (Harness-Bench v2, arXiv 2605.27922v2).
- One ablation with a locally served 30B model scored 25.2% with planning and typed tools, against 13.6% without planning and 10.2% with a shell only (Fan et al., arXiv 2609.20804; SWE-bench Verified, one run per task).
- The only two figures found for stock Pi on a local Qwen of this class are unfavourable, and both come from weak sources. A fork's own README gives upstream Pi 0.539 against Claude Code's 0.730 on Terminal-Bench 2.1, without naming the Pi version. A third-party leaderboard that states no method gives Pi 63.2 against 86.8 and 94.0 on SWE-bench Verified.

Reading: fit to the model and a few specific behaviours decide the result. Maturity does not predict them.

### What to do instead

1. Take the decisions in section 8 first. None of them moves with the core.
2. Stop adding host-side readers and vetoes. Keep the staged routes in which the model does the reading, where they have results.
3. Make the loop changes the record supports, one per trial: record reasoning tokens; name the failing field in argument and check rejections; fix the workspace-path refusal and add a plain file-read tool.
4. Put two questions to the owner, with E2's fresh-task evidence. The first is a cap on reasoning tokens, or a thinking-off retry, after a cut reply. Thinking off after a cut-off was left "Not approved" when the owner chose "Fix first" on 2026-11-19 (BL-20261119-1555-owner-fix-writer-bugs-first). The second is a retry after a stall, which decision D4 excludes.
5. Park strict tool grammar and compaction. No recorded run has failed on either.

### Reopen the question if

- 25% or more of the first 20 or so Heavy-sized starts on the current build end on a loop-level stop (E2 had 9 of 33; E6 had 0 of 12);
- a cloud model through SOAR's own loop again ends at its call cap, so that E3's ceiling arm gets fewer than 2 of 3 accepted (the card already calls that a harness-limited round);
- jobs routinely need more than about 60 calls, or the loop is to become the research reader again for corpora of E3's size;
- upstream changes: pi-durable loses its experimental label, Pi continues cut replies, or a reproducible result shows stock Pi matching a minimal loop on a Qwen3.8-class model.

**The test that would settle it,** if a trigger fires: run a stock packaged harness outside the app, on the same endpoint and the same fresh Heavy-sized public or synthetic tasks, against SOAR's loop, with blind grading. It changes no SOAR code and resets no evidence. It needs the owner's go, fresh tasks and an idle endpoint.

### Limits of this addendum

- No experiment has varied the loop core. The answer is an inference from attribution, fit and outside evidence.
- The Pi facts were read from its own sources on 2026-11-29. Nothing was installed or run.
- How much of the content error is the model, and how much is the way the harness presents sources and instructions, is not determined.
- No controlled multi-harness study on document tasks with a local model was found.
