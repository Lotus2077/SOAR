import { describe, expect, it } from "vitest";
import { buildPurchasingUnitPacket, parsePurchasingUnitMapping } from "../../src/main/general-tasks/purchasing-unit-evidence";
import { calculateDecision } from "../../src/main/general-tasks/calculated-decision";

const terms = { setup_cents: 0, freight_cents: 0, refundable_deposit_cents: 0, upfront_bps: 5000 };
const mapping = (a = 3, b = 4) => JSON.stringify({ operands: { units: 32, expense_cap_cents: 10000, cash_cap_cents: 10000,
  a: { offerLine: a, ...terms }, b: { offerLine: b, ...terms } } });
const source = (first: string, second = "crates of 8 cost $16.75 each.") =>
  ["Buy 32 individual markers.", "", "Offer A, Atlas: " + first, "Offer B, Canal: " + second].join("\n");

describe("purchasing quote units", () => {
  it.each(["12 markers per crate at $21.00 a crate.", "crate size: 12; crate price: $21.00.", "Its crate size is 12 units and its crate price is $21.00.",
    "12 markers in each case for $21.00.", "12-unit boxes at $21.00 each."])("reads price and physical pack size from the supplier citation: %s", line => {
    const data = parsePurchasingUnitMapping(mapping(), source(line + " A planning note estimates 3 packs to order."));
    expect(data.a).toMatchObject({ pack_units: 12, pack_price_cents: 2100 });
    expect(data.b).toMatchObject({ pack_units: 8, pack_price_cents: 1675 });
    expect(calculateDecision("purchasing", data)).toMatchObject({ a_packs: 3, b_packs: 4, a_expense_cents: 6300, b_expense_cents: 6700 });
  });
  it("requests the numbered quote and derives package dimensions without accepting model-supplied replacements", () => {
    const evidence = source("12 per crate, $21 per crate.");
    const packet = buildPurchasingUnitPacket("Pick a quote.", evidence);
    expect(JSON.parse(packet.messages[1]!.content as string).lines[2]).toEqual({ line: 3, text: evidence.split("\n")[2] });
    const input = JSON.parse(mapping()); input.operands.a.pack_units = 3;
    expect(() => parsePurchasingUnitMapping(JSON.stringify(input), evidence)).toThrow();
    expect(() => parsePurchasingUnitMapping(mapping(4, 3), evidence)).toThrow();
    expect(() => parsePurchasingUnitMapping(mapping(1, 4), evidence)).toThrow();
  });
  it("binds the price to the supplier who actually quoted it", () => {
    const missing = source("Each crate contains 12 units. Canal quoted $19 per crate; Atlas has not determined its own merchandise price.");
    expect(() => parsePurchasingUnitMapping(mapping(), missing)).toThrow();
    const both = source("Each crate contains 12 units. Canal quoted $19 per crate. Atlas charges $21 per crate.");
    expect(parsePurchasingUnitMapping(mapping(), both).a.pack_price_cents).toBe(2100);
  });
  it.each(["Buy 3 packs at $21 per pack.", "8 to 12 markers per pack at $21 per pack.",
    "12 per case at $21 per case or 16 per case at $27 per case.", "12 per case with no quoted case price.",
    "12–14 markers per case at $21 per case.", "12 markers per crate at $2 per marker.", "crate of 12 costs $2/item.",
    "12 markers per crate. $240 per pallet.", "12 markers per crate. Freight is charged at $25 per crate.",
    "at least 12 markers per crate at $21 per crate.", "12 packs of markers per crate at $22 per crate.",
    "Our rival Canal sells 12 markers per crate at $22 per crate. Our own price is pending.", "12 per case costs $21 per item.", "Old example: 12 per case at $21 per case."])("withholds unsupported or ambiguous dimensions: %s", line => {
    expect(() => parsePurchasingUnitMapping(mapping(), source(line))).toThrow();
  });
});
