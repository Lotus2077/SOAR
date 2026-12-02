# Crossing study, Phase 2: the arm C result

Status: the arm C result is `Verified` (BL-20261202-1007-crossing-study-arm-c-result). One light review rescored every reply with independent code and reproduced every point estimate, and its corrections are applied (section 9). The next steps in section 8 are `Proposed`, and this result changes no shipped setting.

This reports Phase 2 of the [crossing study](crossing-study-2026-12-01.md) of the pilot's v21 calculated route at `f6d41bf`. Amendment 1 (card section 10) limits Phase 2 to arm C: the local model's mapping replies, scored against the sealed gold under three conditions. The owner approved it on 2026-12-02 (card section 10).

## 1. Result

- **Rule 2 fires.** Per-field accuracy over all 60 documents was C1 (shipped) 76.5%, C2 (thinking off) 79.6%, and C3 (C1 plus v20's definitions) 57.2%. C3 is 19.3 points below C1 and 22.4 below C2, against a 10-point threshold. As registered, the decoding settings or the reply interface are fixed first.

The rest of this section rests on post hoc analysis (sections 5 and 6), not on a registered measure.
- **The gap is lost replies, not misread documents.** A truncated or invalid reply scores every field wrong.
  - C3 lost 52 of 180 replies to the 8,192-token cap, each spending the whole budget on thinking, and 9 to invalid JSON. C1 lost 19 and 5.
  - Those replies held 776 of C3's 847 wrong fields, and 296 of C1's 465.
- **C1 and C2 differ by 3.1 points, for different reasons.** With thinking off, no reply reached the cap, but its quotes from table rows failed the quote check more often.
- **Tabs in quotes break replies on tab tables.** All 18 invalid replies are on the six tab-table documents.
  - Each holds a raw tab inside a JSON string, and each parses once the tab is escaped.
  - No reply wrote the escape. So a quote that crosses a tab failed either way: written raw, the JSON is invalid; written as spaces, the quote is not in the sentence.
- **The host accepted none of the 540 replies.** It checked them offline, and no further call was made.
  - Most stopped at the role-heading check, as the gold replies did in Phase 1.
  - Rule 1's reading stands: at `f6d41bf` the reader blocks delivery before decoding or the interface matter.

## 2. What ran

- **Requests.** v21's `buildSpanMapping` through the model layer's `requestBody`, under the conditions of card section 4.
  - **Same requests as Phase 1.** In a dry run before the live run, the arm-C-only harness built the same request set as Phase 1's dry run (equal digests for each condition).
  - **Model name.** The live requests come from the same code, with the configured model in place of the dry run's placeholder. Their bodies were not stored, so this rests on the code, not on a digest.
  - **Settings.** The live settings record C1's profile: thinking medium, temperature 1, top_p 0.95, top_k 20, streaming, no cache salt, no local reply contract, and the 8,192-token cap. C2's thinking-off override also leaves sampling at the server's defaults (card section 4).
  - **Repeats.** Each document and condition sent one identical request in all three samples. C3's appended text has the registered digest (card section 9).
- **Load.** 60 documents, 3 conditions and 3 samples: 540 mapping calls.
  - The harness refuses a live run unless the endpoint is configured as local at zero cost, and it runs one connection under the idle guard.
  - There was no selection, repair, re-ask or cloud call.
- **Timeline,** 2026-12-02, UTC:
  - 06:20 to 06:21: a read-only idle check of three readings, 20 s apart, all idle, recorded in the study's go record.
  - 06:22: one call as a connection check (cp01, C1, sample 1). It reached the cap in 82 s.
  - 06:25 to 06:27: two guards were added to the harness and tested against a loopback fake: a stop at 4.2 hours of call time and a mid-call yield. Neither changes a request.
  - 06:27: the run resumed with the other 539 calls. Its admission check saw another client's requests and waited until 06:35.
  - 06:35 to 09:58: the 539 calls, with no pause, no yielded call and no transport error.
  - Call time: 3.40 hours, inside the approved 4.2.
- **Idle guard.** It read the endpoint's own request counters: three clean readings before the first call, and a check before each later task.
  - A foreign request would have paused the run for five quiet minutes.
  - One arriving mid-call would have aborted that call, to be redone later.
  - It logs only changes of state, and it logged none after admission.

## 3. Pre-registered reading

Rule 2, as amended: if C's per-field accuracy on all 60 documents differs by 10 points or more between any two conditions, fix the decoding settings or the reply interface first. The rule reads the point estimates. Intervals are reported beside them.

| Pair | Points, pooled fields (bootstrap 95%) | Same, originals with their twins | Paired document-mean difference (bootstrap 95%) |
| --- | --- | --- | --- |
| C1 − C2 | −3.1 (−8.6 to 2.4) | −9.2 to 3.1 | −1.4 (−6.7 to 4.1) |
| C1 − C3 | 19.3 (9.6 to 28.8) | 8.1 to 29.6 | 14.8 (6.1 to 23.7) |
| C2 − C3 | 22.4 (12.5 to 31.7) | 10.3 to 33.1 | 16.1 (6.8 to 25.5) |

- **Intervals.** Percentile bootstraps with 20,000 resamples of documents, or of each original together with its twin.
  - For both firing pairs, every interval excludes zero.
  - On the rule's own measure, C2 − C3's interval lies above 10 points, and C1 − C3's starts just under it, at 9.6. So a true C1 − C3 difference under 10 points is not ruled out.
- **Correction before merge.** The first draft's intervals came from a random-number generator that lost precision and fell into a short cycle; the light review found it. The intervals above use a corrected generator, and no reading changed.
- **Rounds vary.** C1's three sample rounds scored 80.3%, 79.7% and 69.5%; C3's scored 62.9%, 50.5% and 58.3%. The rule reads the three rounds pooled.
- **Where the difference sits.** These strata are reported beside the rule, not read by it.
  - Purchasing has 45% of the pooled fields.
  - C1 − C3 is 41.9 points in purchasing and 7.7 in staffing. In research it is −5.3: C3 scored higher.
- **A stricter quote reading.**
  - The scorer requires the quote to occur in the cited sentence.
  - The reply contract's whole-phrase reading would also refuse 2 of C3's correct quotes, which begin with whitespace.
  - C3 would then score 1,131 (57.1%), and the two firing differences would be 19.4 and 22.5.

## 4. Replies and accuracy

**Replies.** Output tokens and seconds include thinking. Medians and p90s interpolate between replies.

| Condition | Scored | Truncated at 8,192 | Invalid JSON | Output tokens median / p90 / max | Seconds median / p90 |
| --- | --- | --- | --- | --- | --- |
| C1 | 156 of 180 | 19 | 5 | 2,022 / 8,192 / 8,192 | 16 / 82 |
| C2 | 176 of 180 | 0 | 4 | 327.5 / 579 / 823 | 3 / 5 |
| C3 | 119 of 180 | 52 | 9 | 2,879 / 8,192 / 8,192 | 24 / 88 |

**Field accuracy.** This is the registered measure: an unscored reply counts every field wrong.

| Condition | Fields correct | Field accuracy | Document mean (bootstrap 95%) | Facts | Rule roles | Originals | Twins |
| --- | --- | --- | --- | --- | --- | --- | --- |
| C1 | 1,515 of 1,980 | 76.5% | 77.0% (70.4 to 83.3) | 79.8% | 52.9% | 76.0% | 77.1% |
| C2 | 1,577 of 1,980 | 79.6% | 78.4% (72.3 to 83.9) | 81.3% | 67.5% | 81.6% | 77.7% |
| C3 | 1,133 of 1,980 | 57.2% | 62.3% (53.2 to 71.1) | 56.3% | 63.8% | 55.8% | 58.7% |

**By family and layout.** Field accuracy. Each family has 60 replies per condition. The layouts have 54 (prose), 36 (pipe and whitespace tables) and 18 (tab tables, lists and named forms).

| Condition | Purchasing | Research | Staffing | Prose | Pipe | Whitespace | Tab | List | Named |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| C1 | 77.2% | 68.2% | 85.6% | 84.3% | 73.0% | 86.6% | 16.2% | 93.4% | 83.3% |
| C2 | 85.0% | 76.2% | 74.0% | 88.9% | 82.1% | 75.3% | 28.3% | 93.9% | 92.9% |
| C3 | 35.3% | 73.5% | 77.9% | 65.2% | 52.3% | 70.5% | 4.5% | 63.1% | 63.6% |

**Field errors in scored replies.** "The other side's sentence" is a gold sentence of any field on the opposite side.

| Condition | Errors |
| --- | --- |
| C1 | rule role left null 67, wrong sentence 32, quote not in the sentence 26, quote misses the value 25, the other side's sentence 13, wrong rule sentence 6 |
| C2 | quote not in the sentence 197, wrong sentence 57, rule role left null 57, the other side's sentence 34, quote misses the value 13, wrong rule sentence 5 |
| C3 | rule role left null 36, quote misses the value 12, quote not in the sentence 10, wrong rule sentence 7, the other side's sentence 6 |

## 5. The host's verdict on each reply

Each mapping reply was also passed, offline, to the production host's mapping check. No further call was made. This is not a registered arm C measure. The harness recorded it for every reply. Arm D, which would have measured delivery, was dropped by amendment 1.

| Condition | Accepted | Stopped at |
| --- | --- | --- |
| C1 | 0 of 180 | role heading 153, reply invalid 24, unit 3 |
| C2 | 0 of 180 | role heading 170, unit 6, reply invalid 4 |
| C3 | 0 of 180 | role heading 118, reply invalid 61, unit 1 |

- "Role heading" is `decision_fact_role`.
- "Reply invalid" (`calculation_reply_invalid`) is exactly the truncated and invalid replies.
- "Unit" (`decision_fact_unit`) occurs only on cp03 and cp03t, where Phase 1's gold replies stopped with the same code.

## 6. Post hoc diagnostics (not pre-registered)

These were computed after the reading above, from the same replies, with 0 model calls.

- **The cap.**
  - All 71 truncated replies spent the whole 8,192-token budget on thinking (8,192 reasoning tokens) and returned no content.
  - C3's definitions add 206 prompt tokens per request for purchasing, 167 for research and 124 for staffing. With them, the median output rose from 2,022 to 2,879 tokens.
  - Truncation rose from 19 to 52 replies, and from 17 to 32 documents with at least one. Purchasing took most of it: 11 of 60 C1 replies and 36 of 60 C3 replies.
- **Scored replies only.** Field accuracy was 90.0% for C1, 81.3% for C2 and 94.1% for C3. On tasks where both conditions' replies were scored:
  - C1 90.5% and C2 83.1% (155 tasks);
  - C1 90.1% and C3 94.8% (110 tasks);
  - C2 82.4% and C3 94.1% (119 tasks).

  These are the tasks that finished, so they do not show what C3 would score with a larger cap.
- **Tab tables.** These are six documents: three originals and their twins.
  - Field accuracy on them was 16.2% for C1, 28.3% for C2 and 4.5% for C3.
  - Unscored tab replies: 9 of C1's 18, 4 of C2's and 15 of C3's. All 18 invalid replies in the run are among them, each with a raw tab in a JSON string.
  - Escaped, those 18 replies would score 134 of their 143 facts (C1 32 of 41, C2 24 of 24, C3 78 of 78) and 30 of their 44 rule roles.
  - A quote from inside one cell of a tab row can pass. 36 correct facts were cited that way (C1 12, C2 22, C3 2).
  - Among scored replies, quotes that wrote spaces where the row has tabs failed 18 times in C1, 43 in C2 and 10 in C3. These counts treat each run of whitespace, tabs included, as one space. Requiring each tab to become exactly one space gives 37 for C2.
- **Thinking off on tables.** C2 had 197 quotes not in the sentence: whitespace tables 63, tab 87, pipe 45 and named forms 2.
  - 51 differ from the row only in whitespace: the 43 above and 8 others.
  - Of the other 146, between 106 and 119 (depending on how words are split) use only words of the cited row, but not as one continuous phrase. In the seven examples drawn, the row label was joined to a later cell, skipping the first side's cell. The rest have words that are not in the row.
  - C1 had 26 quotes not in the sentence, 24 of them on tab tables.
- **Rule roles.** In research documents, C1's scored replies left a rule role null 67 times, C2's 57 and C3's 36. Strata are reported beside the rule, not read by it.

## 7. What this shows and what it does not

It shows, on this panel at `f6d41bf`:
- **Registered.**
  - Rule 2 fires: C3's per-field accuracy is 19.3 points below C1's and 22.4 below C2's.
  - Under the shipped profile, 24 of 180 replies (13%) cannot be scored: 19 reach the cap and 5 are invalid JSON.
- **Post hoc** (sections 5 and 6):
  - **v20's definitions** cost accuracy through truncation. C3's lost replies hold 92% of its wrong fields, and each spent the whole budget on thinking.
  - **Thinking off** removes truncation but not the loss. Its table quotes fail the quote check more often, so net accuracy stays within 3.1 points of the shipped condition.
  - **Tabs in quotes.** A quote that crosses a tab failed in every case, because the model wrote the tab raw or as spaces and never as the escape `\t`.
    - Single-cell quotes pass, and the raw-tab replies would mostly score correct once escaped.
    - So the failure is how the tab is encoded, not the phrase rule.
    - The evidence is six tab-table documents.
  - **The host.** No live reply passed its mapping stage, so fixing decoding or the interface alone would deliver nothing at `f6d41bf`.

It does not show:
- **That the true C1 − C3 difference is 10 points or more.** On the rule's measure its interval starts at 9.6 points (8.1 with twin pairs), and on document means at 6.1. Rounds of one condition spread by up to 12.4 points.
- **A C3 loss outside purchasing.** In research, C3 scored 5.3 points above C1.
- **The effect of thinking alone.** C2's override also leaves sampling at the server's defaults.
- **What a larger cap or a smaller thinking budget would recover.** No condition varied the cap, or the thinking budget with thinking on.
- **That the definitions improve accuracy.** Their advantage on scored replies is measured only on the replies that finished.
- **Anything about the selection call, repairs, re-asks or delivered answers.** Arms D and E did not run.
- **How often real sources contain tab tables,** or the table rows that defeat the quote.
- **Results for real requests, other models or more samples** (card section 8).

## 8. What the rules call for next (`Proposed`)

Rules 1 and 2 both point away from the prompt: rule 1 at the reader, rule 2 at the decoding settings and the reply interface. None of the following is approved.
1. **Reader** (rule 1). Redesign it and test it offline on the sealed panel, with the fixes card section 10 lists before any rerun.
2. **Reply interface** (rule 2).
   - Decide how a quote crosses a tab, for example by asking for the escape `\t` or by matching tabs and spaces alike. The tab evidence is six documents.
   - Separately, decide whether a fact in a table row may be cited by cell instead of by one continuous phrase. That is where thinking off lost most fields.
3. **Decoding** (rule 2). Measure the output budget on this panel, with the cap and the thinking setting as conditions. That is new endpoint use and needs the owner's go.

## 9. Storage, scripts and review

- **Storage.** The raw replies, scores and gold stay in the ignored `.soar/experiments/crossing-study-20261201/`. Only the aggregates above are committed. The endpoint address was never printed or written.
- **Scripts.** All are in that folder's `harness/`:
  - `summarize-cde.ts` and `phase2-tables.ts` give sections 3 to 5;
  - `phase2-diagnostics.ts`, `phase2-wording.ts`, `phase2-escaped.ts` and `phase2-strict.ts` give section 6 and the stricter quote reading.
- **Review.** One light review rescored all 540 replies with independent code. It agreed with the harness on all 5,940 fields and reproduced every point estimate. Its findings are applied:
  - **Major.** The first draft said the exact-phrase quote cannot carry a value from a tab row. Single-cell quotes do, and the failure is the tab's encoding (section 7).
  - **Minor.**
    - The intervals used a defective generator; they were recomputed (section 3).
    - Intervals on the pooled measure the rule reads were added.
    - Post hoc labels were added, and three non-claims.
    - The medians are now conventional, and the wording was tightened.
- **Coordinator's tally.** Separately, the coordinating session tallied the run's records without opening the gold, and every count it checked matches:
  - the replies cut off and invalid;
  - the fields correct and the fields in unscored replies;
  - the host's codes and the timing.

  It did not rescore the replies or recompute the intervals.
