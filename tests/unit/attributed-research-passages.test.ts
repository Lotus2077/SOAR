import { describe, expect, it } from "vitest";
import { buildAttributedResearchPacket, parseAttributedResearchMapping, parseResearchPassageMapping, ResearchPassageRepairError } from "../../src/main/general-tasks/research-rule-evidence";
import { calculateDecision } from "../../src/main/general-tasks/calculated-decision";

const counts = { a_total: 50, a_excluded: 5, a_success: 18, b_total: 60, b_excluded: 10, b_success: 21 };
const passages = {
  samplePassage: "Each group needs at least 40 eligible sessions.",
  directionPassage: "The effect is B minus A in percentage points.",
  advancePassage: "Advance when the exact gain is at least 2 percentage points.",
  holdPassage: "Hold if that exact gain is below 200 basis points.",
};
const purpose = "Holding allows the lead to request a review.";
const corroboration = "If either is short, the decision is insufficient.";
const source = (p = passages, extra = "") => [...new Set(Object.values(p)), purpose, extra].join("\n");
const wire = (p = passages) => JSON.stringify({ operands: { ...counts, ...p } });
function terminal(action: () => unknown) {
  let caught: unknown;
  try { action(); } catch (e) { caught = e; }
  expect(caught).toBeInstanceOf(Error);
  expect(caught).not.toBeInstanceOf(ResearchPassageRepairError);
}
function repair(field: keyof typeof passages, action: () => unknown) {
  let caught: unknown;
  try { action(); } catch (e) { caught = e; }
  expect(caught).toBeInstanceOf(ResearchPassageRepairError);
  expect(caught).toMatchObject({ passageField: field });
}

describe("attributed research passage evidence", () => {
  it("keeps the strict four-passage schema and allows one directly quoted consecutive passage", () => {
    const samplePassage = passages.samplePassage + "\r\n" + corroboration;
    const evidence = { ...passages, samplePassage };
    const document = source(evidence);
    expect(parseAttributedResearchMapping(wire(evidence), document)).toEqual({ ...counts, min_n: 40, min_lift_bp: 200 });
    expect(() => parseResearchPassageMapping(wire(evidence), document)).toThrow();
    expect(JSON.parse(buildAttributedResearchPacket("Decide", document).messages[1]!.content!)).toEqual({ brief: "Decide", source: document });
    repair("samplePassage", () => parseAttributedResearchMapping(wire({ ...evidence, samplePassage: samplePassage.replace("\r\n", " ") }), document));
  });

  it("supports a suffix eligible minimum plus a fallback and reads the same signed measure under either comparator", () => {
    const p = { ...passages, samplePassage: "Require 40 eligible sessions or more in each arm; if either misses, record insufficient." };
    const mapped = parseAttributedResearchMapping(wire(p), source(p));
    expect(mapped).toEqual({ ...counts, min_n: 40, min_lift_bp: 200 });
    expect(calculateDecision("research", mapped).status).toBe("advance");
    expect(calculateDecision("research", { ...mapped, b_success: 20 }).status).toBe("hold");
  });

  it("permits the action pair to occur in one sentence after a verified sample floor", () => {
    const p = { ...passages, samplePassage: "Each arm must have at least 40 eligible visits, otherwise the verdict is insufficient." };
    const decision = "Once that requirement is met, classify the pilot as advance for an exact gain of 2 percentage points or more, and hold for any exact gain under 200 basis points.";
    p.advancePassage = p.holdPassage = decision;
    const doc = [p.directionPassage, p.samplePassage, decision, "Other decisions require a later review.", purpose].join(" ");
    const mixed = { ...p, holdPassage: decision + " " + purpose };
    repair("holdPassage", () => parseAttributedResearchMapping(wire(mixed), doc));
    expect(parseAttributedResearchMapping(wire(p), doc)).toEqual({ ...counts, min_n: 40, min_lift_bp: 200 });
    terminal(() => parseAttributedResearchMapping(wire(p), doc.replace(decision, "The building must receive permission first. " + decision)));
  });

  it("verifies the signed direction, its unit and the shared cutoff from exact adjoining statements", () => {
    const definition = "One basis point is 0.01 percentage point.";
    const directionPassage = passages.directionPassage + " " + definition;
    const advancePassage = "The exact gain threshold is 200 basis points. Advance when the gain meets that mark.";
    const p = { ...passages, directionPassage, advancePassage, holdPassage: "Otherwise hold." };
    expect(parseAttributedResearchMapping(wire(p), source(p))).toEqual({ ...counts, min_n: 40, min_lift_bp: 200 });
  });

  it.each(Object.keys(passages) as (keyof typeof passages)[])("locates a single bad role without accepting its fabricated evidence: %s", field => {
    const p = { ...passages, [field]: "Fabricated wording with no exact occurrence." };
    repair(field, () => parseAttributedResearchMapping(wire(p), source()));
  });

  it("never accepts contiguous unrelated or historical material merely because a valid rule was included", () => {
    const withAftermath = { ...passages, holdPassage: passages.holdPassage + "\n" + purpose };
    repair("holdPassage", () => parseAttributedResearchMapping(wire(withAftermath), source()));
    const wrongRole = { ...passages, advancePassage: passages.holdPassage };
    repair("advancePassage", () => parseAttributedResearchMapping(wire(wrongRole), source()));
    const misleading = "The archived protocol required: " + passages.samplePassage;
    terminal(() => parseAttributedResearchMapping(wire(), source({ ...passages, samplePassage: misleading })));
  });

  it("refuses terminal sources and multiple bad fields without requesting a repair", () => {
    terminal(() => parseAttributedResearchMapping(wire({ ...passages, samplePassage: "wrong", directionPassage: "wrong again" }), source()));
    terminal(() => parseAttributedResearchMapping('{"operands":null}', source()));
    terminal(() => parseAttributedResearchMapping(wire({ ...passages, ...{ b_success: 51 }, holdPassage: "wrong" }), source()));
    terminal(() => parseAttributedResearchMapping(wire({ ...passages, holdPassage: "wrong" }), source(passages, "At equality, hold.")));
    terminal(() => parseAttributedResearchMapping(wire({ ...passages, holdPassage: "wrong" }), source(passages, "The effect is A minus B in percentage points.")));
    const invalid = { ...passages, advancePassage: "Advance if the gain exceeds 200 basis points." };
    terminal(() => parseAttributedResearchMapping(wire({ ...invalid, advancePassage: "wrong" }), source(invalid)));
    const badFallback = { ...passages, samplePassage: passages.samplePassage + " If either is short, record advance." };
    terminal(() => parseAttributedResearchMapping(wire({ ...badFallback, holdPassage: "wrong" }), source(badFallback)));
  });
});
