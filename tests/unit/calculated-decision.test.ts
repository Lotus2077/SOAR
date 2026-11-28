import { describe, expect, it } from "vitest";
import { buildMappingPacket, calculateDecision, parseDecisionMapping } from "../../src/main/general-tasks/calculated-decision";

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
});
