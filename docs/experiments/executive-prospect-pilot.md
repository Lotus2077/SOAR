# Executive writing pilot

The owner approved a narrow prospective-user pilot on November 24, 2026 UTC. On the previous fresh synthetic client reply and vendor memo, both readers accepted the cloud-reviewed version and rejected the local original. This pilot asks whether an executive can use the same workflow for a task they bring. [Fresh comparison](../build-log/BL-20261124-1511-fresh-executive-cloud-review.md)

## Two jobs

Take the first eligible client reply and first eligible vendor decision memo, one job at a time. The participant is a business owner or executive, including someone acting for a private office with responsibility for the work. One person may bring both workflows. Report the number of people as well as jobs. The examples in the kit are optional demonstrations. A participant brings a current need, describes it using genuinely public facts or a wholly fictional stand-in, and personally judges the result. [Participant guide](../pilots/executive-workflows/START-HERE.md)

Before generating anything, record the workflow, participant's opt-in to the stated processing, the audience's role, the facts the writer may use, one or two acceptance criteria and the participant's usual time for the work. Mark material as public or synthetic. Keep the participant's verdict, any blind grade, and operator observations attributed separately. In the ignored pilot area, retain the original intake order, consent evidence and file hashes under a case ID. Use an existing channel chosen by the participant or their coordinator. A public post or interest in an example supplies no enrollment.

## Delivery

1. Confirm the brief and source contain only material approved for this trial. The case input contains two text files. Keep contact information, consent records, evaluation notes and pricing records outside it. Run the registered scanner with the local policy. A refusal requires resolving the input problem before dispatch.
2. Freeze the submitted materials and criteria. Check the stock build identity, same-day doctor and idle, exclusive local inference host before running a single Heavy desktop draft. Save the original export. Record a failure after start in its original position.
3. Use the existing whole-document review on the approved OpenAI destination. The cloud receives the brief, every included source passage and the entire visible draft as structured nodes and rendered text. It may propose text edits in one tool-free review. The local host verifies the exact outgoing packet, protects numbers and document structure when applying edits, scans the result and verifies the final rendering. Bind the fresh case to the existing operators. Preserve the historical synthetic runs and their recorded data classes.
4. The operator returns the completed document through the agreed channel to the participant for a decision. For a client reply, check statements of completed actions, promises, timing and authority against the source. For a vendor memo, check the options, figures, approval authority and any claimed deadlines across the full document. Record a material defect or a withheld export even when repair looks quick.

The operator may reserve up to USD 1.50 for each review and USD 3.00 across these two reviews, within the shared USD 8 per-task and USD 300 program limits. Use the established prepaid rate of USD 0.04 per credit, confirm the day's prices and current ledger, reserve before dispatch and reconcile actual usage after it. Use a distinct supplementary batch for the metered run record. A missing participant, withheld export or failed preflight gives no authority to send substitute material.

### Operator intake

Keep the consent-bearing reply in the agreed private channel or operator record. Assign an opaque case ID. In a private directory outside Git, save the approved brief and source as UTF-8 text. The coordinator's local JSON receipt has six fields. Record `workflow` (`client` or `vendor`), `material` (`public` or `synthetic`), `briefSha256`, `sourceSha256`, `participantReplySha256` and `attestation` set to `coordinator-received-participant-opt-in-v1`. Compute each digest over the exact bytes. Verify the participant reply against its digest locally. The intake tool binds the receipt to the two submitted files. Keep the consent evidence, participant identity, private scoring notes and timings with the operator. Include the intended audience and the agreed writing requirements in the brief.

```sh
python3 -IB scripts/executive-pilot-intake.py participant \
  --workflow "$workflow" --material "$material" \
  --brief "$brief_file" "$brief_sha" --source "$source_file" "$source_sha" \
  --opt-in "$receipt_file" "$receipt_sha" --out "$new_case_dir" < "$scoped_policy"
```

Use an existing scanner policy scoped to the admitted private paths, retaining its sensitivity terms. On success, only `input/brief.txt` and `input/source.txt` supply the writer. The operator keeps `operator/intake.json`. For an offline practice case, select `rehearsal` and `synthetic` and omit `--opt-in`. Both modes refuse to overwrite a case. A parked or withdrawn case is recorded separately. An old study's metered runner is bound to its original registration. Before live use, bind a fresh instance of the existing reviewer and stock-desktop operator to this card, the current material class, daily gates and this case's hashes.

The ignored pilot folder `.soar/experiments/executive-prospect-pilot/operator/` contains the case preflight and its invocation in `README.md`. It checks the stock package, reviewer instructions, scanned files, available workflow slot and, for human submissions, the retained consent-bearing reply against its digest. Its offline result precedes the same-day live checks and the actual budget reservation.

## Decision

Report each workflow separately. The primary outcome is whether its participant found the delivered document usable, with at most ten minutes of edits and no material factual or authority error. Record delivery, response, actual use, intended use, edit time and requests to repeat separately. Compare the estimated manual baseline with the participant's reported preparation, review and editing time when all are available. Keep missing feedback pending and show it in the denominator of enrolled jobs. Acceptance evidence belongs to the person who gave it, including when the coordinator relays it.

A usable result supports another task in that same workflow. A failure calls for identifying the specific defect before expanding it. Two people or tasks can establish individual outcomes. Broader demand requires more observations. This supplementary pilot earns zero counted E5 starts or MVP credit. Staffing retains its separate hold. [Stock E5 result](../build-log/BL-20261124-1640-e5-stock-decision.md) · [Staffing result](../build-log/BL-20261124-1643-staffing-source-bindings.md)
