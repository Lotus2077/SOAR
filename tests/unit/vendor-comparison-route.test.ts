import { describe, expect, it } from "vitest";
import { vendorMemoRequirements, vendorMemoRequirementsV12 } from "../../src/main/general-tasks/vendor-memo";

const first = "Clover Press | quotation CP-41\nSetup $30. Printing $540.";
const second = "Canopy Print | revised rates\nSetup $45. Printing $510.";
function costs(text: string, sources: string[], version = 12) {
  const route = version === 12 ? vendorMemoRequirementsV12 : vendorMemoRequirements;
  return route(text, sources.map((_, i) => `input/0${i + 1}-source.txt`), sources).costs;
}

describe("purchasing comparison routing", () => {
  it("recognizes distinct quoted suppliers under ordinary buyer wording regardless of file count", () => {
    const request = "Which printer should we sign with for the new run?";
    const combined = [first + "\n" + second];
    expect(costs(request, combined, 11)).toBe(false);
    expect(costs(request, [first, second], 11)).toBe(true);
    expect(costs(request, combined)).toBe(true);
    expect(costs(request, [first, second])).toBe(true);
  });

  it.each([
    ["Which supplier should we choose for the framing order?", "## Pine\nFrames: USD 90.\n## Oak\nFrames: USD 82."],
    ["Who gets this order? Show what we pay.", "Supplier: Cedar Co.\nGBP 82\nSupplier: Birch Ltd.\nGBP 84"],
    ["Which should I pick?", "| Line | Vendor | Price (USD) |\n| --- | --- | --- |\n| repair | Spruce | 80 |\n| repair | Elm | 91 |"],
    ["What is my cheapest option?", "Company,Amount\nMarigold,76\nPoppy,91"],
    ["Compare the two rate cards, including costs.", "A set of rate cards."],
  ])("recognizes decision or price intent for %s", (request, offers) => {
    expect(costs(request, [offers])).toBe(true);
  });

  it.each([
    ["Compare the warranties and quality of both printers.", [first, second]],
    ["Recommend a vendor solely on delivery speed.", [first, second]],
    ["Compare the bids ignoring pricing.", [first, second]],
    ["Decide which to buy; price is out of scope.", [first, second]],
    ["Compare this single bid against budget.", [first, "## Buyer policy\nSpending cap $800."]],
    ["What will we pay?", [first, first]],
    ["Which should I select?", ["| Vendor | Price |\n| Clover | $10 |\n| Clover | $12 |"]],
    ["What would it cost?", ["## Clover\nPrinting: $60.\n## Delivery\n$12.\n## Setup fee\n$8."]],
    ["Which should we choose?", ["Supplier,Support hours\nSpruce,40\nElm,50"]],
  ] as const)("keeps %s outside the mandatory comparison", (request, offers) => {
    expect(costs(request, [...offers])).toBe(false);
    expect(costs(request, [offers.join("\n")])).toBe(false);
  });

  it("uses the named buyer brief while retaining the explicit layout override", () => {
    const r = vendorMemoRequirementsV12("Write a two-page memo using our purchasing brief.",
      ["input/01-buyer-brief.md", "input/02-offers.md"], ["Use one page. Which provider should we sign with?", first + "\n" + second]);
    expect(r.costs).toBe(true);
    expect(r.pageGoal).toBe("Write a two-page memo using our purchasing brief.");
  });
});
