# Who should write SOAR's calculation scripts?

Cloud-written scripts produced zero gains or losses against either local approach on this batch. On six fresh synthetic tasks, all three approaches calculated 6/6 exactly. Both blind graders accepted the same 3/6 final answers in every approach. The three rejections came from claims the local writer added after receiving correct numbers.

| Family | Exact calculations, each approach | Final answers accepted by both graders, each approach |
| --- | ---: | ---: |
| Purchasing | 2/2 | 2/2 |
| Staffing | 2/2 | 0/2 |
| Research | 2/2 | 1/2 |

Both purchasing memos and one research decision were usable as delivered. In the other three cases, the sourcing proxy and independent reader identified the same defects.

- One staffing handoff correctly identified a shortfall and the need to request another block. It also assigned exclusive approval and booking power to the supervisor and directed the team to defer work to the next shift. The source authorized only a request.
- The other staffing memo calculated the spare capacity correctly, then added a rule for drawing on standby staff if a batch overran. Dispatch had kept those staff in reserve and supplied no such trigger.
- The research note got the rates and decision right, then described Format A as a general induction and Format B as a supervised walkthrough. The study identified the formats only as A and B.

**Routing decision.** Keep cloud script authoring optional. The next milestone is a matched test of the final writer on fresh decisions. Bind claims about who may act, under which conditions and when to a source passage, and preserve the source's group labels. Use the three misses as regressions. Assess improvement on new cases with frozen criteria, verified calculations and blind grading.

## What the comparison measured

| Family | Rules the code had to implement | Local script hidden checks | Cloud script hidden checks |
| --- | --- | ---: | ---: |
| Purchasing | Whole packs, purchase expense, cash due, refundable deposits and eligibility under two caps | 5/5 | 5/5 |
| Staffing | Dedicated work minutes, allocation of whole float blocks and residual shortfalls | 5/5 | 5/5 |
| Research | Exclusions, sample-size eligibility, and exact lift thresholds with rounded display rates | 6/6 | 6/6 |

Each author wrote one reusable Python function per family, from the same generic instructions, schema and field meanings. Both sets of scripts executed locally. All six source mappings were exact. Each qualified script produced the exact answer on both the independently derived reference inputs and the local model's extracted inputs. The executor verified the identity of all 56 disposable, network-disabled containers. Each received the candidate code and one input. The expected result stayed outside the container.

The direct local control received the same mapped inputs and formula specification. All three approaches used one local writer that could insert formatted, named calculation fields into the final answer. Where a case had identical computed fields, all three received the same exact export. This yielded six unique answers across 18 assigned positions. The sourcing proxy and an independent reader assessed each unique answer separately, using independently masked labels and criteria frozen before the first model call.

There were three distinct specifications and two cases per family. The local and cloud authors used their respective inference runtimes. The local baseline reached the ceiling on this batch. Measuring a potential cloud advantage on harder formulas requires new cases. Normal desktop routing and actual customer use remain untested here. The comparison adds zero weekly E5 jobs.

## Time and cost

The three prepaid cloud authoring calls took 34.335 seconds in total and cost USD 0.012282, or 0.30705 credits at USD 0.04 per credit. Purchasing cost USD 0.003634, staffing USD 0.004366 and research USD 0.004282. Each call used one tool-free turn. The owner approved the three screened generic rule packets for a combined maximum of USD 3.914578. Case operands, source briefs and hidden tests stayed local.

The three local authoring calls took 115.889 seconds. The six common source readings took 50.142 seconds, six direct calculations 62.051 seconds and six final writings 87.102 seconds. The sandbox runs totalled 8.834 seconds for local scripts and 8.672 seconds for cloud scripts. These are cumulative request and container times. They exclude admission waits, and the fee comparison excludes local infrastructure costs. Reusing the functions spreads authoring cost across future uses of the same rule.

## Verification

The independent audit reconstructed the 21 local model requests and reconciled all three cloud charges. The study registration digest is `8d40cedae5a6de73da15d3a430cc1f2448b404aacb15447e7e25c2185f61b7a4`. The delivery manifest is `442f1ee94929681aceca288ff5baf8ec7130fde73cb9a0301d79264dbcb5de22`, the resource audit is `6e3402376b8dd666c7917a28d92aa0855f59f6b47a3f875964c4e98ab1b9590b` and the sealed score is `56abdd2091ea4ceba4ef4241086400a806c686ce6307a1a4c5ad876cfa811445`. [Registered comparison](calculation-script-authorship.md)

The repository check passed readiness, build-log validation, typechecking, the native credential check, 4,447 tests and the production build. The test runner skipped 89 tests.
