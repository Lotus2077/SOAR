import { describe, expect, it } from "vitest";
import { renderVendorDecisionCostMemo, renderVendorSourceLineMemo } from "../../src/main/general-tasks/vendor-cost-table";
import { vendorSourceReferenceFeedback } from "../../src/main/general-tasks/vendor-source-reference";

const files = ["input/01-offers.txt", "input/02-brief.txt"];
const policy = "Choose the lowest eligible expense.\nExpense cap: EUR 140.";
const offers = [
  "Acme Co.", "Setup: EUR 95.", "Return crates within 3 days and with all seals intact.",
  "Beacon Ltd.", "Setup: EUR 105.", "Return crates within 4 days and with all seals intact.", "",
  "Shared terms", "Setup must be invoiced separately; never bill a cancellation as setup.",
].join("\n");
type Ref = { line?: number; endLine?: number; source?: string; quote?: string };
function fixture() {
  return {
    currency: "EUR",
    decision: { rules: [{ source: "brief.txt", line: 1 } as Ref] },
    suppliers: [
      { name: "Acme Co.", source: "offers.txt", headingLine: 1, items: [{ label: "Setup", covers: ["setup"], amount: "95", line: 2 } as Ref & {label: string; covers: string[]; amount: string}], terms: [{line:3} as Ref] },
      { name: "Beacon Ltd.", source: "offers.txt", headingLine: 4, items: [{ label: "Setup", covers: ["setup"], amount: "105", line: 5 }], terms: [{line:6} as Ref] },
    ],
  };
}
function draft(data: unknown) { return ["Decision", "```vendor-costs", JSON.stringify(data), "```", "Confirm with purchasing."].join("\n"); }
function render(data: unknown, text = offers) {
  return renderVendorSourceLineMemo(draft(data), files, [text, policy], "Write a purchasing memo.");
}

describe("v11 purchasing source lines", () => {
  it("recognizes corporate headings with a period, no blank separator, and physical CRLF source lines", () => {
    const out = render(fixture(), offers.replace(/\n/gu, "\r\n"));
    expect(out.table).toContain("95.00 [L2]");
    expect(out.table).toContain("105.00 [L5]");
    expect(out.table).toContain("[offers.txt L3 · Acme Co.] Return crates within 3 days and with all seals intact.");
    expect(out.table).toContain("[offers.txt L6 · Beacon Ltd.] Return crates within 4 days and with all seals intact.");
    expect(out.table).not.toMatch(/L3-6 · Acme Co\./u);
    expect(() => renderVendorDecisionCostMemo(draft(fixture()), files, [offers, policy], "")).toThrow("vendor_cost_invalid_decision_ledger");
  });

  it("an exact unique excerpt expands to the same full line; an excerpt cannot drop a trailing condition", () => {
    const byLine = fixture(), byText = fixture();
    byText.suppliers[0].terms = [{quote: "Return crates within 3 days"}];
    byText.suppliers[0].items[0] = {label: "Setup", covers:["setup"], amount:"95", quote:"Setup: EUR 95"};
    expect(render(byText)).toEqual(render(byLine));
    byText.suppliers[0].terms = [{line:3, quote:"Return clean containers"}];
    expect(() => render(byText)).toThrow("vendor_cost_source_ref:text:suppliers[0].terms[0]:3");
  });

  it("withholds priced fees from a competitor's section and refuses to turn a sentence mentioning a vendor into its heading", () => {
    const bad = fixture();
    bad.suppliers[0].items[0].line = 5;
    expect(() => render(bad)).toThrow("vendor_cost_source_ref:supplier:suppliers[0].items[0]:5");
    bad.suppliers[0].headingLine = 3;
    expect(() => render(bad, offers.replace("Return crates within 3 days and with all seals intact.", "The manager thought Acme Co. was the best choice.")))
      .toThrow("vendor_cost_source_ref:supplier:suppliers[0].headingLine:3");
  });

  it("shows both matches for ambiguous labels, the offending field, and a bounded content-free repair instruction", () => {
    const data = fixture();
    delete data.suppliers[0].items[0].line;
    const code = "vendor_cost_source_ref:ambiguous:suppliers[0].items[0]:2,9";
    expect(() => render(data)).toThrow(code);
    expect(vendorSourceReferenceFeedback(code)).toContain("Inspect line(s) 2,9.");
    expect(vendorSourceReferenceFeedback("vendor_cost_source_ref:ambiguous:private details:2,9")).toBeUndefined();
    expect(vendorSourceReferenceFeedback("vendor_cost_source_ref:ambiguous:suppliers[1].items[1]:2,9\nother")).toBeUndefined();
  });

  it("supports explicitly shared terms and never takes a competing charge as the missing bidder's price", () => {
    const data = fixture();
    data.suppliers[0].terms.push({line:9});
    data.suppliers[1].items[0].amount = "unknown";
    data.suppliers[1].items[0].line = 2;
    const out = render(data);
    expect(out.table).toContain("unknown [L2 (A category)]");
    expect(out.table).toContain("Setup must be invoiced separately;");
    data.suppliers[1].items[0].amount = "95";
    expect(() => render(data)).toThrow("vendor_cost_source_ref:supplier:suppliers[1].items[0]:2");
  });

  it("keeps identical commercial terms attributed to their selected supplier lines", () => {
    const same = offers.replace("within 4 days", "within 3 days");
    const out = render(fixture(), same).table;
    expect(out).toContain("L3 · Acme Co., L6 · Beacon Ltd.");
  });

  it("preserves scope, sources, amounts, heading ownership and the limits of a range", () => {
    const data = fixture();
    data.suppliers[0].items[0].covers = ["setup", "freight"];
    expect(() => render(data)).toThrow("vendor_cost_missing_component");
    data.suppliers[0].items[0].covers = ["setup"];
    data.suppliers[0].items[0].amount = "90";
    expect(() => render(data)).toThrow("vendor_cost_fee_amount_mismatch");
    data.suppliers[0].items[0].amount = "95";
    for (const n of [0, 7, 100]) {
      data.suppliers[0].terms = [{line:n}];
      expect(() => render(data)).toThrow("vendor_cost_source_ref:range:suppliers[0].terms[0]");
    }
    data.suppliers[0].terms = [{line:3, endLine:5}];
    expect(() => render(data)).toThrow("vendor_cost_source_ref:supplier:suppliers[0].terms[0]:4");
    data.suppliers[0].terms = [{source: "unselected.txt", line:2}];
    expect(() => render(data)).toThrow("vendor_cost_source_ref:source:suppliers[0].terms[0]");
  });

  it("supports a shared file with supplier names introducing flat vendor rows", () => {
    const data = fixture();
    const csv = "Supplier,Charge\nAcme Co.,Setup: EUR 95.\nBeacon Ltd.,Setup: EUR 105.";
    const flat = { ...data, suppliers: data.suppliers.map((bid,j) => ({
      name:bid.name, source:bid.source, items:bid.items.map(it => ({...it,line:j+2})), terms:[],
    })) };
    expect(render(flat,csv).table).toContain("105.00 [L3]");
    flat.suppliers[0].items[0].amount="101";
    expect(() => render(flat,csv)).toThrow("vendor_cost_fee_amount_mismatch");
    flat.suppliers[0].items[0].amount="95";
    flat.suppliers[0].items[0].line=3;
    expect(() => render(flat,csv)).toThrow("vendor_cost_source_ref:supplier:suppliers[0].items[0]:3");
  });

  it("retains supplemental-file ownership and rejects a wrong explicit amount even in a multi-line range", () => {
    const input = fixture();
    input.suppliers[0].items[0] = {...input.suppliers[0].items[0], source:"changes.txt", line:2};
    const call = () => renderVendorSourceLineMemo(draft(input), [...files,"input/03-changes.txt"],
      [offers, policy, "Beacon Ltd.\nSetup: EUR 95."], "");
    expect(call).toThrow("vendor_cost_source_ref:supplier:suppliers[0].items[0]:2");
    input.suppliers[0].items[0] = { label:"Setup", covers:["setup"], amount:"105", line:2, endLine:3 };
    expect(() => render(input)).toThrow("vendor_cost_fee_amount_mismatch");
  });

  it("checks a referenced supplier order total and refuses trailing qualifiers", () => {
    const base = fixture();
    const source = offers.replace("Setup: EUR 95.", "Setup: EUR 95.\nOrder total: EUR 95.");
    const rows = base.suppliers.map((b,j) => ({
      ...b, headingLine:b.headingLine + j,
      items: b.items.map(item => ({...item, line:item.line! + j})), terms: [],
      ...(j === 0 ? { quotedExpenseTotal: { amount:"95", line:3 } } : {}),
    }));
    expect(render({...base,suppliers:rows}, source).table).toContain("95.00 [L2]");
    expect(() => render({...base,suppliers:rows}, source.replace("Order total: EUR 95.", "Order total: EUR 95 excluding handling.")))
      .toThrow("vendor_cost_quoted_total_scope");
  });
});

describe("v12 supplier ownership on the structured route", () => {
  const quoted = offers.replace("Acme Co.\n", "Acme Co. | quote revision X-14\n")
    .replace("Beacon Ltd.\n", "Beacon Ltd. | December rate card\n");

  it("attributes lines after annotated supplier headings and retains v11 replay behavior", () => {
    expect(() => render(fixture(), quoted)).toThrow("vendor_cost_source_ref:supplier:suppliers[0].headingLine:1");
    const result = renderVendorSourceLineMemo(draft(fixture()), files, [quoted, policy], "", 12);
    expect(result.table).toContain("95.00 [L2]");
    expect(result.table).toContain("105.00 [L5]");
    const bad = fixture();
    bad.suppliers[0].items[0].line = 5;
    expect(() => renderVendorSourceLineMemo(draft(bad), files, [quoted, policy], "", 12))
      .toThrow("vendor_cost_source_ref:supplier:suppliers[0].items[0]:5");
  });

  it("binds a markdown table to its supplier column and does not borrow a competitor's row", () => {
    const table = "| Charge | Supplier | Cost |\n|---|---|---|\n| Setup | Acme Co. | EUR 95 |\n| Setup | Beacon Ltd. | EUR 105 |";
    const data = fixture();
    const flat = { ...data, suppliers: data.suppliers.map((bid, i) => ({
      name: bid.name, source: bid.source, items: bid.items.map(item => ({...item, line: i + 3})), terms: [],
    })) };
    expect(renderVendorSourceLineMemo(draft(flat), files, [table, policy], "", 12).table).toContain("105.00 [L4]");
    flat.suppliers[0].items[0].line = 4;
    expect(() => renderVendorSourceLineMemo(draft(flat), files, [table, policy], "", 12))
      .toThrow("vendor_cost_source_ref:supplier:suppliers[0].items[0]:4");
  });

  it("ends supplier attribution at a different non-offer heading", () => {
    const source = quoted + "\nDirector | purchasing decision\nCall the office on Tuesday.";
    const bad = fixture();
    bad.suppliers[1].terms = [{line:11}];
    const unrelated = source.replace("Director | purchasing decision", "Director | internal calendar");
    expect(() => renderVendorSourceLineMemo(draft(bad), files, [unrelated, policy], "", 12))
      .toThrow("vendor_cost_source_ref:supplier:suppliers[1].terms[0]:11");
  });
});
