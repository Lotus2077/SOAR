# Crossing study, Phase 2: the arm C result

Status: the arm C result is `Implemented` (BL-20261202-1007-crossing-study-arm-c-result). The run is complete and its figures are computed. It becomes `Verified` only if one light review, now running, reproduces them by rescoring every reply. The next steps in section 8 are `Proposed`, and this result changes no shipped setting.

This reports Phase 2 of the [crossing study](crossing-study-2026-12-01.md) of the pilot's v21 calculated route at `f6d41bf`. Amendment 1 (card section 10) limits Phase 2 to arm C: the local model's mapping replies, scored against the sealed gold under three conditions. The owner approved it on 2026-12-02 (card section 10).

## 1. Result

- **Rule 2 fires.** Per-field accuracy over all 60 documents was:
  - C1 (shipped): 76.5%;
  - C2 (thinking off): 79.6%;
  - C3 (C1 plus v20's definitions): 57.2%.

  C3 is 19.3 points below C1 and 22.4 below C2, against a 10-point threshold. As registered, the decoding settings or the reply interface are fixed first.
- **The gap is lost replies, not misread documents.** A truncated or invalid reply scores every field wrong.
  - C3 lost 52 of its 180 replies to the 8,192-token cap and 9 to invalid JSON; C1 lost 19 and 5.
  - Those replies held 776 of C3's 847 wrong fields, and 296 of C1's 465.
- **C1 and C2 differ by 3.1 points, for different reasons.** With thinking off, no reply reached the cap, but quotes from table rows failed the exact-phrase check more often.
- **Every invalid reply is on a tab table.**
  - All 18 hold a raw tab inside a JSON string, and all 18 parse once the tab is escaped.
  - No scored reply wrote an escaped tab.
  - So a quote that spans tab-separated cells fails either way. Written raw, the tab breaks the JSON. Written as spaces, the quote is not in the sentence.
- **The host accepted none of the 540 replies.**
  - It checked them offline, and no further call was made. Most stopped at the role-heading check, as the gold replies did in Phase 1.
  - Rule 1's reading stands: at `f6d41bf` the reader blocks delivery before decoding or the interface matter.

## 2. What ran

- **Requests.** v21's `buildSpanMapping` through the model layer's `requestBody`, under the conditions of card section 4.
  - The arm-C-only harness builds the same request set as Phase 1's dry run (equal digests for each condition). The live run puts the configured model in place of the dry run's placeholder.
  - Its settings record thinking medium, temperature 1, top_p 0.95, top_k 20, streaming, no cache salt, no local reply contract, and the 8,192-token cap.
  - Each document and condition sent one identical request in all three samples. C3's appended text has the registered digest (card section 9).
- **Load.** 60 documents, 3 conditions and 3 samples: 540 mapping calls on one connection to the local endpoint, at zero provider fees. There was no selection, repair, re-ask or cloud call.
- **Timeline,** 2026-12-02, UTC:
  - 06:20 to 06:21: a read-only idle check of three readings, 20 s apart, all idle.
  - 06:22: one call as a connection check (cp01, C1, sample 1). It reached the cap in 82 s.
  - 06:25 to 06:27: two guards were added to the harness and tested against a loopback fake: a stop at 4.2 hours of call time and a mid-call yield. Neither changes a request.
  - 06:27: the run resumed with the other 539 calls. Its admission check saw another client's requests and waited until 06:35.
  - 06:35 to 09:58: the 539 calls, with no pause, no yielded call and no transport error.
  - Call time: 3.40 hours, inside the approved 4.2.
- **Idle guard.** It read the endpoint's own request counters: three clean readings before the first call, and a check before each later task.
  - A foreign request would have paused the run for five quiet minutes.
  - One arriving mid-call would have aborted that call, to be redone later.
  - Neither happened after admission.

## 3. Pre-registered reading

Rule 2, as amended: if C's per-field accuracy on all 60 documents differs by 10 points or more between any two conditions, fix the decoding settings or the reply interface first. The rule reads the point estimates. Intervals are reported beside them.

| Pair | Points, pooled fields | Paired document-mean difference (bootstrap 95%) |
| --- | --- | --- |
| C1 − C2 | −3.1 | −1.4 (−6.6 to 3.9) |
| C1 − C3 | 19.3 | 14.8 (4.9 to 22.6) |
| C2 − C3 | 22.4 | 16.1 (5.8 to 24.2) |

- **Intervals.** They take the document as the unit: a seeded bootstrap over the 60 documents.
  - Both firing pairs exclude zero.
  - Their lower bounds are under 10 points, so a smaller true difference is not ruled out.
- **Rounds vary.**
  - C1's three sample rounds scored 80.3%, 79.7% and 69.5%; C3's scored 62.9%, 50.5% and 58.3%.
  - The rule reads the three rounds pooled.

## 4. Replies and accuracy

**Replies.** Output tokens and seconds include thinking.

| Condition | Scored | Truncated at 8,192 | Invalid JSON | Output tokens median / p90 / max | Seconds median / p90 |
| --- | --- | --- | --- | --- | --- |
| C1 | 156 of 180 | 19 | 5 | 2,028 / 8,192 / 8,192 | 16 / 84 |
| C2 | 176 of 180 | 0 | 4 | 328 / 579 / 823 | 3 / 5 |
| C3 | 119 of 180 | 52 | 9 | 2,882 / 8,192 / 8,192 | 24 / 88 |

**Field accuracy.** This is the registered measure: an unscored reply counts every field wrong.

| Condition | Fields correct | Field accuracy | Document mean (bootstrap 95%) | Facts | Rule roles | Originals | Twins |
| --- | --- | --- | --- | --- | --- | --- | --- |
| C1 | 1,515 of 1,980 | 76.5% | 77.0% (69.8 to 83.0) | 79.8% | 52.9% | 76.0% | 77.1% |
| C2 | 1,577 of 1,980 | 79.6% | 78.4% (71.8 to 84.0) | 81.3% | 67.5% | 81.6% | 77.7% |
| C3 | 1,133 of 1,980 | 57.2% | 62.3% (54.3 to 72.0) | 56.3% | 63.7% | 55.8% | 58.7% |

**By family and layout.** Field accuracy. Each family has 60 replies per condition. The layouts have 54 (prose), 36 (pipe and whitespace tables) and 18 (tab tables, lists and named forms).

| Condition | Purchasing | Research | Staffing | Prose | Pipe | Whitespace | Tab | List | Named |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| C1 | 77.2% | 68.2% | 85.6% | 84.3% | 73.0% | 86.6% | 16.2% | 93.4% | 83.3% |
| C2 | 85.0% | 76.2% | 74.0% | 88.9% | 82.1% | 75.3% | 28.3% | 93.9% | 92.9% |
| C3 | 35.3% | 73.5% | 77.9% | 65.2% | 52.3% | 70.5% | 4.5% | 63.1% | 63.6% |

**Field errors in scored replies:**

| Condition | Errors |
| --- | --- |
| C1 | rule role left null 67, wrong sentence 32, quote not in the sentence 26, quote misses the value 25, the other side's sentence 13, wrong rule sentence 6 |
| C2 | quote not in the sentence 197, wrong sentence 57, rule role left null 57, the other side's sentence 34, quote misses the value 13, wrong rule sentence 5 |
| C3 | rule role left null 36, quote misses the value 12, quote not in the sentence 10, wrong rule sentence 7, the other side's sentence 6 |

## 5. The host's verdict on each reply

Each mapping reply was also passed, offline, to the production host's mapping check. No further call was made.

| Condition | Accepted | Stopped at |
| --- | --- | --- |
| C1 | 0 of 180 | role heading 153, reply invalid 24, unit 3 |
| C2 | 0 of 180 | role heading 170, unit 6, reply invalid 4 |
| C3 | 0 of 180 | role heading 118, reply invalid 61, unit 1 |

- "Role heading" is `decision_fact_role`.
- "Reply invalid" (`calculation_reply_invalid`) is exactly the truncated and invalid replies.
- "Unit" (`decision_fact_unit`) occurs only on cp03 and cp03t, where Phase 1's gold replies stopped with the same code.
- This is not arm D, which would also have run the selection and repair calls. It shows only that no live reply passed the host's first stage.

## 6. Post hoc diagnostics (not pre-registered)

These were computed after the reading above, from the same replies, with 0 model calls.

- **The cap.**
  - Every truncated reply stopped at exactly 8,192 output tokens, thinking included.
  - C3's definitions add about 140 prompt tokens (median 596 to 735). With them, the median output rose from 2,028 to 2,882 tokens.
  - Truncation rose from 19 to 52 replies, and from 17 to 32 documents with at least one.
  - Purchasing took most of it: 11 of 60 C1 replies and 36 of 60 C3 replies.
- **Scored replies only.** Field accuracy was 90.0% for C1, 81.3% for C2 and 94.1% for C3. On tasks where both conditions' replies were scored:
  - C1 90.5% and C2 83.1% (155 tasks);
  - C1 90.1% and C3 94.8% (110 tasks);
  - C2 82.4% and C3 94.1% (119 tasks).

  These are the tasks that finished, so they do not show what C3 would score with a larger cap.
- **Tab tables.**
  - Field accuracy on the six tab-table documents was 16.2% for C1, 28.3% for C2 and 4.5% for C3.
  - Unscored tab replies: 9 of C1's 18, 4 of C2's and 15 of C3's.
  - All 18 invalid replies in the run are tab-table replies with a raw tab in a JSON string.
  - Among scored replies, quotes that wrote spaces for the row's tabs failed 18 times in C1, 43 in C2 and 10 in C3.
- **Thinking off on tables.** C2 had 197 quote misses: whitespace tables 63, tab 87, pipe 45 and named forms 2.
  - 113 used only words of the cited row, but not as one continuous phrase. In the seven examples drawn, the row label was joined to a later cell, skipping the first side's cell.
  - 43 wrote spaces for tabs, and 8 changed other whitespace.
  - 33 had words that are not in the row.
  - C1 had 26 quote misses in all, 24 of them on tab tables.
- **Rule roles.** In research documents, C1's scored replies left a rule role null 67 times, C2's 57 and C3's 36. Strata are reported beside the rule, not read by it.

## 7. What this shows and what it does not

It shows, on this panel at `f6d41bf`:
- **Shipped profile.** 24 of 180 mapping replies (13%) cannot be scored: 19 reach the output cap with thinking on, and 5 are invalid JSON on tab tables.
- **v20's definitions.** Appending them to the system message costs 19.3 points on the registered measure, because more replies reach the cap.
- **Thinking off.** It removes truncation but not the loss. Net accuracy stays within 3.1 points of the shipped condition, because its table quotes fail the exact-phrase check more often.
- **Tab rows.** The exact-phrase quote cannot carry a value from a tab-separated row. Written raw, the tab breaks the JSON; written as spaces, the quote is not in the sentence.
- **The host.** No live reply passed its mapping stage, so fixing decoding or the interface alone would deliver nothing at `f6d41bf`.

It does not show:
- What a larger cap or a smaller thinking budget would recover. No condition varied either.
- That the definitions improve accuracy. Their advantage on scored replies is measured only on the replies that finished.
- Anything about the selection call, repairs, re-asks or delivered answers. Arms D and E did not run.
- How often real sources contain tab tables, or the table rows that defeat the quote.
- Results for real requests, other models or more samples (card section 8).

## 8. What the rules call for next (`Proposed`)

Rules 1 and 2 both point away from the prompt: rule 1 at the reader, rule 2 at the decoding settings and the reply interface. None of the following is approved.
1. **Reader** (rule 1). Redesign it and test it offline on the sealed panel, with the fixes card section 10 lists before any rerun.
2. **Reply interface** (rule 2). Let a fact in a table row be cited without a continuous phrase, for example by sentence and cell, or define how tab cells are quoted.
3. **Decoding** (rule 2). Measure the output budget on this panel, with the cap and the thinking setting as conditions. That is new endpoint use and needs the owner's go.

## 9. Storage, scripts and review

- **Storage.** The raw replies, scores and gold stay in the ignored `.soar/experiments/crossing-study-20261201/`. Only the aggregates above are committed. The endpoint address was never printed or written.
- **Scripts.** All are in that folder's `harness/`:
  - `summarize-cde.ts` and `phase2-tables.ts` give sections 3 to 5;
  - `phase2-diagnostics.ts` and `phase2-wording.ts` give section 6.
- **Review.** One light review is rescoring all 540 replies with independent code. Its findings will be recorded here before merge.
- **Coordinator's tally.** Separately, the coordinating session tallied the run's records without opening the gold, and every count it checked matches:
  - the replies cut off and invalid;
  - the fields correct and the fields in unscored replies;
  - the host's codes and the timing.

  It did not rescore the replies or recompute the intervals.
