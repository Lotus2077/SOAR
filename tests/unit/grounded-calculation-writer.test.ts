import { describe, expect, it } from "vitest";
import { buildGroundedRequest, renderGroundedReply } from "../../scripts/grounded-calculation-writer";

const staffing = {
  family: "staffing" as const,
  brief: "Give the rosters and any actions supported by the schedule.",
  source: "The priority lane is Lilac and the general lane is Orange.\n\nA request goes to the coordinator. Only assigned capacity is available unless a separate release is received.",
  data: { special_jobs: 1, special_minutes_each: 30, general_jobs: 2, general_minutes_each: 20,
    special_available_minutes: 15, general_available_minutes: 20, float_blocks_available: 1, float_block_minutes: 15 },
  calculation: { special_work_minutes: 30, general_work_minutes: 40, special_blocks: 1, general_blocks: 0,
    special_uncovered_minutes: 0, general_uncovered_minutes: 20, spare_blocks: 0, additional_blocks: 2, covered: false },
};
const pick = { firstLabel: "Lilac", secondLabel: "Orange", guidance: "stated", passages: [2] };

describe("source-grounded calculation final writer", () => {
  it("binds numbers to their roles and copies the complete operating passage, including its qualification", () => {
    const output = renderGroundedReply(JSON.stringify(pick), staffing);
    expect(output).toContain("General lane (Orange): 40 minutes of work, 0 float blocks in the allocation, 20 minutes uncovered.");
    expect(output).toContain("Additional whole blocks required for full coverage: 2");
    expect(output).toContain(staffing.source.split("\n\n")[1]);
    expect(output).not.toContain("priority lane is Lilac");
    const wire = JSON.parse(buildGroundedRequest("owned", "slot", staffing));
    expect(JSON.parse(wire.messages[1].content).sourcePassages[1]).toEqual({ number: 2, text: staffing.source.split("\n\n")[1] });
    expect(wire.response_format.json_schema.schema.additionalProperties).toBe(false);
    expect(wire.response_format.json_schema.schema.properties).not.toHaveProperty("template");
    expect(wire).not.toHaveProperty("tools");
  });

  it("cannot add an approval, later-shift assignment, or new reserve trigger as free text", () => {
    for (const extra of ["The coordinator alone can approve and book.", "Assign it to tomorrow.", "Release the spare on overrun."]) {
      expect(() => renderGroundedReply(JSON.stringify({ ...pick, instruction: extra }), staffing)).toThrow();
      expect(() => renderGroundedReply(JSON.stringify({ ...pick, passages: [extra] }), staffing)).toThrow();
    }
    expect(() => renderGroundedReply(JSON.stringify({ ...pick, passages: [3] }), staffing)).toThrow("invalid_source_passages");
    expect(() => renderGroundedReply(JSON.stringify({ ...pick, guidance: "unstated" }), staffing)).toThrow("missing_source_scope");
  });

  it("preserves opaque research labels and refuses invented expansions or fragments of a name", () => {
    const research = { family: "research" as const, brief: "Compare these cohorts.", source: "Arm A carries label X+3. Arm B carries label Y7.",
      data: { a_total: 2, a_excluded: 0, a_success: 1, b_total: 2, b_excluded: 0, b_success: 0, min_n: 2, min_lift_bp: 50 },
      calculation: { a_n: 2, b_n: 2, a_rate_bp: 5000, b_rate_bp: 0, lift_bp: -5000, status: "hold" } };
    const reply = { firstLabel: "X+3", secondLabel: "Y7", guidance: "unstated", passages: [] };
    const output = renderGroundedReply(JSON.stringify(reply), research);
    expect(output).toContain("Group A (X+3): 2 eligible, rate 50.00%");
    expect(output).toContain("B minus A: -50.00 percentage points");
    for (const secondLabel of ["Modified protocol", "Y", "X+3"]) {
      expect(() => renderGroundedReply(JSON.stringify({ ...reply, secondLabel }), research)).toThrow();
    }
  });

  it("separates a purchasing recommendation and economic expense from placement cash and authority", () => {
    const quote = { pack_units: 1, pack_price_cents: 100, freight_cents: 0, setup_cents: 0, refundable_deposit_cents: 0, upfront_bps: 10000 };
    const purchasing = { family: "purchasing" as const, brief: "Compare both offers.", source: "The finance desk may refer the result for review.",
      data: { units: 1, expense_cap_cents: 200, cash_cap_cents: 110, a: { ...quote, refundable_deposit_cents: 50 }, b: { ...quote, pack_price_cents: 110 } },
      calculation: { a_packs: 1, b_packs: 1, a_expense_cents: 100, b_expense_cents: 110, a_due_cents: 150, b_due_cents: 110, choice: "B", pay_cents: 110 } };
    const output = renderGroundedReply(JSON.stringify({ firstLabel: "", secondLabel: "", guidance: "stated", passages: [1] }), purchasing);
    expect(output).toContain("Recommended under the stated selection rule: Offer B. Placement cash for that offer is $1.10");
    expect(output).toContain("$1.00 expense, $1.50 due at placement (over the placement cash limit)");
    expect(output).toContain(purchasing.source);
    expect(output).not.toContain("approved");
  });

  it("keeps ambiguous passages together and in source order; an absent instruction stays absent", () => {
    const input = { ...staffing, source: "The desk lists a reserve.\n\nA later rider calls the reserve provisional." };
    const reply = { ...pick, firstLabel: "", secondLabel: "", guidance: "ambiguous", passages: [2, 1] };
    const output = renderGroundedReply(JSON.stringify(reply), input);
    expect(output).toContain("Source terms requiring clarification\n\n" + input.source);
    const none = renderGroundedReply(JSON.stringify({ ...reply, guidance: "unstated", passages: [] }), input);
    expect(none).not.toContain("reserve");
    expect(() => renderGroundedReply(JSON.stringify({ ...reply, passages: [2, 2] }), input)).toThrow("invalid_source_passages");
  });
});
