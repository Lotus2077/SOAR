import { describe, expect, it } from "vitest";
import { sourceSentences } from "../../src/main/general-tasks/decision-source-spans";
import { ResearchPassageRepairError } from "../../src/main/general-tasks/research-rule-evidence";
import { researchRuleIdsSchema, verifyResearchRuleIds, type ResearchRuleIds } from "../../src/main/general-tasks/research-sentence-rules";

const introduction = "Comparison of library maps — edition 2.";
const direction = "Subtract A’s rate from B’s in percentage points, not as a percentage of A.";
const sample = "If either eligible count is below 32, record insufficient.";
const decision = "With both counts at least 32, advance when the exact gain is at least 125 basis points and hold when it falls below 125 basis points.";
const after = "An advance permits the library manager to send the new map to the committee.";
const source = [introduction, direction, sample, decision, after].join("\r\n");
const rules: ResearchRuleIds = { samplePassage: 3, directionPassage: 2, advancePassage: 4, holdPassage: 4 };
const expected = { min_n: 32, min_lift_bp: 125 };

function failure(sourceText: string, ids = rules) {
  let caught: unknown;
  try { verifyResearchRuleIds(sourceText, ids); } catch (e) { caught = e; }
  expect(caught).toBeInstanceOf(Error);
  return caught;
}
function terminal(sourceText: string, ids = rules) {
  expect(failure(sourceText, ids)).not.toBeInstanceOf(ResearchPassageRepairError);
}

describe("source sentence evidence for research decisions", () => {
  it("locates exact original spans, including the two roles of one sentence", () => {
    const { data, evidence } = verifyResearchRuleIds(source, rules);
    expect(data).toEqual(expected);
    expect(evidence.map(s => [s.field, s.id])).toEqual([
      ["samplePassage", 3], ["directionPassage", 2], ["advancePassage", 4], ["holdPassage", 4],
    ]);
    expect(evidence.map(s => source.slice(s.start, s.end))).toEqual([sample, direction, decision, decision]);
    expect(evidence.map(s => s.text)).toEqual([sample, direction, decision, decision]);
  });
  it("reads an inclusive gain and its adjacent explicit fallback", () => {
    const text = [
      "Use a minimum of 64 eligible observations per group.",
      "Compute the gain by subtracting the eligible success rate for group A from the eligible success rate for group B.",
      "Advance if that gain reaches 1.25 percentage points or more.",
      "For a smaller gain, hold.",
    ].join("\n");
    const ids = { samplePassage: 1, directionPassage: 2, advancePassage: 3, holdPassage: 4 };
    expect(verifyResearchRuleIds(text, ids).data).toEqual({ min_n: 64, min_lift_bp: 125 });
  });
  it("binds complementary actions to a verified preceding sample prerequisite", () => {
    const text = [direction,
      "A minimum of 48 eligible readings in each arm is required; a short arm yields insufficient.",
      "When both meet that requirement, advance if the exact gain reaches 95 basis points, otherwise hold."].join("\n");
    const ids = { samplePassage: 2, directionPassage: 1, advancePassage: 3, holdPassage: 3 };
    expect(verifyResearchRuleIds(text, ids).data).toEqual({ min_n: 48, min_lift_bp: 95 });
    terminal(text.replace("yields insufficient", "yields advance"), ids);
  });
  it("retains a separate adjacent definition used by the selected decision sentences", () => {
    const text = [sample, direction, "The exact gain threshold is 1.25 percentage points.",
      "Advance when the gain meets that mark.", "Otherwise hold."].join("\n");
    const ids = { samplePassage: 1, directionPassage: 2, advancePassage: 4, holdPassage: 5 };
    const result = verifyResearchRuleIds(text, ids);
    expect(result.data).toEqual(expected);
    expect(result.evidence).toContainEqual({ field: "advancePassage", ...sourceSentences(text)[2] });
  });
  it.each(["samplePassage", "directionPassage", "advancePassage", "holdPassage"] as const)("requests only the selected %s role on a wrong sentence", field => {
    for (const wrongId of [1, 5, 999, null]) {
      const caught = failure(source, { ...rules, [field]: wrongId });
      expect(caught).toBeInstanceOf(ResearchPassageRepairError);
      expect(caught).toMatchObject({ passageField: field });
    }
  });
  it("distinguishes duplicate source occurrences by ID and disregards superseded policy", () => {
    const prefix = "Archived protocol:\n" + decision + "\nCurrent protocol:\n";
    const ids = { samplePassage: 6, directionPassage: 5, advancePassage: 7, holdPassage: 7 };
    expect(verifyResearchRuleIds(prefix + source, ids).data).toEqual(expected);
    const err = failure(prefix + source, { ...ids, holdPassage: 2 });
    expect(err).toBeInstanceOf(ResearchPassageRepairError);
    expect(err).toMatchObject({ passageField: "holdPassage" });
  });
  it.each([
    ["a repeated sample bound that differs", source.replace("both counts at least 32", "both counts at least 31")],
    ["a reverse direction", source.replace("Subtract A’s rate from B’s", "Subtract B’s rate from A’s")],
    ["a relative comparison", source.replace(direction, "Take the gain as B’s increase relative to A, expressed as a percent of A.")],
    ["a different strictness at equality", source.replace("gain is at least 125", "gain exceeds 125")],
    ["two numerical cutoffs", source.replace("falls below 125 basis points", "falls below 120 basis points")],
    ["an extra approval within the criterion", source.replace("and hold when", "and permission is granted, and hold when")],
    ["a competing current direction", source + " The metric is A minus B in percentage points."],
    ["a competing equality decision", source + " At equality, hold."],
    ["a second active floor", source + " Each group needs at least 48 eligible records."],
    ["a changed unit", source.replaceAll("125 basis points", "125 percent")],
  ])("withholds %s without suggesting a retry", (_reason, text) => terminal(text));
  it("withholds two wrong selections, a fabricated field, or a noninteger sentence number", () => {
    terminal(source, { ...rules, samplePassage: 2, directionPassage: 3 });
    expect(researchRuleIdsSchema.safeParse({ ...rules, text: direction }).success).toBe(false);
    expect(researchRuleIdsSchema.safeParse({ ...rules, holdPassage: 4.5 }).success).toBe(false);
  });
});

describe("research role declarations and named targets", () => {
  const source = [
    "Before comparing formats, require at least 24 eligible readings in each arm.",
    "Use the rate for the new format less the rate for the original format.",
    "A gain of 250 basis points or more warrants advancing the new format.",
    "Hold the new format for any gain below that floor.",
    "Copper tag was the original format and recorded twenty-four readings.",
    "Violet tag was the new format and recorded thirty readings.",
  ].join("\n");
  const ids = { samplePassage: 1, directionPassage: 2, advancePassage: 3, holdPassage: 4 };
  it("links the two operands and the decision target to the exact source declarations", () => {
    const proof = verifyResearchRuleIds(source, ids);
    expect(proof.data).toEqual({ min_n: 24, min_lift_bp: 250 });
    expect(proof.evidence.filter(s => s.field === "directionPassage").map(s => s.id)).toEqual([2, 6, 5]);
    expect(proof.evidence.filter(s => s.field === "advancePassage").map(s => s.id)).toEqual([3, 6]);
    const named = source.replace("new format less the rate for the original format", "Violet tag less the rate for the Copper tag");
    expect(verifyResearchRuleIds(named, ids).data).toEqual(proof.data);
  });
  it("resolves labels introduced in apposition and shared across the rate and the target", () => {
    const source = [
      "Folio note, our baseline, reached the first group.",
      "Tab note, the alternative, reached the second.",
      "Each arm needs at least 22 eligible responses before we decide.",
      "Measure the lift as the alternative response rate minus the baseline response rate.",
      "Advance the alternative if the lift is at least 1.5 percentage points.",
      "Hold the alternative when the lift is below 1.5 percentage points.",
    ].join("\n");
    const ids = { samplePassage: 3, directionPassage: 4, advancePassage: 5, holdPassage: 6 };
    expect(verifyResearchRuleIds(source, ids).data).toEqual({ min_n: 22, min_lift_bp: 150 });
    terminal(source.replace("the alternative response rate minus the baseline", "the baseline response rate minus the alternative"), ids);
  });
  it.each([
    ["rate operands transposed", source.replace("new format less the rate for the original format", "original format less the rate for the new format")],
    ["wrong advancement target", source.replace("warrants advancing the new format", "warrants advancing the original format")],
    ["wrong hold target", source.replace("Hold the new format", "Hold the original format")],
    ["unrelated target with the same adjective", source.replace("warrants advancing the new format", "warrants advancing the new policy")],
    ["conditional approval appended", source.replace("warrants advancing the new format", "warrants advancing the new format if funding is approved")],
    ["exclusive threshold", source.replace("A gain of 250 basis points or more", "A gain above 250 basis points")],
    ["wrong cutoff unit", source.replace("250 basis points", "250 percent")],
    ["missing new-format declaration", source.replace("was the new format", "had a drawing")],
  ])("refuses %s", (_why, changed) => terminal(changed, ids));
});
