### BL-20261127-0507-calculation-script-assist -- 2026-11-27 -- Test when cloud-written calculation code helps local work

Status: `Proposed`

Scope or hypothesis: The owner suggested asking a cloud model to write a specific calculation script for local execution when the local model struggles. Measure whether the author of the code changes correctness and whether the final deliverable uses the computed result.

Decisions: Proposed routing uses an existing verified local calculation first. An unfamiliar rule with no tested implementation, or a local implementation that fails an independent check, can trigger a request for a parameterized function. Resolve unclear business rules from their source before generating code.

Changes: A cloud request would carry the rule, input and output types, units, rounding and synthetic examples through the existing consultation path. Execute the candidate locally on separately prepared tests before supplying real values. Retain the script version, source-backed operands and typed result. Render or reconcile actionable numbers against that result in the exact export.

Evidence: In a read-only replay of the two previously graded purchasing exports, a local decimal calculation matched the usable instruction and found a USD 20 excess in the defective instruction. The earlier source-only model reading also calculated the correct payable amount. An older native coding calibration produced two accepted patches in four exposed tasks under a different serving setup.

Failures or blockers: A script can faithfully compute a wrongly specified rule, or the draft can misstate a correct output. The current optional task-package evidence check binds structured numeric fields. The stock desktop has no general check connecting every payment or other action in prose to that field.

Limitations and non-claims: The historical replay diagnoses one known example. The local model's general coding ability, the benefit of cloud script authorship, qualification and weekly MVP credit remain unmeasured here.

Paid exposure: Zero model calls or fees for this diagnosis. A prospective cloud arm uses the existing packet approval and spend controls.

Next gate: Freeze answers and hidden tests for new tasks spanning payments, staffing and research calculations. Compare ordinary local work, locally written code and cloud-written code on matched inputs. Hold execution and final-output checks identical between code arms. Score source mapping, executable correctness and final decisions separately, along with latency and fees.

References: BL-20261126-1323-shadow-decision-result, BL-20261126-1306-supplier-heading-replays, docs/NATIVE_LOCAL_CALIBRATION.md and docs/plans/MVP_PRIVATE_AGENT_QUALITY_CALIBRATION_V2.md.
