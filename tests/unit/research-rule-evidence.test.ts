import { describe, expect, it } from "vitest";
import { buildResearchRulePacket, parseResearchRuleMapping, researchRuleClauses } from "../../src/main/general-tasks/research-rule-evidence";
import { calculateDecision } from "../../src/main/general-tasks/calculated-decision";

const direction = "The study defines its gain as the rate for B minus the rate for A.";
const sample = "The protocol requires a minimum of 40 eligible readings per group.";
const counts = { a_total: 100, a_excluded: 0, a_success: 70, b_total: 100, b_excluded: 0, b_success: 73 };
function map(sentences: string[], sampleId = 2, gainId = 3) {
  return parseResearchRuleMapping(JSON.stringify({ operands: { ...counts, sampleClauseId: sampleId, gainClauseId: gainId } }), sentences.join("\n"));
}

describe("research source-clause evidence", () => {
  it.each([
    "If the gain reaches or exceeds 300 basis points, advance.",
    "The verdict is advance when the exact gain is at least 300 basis points and hold otherwise.",
    "Advance if there is at least 3 percentage points of improvement.",
    "When there is at least 300 basis points of improvement, then proceed.",
    "A gain of at least 3 percentage points is required to advance.",
    "An unrounded lift of 300 basis points or more is sufficient to advance.",
    "A gain of at least 3 percentage points is enough for this trial to proceed.",
    "An improvement of at least 3 percentage points suffices for the project's advancement.",
    "A gain of at least 300 basis points qualifies for advancement.",
    "A gain of at least 300 basis points is necessary for the study to proceed.",
    "The study may proceed when the gain for B relative to A is at least 300 basis points.",
    "A lift of 300 basis points or more qualifies the trial to advance.",
    "An improvement of at least 3 percentage points permits this experiment to proceed.",
    "The qualification criterion requires a gain of at least 3 percentage points.",
    "If the exact, unrounded gain reaches or exceeds 300 basis points, then the trial proceeds.",
    "This project may advance when the improvement is at least 3 percentage points.",
    "For this trial to proceed, the gain must be at least 3 percentage points.",
    "In order for the study to advance, an improvement of 300 basis points or more is required.",
    "For advancement, the gain is required to be at least 300 basis points.",
    "A gain of at least 300 basis points is necessary for the study to advance.",
    "At least 300 basis points of improvement are required in order to qualify.",
    "For this study to advance, it must demonstrate a gain of at least 300 basis points.",
    "The exact gain must reach 300 basis points so that the project can proceed.",
    "If the exact gain reaches or exceeds 300 basis points, the study is permitted to advance.",
    "With adequate samples, an exact gain of 300 basis points or more earns advance; a smaller gain earns hold.",
    "With both arms eligible, advance only for an exact B-minus-A improvement of at least 300 basis points; otherwise hold.",
    "Advance when the exact, unrounded rate for B minus the rate for A reaches or exceeds 300 basis points.",
  ])("accepts a supported inclusive advancement at exact equality: %s", rule => {
    const mapped = map([direction, sample, rule]);
    expect(mapped).toMatchObject({ min_n: 40, min_lift_bp: 300 });
    expect(calculateDecision("research", mapped)).toMatchObject({ status: "advance" });
    expect(calculateDecision("research", { ...mapped, b_success: 72 })).toMatchObject({ status: "hold" });
  });

  it.each([
    "Advance when the gain strictly exceeds 300 basis points.",
    "Advance if the gain is equal to 300 basis points.",
    "Advance if the gain is less than 300 basis points.",
    "The chart labels an improvement of at least 300 basis points advance.",
    "For illustration, advance if the gain is at least 300 basis points.",
    "Last quarter a gain of 300 basis points or more earned advance.",
    "If the gain reaches or exceeds 300 basis points, hold.",
    "If the gain reaches or exceeds 300 basis points, advance the chart marker.",
    "A lift of 300 basis points or more qualifies the scorekeeper to advance.",
    "The procurement rule requires a gain of at least 300 basis points.",
    "A gain of 300 basis points or more is insufficient to advance.",
    "A gain of 300 basis points or more is unnecessary for the study to advance.",
    "A gain of 300 basis points or more does not suffice for advancement.",
    "A gain of at least 300 basis points is required for the chart marker to advance.",
    "A gain of at least 300 basis points is sufficient to hold.",
    "An improvement of more than 300 basis points is sufficient for the study to advance.",
    "The study may proceed when the lift for A relative to B is at least 300 basis points.",
    "For the trial not to advance, the gain must be at least 300 basis points.",
    "For the trial to hold, the gain must be at least 300 basis points.",
    "For the trial to advance, the gain must not reach 300 basis points.",
    "For the trial to advance, the gain must exceed 300 basis points.",
    "For the trial to advance, a gain of at least 300 basis points is not required.",
    "For the trial to advance, the A-minus-B gain must be at least 300 basis points.",
    "For the finance panel to advance, the gain must be at least 300 basis points.",
    "If the exact gain reaches or exceeds 300 basis points, the study is forbidden to advance.",
    "Do not advance when the sample floor is met and the gain is at least 300 basis points.",
    "Advance if the gain from A minus B is at least 300 basis points.",
    "Advance when the gain is at least 300 basis points; at equality hold.",
    "Advance when the gain is at least 3 percent.",
    "Advance when the enrollment count and the presentation margin are at least 300 basis points.",
  ])("withholds an unsupported decision: %s", rule => {
    expect(() => map([direction, sample, rule])).toThrow();
  });

  it.each([
    ["The gain is the exact eligible success rate for arm B minus the unrounded eligible success rate for arm A.", true],
    ["The gain is the exact eligible success rate for arm A minus the unrounded eligible success rate for arm B.", false],
    ["Subtract the unrounded eligible rate for group A from group B's exact eligible rate to calculate the gain.", true],
    ["Subtract the unrounded eligible rate for group B from group A's exact eligible rate to calculate the gain.", false],
  ])("reads the ordering of both qualified rate operands", (definition, supported) => {
    const parse = () => map([String(definition), sample, "The decision rule requires a gain of at least 3 percentage points."]);
    if (supported) expect(parse()).toMatchObject({ min_lift_bp: 300 });
    else expect(parse).toThrow("direction_ambiguous");
  });

  it("distinguishes source occurrence IDs, adjacent definitions, and competing active rules", () => {
    const gain = "Advance if the exact gain is at least 3 percentage points.";
    const chart = "The dashboard shows the text advance if the gain is at least 3 percentage points.";
    expect(map([direction, sample, gain, chart])).toMatchObject({ min_lift_bp: 300 });
    expect(() => map([direction, sample, gain, chart], 2, 4)).toThrow();
    expect(() => map([direction, sample, gain, "Advance if the gain exceeds 2 percentage points."])).toThrow();
    expect(() => map([direction, sample, gain, "The minimum is 75 eligible records in each arm."])).toThrow();
    expect(() => map([direction, sample, gain, "The protocol requires more than 40 eligible records per group."])).toThrow();
    expect(() => map(["The metric is unspecified.", sample, gain])).toThrow();
    expect(() => map(["The observer reported the rate for B minus the rate for A.", sample, gain])).toThrow();
    expect(() => map(["The signed change is A minus B.", sample, gain])).toThrow();
  });

  it("keeps both requirements in the same sentence and rejects a missing or unrelated sample mapping", () => {
    const combined = "Advance requires at least 50 eligible shipments per arm and an exact B-minus-A gain of at least 2.5 percentage points.";
    expect(map([combined], 1, 1)).toMatchObject({ min_n: 50, min_lift_bp: 250 });
    expect(() => map([combined], 9, 1)).toThrow();
    expect(() => map([direction, "The chart requires at least 50 eligible shipments per arm.", "Advance if the gain is at least 250 basis points."])).toThrow();
    expect(() => map([direction, "The office requires at least 20 eligible staff to evaluate each group.", "Advance if the gain is at least 250 basis points."])).toThrow();
  });

  it("numbers the original full clauses once and sends no derived outcomes", () => {
    const source = "The minimum is 1.25 percentage points; otherwise hold.\nDuplicate. Duplicate.";
    const clauses = researchRuleClauses(source);
    expect(clauses.map(c => c.id)).toEqual([1, 2, 3]);
    expect(clauses[0]!.text).toBe("The minimum is 1.25 percentage points; otherwise hold.");
    expect(JSON.parse(buildResearchRulePacket("Decide", source).messages[1]!.content!)).toEqual({ brief: "Decide", sourceClauses: clauses });
  });
});
