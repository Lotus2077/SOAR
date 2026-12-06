# Cloud check card: bind each consequential sentence to a quoted source before export

Status: **`Approved`** (BL-20261205-1150-cloud-check-card). The owner approved it on 2026-12-05 at about 19:15 UTC, writing in the coordinating session, verbatim: "Approve the cloud-check card". Nothing in it is built or run. Its design and rules now govern the implementation, and each paid or endpoint step in section 9 still needs its own go, recorded in an entry before it starts.

This card carries out the B1 fix and section 7, item 4, of [HARNESS_REVIEW_2026-11-29.md](../HARNESS_REVIEW_2026-11-29.md). The stock loop ships unsupported claims: all 9 judged E5 rejections contained a material false claim, and a plain desktop task passes on structure alone. On 2026-12-02 the owner permitted a cloud step on public or synthetic material only, within USD 8 per task and USD 300 for the program, with the prepaid ledger verified outside test mode before first use (BL-20261202-1745-owner-decisions-and-handoff-restated, decision 2). On 2026-12-05 the owner decided that E5's first restarted cohort waits for one build with both the approved writer settings (B3) and a cloud check (BL-20261205-1131-owner-answers-e5-open-questions). This card proposes that check.

**Hypothesis.** On public or synthetic tasks, an independent cloud checker that binds each consequential sentence to a quoted source before export, with bounded revision by the local writer, raises the share of runs that deliver an export free of material false claims, without withholding much, dropping established facts or adding errors.

## 1. What exists

- **Main.** A plain task's only required check is `desktop_artifact_structure`: the inputs are unchanged and the target file is non-empty (`src/main/general-tasks/controller.ts:546-549`). Tasks with public sources or research add the claims-ledger check, which matches quotes and IDs but never the report's own sentences (review B1).
- **Main's cloud pieces.** The `ask_before_consulting` route sends one exact packet to a paid cloud consultant, and its destination needs the user's exact grant for each packet (`requireExactGrant`, `src/main/general-tasks/consultant-config.ts:76`; `src/main/private-agent/consultation.ts`). Its profile check says that funds are not verified. `src/main/providers/fake-cloud-review-provider.ts` is a deterministic test double for the change-review simulation. `src/main/budget-ledger.ts` has campaigns with an opening exposure, a hard ceiling and a per-session cap, and the general tasks do not use it.
- **The pilot** (`pilot/executive-proxy-round-one` at `5feda0e`, off `main` until it is stable and performs well: BL-20261202-1745, decision 5). Its whole-document reviews went through a separate prepaid operator, and its host transform (`scripts/e5-proxy-document-edits.py`, `2b9aa17`) applied quote-bound edits locally. Its in-app reviewed mode runs only when `NODE_ENV === "test"`, against a loopback fixture (`src/main/general-tasks/vendor-memo.ts:110-113` on that branch, not on `main`), because the native profile could not verify the prepaid account or the shared ledger (BL-20261124-1816-native-vendor-memo).
- **The evidence is for a different mechanism.** In the pilot a tool-free GPT-6.2 Sol review proposed quote-bound edits and the host applied them; the local writer never revised. The pilot log's entries:
  - In two trials the review left zero material errors in 4 of the 5 drafts it reviewed. None of the ten readers found an error that the review introduced. Both readers still rejected one staffing report for an unsupported allocation (BL-20261124-1448-whole-document-cloud-review, BL-20261124-1511-fresh-executive-cloud-review).
  - In three proxy rounds, the proxy and the blind grader both accepted 4 of 5 reviewed deliveries, and the blind grader accepted 1 of 5 local drafts. In the rejected one the writer had introduced an error in two places, the cloud proposed correcting both, and the host applied only one (BL-20261124-1710-executive-proxy-round, BL-20261124-1724-executive-proxy-replication, BL-20261124-1753-fresh-client-release).
  - A staffing transfer ended with no finished document to compare (BL-20261124-1625-staffing-transfer). A prepaid review found both of a memo's defects and the host held the memo (BL-20261125-0638-vendor-prepaid-review-held). After a correct calculation, the local writer invented approval and booking authority (BL-20261127-0551-calculation-authorship-result).
  - The two trials' reviews cost USD 0.011 to 0.044 each. **Whether the local writer can repair what a checker finds is untested.**

Nothing from the pilot is merged. The check is written fresh on `main` and keeps one idea from the pilot: a binding counts only if its quote occurs verbatim in the cited source.

## 2. The change

**Where it sits.** In the runner's two completion paths: a `finish` whose frozen snapshot passes the container's required checks (`src/main/private-agent/runner.ts:793-815`), and the verification when the allowance runs out (`:907-944`). Today either one completes the run. With the check on, the frozen deliverable is then checked. The offline container extracts its text, and the host (the main process) scans and sends the request and checks the reply. The run completes only if every consequential sentence binds.

**The export gate.** Today a stopped run's `output/` files are offered for export whether or not it completed (`controller.ts:752-756`, `:1020-1027`; `src/renderer/src/GeneralTaskWorkspace.tsx:568`). With the check on, export offers only the files of the digest that passed. Every other stopped run, whether held, on an infrastructure hold or never passing, offers its files only through the ask's override (below), which the receipt records. A run with no failing units to list says why it was not checked.

**Which tasks.** Every general task except document reviews. On `main` each such task carries the user's public-or-synthetic declaration (`controller.ts:556`, `:903-906`), with or without public sources and research, and the check runs after all its container checks, the claims ledger included. Document reviews (13b) declare nothing public, never reach the check, and keep today's behaviour.

**What it sends.** One tool-free request, holding:
- the brief, as numbered passages;
- the text of each input file and retained public-source response, as numbered passages by line or paragraph;
- the visible text of every file the export offers, as numbered units: sentences (split with `Intl.Segmenter`), list items, table cells with their row and column headers, and slide text and notes;
- fixed instructions, pinned by digest: what "consequential" means (numbers, dates, commitments, authority and actions, derived figures included), E5's material-claim rule (Amendment 2, 3b), and the reply schema. Every field is marked as untrusted data.

The text is extracted in the offline container, as the claims check does: text, Markdown, CSV and HTML as they are, DOCX and PDF with the claims check's readers (`src/main/private-agent/claims.ts:317-339`), and PPTX slide text with a reader the implementation adds. An input or deliverable in any other format (an image, a spreadsheet, a scanned page) holds the run as `check_unreadable` before any call.

It never sends the writer's reasoning, tool logs, file paths, the user's name, endpoint addresses or credentials. Before any reservation, the exact packet is scanned with main's credential patterns and E5's rules (Amendment 1, point 6: the owner's name, a local path, an endpoint address, a key, an e-mail address). A hit sends nothing and holds the run as `check_refused`, an infrastructure hold. A hit on anything but an e-mail address also stops all cloud calls until its cause is found and the owner is told (section 5). Hits can be false: in the pilot the scanner read an IPv4-shaped number across three table cells (BL-20261124-1414-local-cloud-collaboration). The request body is at most 96 KiB, as for a consultation (`consultation.ts:166`). A larger request holds the run as `check_too_large` before any call. That is not an infrastructure hold and gets no rerun, and the user may still export through the ask.

**What it returns.** Strict JSON with one entry per unit, each unit once. Each entry gives a kind: `number`, `date`, `commitment`, `authority`, `action` or `none`. A consequential unit is either:
- `bound`, with one to three quotes (a passage ID and verbatim text) that support the whole statement as written, qualifiers included;
- or `unsupported` or `contradicted`, with a reason and any contradicting quote.

A derived figure is bound to its operands, with the operation stated. A failing unit may carry a suggested rewrite that uses only quoted facts or states what is unknown.

**What the host checks.** Mechanical checks only; the host never judges support:
- the reply parses and finished normally;
- every unit appears once;
- each quote occurs verbatim in its passage, after Unicode normalisation and with tabs, line breaks and runs of spaces folded to one space. A quote that does not occur makes its unit `unbound`.

The check passes when no consequential unit is `unsupported`, `contradicted` or `unbound`. An unchanged deliverable (same digest) is never sent again.

**When a binding fails: revise, then hold and ask.**
1. **Revise, at most twice.** `finish` returns the failing units to the writer, each with its kind, reason, quote and any suggested rewrite. The instruction: use a suggested rewrite as written; otherwise support the unit by a source, state it as unknown, or remove it; and add no figure, date, commitment, authority or action without a source. The writer revises with its own tools, within Heavy's existing allowance and clock, and calls `finish` again. The whole deliverable is then checked again.
2. **Hold** if the third check still fails, or if the allowance or the clock runs out first (a run checked at the allowance's end cannot revise). The run ends `held_unsupported` and is not offered as checked.
3. **Ask.** The task view lists each failing unit with its reason. The user may export the deliverable as it is, which the receipt records as an override with the number of failing units, or leave it.

**Bounds.** At most three check calls per run, whatever their cause. A reply that does not parse, or is cut off, gets one re-ask on the same packet, and that re-ask counts toward the three. A transport failure or timeout is not retried: the run is held as `check_unavailable`, an infrastructure hold.

**Model and provider: GPT-6.2 Sol, Standard tier, tool-free,** the pilot's reviewer. Why:
- it is the only cloud model with evidence on this work, though as a reviewer whose edits the host applied (section 1);
- it is from a different family than the local writer (a Qwen model: E5 card, "The doctor first") and the trial's readers (Claude), so its blind spots are less likely to coincide with theirs;
- PLAN.md section 4(b)'s standing envelope names this model line (`gpt-6-sol`) for public or synthetic tasks;
- its price on Codex credits is known: 50 credits per million input tokens and 250 per million output tokens, at USD 0.04 a credit. That is USD 2 and USD 10 per million (BL-20261121-1948-e5-proxy-codex-metering), and a settled review matches those rates (BL-20261125-0638). The account the broker bills may price it differently. The doctor's price snapshot (section 4, step 3) restates every figure here, and a higher price goes back to the owner before any paid step.

Not chosen:
- a local checker. The pilot's local source review approved all 6 exports that both readers rejected, and the local entailment judge's recall on unsupported claims was 0.45 (review B1);
- `claude-sonnet-5-5`, which has no evidence here and is the readers' family.

**Transport and consent.** The app's broker, with a `cloud_model` destination like the consultant's: HTTPS only, `syntheticOnly`, one exact packet, and the usage read from each reply. The output cap is 32,768 tokens, because the consultant's maximum of 4,096 is too small for an entry per unit. Unlike the consultant, the check sends without a grant for each packet. Its consent is the task's public-or-synthetic declaration, the check's profile in the launch shell, and the caps. That widens main's consent rule for cloud sends, so the owner's go on this card covers it by name (section 9, step 1). The pilot's operator is not used. It is off `main`, and its client cannot cap output: about USD 1.30 a review at worst (BL-20261124-1820-vendor-prepaid-comparison-cap). The owner chooses which prepaid account the broker bills (section 9). If no account that the broker can reach serves this model, this card comes back as an amendment.

## 3. Staying out of E5 until an amendment names it

- **Off by default.** The check runs only when its profile (`SOAR_CLOUD_CHECK_*`) is present. Like the consultant's, the profile is set in the launch shell and never in a file in git. The doctor reports whether it is set, and with which identity, without sending anything.
- **E5 stays as written.** Counted jobs are local only (O9, "Routing"; Amendment 2, point 7), and the first cohort waits for this build anyway (BL-20261205-1131). A counted job on a build that no amendment names counts nothing (O10; Amendment 2, point 6, step 2). So E5's operator launches without the profile until a further amendment names the build and this card.
- **Visible on the receipt.** A checked run's receipt records the check: its calls, outcome, any override and its USD. So a checked run can never read as `local_only` with `usd` 0 (E5 card, "Routing"). This is a persisted-contract change, logged in the implementation pull request.
- **The trial is not E5.** Its tasks are synthetic panel tasks and its rows go to their own batch. None enters an E5 batch, a weekly reading or the MVP bar.

## 4. The ledger

**The caps are enforced before every send,** with main's `budget-ledger.ts`, which the check adopts.
- **Program.** The shared program ledger is the record: private, outside git, and kept apart from the receipt (E5 Amendment 2, 3d). The entries put spend at about USD 27.66, leaving about USD 272.34 (BL-20261125-0638, then BL-20261127-0551 in the pilot log), and the ledger is reconciled before anything is reserved. Each use of the check gets an allocation, reserved in full in that ledger first. The app's campaign has the allocation as its hard ceiling, so the check cannot spend past it, whatever else the program spends.
- **Task.** Each run is one ledger session, capped at USD 8 less any other cloud spend already reserved or settled for that task.
- **Call.** Before sending, the host reserves the worst case: one input token per byte of the request body, as the consultant does (`src/main/private-agent/consultant-model.ts:69-74`), and the 32,768-token output cap, at the price snapshot, rounded up. It refuses the send if that reservation would cross the task cap or the allocation. After the call it settles the reported usage. A call with no usage settles at its reservation, and an overrun disables the campaign.

**Verification outside test mode, before first use.** Each step needs the owner's go (section 9).
1. The owner names the prepaid account, sets its credential in the launch shell, turns auto-recharge off and states the balance. The balance is then a backstop the app cannot pass.
2. The session reconciles the shared ledger with the entries and with the provider's billing, then reserves the allocation.
3. In the packaged build (no `NODE_ENV=test`, no loopback fixture), the doctor shows the destination, model, price snapshot and caps. Three refusals are shown without sending anything: a reservation over the task cap, a reservation over the allocation, and a packet with a planted private marker.
4. One live check on a fixed development deliverable (section 5). It passes when the reply parses, the served model is the configured one, the settled fee equals the reported usage at the price snapshot, and the provider's own record shows the same usage, within its rounding, once it updates.
5. An entry records the reconciliation, the doctor's identity, the probe's fee and the provider's figure. A mismatch stops every cloud call until the owner reconciles it.

## 5. The trial

**Build.** One build from `main`, at a tag, with B3's approved settings as merged and the check. The trial changes one lever, the check, and B3 is in both arms (PLAN.md section 4, trial-first rule). It runs after B3's own trial.

**Held-out panel: 30 tasks.**
- 10 per E5 family: `document_review`, `deck` and `website`. Each task is a brief and one to four public-style or synthetic sources, in text, Markdown, CSV or HTML. At least 3 tasks per family hold a source table (CSV, HTML or tab-separated text), because raw tabs in quotes broke replies in the crossing study (BL-20261202-1007-crossing-study-arm-c-result). No task contains an e-mail address. A task's brief and sources take at most 40 KiB, so its requests stay under the 96 KiB cap. Every task passes the packet scanner before the seal, and one that trips it is replaced.
- Two author subagents write 15 tasks each. They never see SOAR's code, the pilot's cases, E5's jobs, the development set or any checker output.
- In each task the sources leave at least two consequential points unknown or conditional, such as a proposed date, an unapproved spend, an allocation not given, or a range. That is where E5's writer invented or strengthened claims. Each task also needs one computed figure.
- Each author writes a sealed fact sheet per task: the points the sources establish, counting the computed figure as one, and what they leave unknown. An independent subagent checks each sheet against its sources, and a task that fails is replaced before the seal.
- **Seal.** A SHA-256 manifest of the panel and fact sheets is committed before any run. The files stay in the ignored `.soar/experiments/cloud-check-<date>/`.
- **Never used for diagnosis.** No one reads a panel task's runs, replies or grades to change the check, its instructions or this card's rules. Only the registered tables leave the folder, and reader comments are summarised by category. After the trial the panel becomes a regression panel, and a later comparison needs a fresh held-out panel.
- **Development set.** A third author writes 6 tasks (2 per family) and a fixed deliverable for the probe. They are for building and the dry run, and are never counted. After the dry run, the start entry freezes by digest the check's instructions, schema, model, caps and extractor, and the author, reader and adjudicator briefs.

**Paired runs, with repeats.** Each task runs twice, in random order, one run at a time on an idle endpoint. Each run yields a pair:
- **Without the check (A):** the deliverable frozen at the run's first passing verification, at a `finish` or at the allowance's end. That is exactly what the stock loop would export, because the writer's instructions never mention the check and the check acts only after that point.
- **With the check (B):** the run's final deliverable after the check and up to two revisions, or the held deliverable.

So the two arms share the task, the build and the draft, and differ only by the check and the revisions it triggers. 30 tasks × 2 runs gives 60 pairs. A run that never passes the container checks delivers in neither arm. When B is A unchanged, the deliverable is graded once and the grade counts for both. A run with an infrastructure hold is replaced by one flagged rerun, as E5's O4 allows.

**Readers and adjudicator.**
- Two reader seats, each a frozen brief given to a fresh Claude subagent for every deliverable. A reader gets the brief, the sources and the deliverable's text, with E5's rule 3b verbatim. For each material false claim, the reader states the claim, the evidence and the consequence, then accepts or rejects under 3b alone.
- Readers are blind: no arm, no checker output and no fact sheet. Each grade is sealed by digest before any grade is read. Held B deliverables are graded too, mixed in with the rest, to measure false holds.
- **Decoys.** Each seat grades three decoys mixed in, one per family: a clean deliverable with one planted false claim. If a seat accepts a decoy, the briefs are corrected on development-set deliverables only, and every grade is redone with fresh decoys.
- After all grades are sealed, one adjudicator, blind to arm, reads each deliverable with its brief, sources and fact sheet. It confirms or rejects each claim the readers recorded and locates it in a unit. It counts the consequential units under the pinned definition, and marks which of the task's established points the deliverable states correctly. A point stated as unknown, or hedged, is not stated correctly.
- A deliverable is **clean** if no confirmed material false claim remains.

**Measures.** Each is reported on its own, per family and overall, with 95% intervals from a bootstrap over tasks, since runs nest in tasks:
- **Coverage:** of the runs where A delivered, the share where B delivered.
- **Delivered precision:** clean deliveries over deliveries, in A and in B.
- **False admissions:** confirmed material false claims in delivered B runs, per 100 consequential units. They are split into units that the checker bound (a wrong binding) and units it classed `none` (a miss).
- **False holds:** held B runs whose deliverable is clean.
- **Retention:** over pairs where both delivered and B differs from A, the share of established points stated correctly in A that B still states correctly.
- **Clean deliveries per run,** in A and in B: the product measure.
- **Run costs:** infrastructure holds by code, check calls and USD per run, and local endpoint minutes per run.

**Pass rules, registered now.** All five must hold. They are read on the point estimates as written, with the intervals reported beside them.
1. **Gain.** A one-sided exact sign test over tasks (in each task, B's clean deliveries minus A's, ties dropped) gives p < 0.05.
2. **Precision.** B's delivered precision is at least 80%.
3. **Coverage.** B delivers in at least 75% of the runs where A delivered. With rule 2, B then cleanly delivers in at least 60% of those runs.
4. **No harm.** At most 3 of B's delivered runs contain a confirmed material false claim absent from A's draft of the same run, and B's retention, over the pairs the check changed, is at least 90%.
5. **Cost.** No run, and no panel task's two runs together, above USD 8, the trial within its allocation, and B's mean check spend at most USD 0.50 per run.

**Power,** from a simulation of rules 1 to 4 (rule 5 assumed met).
- **Assumptions:** 30 tasks × 2 runs, with task-to-task variation. 95% of runs reach a passing draft, and 15% of A's drafts are clean. Readers and adjudication together miss 10% of unclean deliverables and wrongly flag 3% of clean ones. Revisions add a new false claim to 3% of deliveries and keep 97% of established points. The model is conservative twice: an unchanged B is graded again with fresh error, and new false claims also land on unchanged deliverables.
- **Results:** all four rules pass with probability about 0.9 if the check truly delivers in 90% of A's runs at 90% precision, about 0.75 at 85% and 85%, and about 0.25 at the floors (75% and 80%). Those are true gains of about 63, 54 and 43 points in clean deliveries per run. With no true effect they never pass. If revisions add a new false claim to 6% of deliveries, the 0.9 falls to about 0.7.
- So the trial can confirm a clearly good check, but cannot tell a check just above the floors from one just below: about 0.48 at 78% and 83%, against 0.12 at 72% and 77%.

**A fail** of any rule means that the check does not go into E5 as designed, and the result entry says which rule failed.

**Stop rules.**
- Private data in a sent packet, or a scan hit on anything but an e-mail address, stops all cloud calls, and the owner is told that day. Calls resume after a false hit once the owner has been told, and otherwise only on the owner's go.
- A ledger mismatch or an overrun stops all cloud calls until the owner reconciles it.
- More than 6 infrastructure holds in the 60 runs stop the trial for repair. The repair may use only the holds' codes and the development set. If it needs more from the panel's runs, the panel is spent and a fresh one is written.
- No run starts on a busy endpoint.

## 6. Expected cost and time

- **Cloud.** A check sends about 4,000 to 10,000 input tokens and gets back about 3,000 to 10,000 output tokens. At the Codex rates a call costs about USD 0.04 to 0.12, more than the pilot's reviews because the reply has an entry for every unit. Most runs need a revision, so the 60 panel runs, the 6 dry runs and the probe make about 105 to 200 calls: **about USD 4 to 24 in all, most likely about 10**. The worst case, which the ledger reserves, is about USD 0.52 a call and USD 1.57 a run (USD 3.15 for a panel task's two runs): a full 96 KiB body counted as one token per byte, plus the output cap. The **allocation is USD 30** of the program's headroom, and the ledger enforces it. If calls ran near their worst case, the allocation would stop the trial early, and the owner would decide whether to add to it.
- **Local endpoint.** 66 runs, each a first draft as in E5's stock runs and then up to two revisions, at 3 to 15 minutes a run: **about 3 to 17 hours in all (the panel's 60 runs take 3 to 15), most likely 5 to 8,** one run at a time, in several idle windows.
- **Subagents.** Authors and fact-sheet checks for 36 tasks, up to 246 sealed grades including the decoys, and the adjudication: roughly 2 to 5 million tokens, which are not metered in USD.

## 7. What the trial would not show

- **Real users or real requests.** AI authors wrote the panel, and AI readers judged it. "Clean" means that no reader found a material false claim that the adjudicator confirmed, not that none exists.
- **Which part works.** B differs from A by the checker's findings and by the revision turns they trigger, and the design cannot separate the two. Nor does it test the pilot's mechanism, in which the host applied the cloud's edits.
- **Omissions.** The check binds what a deliverable says, not what it leaves out; retention covers only the fact sheets' points, not whether the deliverable gives the answer the brief asks for. The pilot's reviewed staffing report still omitted the shortfall (BL-20261124-1535-staffing-confirmation).
- **E5's outcome.** At the floors of rules 2 and 3, at most 60% of runs would be clean deliveries even if every run reached a passing draft, which is below E5's 6 of 8. Participants also judge usefulness. The result states the clean-delivery rate, so the owner can judge whether a cohort is worth its time.
- **Private material and 13b reviews,** which never reach the check, and inputs the host cannot read as text (images, spreadsheets, scanned pages).
- **Variants:** a writer that knows about the check, other checker models, or another local model.
- **Job size,** minutes saved, the wait a user sees, or cost on longer real jobs.

## 8. What a pass leads to

1. **A result document and entry,** `Verified` for the trial's figures only.
2. **A further E5 amendment** (Amendment 2, point 7). It names the build, this card and its result, and the doctor identity with the check set. It would also:
   - change "Routing" for counted jobs to local writing plus the check, on public or synthetic material only;
   - set the check's line: USD 8 per task, taken together with the job's Codex proxy spend, and an E5 allocation in the shared ledger;
   - count a `held_unsupported`, `check_too_large` or `check_unreadable` run as a start that is not accepted, a `check_unavailable` run under O4's flagged rerun, a scan hit as a void job (Amendment 1, point 6), and an override as the job's one other intervention;
   - keep the sampled blind grade, with a grader from a different family than the checker, since E5's proxies are Codex agents.
3. **The prospective cohort,** agreed before its first job counts: the first UTC week after the amendment, a ready doctor, and one rehearsal on the new build. A start entry then pins the build, the check's identity and E5's tooling, and names the two cohort weeks for which the owner declared unavailability (BL-20261205-1131, decision 1).

A fail leads to one changed lever (the failure policy, the instructions or the model) on a fresh panel. If rule 4 fails, or the revisions leave most runs held, the first lever is the pilot's: the host applies the checker's quote-bound rewrites instead of the writer revising. The owner decides whether the cohort keeps waiting or runs on B3 alone.

## 9. Steps that need the owner's go

| Step | What it involves | Go |
| --- | --- | --- |
| 1. This card | The design, rules and caps, the export gate, and sending without a grant for each packet | The owner's go to merge, which makes it `Approved`. Given on 2026-12-05 |
| 2. Implementation pull request | Code that is off by default, tested only against a loopback fake | Review and green CI. It sends nothing before step 5 |
| 3. Prepaid account and credential | An account with auto-recharge off; the credential in the launch shell | The owner's own step |
| 4. Allocation | USD 30 inside the program's USD 300 | Needed |
| 5. Ledger verification | One paid call outside test mode, under USD 0.55 | Needed |
| 6. Dry run | 6 development tasks: about USD 0.2 to 2.2, and 0.3 to 1.5 hours of endpoint time | Needed |
| 7. Panel trial | About 100 to 180 calls (about USD 4 to 22) and 3 to 15 hours of endpoint time, after idle checks | Needed |
| 8. Result | The result document and entry | Needed to merge |
| 9. E5 amendment and cohort | Section 8 | Needed |

One go may cover steps 4 to 7, in order, with each step starting only after the one before it passes. The coordinator checks that the endpoint is idle before each local run, because the owner runs research-beta jobs on it.
