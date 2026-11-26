import { describe, expect, it } from "vitest";
import { assertVendorDecisionGuidance, vendorDecisionGuidance, vendorDecisionGuidanceFeedback } from "../../src/main/general-tasks/vendor-decision-guidance";

const clockSources = [
  "East Mill | quote\nSend the order by noon on 9 December 2026, Pacific time.",
  "Plain Leaf Press | offer\nWe need the signed order by 4 p.m. on 8 December 2026, Pacific time.",
];
const lotSources = ["Either supplier can cover one or two sites. A split adds staff time. Choose the lowest combined cost."];
const report = "If Elm cannot cover both sites: place both sites with Oak for USD 130.25. If Oak also fails, take the USD 110.50 split.";
const goal = "Which purchasing option should I sign?";
function check(memo: string, sources: string[], protectedTable?: string): void {
  assertVendorDecisionGuidance(memo, goal, sources.map((_, i) => `input/${i}.txt`), sources, protectedTable);
}

describe("buyer-facing decision guidance", () => {
  it("grounds the scope without requiring an optional contingency or choosing a supplier", () => {
    const plain = vendorDecisionGuidance(goal, [], []);
    expect(plain).toContain("exact source conditions");
    expect(plain).not.toContain("allocations");
    const split = vendorDecisionGuidance(goal, ["offers.txt"], lotSources);
    expect(split).toContain("explicit continuity rule first");
    expect(split).toContain("cheapest feasible arrangement");
  });

  it("checks a claimed interval between the only two unambiguously dated local cutoffs", () => {
    const claim = "The cut-off is about 28 hours after Plain Leaf’s.";
    expect(() => check(claim, clockSources)).toThrow("vendor_decision_deadline_interval");
    expect(() => check(claim.replace("28", "20"), clockSources)).not.toThrow();
    expect(() => check("Book by the source cutoff. Production takes 28 hours after approval.", clockSources)).not.toThrow();
    expect(() => check("Our proposed packing deadline is 28 hours before Gloria’s.", clockSources)).not.toThrow();
  });

  it("checks date-first ISO/24-hour clocks and absolute intervals to an explicit other deadline", () => {
    const sources = ["Bid A is held until 2027-01-08 at 09:30 UTC.", "Bid B is held until 2027-01-08 at 12:00 UTC."];
    const claim = "The later deadline is 3 hours after the earlier deadline.";
    expect(() => check(claim, sources)).toThrow("vendor_decision_deadline_interval");
    expect(() => check(claim.replace("3 hours", "2.5 hours"), sources)).not.toThrow();
  });

  it.each([
    [...clockSources, "Another signer is available at 10 a.m."],
    [...clockSources, "Another quote expires by noon on 18 December 2026, Pacific time."],
    [clockSources[0], clockSources[1].replace("Pacific", "Eastern")],
    [clockSources[0], clockSources[1].replace("4 p.m.", "16-ish")],
    [clockSources[0], clockSources[1].replace("8 December", "32 December")],
    ["A by noon on 7 March 2026, Pacific time.", "B by noon on 9 March 2026, Pacific time."],
  ])("leaves ambiguous or unsupported source clocks unjudged", (...sources) => {
    expect(() => check("The deadline is 90 hours after the other bid’s cutoff.", sources)).not.toThrow();
  });

  it("holds an explicit more expensive all-lot instruction before a cheaper split on partial loss", () => {
    expect(() => check(report, lotSources)).toThrow("vendor_decision_split_order");
    expect(() => check(report.replace("USD 130.25", "USD 100.00"), lotSources)).not.toThrow();
    expect(() => check(report.replace("USD 110.50", "EUR 110.50"), lotSources)).not.toThrow();
    expect(() => check(report, ["Splits are possible. Priority is response time."])).not.toThrow();
    expect(() => check(report.replace("cannot cover both sites", "is unavailable everywhere"), lotSources)).not.toThrow();
    expect(() => check("If Elm cannot cover both sites, confirm per-site availability, then choose the cheapest feasible order.", lotSources)).not.toThrow();
  });

  it.each([
    "Continuity takes precedence. On loss of a combined offer, use the other whole order first.",
    "After partial withdrawal, use one alternate supplier before splitting.",
    "If the selected supplier cannot cover both sites, first order the two lots from its competitor.",
  ])("preserves a source-directed contingency", rule => {
    expect(() => check(report, [...lotSources, rule])).not.toThrow();
  });

  it("isolates protected evidence and gives specific repair feedback", () => {
    expect(() => check(report + "\n\nChoose the affordable order.", lotSources, report)).not.toThrow();
    expect(vendorDecisionGuidanceFeedback("vendor_decision_split_order")).toContain("individual lots");
    expect(vendorDecisionGuidanceFeedback("vendor_decision_deadline_interval")).toContain("exact dates");
    expect(vendorDecisionGuidanceFeedback("other")).toBeUndefined();
  });
});
