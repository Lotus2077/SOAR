import { describe, expect, it } from "vitest";
import { buildDesktopMappingPacket, buildMappingPacket, calculateDecision, parseDecisionMapping, parseDesktopDecisionMapping, renderDesktopGroundedReply } from "../../src/main/general-tasks/calculated-decision";

const offer = { pack_units: 3, pack_price_cents: 29, setup_cents: 1, freight_cents: 0, refundable_deposit_cents: 2, upfront_bps: 5000 };

describe("desktop calculated decisions", () => {
  it("rounds packs and placement cash up, including a separate refundable deposit", () => {
    const order = { units: 4, expense_cap_cents: 59, cash_cap_cents: 31, a: offer, b: { ...offer, refundable_deposit_cents: 1 } };
    expect(calculateDecision("purchasing", order)).toEqual({ a_packs: 2, b_packs: 2, a_expense_cents: 59, b_expense_cents: 59,
      a_due_cents: 32, b_due_cents: 31, choice: "B", pay_cents: 31 });
    expect(calculateDecision("purchasing", { ...order, cash_cap_cents: 30 })).toMatchObject({ choice: null, pay_cents: null });
    expect(calculateDecision("purchasing", { ...order, a: order.b })).toMatchObject({ choice: "A" });
  });

  it("keeps unused minutes in a specialist block and rounds each lane's remaining shortfall separately", () => {
    const shift = { special_jobs: 3, special_minutes_each: 15, general_jobs: 2, general_minutes_each: 7,
      special_available_minutes: 8, general_available_minutes: 9, float_blocks_available: 1, float_block_minutes: 30 };
    expect(calculateDecision("staffing", shift)).toMatchObject({ special_blocks: 1, general_blocks: 0, special_uncovered_minutes: 7,
      general_uncovered_minutes: 5, additional_blocks: 2, spare_blocks: 0, covered: false });
    expect(calculateDecision("staffing", { ...shift, float_blocks_available: 2 })).toMatchObject({
      special_blocks: 2, general_blocks: 0, general_uncovered_minutes: 5, additional_blocks: 1 });
  });

  it("compares the exact gain, handles signed half ties, and leaves empty-group rates undefined", () => {
    const study = { a_total: 32, a_excluded: 0, a_success: 1, b_total: 32, b_excluded: 0, b_success: 0, min_n: 1, min_lift_bp: 313 };
    expect(calculateDecision("research", study)).toEqual({ a_n: 32, b_n: 32, a_rate_bp: 313, b_rate_bp: 0, lift_bp: -313, status: "hold" });
    expect(calculateDecision("research", { ...study, a_success: 0, b_success: 1 })).toMatchObject({ lift_bp: 313, status: "hold" });
    expect(calculateDecision("research", { ...study, b_excluded: 32 })).toMatchObject({ b_rate_bp: null, lift_bp: null, status: "insufficient" });
    expect(() => calculateDecision("research", { ...study, b_excluded: 34 })).toThrow("inconsistent_counts");
  });

  it("withholds ambiguous operands and rejects unrepresentable quantities", () => {
    const packet = buildMappingPacket("purchasing", "Compare these offers.", "The pack size is unspecified.");
    expect(packet.responseFormat.strict).toBe(true);
    expect(packet.messages[1].content).toContain("pack size is unspecified");
    expect(() => parseDecisionMapping('{"operands":null}', "purchasing")).toThrow("unsupported");
    expect(() => parseDecisionMapping('{"operands":null,"operands":null}', "purchasing")).toThrow();
    expect(() => calculateDecision("purchasing", { units: Number.MAX_SAFE_INTEGER, expense_cap_cents: 1,
      cash_cap_cents: 1, a: offer, b: offer })).toThrow("quantity_out_of_range");
  });

  it("reads each research minimum from the original qualifying clause with its own unit", () => {
    const counts = { a_total: 120, a_excluded: 5, a_success: 60, b_total: 111, b_excluded: 4, b_success: 52 };
    const sample = "at least 40 eligible records per arm";
    const mapped = (gain: string, excerpt: string, countText = sample) => {
      const source = `Last month the observed gain was 37 basis points. The protocol requires ${sample} and a gain of at least ${gain}.`;
      return parseDesktopDecisionMapping(JSON.stringify({ operands: { ...counts, sampleRequirement: countText, gainRequirement: excerpt } }), "research", source);
    };
    expect(mapped("1.25 percentage points", "1.25 percentage points")).toEqual({ ...counts, min_n: 40, min_lift_bp: 125 });
    expect(mapped("122 basis points", "122 basis points")).toMatchObject({ min_n: 40, min_lift_bp: 122 });
    expect(() => mapped("122 basis points", "22 basis points")).toThrow("evidence_missing");
    expect(() => mapped("122 basis points", "37 basis points")).toThrow("context_missing");
    expect(() => mapped("122 basis points", "40 eligible records")).toThrow("evidence_ambiguous");
    expect(() => mapped("122 basis points", "122 basis points", "122 basis points")).toThrow("sample_floor_ambiguous");
    expect(() => mapped("0.005 percentage points", "0.005 percentage points")).toThrow("sub_basis_point");
    expect(buildDesktopMappingPacket("research", "Check the protocol", "A source").responseFormat.name).toBe("decision_operand_evidence");
  });

  it("binds an inclusive advancement condition to its own exact gain in either clause order", () => {
    const sample = "at least 50 eligible records per group", gap = "200 basis points";
    const operands = { a_total: 100, a_excluded: 0, a_success: 60, b_total: 100, b_excluded: 0, b_success: 62,
      sampleRequirement: sample, gainRequirement: gap };
    const parse = (rule: string, revision: 2 | 3 = 3) => parseDesktopDecisionMapping(JSON.stringify({ operands }), "research",
      "The protocol requires " + sample + ". " + rule, revision);
    for (const rule of [
      "Advance when the absolute gain reaches or exceeds 200 basis points.",
      "When the unrounded rate for B minus the rate for A meets or exceeds 200 basis points, proceed.",
      "If the gain equals or exceeds 200 basis points then the study may advance.",
      "The protocol requires a gain of at least 200 basis points.",
      "The exact gain must reach 200 basis points.",
      "Advance if there is at least 200 basis points of improvement.",
      "If there is at least 200 basis points of improvement, advance.",
      "A gain of at least 200 basis points is required to advance.",
    ]) {
      expect(calculateDecision("research", parse(rule))).toMatchObject({ lift_bp: 200, status: "advance" });
    }
    expect(() => parse("Advance when the absolute gain reaches or exceeds 200 basis points.", 2)).toThrow("threshold_context_missing");
    const strict = "The gain must exceed the threshold of 200 basis points.";
    expect(parse(strict, 2)).toMatchObject({ min_lift_bp: 200 });
    for (const rule of [
      strict, "Advance only if the gain is greater than 200 basis points.",
      "The gain must be at most 200 basis points.", "The previously observed gain was at least 200 basis points.",
      "When the archived gain reaches or exceeds 200 basis points, the chart labels it high.",
      "The gain threshold is 300 basis points, with 200 basis points reported for comparison.",
      "Advance when the lift reaches or exceeds 300 basis points and the enrollment difference reaches or exceeds 200 basis points.",
      "If the gain reaches or exceeds 200 basis points, do not advance.",
      "If the gain reaches the threshold of 200 basis points, hold.",
      "The gain threshold is 200 basis points, exclusive.",
      "Advance when the A minus B gain is at least 200 basis points.",
      "Do not advance when the sample floor is met and the gain is at least 200 basis points.",
    ]) expect(() => parse(rule), rule).toThrow("threshold_context_missing");
  });

  it("states how many extra blocks are needed in each lane, with the corresponding names", () => {
    const data = { special_jobs: 1, special_minutes_each: 55, general_jobs: 1, general_minutes_each: 35,
      special_available_minutes: 0, general_available_minutes: 0, float_blocks_available: 1, float_block_minutes: 20 };
    const answer = renderDesktopGroundedReply(JSON.stringify({ firstLabel: "East", secondLabel: "West", guidance: "unstated", passages: [] }),
      { family: "staffing", brief: "Give the dispatch split.", source: "Special East and general West", data, calculation: calculateDecision("staffing", data) });
    expect(answer).toMatch(/East[^\n]+Additional whole blocks needed for this lane: 2\./u);
    expect(answer).toMatch(/West[^\n]+Additional whole blocks needed for this lane: 2\./u);
    expect(answer).toContain("Additional whole blocks required for full coverage: 4");
  });
});
