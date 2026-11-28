import { describe, expect, it } from "vitest";
import { verifyDecisionOperands, verifyDecisionSelection } from "../../src/main/general-tasks/decision-attribution";

type Family = Parameters<typeof verifyDecisionOperands>[0];
type Data = Parameters<typeof verifyDecisionOperands>[2];
interface Case {
  family: Family;
  source: string;
  data: Data;
  selection: { firstLabel: string; secondLabel: string; guidance: string; passages: number[] };
  changedOperand(data: Data): void;
}
const research: Case = {
  family: "research",
  source: "Group A (Amber) recorded 10 total, 0 excluded and 4 eligible successes. Group B (Blue) recorded 10 total, 0 excluded and 6 eligible successes.\n\nGet coordinator sign-off before scheduling a follow-up.",
  data: { a_total: 10, a_excluded: 0, a_success: 4, b_total: 10, b_excluded: 0, b_success: 6, min_n: 8, min_lift_bp: 300 },
  selection: { firstLabel: "Amber", secondLabel: "Blue", guidance: "stated", passages: [2] },
  changedOperand(data) { data.a_success = 6; },
};
const staffing: Case = {
  family: "staffing",
  source: "Specialist lane is Mint. It has two jobs, 30 minutes each and 30 dedicated minutes. General lane is Teal. It has one 20-minute job and 20 dedicated minutes. One 30-minute float block is available and goes to the specialist shortfall first.\n\nGet coordinator sign-off before assigning the float.",
  data: { special_jobs: 2, special_minutes_each: 30, special_available_minutes: 30, general_jobs: 1, general_minutes_each: 20, general_available_minutes: 20, float_blocks_available: 1, float_block_minutes: 30 },
  selection: { firstLabel: "Mint", secondLabel: "Teal", guidance: "stated", passages: [2] },
  changedOperand(data) { data.special_available_minutes = 20; },
};
const offer = { pack_units: 5, pack_price_cents: 1000, freight_cents: 0, setup_cents: 0, refundable_deposit_cents: 0, upfront_bps: 10000 };
const purchasing: Case = {
  family: "purchasing",
  source: "Offer A: Pearl offers 5 tags per pack at $10 per pack. Offer B: Elm offers 5 tags per pack at $15 per pack.\n\nThe order is for 10 tags. Both caps are $40. Both quotes require full payment up front, with zero freight, setup or deposit.\n\nGet coordinator sign-off before placing the order.",
  data: { units: 10, expense_cap_cents: 4000, cash_cap_cents: 4000, a: { ...offer }, b: { ...offer, pack_price_cents: 1500 } },
  selection: { firstLabel: "Pearl", secondLabel: "Elm", guidance: "stated", passages: [3] },
  changedOperand(data) { (data.a as typeof offer).freight_cents = 1500; },
};

describe.each([purchasing, staffing, research])("$family decision attribution", fixture => {
  const { family, source, data, selection } = fixture;
  it("accepts quantities, names and operating conditions supported by their own roles", () => {
    expect(() => verifyDecisionOperands(family, source, data)).not.toThrow();
    expect(() => verifyDecisionSelection(family, source, data, JSON.stringify(selection))).not.toThrow();
  });
  it("withholds an in-range quantity borrowed from a different role or dimension", () => {
    const bad = structuredClone(data);
    fixture.changedOperand(bad);
    expect(() => verifyDecisionOperands(family, source, bad)).toThrow("decision_operand_attribution");
  });
  it.each(["swap", "blank", "partial"])("withholds a %s label on an explicitly named role", change => {
    const firstLabel = change === "swap" ? selection.secondLabel : change === "blank" ? "" : selection.firstLabel.slice(0, -1);
    expect(() => verifyDecisionSelection(family, source, data, JSON.stringify({ ...selection, firstLabel }))).toThrow("decision_label_attribution");
  });
  it("requires the action condition even when another genuine source passage is selected", () => {
    for (const choice of [{ guidance: "unstated", passages: [] }, { guidance: "stated", passages: [1] }]) {
      expect(() => verifyDecisionSelection(family, source, data, JSON.stringify({ ...selection, ...choice }))).toThrow("decision_governing_terms_omitted");
    }
  });
});

describe("field roles in original text", () => {
  it("keeps an observation total distinct from its labelled subsets", () => {
    const src = "Group A: Amber. Total visits: 10. Excluded visits: 3. Eligible successes: 4.\nGroup B: Blue. Visits: 12. Excluded visits: 2. Eligible successes: 6.";
    const data = { a_total: 10, a_excluded: 3, a_success: 4, b_total: 12, b_excluded: 2, b_success: 6 };
    expect(() => verifyDecisionOperands("research", src, data)).not.toThrow();
    expect(() => verifyDecisionOperands("research", src, { ...data, a_total: 3 })).toThrow("decision_operand_attribution");
    expect(() => verifyDecisionOperands("research", src.replace("Total visits: 10.", ""), { ...data, a_total: 3 })).toThrow("decision_operand_attribution");
  });

  it("distinguishes the duration of each job from the lane's stated time budget", () => {
    const src = "Specialist lane: Silver. It has 3 jobs, each taking 28 minutes. Dedicated capacity available is 65 minutes.\nGeneral lane: Gold. It has 4 jobs, each needing 35 minutes. Staffed time: 105 minutes.\nThe shared pool contains two float blocks of 15 minutes.";
    const data = { special_jobs: 3, special_minutes_each: 28, special_available_minutes: 65, general_jobs: 4, general_minutes_each: 35, general_available_minutes: 105, float_blocks_available: 2, float_block_minutes: 15 };
    expect(() => verifyDecisionOperands("staffing", src, data)).not.toThrow();
    for (const wrong of [{ general_minutes_each: 105 }, { special_available_minutes: 105 }]) {
      expect(() => verifyDecisionOperands("staffing", src, { ...data, ...wrong })).toThrow("decision_operand_attribution");
    }
  });

  it("binds charge purposes and payment shares within each named quote", () => {
    const src = "Buy 10 cards. Expense limit is $65. Cash due at placement must not exceed $50.\nOffer A: Mint. One pack of 5 cards costs $10. It charges $3 for setup and $2 for freight. Deposit is $8. The upfront portion of the invoice is 25%.\nOffer B: Bronze. One pack of 5 cards costs $9. It charges $2 for setup and $3 for freight. Deposit is $5. The placement percentage of total expense is 40 percent.";
    const data = { units: 10, expense_cap_cents: 6500, cash_cap_cents: 5000,
      a: { ...offer, setup_cents: 300, freight_cents: 200, refundable_deposit_cents: 800, upfront_bps: 2500 },
      b: { ...offer, setup_cents: 200, freight_cents: 300, refundable_deposit_cents: 500, upfront_bps: 4000 } };
    expect(() => verifyDecisionOperands("purchasing", src, data)).not.toThrow();
    for (const wrong of [{ setup_cents: 200 }, { upfront_bps: 4000 }]) {
      expect(() => verifyDecisionOperands("purchasing", src, { ...data, a: { ...data.a, ...wrong } })).toThrow("decision_operand_attribution");
    }
  });

  it("checks each charge and limit on its dimension, including cents and a full unlabelled quote", () => {
    const source = "Buy 13 visitors' badges.\nAmber Works: packs of 5 cost $3.20 each. Setup is $7.25, freight is $8.10 and the refundable deposit is $12.15. Pay 32.5% of expense at placement.\nBlue Works: packs of 5 cost $2.25 each. Setup is $8.10, freight is $12.15 and the refundable deposit is $7.25. Pay 65% of expense at placement.\n\nExpense is limited to $72.40. Cash at placement cannot exceed $53.60.";
    const data = { units: 13, expense_cap_cents: 7240, cash_cap_cents: 5360,
      a: { ...offer, setup_cents: 725, freight_cents: 810, refundable_deposit_cents: 1215, upfront_bps: 3250 },
      b: { ...offer, setup_cents: 810, freight_cents: 1215, refundable_deposit_cents: 725, upfront_bps: 6500 } };
    const mapping = JSON.stringify({ operands: { a: { offerLine: 2 }, b: { offerLine: 3 } } });
    expect(() => verifyDecisionOperands("purchasing", source, data, mapping)).not.toThrow();
    expect(() => verifyDecisionSelection("purchasing", source, data, JSON.stringify({firstLabel:"Amber Works",secondLabel:"Blue Works",passages:[],guidance:"unstated"}), mapping)).not.toThrow();
    for (const [key, wrong] of Object.entries({ units: 5, expense_cap_cents: 5360, cash_cap_cents: 7240 })) {
      expect(() => verifyDecisionOperands("purchasing", source, { ...data, [key]: wrong }, mapping)).toThrow("decision_operand_attribution");
    }
    for (const key of ["setup_cents", "freight_cents", "refundable_deposit_cents", "upfront_bps"] as const) {
      const wrong = { ...data, a: { ...data.a, [key]: data.b[key] } };
      expect(() => verifyDecisionOperands("purchasing", source, wrong, mapping)).toThrow("decision_operand_attribution");
    }
  });
  it("verifies staffing quantities independently from the number of jobs and float duration", () => {
    const src = "Special queue, blue labels: 18 tins at 15 minutes each; 140 dedicated minutes.\nGeneral queue, amber bins: 12 bins at 20 minutes each; 80 dedicated minutes.\nThe roster offers three float blocks of 25 minutes.";
    const data = { special_jobs: 18, special_minutes_each: 15, special_available_minutes: 140, general_jobs: 12, general_minutes_each: 20, general_available_minutes: 80, float_blocks_available: 3, float_block_minutes: 25 };
    expect(() => verifyDecisionOperands("staffing", src, data)).not.toThrow();
    for (const [key, wrong] of Object.entries({special_jobs:12, special_minutes_each:20, special_available_minutes:80, float_blocks_available:25, float_block_minutes:15})) {
      expect(() => verifyDecisionOperands("staffing", src, {...data, [key]:wrong})).toThrow("decision_operand_attribution");
    }
  });
  it("checks six proposed counts without requiring computed policy thresholds", () => {
    const src = "The original guide was A. Of 21 visitor sessions, 7 were ineligible; 5 eligible visitors completed the return.\nThe new guide was B. Of 28 visitor sessions, 4 were ineligible; 13 eligible visitors completed the return.";
    const data = { a_total: 21, a_excluded: 7, a_success: 5, b_total: 28, b_excluded: 4, b_success: 13 };
    expect(() => verifyDecisionOperands("research", src, data)).not.toThrow();
    for (const [key, wrong] of Object.entries({a_total:28,a_excluded:5,a_success:7,b_total:21,b_excluded:13,b_success:4})) {
      expect(() => verifyDecisionOperands("research", src, {...data, [key]:wrong})).toThrow("decision_operand_attribution");
    }
    expect(() => verifyDecisionOperands("research", src.replace("7 were ineligible", "7 were ineligible, 4 excluded"), data)).toThrow("decision_operand_attribution");
  });
  it("binds a spelled-out quantity as a whole number", () => {
    const text = staffing.source.replace("two jobs", "twenty-three jobs");
    expect(() => verifyDecisionOperands("staffing", text, { ...staffing.data, special_jobs: 23 })).not.toThrow();
    expect(() => verifyDecisionOperands("staffing", text, { ...staffing.data, special_jobs: 3 })).toThrow("decision_operand_attribution");
  });

  it("refuses ranged and obsolete dollar amounts instead of accepting one endpoint", () => {
    const source = purchasing.source.replace("Both caps are $40.", "Expense limit is $40–$60. Cash limit is $40.");
    expect(() => verifyDecisionOperands("purchasing", source, purchasing.data)).toThrow("decision_operand_attribution");
    const stale = purchasing.source.replace("Both caps are $40.", "Archived terms: both caps are $40.");
    expect(() => verifyDecisionOperands("purchasing", stale, purchasing.data)).toThrow("decision_operand_attribution");
  });

  it("requires the whole distinctive name even when its shorter form also occurs verbatim", () => {
    const source = purchasing.source.replace("Pearl offers", "Pearl North offers");
    const pick = { ...purchasing.selection, firstLabel: "Pearl" };
    expect(() => verifyDecisionSelection("purchasing", source, purchasing.data, JSON.stringify(pick))).toThrow("decision_label_attribution");
  });

  it("does not attribute a rival's only freight quote to the selected supplier", () => {
    const source = "Buy 10 tags.\nOffer A: Pearl North offers 5 tags per pack at $10 per pack. Elm quotes $5 freight. Setup is $0, the refundable deposit is $0 and we pay 100% of expense at placement.\nOffer B: Elm offers 5 tags per pack at $15 per pack. Setup is $0, freight is $5 and deposit is $0. Pay 100% of expense at placement.\n\nBoth caps are $40.";
    const data = { ...purchasing.data, a: { ...offer, freight_cents: 500 }, b: { ...offer, freight_cents: 500 } };
    expect(() => verifyDecisionOperands("purchasing", source, data)).toThrow("decision_operand_attribution");
  });

  it("omitted current permissions cannot hide behind a superseded instruction in the same paragraph", () => {
    const source = research.source.replace("Get coordinator sign-off before scheduling a follow-up.", "Former policy: approval was automatic. The current lead may schedule the follow-up only after separate review.");
    expect(() => verifyDecisionSelection("research", source, research.data, JSON.stringify({...research.selection,passages:[],guidance:"unstated"}))).toThrow("decision_governing_terms_omitted");
  });
});
