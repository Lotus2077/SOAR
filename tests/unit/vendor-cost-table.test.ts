import { describe, expect, it } from "vitest";
import { hasVendorCostBlock, renderVendorCostMemo } from "../../src/main/general-tasks/vendor-cost-table";

const inputs = ["input/01-north.txt", "input/02-harbor.txt", "input/03-policy.txt"];
function ledger() {
  return {
    currency: "GBP",
    suppliers: [
      { name: "North Storage and Transfer Cooperative", source: "north.txt", items: [
        { label: "Crate and delivery", covers: ["crate", "delivery"], amount: "89.16" },
        { label: "Permit", covers: ["permit"], amount: "2.01", source: "policy.txt" },
        { label: "Credit", covers: ["credit"], amount: "-0.17" },
        { label: "Signing advance", covers: ["advance"], amount: "20.00", kind: "deposit" },
      ] },
      { name: "Harbor", source: "harbor.txt", items: [
        { label: "Crate", covers: ["crate"], amount: "96.99" },
        { label: "Delivery", covers: ["delivery"], amount: "included" },
        { label: "Permit", covers: ["permit"], amount: "2.01", source: "policy.txt" },
        { label: "Credit", covers: ["credit"], amount: "0.00" },
      ] },
    ],
  };
}
function markup(data: unknown) {
  return ["Buy the cheaper eligible offer.", "```vendor-costs", JSON.stringify(data), "```", "Buyer signs. Desk books."].join("\n");
}

describe("vendor cost table", () => {
  it("renders every component and the corresponding sums from one ledger, with advances outside the sum", () => {
    const { text, table } = renderVendorCostMemo(markup(ledger()), inputs);
    expect(text).toBe(`Buy the cheaper eligible offer.\n${table}\nBuyer signs. Desk books.`);
    expect(table).toContain("A = North Storage and Transfer Cooperative [north.txt]");
    expect(table).toContain("B = Harbor [harbor.txt]");
    expect(table).toContain("[1] policy.txt");
    expect(table).toMatch(/Permit\s+2\.01 \[1\]\s+2\.01 \[1\]/u);
    expect(table).toMatch(/Crate and delivery \(crate \+ delivery\)\s+89\.16\s+—/u);
    expect(table).toMatch(/Delivery\s+—\s+included/u);
    expect(table).toMatch(/Credit\s+-0\.17\s+0\.00/u);
    expect(table).toMatch(/Total expense\s+91\.00\s+99\.00/u);
    expect(table).toMatch(/Deposits \/ advances \(separate\)[\s\S]+Signing advance\s+20\.00/u);
    const changed = ledger();
    changed.suppliers[0].items[0].amount = "89.17";
    const recalculated = renderVendorCostMemo(markup(changed), inputs).table;
    expect(recalculated).toMatch(/Total expense\s+91\.01\s+99\.00/u);
    expect(recalculated).toMatch(/\b89\.17\b/u);
  });

  it("requires each supplier to cover a component exactly once, including a component already in a bundle", () => {
    const bids = ledger();
    bids.suppliers[0].items.push({ label: "Delivery", covers: ["delivery"], amount: "8.12" });
    expect(() => renderVendorCostMemo(markup(bids), inputs)).toThrow("vendor_cost_overlapping_components");
    bids.suppliers[0].items.pop();
    bids.suppliers[1].items.splice(1, 1);
    expect(() => renderVendorCostMemo(markup(bids), inputs)).toThrow("vendor_cost_missing_component");
    bids.suppliers[1].items.push({ label: "Await shipping quote", covers: ["delivery"], amount: "unknown" });
    const { table } = renderVendorCostMemo(markup(bids), inputs);
    expect(table).toMatch(/Total expense\s+91\.00\s+unknown/u);
  });

  it("can mark a charge applicable to only one bid without treating a missing required price as zero", () => {
    const bids = ledger();
    bids.suppliers[0].items.push({ label: "Depot access", covers: ["access"], amount: "3.51", source: "policy.txt" });
    bids.suppliers[1].items.push({ label: "Depot access", covers: ["access"], amount: "not_applicable", source: "policy.txt" });
    const { table } = renderVendorCostMemo(markup(bids), inputs);
    expect(table).toMatch(/Depot access\s+3\.51 \[1\]\s+n\/a \[1\]/u);
    expect(table).toMatch(/Total expense\s+94\.51\s+99\.00/u);
    bids.suppliers[1].items.at(-1)!.amount = "unknown";
    expect(renderVendorCostMemo(markup(bids), inputs).table).toMatch(/Total expense\s+94\.51\s+unknown/u);
  });

  it("compares exact, independently stated order totals with the sum even when the model mislabels a bundled charge", () => {
    const bids = ledger(), statement = "The whole order total is GBP 91.00.";
    const texts = ["North fixed offer.\r\n" + statement + "\r\n", "Harbor offer", "Terms"];
    const reference = { amount: "91.00", quote: statement };
    Object.assign(bids.suppliers[0], { quotedExpenseTotal: reference });
    expect(renderVendorCostMemo(markup(bids), inputs, texts).table).toMatch(/Total expense\s+91\.00\s+99\.00/u);
    // The reader misclassified the bundle's full price as crate-only, then added delivery again.
    // All keys still cover the same scope; the supplier's independent total exposes the double count.
    bids.suppliers[0].items[0] = { label: "Crate", covers: ["crate"], amount: "89.16" };
    bids.suppliers[0].items.push({ label: "Delivery", covers: ["delivery"], amount: "9.00" });
    expect(() => renderVendorCostMemo(markup(bids), inputs, texts)).toThrow("vendor_cost_quoted_total_mismatch");
    reference.amount = "100.00";
    expect(() => renderVendorCostMemo(markup(bids), inputs, texts)).toThrow("vendor_cost_quoted_total_amount");
  });

  it("refuses an unbound total, duplicates, cherry-picked quotes, a different currency, or a partial-charge statement", () => {
    const bids = ledger(), reference = { amount: "91.00", quote: "The whole order total is GBP 91.00." };
    Object.assign(bids.suppliers[0], { quotedExpenseTotal: reference });
    expect(() => renderVendorCostMemo(markup(bids), inputs)).toThrow("vendor_cost_quoted_total_source");
    expect(() => renderVendorCostMemo(markup(bids), inputs, ["Other", reference.quote])).toThrow("vendor_cost_quoted_total_source");
    for (const source of [reference.quote + " Extra handling applies.", [reference.quote, reference.quote].join("\n")])
      expect(() => renderVendorCostMemo(markup(bids), inputs, [source])).toThrow("vendor_cost_quoted_total_source");
    for (const quote of ["Signing advance for the full order is GBP 91.00.", "Order price: GBP 91.00 per month.",
      "Freight for the entire order: GBP 91.00.", "Order price: GBP 91.00 excluding delivery."]) {
      reference.quote = quote;
      expect(() => renderVendorCostMemo(markup(bids), inputs, [quote])).toThrow("vendor_cost_quoted_total_scope");
    }
    reference.quote = "Order price: CAD 91.00.";
    expect(() => renderVendorCostMemo(markup(bids), inputs, [reference.quote])).toThrow("vendor_cost_quoted_total_amount");
  });

  it("requires a real quote citation and does not guess between duplicate filenames", () => {
    const bids = ledger();
    bids.suppliers[1].source = "made-up.txt";
    expect(() => renderVendorCostMemo(markup(bids), inputs)).toThrow("vendor_cost_unselected_or_ambiguous_source");
    bids.suppliers[1].source = "harbor.txt";
    const colliding = [...inputs, "input/04-harbor.txt"];
    expect(() => renderVendorCostMemo(markup(bids), colliding)).toThrow("vendor_cost_unselected_or_ambiguous_source");
    bids.suppliers[1].source = "input/02-harbor.txt";
    expect(renderVendorCostMemo(markup(bids), colliding).table).toContain("Harbor [02-harbor.txt]");
    bids.suppliers[1].items[2].source = "other terms.pdf";
    expect(() => renderVendorCostMemo(markup(bids), colliding)).toThrow("vendor_cost_unselected_or_ambiguous_source");
  });

  it("keeps three bids aligned without padding columns to their supplier names", () => {
    const bids = ledger();
    const third = structuredClone(bids.suppliers[1]);
    third.name = "Juniper Cooperative for Secure Regional Shipping and Archival Storage";
    third.source = "juniper.txt";
    third.items[0].amount = "81.99";
    bids.suppliers.push(third);
    const { table } = renderVendorCostMemo(markup(bids), [...inputs, "juniper.txt"]);
    expect(table).toContain(`C = ${third.name} [juniper.txt]`);
    expect(table).toMatch(/Total expense\s+91\.00\s+99\.00\s+84\.00/u);
    const totalLine = table.split("\n").find(line => line.startsWith("Total expense"));
    expect(totalLine!.length).toBeLessThan(80);
  });

  it("rejects ambiguous JSON, output totals and monetary values outside the supported decimal form", () => {
    const bids = ledger();
    for (const invalid of ["1e4", "1.009", "NaN", "$30", "0.00 plus tax", "1234567890123.00", 9.50]) {
      const draft = markup(bids).replace('"89.16"', JSON.stringify(invalid));
      expect(() => renderVendorCostMemo(draft, inputs)).toThrow("vendor_cost_invalid_ledger");
    }
    const duplicate = markup(bids).replace('"89.16"', '"89.16","amount":"99.16"');
    expect(() => renderVendorCostMemo(duplicate, inputs)).toThrow("vendor_cost_invalid_json");
    const suppliedTotal = markup(bids).replace('"name":"Harbor"', '"name":"Harbor","total":"199.99"');
    expect(() => renderVendorCostMemo(suppliedTotal, inputs)).toThrow("vendor_cost_invalid_ledger");
    const subtotalItem = markup(bids).replace('"label":"Crate"', '"label":"Subtotal, vendor"');
    expect(() => renderVendorCostMemo(subtotalItem, inputs)).toThrow("vendor_cost_summary_as_component");
    const duplicateName = markup(bids).replace("North Storage and Transfer Cooperative", "harbor");
    expect(() => renderVendorCostMemo(duplicateName, inputs)).toThrow("vendor_cost_duplicate_supplier");
  });

  it("rejects missing, malformed and repeated blocks and preserves surrounding CRLF text", () => {
    const original = markup(ledger());
    for (const broken of [original.replace("```vendor-costs", "~~~vendor-costs"), original.replace("\n```\n", "\n")]) {
      expect(hasVendorCostBlock(broken)).toBe(true);
      expect(() => renderVendorCostMemo(broken, inputs)).toThrow("vendor_cost_invalid_block");
    }
    expect(hasVendorCostBlock("Consider vendor costs before ordering.")).toBe(false);
    expect(hasVendorCostBlock("Comparison: " + original.slice(original.indexOf("```vendor-costs")))).toBe(true);
    expect(() => renderVendorCostMemo("Old plain text.", inputs)).toThrow("vendor_cost_invalid_block");
    expect(() => renderVendorCostMemo(original + "\n" + original, inputs)).toThrow("vendor_cost_multiple_blocks");
    const { text, table } = renderVendorCostMemo(original.replace(/\n/gu, "\r\n"), inputs);
    expect(text).toBe(`Buy the cheaper eligible offer.\r\n${table}\r\nBuyer signs. Desk books.`);
    expect(table.replace(/\r\n/gu, "")).not.toContain("\n");
  });
});
