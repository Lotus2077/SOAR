import { describe, expect, it } from "vitest";
import { buildResearchPassagePacket, parseResearchPassageMapping } from "../../src/main/general-tasks/research-rule-evidence";
import { calculateDecision } from "../../src/main/general-tasks/calculated-decision";

const counts = { a_total: 100, a_excluded: 0, a_success: 45, b_total: 100, b_excluded: 0, b_success: 48 };
const setup = "A was the standard guide. B was the revised guide.";
const rules = {
  samplePassage: "Each group needs at least 50 eligible records.",
  directionPassage: "Calculate the signed change as B's rate minus A's rate.",
  advancePassage: "When the gain is at least 300 basis points, advance.",
  holdPassage: "When the gain is less than 3 percentage points, hold.",
};
type Rules = typeof rules;
function parse(parts: Partial<Rules> = {}, quotes: Partial<Rules> = {}, extra = "") {
  const passages = { ...rules, ...parts };
  const source = [setup, ...new Set(Object.values(passages)), extra].join("\n");
  return parseResearchPassageMapping(JSON.stringify({ operands: { ...counts, ...passages, ...quotes } }), source);
}

describe("passage-bound research protocol", () => {
  it("exposes only original source text, exact quote fields, six counts and the null abstention", () => {
    const packet = buildResearchPassagePacket("Decide", "A short protocol.");
    expect(JSON.parse(packet.messages[1]!.content!)).toEqual({ brief: "Decide", source: "A short protocol." });
    const schema = JSON.stringify(packet.responseFormat.schema);
    for (const field of [...Object.keys(counts), ...Object.keys(rules)]) expect(schema).toContain(field);
    for (const field of ["sampleClauseId", "gainClauseId", "min_lift_bp", "status"]) expect(schema).not.toContain(field);
    expect(() => parseResearchPassageMapping('{"operands":null}', "")).toThrow();
    expect(() => parseResearchPassageMapping(JSON.stringify({ operands: { ...counts, sampleClauseId: 1, gainClauseId: 2 } }), "")).toThrow();
  });

  it.each([
    { advancePassage: "For a study that meets the sample requirement, advance the guide when the exact gain is at least 300 basis points." },
    { samplePassage: "Record insufficient whenever either group has fewer than 50 eligible records." },
    { samplePassage: "If either arm contains fewer than 50 eligible observations, report insufficient." },
    { samplePassage: "When the eligible count in either group is below 50, record insufficient." },
    { directionPassage: "Measure the signed rate change from A to B." },
    { directionPassage: "Compute the difference by subtracting A's eligible success rate from B's eligible success rate." },
    { directionPassage: "The gain is the rate of group A subtracted from the rate of group B." },
    { directionPassage: "Use group B rate less group A rate for the signed comparison." },
    { advancePassage: "When the exact gain reaches 3 percentage points, advance the guide.", holdPassage: "Otherwise hold." },
    { advancePassage: "If the gain is below 3 percentage points, hold; otherwise advance.", holdPassage: "If the gain is below 3 percentage points, hold; otherwise advance." },
  ])("checks the actual cutoffs on each side and at exact equality", revisions => {
    const mapping = parse(revisions);
    expect(mapping).toEqual({ ...counts, min_n: 50, min_lift_bp: 300 });
    for (const [success, status] of [[47, "hold"], [48, "advance"], [49, "advance"]] as const)
      expect(calculateDecision("research", { ...mapping, b_success: success }).status).toBe(status);
    expect(calculateDecision("research", { ...mapping, a_success: 20, a_total: 49 }).status).toBe("insufficient");
  });

  it.each([
    ["Advance if the gain is at least 3 percentage points; hold if it is lower.", "Advance if the gain is at least 3 percentage points", "hold if it is lower"],
    ["Advance if the gain meets 300 basis points; if the gain is smaller, hold.", "Advance if the gain meets 300 basis points", "if the gain is smaller, hold"],
  ])("binds a relative comparison to the preceding signed gain and exact threshold", (sentence, advancePassage, holdPassage) => {
    const m = parse({ advancePassage: sentence, holdPassage: sentence }, { advancePassage, holdPassage });
    expect(calculateDecision("research", m).status).toBe("advance");
    expect(calculateDecision("research", { ...m, b_success: 47 }).status).toBe("hold");
  });

  it("preserves an introductory purpose and the lower outcome expressed as a noun", () => {
    const m = parse({ advancePassage: "To advance, the gain must be at least 3.00 percentage points.", holdPassage: "A smaller gain results in a hold." });
    expect(m.min_lift_bp).toBe(300);
    expect(calculateDecision("research", m).status).toBe("advance");
  });

  it.each([
    "Advance if the gain is at least 300 basis points; hold if the sample is lower.",
    "Advance if the gain is at least 300 basis points; hold if it is lower or equal.",
    "Hold if it is lower; advance if the gain is at least 300 basis points.",
    "Advance if the gain is at least 300 basis points; hold if it is lower than the other group's result.",
    "To advance the invoice, the gain must be at least 300 basis points; otherwise hold.",
    "To advance, the gain must be above 300 basis points; otherwise hold.",
  ])("rejects incomplete referents and incompatible boundaries or purposes: %s", sentence => {
    expect(() => parse({ advancePassage: sentence, holdPassage: sentence })).toThrow();
  });

  it("interprets attributed actions sharing a sample prerequisite; complete action subclauses are usable independently", () => {
    const rule = "If both groups meet that size, the analyst's rule is to advance for an exact increase of 3 percentage points or more and to hold for any smaller change, including a decline.";
    const parts = { advancePassage: rule, holdPassage: rule };
    expect(parse(parts)).toMatchObject({ min_lift_bp: 300 });
    expect(parse(parts, {
      advancePassage: "advance for an exact increase of 3 percentage points or more",
      holdPassage: "to hold for any smaller change, including a decline",
    })).toMatchObject({ min_lift_bp: 300 });
    expect(() => parse(parts, { holdPassage: "for any smaller change" })).toThrow();
    expect(() => parse(parts, { advancePassage: "3 percentage points" })).toThrow();
  });

  it.each([
    { samplePassage: "If both groups have fewer than 50 eligible records, report insufficient." },
    { samplePassage: "If either group contains at most 50 eligible records, report insufficient." },
    { samplePassage: "At least 50 eligible records across the two groups combined are required." },
    { samplePassage: "Each group needs at least 50 eligible records only if the university provides money." },
    { directionPassage: "Use group A rate less group B rate for the signed comparison." },
    { directionPassage: "Compute the gain as group B's eligible rate divided by group A's eligible rate." },
    { directionPassage: "Use B over A." },
    { directionPassage: "The technician reported B's rate minus A's rate." },
    { advancePassage: "When the exact gain exceeds 3 percentage points, advance." },
    { advancePassage: "When the gain is at least 300 basis points, advance the invoice." },
    { advancePassage: "When the gain is at least 300 basis points, do not advance the guide." },
    { holdPassage: "When the gain is less than 2 percentage points, hold." },
    { holdPassage: "When the gain is at or below 300 basis points, hold." },
    { holdPassage: "Hold when the sample is below 3 percentage points." },
    { holdPassage: "A hold allows another review of outcomes." },
  ])("withholds unsupported or noncomplementary rules", values => {
    expect(() => parse(values)).toThrow();
  });

  it("rejects a paraphrase, ordinal, duplicate occurrence, wrong role, or fragments that hide a condition", () => {
    expect(() => parse({}, { samplePassage: "1" })).toThrow();
    expect(() => parse({}, { directionPassage: "Compute B minus A." })).toThrow();
    expect(() => parse({}, { advancePassage: rules.holdPassage })).toThrow();
    expect(() => parse({}, { directionPassage: rules.directionPassage.slice(4) })).toThrow();
    expect(() => parse({}, {}, rules.advancePassage)).toThrow();
    expect(() => parse({ advancePassage: "The archived plan said: " + rules.advancePassage }, { advancePassage: rules.advancePassage })).toThrow();
    expect(() => parse({ advancePassage: "Unless the ledger is incomplete, " + rules.advancePassage }, { advancePassage: rules.advancePassage })).toThrow();
    expect(() => parse({}, {}, "At equality, hold.")).toThrow();
    expect(() => parse({}, {}, "If either arm has fewer than 75 eligible records, report insufficient.")).toThrow();
    expect(() => parse({}, {}, "The gain is defined as A's rate minus B's rate.")).toThrow();
    expect(() => parse({}, {}, "The gain is calculated as a ratio of the two rates.")).toThrow();
    expect(() => parse({ advancePassage: "Advance the coordinator when the gain is at least 300 basis points." }, {}, "Group B filed the report with the coordinator.")).toThrow();
  });

  it("retains the scope of headings and distinguishes post-verdict actions from operative rules", () => {
    const statements = Object.values(rules).join("\n");
    const wire = JSON.stringify({ operands: { ...counts, ...rules } });
    expect(() => parseResearchPassageMapping(wire, "Archived protocol:\n" + statements)).toThrow();
    expect(() => parseResearchPassageMapping(wire, "The following rules are archived.\n" + statements)).toThrow();
    expect(parseResearchPassageMapping(wire, "Historical background:\nThe study ran a rehearsal.\nActive protocol:\n" + statements)).toMatchObject({ min_n: 50 });
    expect(parse({}, {}, "An advance permits the director to submit a draft for approval.")).toMatchObject({ min_lift_bp: 300 });
  });
});
