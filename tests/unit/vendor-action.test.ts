import { describe, expect, it } from "vitest";
import { assertVendorActionEvidence, vendorActionFeedback } from "../../src/main/general-tasks/vendor-action";

describe("v11 fallback action evidence", () => {
  const goal = "If neither offer is suitable, tell Operations what to reserve.";
  const terms = "The standby room can be hired for a fixed GBP 90 from the approved venue fund. The site lead must reserve it by the end of day 4.";
  const sources = ["Meeting room options\n\nContingency plan\n" + terms];
  const memo = "Site lead: reserve the standby room for £90.00 from the approved venue fund by end of day 4.";
  const check = (text: string, material = sources, protectedComparison?: string) =>
    assertVendorActionEvidence(text, goal, ["input/01-options.txt"], material, protectedComparison);
  it("accepts an ordinary action paragraph, using its operative price and attribution", () => {
    expect(() => check(memo)).not.toThrow();
    expect(() => check(memo.replace("reserve", "book"))).not.toThrow();
  });
  it.each(["the fixed rate", "GBP 900", "EUR 90", "-£90", "£9.00"])("holds missing, wrong-currency and incorrect amounts (%s)", value => {
    expect(() => check(memo.replace("£90.00", value))).toThrow("vendor_cost_action_amount_missing");
  });
  it.each([["Site lead:", "Director:"], ["day 4.", "day 40."], ["the approved venue fund", "another fund"],
    ["the approved venue fund","the not yet approved venue fund"], ["standby room","private lounge"]])(
    "requires the asserted source details (%s)", (key, replacement) => {
      expect(() => check(memo.replace(key,replacement))).toThrow("vendor_cost_action_terms_missing");
    });
  it("does not use the price in a protected comparison or a separate bid sentence", () => {
    const onlyInTable = "Cost comparison (GBP)\nRoom hire GBP 90";
    expect(() => check(memo.replace("£90.00", "the fixed rate")+"\n"+onlyInTable, sources, onlyInTable))
      .toThrow("vendor_cost_action_amount_missing");
    expect(() => check(memo.replace("£90.00","a fixed rate") + " The losing supplier's quote is also GBP 90."))
      .toThrow("vendor_cost_action_amount_missing");
  });
  it("keeps the basis on a priced rate", () => {
    const hourly = ["Fallback:\nThe spare car can be rented for USD 36 per hour."];
    expect(() => check("Rent the spare car for USD 36.",hourly)).toThrow("vendor_cost_action_terms_missing");
    expect(() => check("Rent the spare car for USD 36 per hour.",hourly)).not.toThrow();
  });
  it("preserves conditional or competing terms without asserting an invented single fee", () => {
    const amended = "Book the van for USD 80, subject to final approval. The USD 60 price was withdrawn.";
    expect(() => check("Book the van for USD 60.",["Plan B\n" + amended])).toThrow("vendor_cost_action_ambiguous");
    expect(() => check("Defer booking the van until the new amount and approval are confirmed.",["Plan B\n" + amended])).not.toThrow();
    expect(() => check("Book the van for USD 60.\n\n" + amended,["Plan B\n" + amended])).toThrow("vendor_cost_action_ambiguous");
  });
  it("recognizes a plain conditional instruction without a labelled section", () => {
    const source = "If neither offer qualifies, reserve the store room for GBP 10 by Friday.";
    expect(() => check("Reserve the store room by Friday.",[source])).toThrow("vendor_cost_action_amount_missing");
    expect(() => check("Reserve the store room for GBP 10 by Friday.",[source])).not.toThrow();
  });
  it("leaves everyday bid totals and qualitative requests without identified priced actions alone", () => {
    expect(() => check("Retain the furniture lease as proposed.",["Office lease: EUR 2,000"])).not.toThrow();
    expect(() => assertVendorActionEvidence("Approve the original bid.", "Choose an eligible bid.", ["choices.txt"],sources)).not.toThrow();
  });
  it("validates buyer-supplied actions in the typed goal and in a selected buyer brief, even with no action in the memo", () => {
    const buyer = "If no bid qualifies, state the backup plan.\n\nFallback\n" + terms;
    for (const [taskGoal, names, evidence] of [[buyer, [], []], ["Follow my instructions.", ["input/01-buyer-brief.md"], [buyer]]] as const) {
      expect(() => assertVendorActionEvidence("Both bids fail inspection.",taskGoal,names,evidence)).toThrow("vendor_cost_action_amount_missing");
      expect(() => assertVendorActionEvidence(memo,taskGoal,names,evidence)).not.toThrow();
    }
  });
  it("does not mistake a fixed fee for a rate or overlook a second contradictory instruction", () => {
    expect(() => check(memo.replace("£90.00","£90.00 per day"))).toThrow("vendor_cost_action_terms_missing");
    expect(() => check(memo.replace("£90.00","£60.00") + "\n\n" + memo)).toThrow("vendor_cost_action_amount_missing");
    expect(() => check(memo + "\n\n" + memo.replace("standby room","luxury suite"))).toThrow("vendor_cost_action_terms_missing");
  });
  it("permits a clearly conditional alternative to remain unused after a positive primary award", () => {
    expect(() => check("Issue the purchase order to the qualifying bidder. No standby booking is needed.")).not.toThrow();
    expect(() => check("Do not issue the purchase order; both bids fail.")).toThrow("vendor_cost_action_amount_missing");
  });
  it("rejects conflicting action deadlines or objects even if an accurate source statement is pasted alongside", () => {
    expect(() => check("Book the standby room for GBP 90 by end of day 40. " + terms)).toThrow("vendor_cost_action_terms_missing");
    expect(() => check("Book the other venue for GBP 90 by end of day 4. " + terms)).toThrow("vendor_cost_action_terms_missing");
  });
  it("carries a separate source paragraph that expressly qualifies the same booking", () => {
    const split = ["Fallback\nThe spare hall can be hired for USD 60.\n\nThe facilities lead must reserve it by Friday."];
    expect(() => check("Book the spare hall for USD 60.",split)).toThrow("vendor_cost_action_terms_missing");
    expect(() => check("Facilities lead: book the spare hall for USD 60 by Friday.",split)).not.toThrow();
  });
  it("gives static repair instructions without echoing the buyer's material", () => {
    expect(vendorActionFeedback("vendor_cost_action_amount_missing")).toContain("price and currency beside the action");
    expect(vendorActionFeedback("other")).toBeUndefined();
  });
});
