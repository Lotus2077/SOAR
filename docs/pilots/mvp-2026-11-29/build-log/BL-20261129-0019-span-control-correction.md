### BL-20261129-0019-span-control-correction -- 2026-11-29 -- Correct source role and unit recognition after independent controls

Status: `Implemented`

Scope or hypothesis: A span can contain the exact value yet still be misinterpreted when a document introduces the role or unit in a different way.

Decisions: Keep the original control score and the control author's annotation error. Test the next candidate on a separately authored reserve before the native replays and fresh qualification.

Changes: Verify role declarations in prose, alternative group names, capacities in hours, coordinated prices and purchase ceilings, and distinguish a whole numeric token from a digit inside a larger token. Retain written approval conditions expressed through a required signature or initials.

Evidence: First use on six separately written documents yielded 0/6 direct and 0/1 repaired deliveries. No defective submission delivered. None of 13 defective submissions earned paired rejection credit. Supplying the first buyer's omitted board authorization restored its exact decision in an offline contrast.

Failures or blockers: Five correct documents stopped during mapping. The first control's selection had classified a source sentence authorizing a payment limit as unstated.

Limitations and non-claims: A corrected result on these exposed documents measures regression. The reserve has a different author and its own frozen sources, expected outcomes and scorer.

Paid exposure: Offline only, zero provider fees.

Next gate: Score the unopened reserve on the frozen correction, then exercise all previously assigned native replay and fresh positions.

References: BL-20261129-0014-source-span-decisions and docs/experiments/grounded-desktop-source-spans.md.
