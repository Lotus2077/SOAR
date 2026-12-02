# Same-document crossing study of the v21 calculated route

Status: **`Approved`**, with Phase 2 amended to arm C only (section 10). The Phase 1 result is `Verified` (BL-20261201-1557-crossing-study-procedure). Phase 2 ran on 2026-12-02 after an idle check, and its result is in [crossing-study-2026-12-01-arm-c-result.md](crossing-study-2026-12-01-arm-c-result.md) (BL-20261202-1007-crossing-study-arm-c-result). The owner approved Phase 1, which is offline, on 2026-12-01, and Phase 2 on 2026-12-02.

This study carries out step 2 of [HARNESS_REVIEW_2026-11-29.md](../HARNESS_REVIEW_2026-11-29.md) section 7. It asks which of three things limits delivery on the pilot's calculated-decision route:
- the host's reader (its recall);
- the local model's accuracy;
- the recovery policy.

It runs before anyone writes more route code.

## 1. Code under test

- **Source.** The measured v21 source `f6d41bf`, on the local branch `pilot/executive-proxy-round-one`. It is extracted read-only with `git archive f6d41bf` into the ignored study folder. The pilot branch and its worktree are never checked out, modified, committed to or pushed.
- **Production entry points, run unchanged:**
  - `decision-source-spans.ts`: `sourceSentences`, `roleHeadings`, `verifyDecisionFacts`;
  - `span-decision.ts`: `buildSpanMapping`, `parseSpanMapping`, `buildSentenceRepair`, `buildSpanSelection`, `renderSpanSelection`;
  - `research-sentence-rules.ts`: `verifyResearchRuleIds`;
  - `calculation-writing.ts`: `CalculationWriting` at version 21, and `calculationSource`;
  - `calculated-decision.ts`: `calculateDecision`.
- **Instrumentation copy.** Arms A and E need values that the production functions keep internal: the field candidates, the heading test, the table splitter, each rule role's proof and each failing field. A second extraction adds `export` keywords and appended read-only functions to `decision-source-spans.ts` and `research-sentence-rules.ts`, and changes nothing else. A diff against the first extraction confirms that. Arms B and D take their outcomes only from the unmodified extraction; arm B also runs the copy on the same replies, as a consistency check.

## 2. Panel

- **Size.** 30 documents, 10 per family, each with a matched swap twin: 60 documents.
  - Purchasing: two supplier offers for one order.
  - Staffing: two lanes sharing float blocks.
  - Research: two groups under a gain rule.
- **Layout quota per family:** 3 multi-sentence prose documents; 2 pipe tables, one with an empty corner cell; 2 whitespace-aligned tables; 1 tab table; 1 bulleted or numbered list; 1 name-before-role or named-desk form.
- **Twins.** Each twin is its original with 1 to 3 exact text replacements. Per family, 4 twins swap a value, 3 a role and 3 a unit. At least half of each author's twins change the decision.
- **Planned decisions for the originals:**
  - purchasing: 4 first offer, 4 second offer, 2 neither;
  - staffing: 4 covered, 6 not covered;
  - research: 4 advance, 4 hold, 2 insufficient.
- **Authors.** Two author subagents, X and Y, write 15 documents each, with their twins.
  - Each author covers every layout and half of each family's slots.
  - They receive only the public task shapes and the arithmetic conventions (digests in section 9).
  - They see no SOAR code, fixtures, tests, failed cases or control banks, and are told to use no tools.
  - Each also returns an intended answer (an author key), used only for adjudication.
- **The request.** One fixed brief per family is the user's request in every run (section 9).
- **Derived values.** Four documents state one input only in a form that needs arithmetic: a price per item beside the pack size (cp03, cp06t), a pack size in dozens (cp09t), and float time in hours beside the block length (cs03t). Their gold holds the value the conventions need and marks the field as derived. They stay in every arm. Rule 1 is applied as registered, and is also reported without them as a sensitivity check. This was fixed before the seal and before any arm ran.

## 3. Gold

- **Annotators.** Two annotator subagents independently annotate all 60 documents from the numbered-sentence view that the model receives. They see no author key, no host output and not each other's work.
- **Per field:**
  - the gold sentence IDs;
  - an exact quote containing the value and its unit words;
  - the value in calculator units, and the unit;
  - the side: first or second.
- **Per document:**
  - each side's distinctive name and its naming sentence, or none;
  - for research, the sentence IDs that state each rule role: sample floor, direction, advance and hold;
  - the operating passages: the sentences that state authority, conditions or next steps;
  - the required action. For research, sample sufficiency and the operating action are recorded separately.
- **Adjudication.**
  - Agreed items stand.
  - Each disagreement is resolved against the text, with the author key as tiebreaker, and listed with its reason.
  - The calculator's outputs come from the gold operands through production `calculateDecision`. They must agree with the required action and the author key, or the item is adjudicated again.
- **Seal.** A SHA-256 manifest over the 60 documents and the gold is committed to this pull request before any arm runs. The documents and the gold stay in the ignored folder.

## 4. Arms

Terms used by every arm:
- **Positive.** A document with its own gold.
- **Negative.** A twin with its partner's gold replies. Both directions count: 60 negatives.
- **Delivered.** The mapping and the selection are accepted and an answer is rendered.
- **Correct.** The verified operands and the calculator's decision equal the gold, and the labels bind the gold sides.
- **False admit.** A delivered answer that is not correct.
- **Coverage** is delivered over trials. **Delivered precision** is correct over delivered.

**A. The host alone.** 0 model calls. Per document:
- **Heading recall.** The host finds one name for each side (its `uniqueHeading` test) and binds it to the gold side.
- **Unique-correct-candidate recall, per field.** Every host candidate for the field has one value and unit, that value is the gold value, and one candidate lies in a gold sentence.
- **Rule-grammar recall,** for research. The host proves a gold sentence for each rule role, and `verifyResearchRuleIds` on the gold IDs returns the gold floor and threshold.
- **Table recall.** The share of gold value sentences in table layouts that the host splits into cells. This bears on the handoff's excerpt-offer proposal.

**B. Gold replies through the production host.** 0 model calls.
- The gold mapping reply cites each field's first gold sentence with the gold quote, and the gold rule IDs.
- If the host asks for the research one-sentence repair, the reply is that role's next gold ID, or a hold if there is none.
- The gold selection reply gives the gold names on their naming sentences (null where the source has none), the operating passages, and `stated` or `unstated`.
- Measures: the false-hold rate on positives and the false-admit rate on negatives, each by stage and code. A whole-sentence-quote variant is reported as a robustness check only.

**C. Live model replies, scored against the gold.** 3 samples per document under each of three conditions: 540 mapping calls.
- **C1, shipped.** v21's `buildSpanMapping` through the model layer's own `requestBody`, under the desktop heavy profile: thinking medium, temperature 1, top_p 0.95, top_k 20, an 8,192-token cap, and the desktop's streaming and cache settings.
- **C2, thinking off.** The same packet and cap with the model layer's `thinking: "disabled"` override. That override also leaves sampling at the server's defaults.
- **C3, v20 definitions.** C1 with v20's per-field definitions appended to the system message: the v20 packets' field sentences and `passageRoles`, from `8f1aafc` and `6b912f7`. The appended text is fixed by its digest (section 9).
- **Scoring a field.** It is correct when the reply ends with `stop` and parses, the cited sentence is a gold sentence for that field, and the quote occurs in it and contains the gold value text. A research rule role is correct when its ID is a gold ID.
- Null, invalid and truncated replies score every field wrong, and are also counted separately.
- **Primary measure:** per-field accuracy over the mapping fields, on documents where B delivers.

**D. The same replies through the production host, end to end.**
- Each C reply goes through `CalculationWriting` at version 21, as the desktop runs it.
- A research repair request triggers the shipped one-sentence repair call under the same condition.
- An accepted mapping triggers the selection call with the host's verified data, as in production. Label accuracy is reported on those calls.
- **First attempt** means without the repair; **shipped** includes it.

**E. One bounded re-ask,** under C1 only.
- It applies to each document and sample where B delivers and D's first attempt fails.
- The model gets one re-ask in the same conversation: its own reply, then a message that names each failing field with the host's code and the offending span (the cited sentence ID and quote, rule ID or label).
- It never gives the host's candidate or any gold.
- The failing fields come from the instrumentation copy, which checks each field on its own in the production order.
- If the re-asked mapping is accepted, the selection call follows as in D. A task gets at most one re-ask. E runs on twins as on originals.

## 5. Measures and strata

- Each arm reports coverage, delivered precision and false admits: overall, per family and per layout stratum, for originals and twins. First attempts are scored separately from any repair or re-ask.
- **Strata.** The six layouts, pooled over the three families, originals and twins together:

  | Stratum | Positives |
  | --- | --- |
  | Prose | 18 |
  | Pipe tables | 12 |
  | Whitespace tables | 12 |
  | Tab tables | 6 |
  | Lists | 6 |
  | Named forms | 6 |

- **Intervals.** Wilson 95% intervals for rates. In C the document, not the sample, is the unit of any interval.

## 6. Pre-registered decision rules

1. **Reader.** If B withholds 30% or more of positives in any stratum, the reader binds. The next build changes the reader, not the prompt.
2. **Decoding or interface.** If C's per-field accuracy on documents where B delivers differs by 10 points or more between any two conditions, fix the decoding settings or the reply interface first.
3. **Recovery.** Adopt E only if it recovers at least 50% of model-first failures with zero new false admissions on twins. A model-first failure is a C1 task where B delivers and D's first attempt fails.

How they are read:
- The rules apply to the point estimates as written. Intervals and per-family splits are reported beside them, and a figure from fewer than 10 trials is marked small.
- Rule 1 is read after Phase 1. Phase 2 runs even if rule 1 fires, because rules 2 and 3 answer separate questions on the documents B can deliver.

## 7. Phases and gates

- **Phase 1, offline, 0 model calls:**
  - this procedure;
  - the panel and the gold, sealed;
  - arms A and B;
  - the harness for C to E, tested only against a loopback fake and in a dry run that records request digests.
- **Phase 2, after the go:** arms C to E, the decision rules and a results entry. Amendment 1 (section 10) reduces it to arm C on `f6d41bf`.
  - It needs the owner's go for endpoint use, given on 2026-12-02 (section 10), and an endpoint checked idle first, since the owner runs research-beta jobs on it.
  - C2, the thinking-off condition, needs the owner's explicit confirmation as well (the review's sections 7.2 and A4). The owner's "Fix first" decision of 2026-11-19 left thinking off after a cut-off "Not approved" (BL-20261119-1555-owner-fix-writer-bugs-first). The owner confirmed C2 on 2026-12-02 as a measurement condition only (section 10).
  - It costs zero provider fees. No cloud arm runs without the owner's approval.
  - **Expected load, as registered before amendment 1:** 540 mapping calls, about 150 to 300 selection calls, the research repairs, and about 100 to 200 re-asks. At the v21 runs' 12 to 28 seconds per call, that is about 2.6 to 8 hours on one connection (corrected after review; it first read 3 to 5).
- **Transport.** The harness posts headless, as the E0 extractor fixture does. `loadConfig()` reads the endpoint, which is never printed or written. The desktop window is never opened.

## 8. What this can and cannot show

- **It can** locate the binding constraint for v21 on independently written, layout-stratified documents of the calculators' exact two-option shape.
- **It cannot** measure real users, real requests or routing fit: AI authors wrote the panel.
- It uses one local model and 3 samples per condition.
- It does not evaluate the vendor-memo route, the stock E5 loop or any cloud step.
- A pass here earns no qualification or weekly credit.
- **Storage.** The panel, gold, raw replies and scores stay in the ignored `.soar/experiments/crossing-study-20261201/`. No gold, raw trace, local path or endpoint address is committed, and a privacy scan runs before every push.

## 9. Fixed inputs and digests

- **Briefs given to the route:**
  - purchasing: "Compare the two supplier offers in the attached source for this order and recommend which one to place, with the cash due at placement."
  - staffing: "Check whether the proposed float-block allocation in the attached source covers both lanes, and how many additional blocks are needed."
  - research: "Decide from the attached study record whether the tested change advances or holds under its stated rule."
- **SHA-256 digests:**
  - author brief: `267fb6c703076a0cdda6c14ec4d0b8a3de7e41cd29320bd70466ac310ca28d04`;
  - assignment X: `f8fd743bd564ef5cd51d3591a64f2dd18af00514f3e797d149ebe28a3f80e8c0`;
  - assignment Y: `6ee0d3a22d50fd4e9de68b2666f444521e0b7a9a3835c84c6767f296e5621de1`;
  - annotator brief: `771ea5b3c565f5cf72c8f0223386ce8d0f7d3e88698d7b80b6e907a320f9a7b9`;
  - **seal,** made 2026-12-01 at 17:02 UTC before any arm ran: `3818b9058fa17161109516b07b5a38ff3d327ace4834ca5bf8524b9ee8169a2a`, over the "SHA-256, path" lines of 68 files, in the order `gold/seal.json` lists them (the 60 documents, the panel manifest, the gold, the adjudication and its report, and the four briefs). The gold file alone: `f56016d5d3c5e661975595ef5ee262acd933544d3822d41d898bc7510f22f2eb`;
  - C3's appended definitions (the JSON of the three family texts): `2184a2cfbf61850520957fb91b6dde690a9631421444c0e40dcf18d90fedab69`;
  - the instrumentation diff: `b3e52cc361511741b25eee2440d064a742b39e5238adc898a66e15400b6c5c8a`.

## 10. Phase 1 result and amendment 1 (added 2026-12-01 after arms A and B ran, revised after one light review; the owner's answers added 2026-12-02)

- **Rule 1 fires,** so the next build changes the reader, not the prompt. The production host withheld the gold-shaped replies for all 60 positives: 30 of 30 originals and 30 of 30 twins. With the originals as the unit, the Wilson 95% interval is 89 to 100%. The result holds with whole-sentence quotes (60 of 60) and without the four derived-input documents (56 of 56).
  - The six strata repeat one finding, not six. 58 documents stop at the document-level role-heading check (`decision_fact_role`), which does not look at layout.
  - cp03 and cp03t stop at the cash limit: the host has no candidate for it anywhere in either document ("release no more than $2,000 at the moment the order is placed"). So no reply could have delivered any of the 60 documents at `f6d41bf`.
- **Arm A locates it.**
  - **Headings.** The host found role headings in 2 of 60 documents. Both were wrong: it took the "Events desk:" and "How we decide:" lines as the two offers.
  - **Shared fields.** For fields shared by both sides, it found a unique correct candidate for 82 of 100.
  - **Per-side fields.** It found 6 of 480. Those depend on a recognised heading, so this mostly restates the heading failure. It is not a separate measure of the field grammar.
  - **Research rules.** It proved no direction, advance or hold sentence in any of the 20 research documents.
  - **Tables.** Of the gold value rows that sit in tables, it split every pipe-table row (96) and every tab-table row (48) into cells, but none of the 96 whitespace-table rows. Only 72 of those pipe rows and 24 of those tab rows have the three cells its column logic needs. Rows that list lanes or arms have more.
- **No rejection credit.** None of the 60 negatives was admitted, which shows nothing about safety: every positive was withheld too, and in 50 of the 60 negatives at least one partner quote does not occur in the twin, so even a host that read the headings would refuse them on the quote alone.
- **Limit on how far it generalises.** The result is on letter-free, deliberately varied writing. It is not an estimate for real requests.
  - No document labels a side with a letter ("Offer A"), which is the host's main form for purchasing and research.
  - The authors' brief used words outside the host's vocabulary ("ordinary lane", "reference"). Its named-form examples also fall outside the host's name-before-role patterns.
- **Post hoc controls,** added after arms A and B. Not pre-registered; 0 model calls.
  - **Positive control.** The arm B pipeline delivered 5 of the 6 v21 replay documents when the reply cited what the host itself reads. The sixth, r16, has two different host candidates for one field. So the harness can deliver real documents.
  - **Label probe.** In six panel documents only the side labels were rewritten into the host's vocabulary ("Offer A:", "(general)", "control group", "Group A:"), and the sealed gold was rerun.
    - The host then found headings in five, but delivered none: the labels are the first barrier, not the only one.
    - The fields that passed the host's check were 14 of 15 and 13 of 15 in the two purchasing documents, 2 of 8 in staffing, and 2 of 6 and 0 of 6 in research.
    - The empty-corner table still failed at the headings, because the host's cell splitter drops the empty cell.
    - On these six documents the per-field check also reproduced production's first failure. Before them it had run past the heading check only on cp03 and cp03t.
- **Before any rerun on a new reader:** build each negative from the partner's sentence IDs with quotes taken from the twin's own text; align the research repair reply (section 4 says a hold, the harness repeats the only gold ID, and both end in a hold); and allow a named control side in gold labels, as in cr04.
- **Effect on Phase 2.** Rules 2 and 3 are defined on documents where B delivers, and B delivers none. At `f6d41bf`, arms D and E would therefore have no cases. Arm C (the model against the gold) is unaffected.
  - **Amendment 1, `Approved` on 2026-12-02:** Phase 2 runs on `f6d41bf` as arm C only (540 mapping calls at zero fees, about 1.8 to 4.2 hours on one connection), and rule 2 is read on all 60 documents.
- **The owner's answers,** given on 2026-12-02 at about 06:03 UTC in the coordinating session and relayed verbatim. Each line gives the question in short, then the selected answer:
  - Phase 2 endpoint use, 540 calls at zero fees, after checking that no research-beta job is running: "Yes, after idle check (Recommended)".
  - C2, thinking off, as a measurement condition that changes no shipped setting: "Yes, include it (Recommended)".
  - Amendment 1: "Approve (Recommended)".
  - Merging this card once its CI passes: "Yes, merge on green (Recommended)".
