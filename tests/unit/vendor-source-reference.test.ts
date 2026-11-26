import { describe, expect, it } from "vitest";
import { renderVendorDecisionCostMemo, renderVendorSourceLineMemo, vendorLedgerFieldFeedback } from "../../src/main/general-tasks/vendor-cost-table";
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

describe("v13 purchasing source ownership and repair", () => {
  const lines = [
    "Buyer brief with offer | Maplecove Tools | quote M-8", "Buyer needs the kits this week.", "",
    "Maplecove quote for 20:", "Kits: EUR 95.",
    "Offer | Hillport Supply | quote H-2", "Kits: EUR 105.",
  ];
  const data = () => ({
    currency: "EUR", decision: {rules: [{source: "offers.txt", line: 2}]},
    suppliers: ["Maplecove Tools", "Hillport Supply"].map((name, i) => ({
      name, source: "offers.txt", headingLine: i === 0 ? 4 : 6,
      items: [{label:"Kits",covers:["kits"],amount:i === 0 ? "95" : "105",line:i === 0 ? 5 : 7}],
    })),
  });
  const project = (ledger: unknown, source: string[], version: 12 | 13 = 13) =>
    renderVendorSourceLineMemo(draft(ledger), files, [source.join("\n"),policy], "", version);

  it("binds a source-anchored short title and a role/name/quote heading, preserving historical ownership", () => {
    expect(project(data(), lines).table).toContain("105.00 [L7]");
    expect(() => project(data(), lines, 12)).toThrow("vendor_cost_source_ref:supplier:suppliers[0].headingLine:4");
    const wrong = data();
    wrong.suppliers[0].items[0].line = 7;
    expect(() => project(wrong, lines)).toThrow("vendor_cost_source_ref:supplier:suppliers[0].items[0]:7");
  });

  it("requires an unambiguous preceding source identity and refuses prose or competitor mentions as headings", () => {
    for (const [changedLine, replacement] of [
      [0, "A buyer spoke with Maplecove Tools."],
      [3, "Maple quote for 20:"],
      [3, "The comparison favors Maplecove Tools for the order."],
      [3, "Hillport quote for 20:"],
      [3, "Maplecove quote for 20 if the director approves:"],
      [3, "Maplecove or Hillport quote for 20:"],
    ] as const) {
      const source = [...lines]; source[changedLine] = replacement;
      expect(() => project(data(), source)).toThrow("vendor_cost_source_ref:supplier:suppliers[0].headingLine:4");
    }
    const ambiguous = data(); ambiguous.suppliers[1].name = "Maplecove Supply";
    const samePrefix = [...lines];samePrefix[5]="Offer | Maplecove Supply | quote S-2";
    expect(() => project(ambiguous, samePrefix)).toThrow("vendor_cost_source_ref:supplier:suppliers[0].headingLine:4");
  });

  it("ends line ownership on an unknown offer, including in a file assigned to just one ledger supplier", () => {
    const ledger = data(); ledger.suppliers[1].source = "brief.txt";
    ledger.suppliers[0].items[0].line = 7;
    const second = ["", "", "", "", "", "Hillport Supply", "Kits: EUR 105."].join("\n");
    const foreign = [...lines]; foreign[5]="Offer | Unrepresented Bidder | quote Z-12";
    expect(() => renderVendorSourceLineMemo(draft(ledger),files,[foreign.join("\n"),second],"",13))
      .toThrow("vendor_cost_source_ref:supplier:suppliers[0].items[0]:7");
  });

  it("asks for a separately priced mandatory component at its physical line and recognizes complete rows", () => {
    const source = [...lines];
    source[4] = "Kits: EUR 95. One ground freight charge EUR 12 per shipment.";
    source[6] = "Kits: EUR 105. One ground freight charge EUR 10 per shipment.";
    const message = "vendor_cost_source_ref:omitted_charge:suppliers[0].items[0]:5";
    expect(() => project(data(), source)).toThrow(message);
    expect(vendorSourceReferenceFeedback(message)).toContain("Add or correct its expense row");
    const ledger = data();
    ledger.suppliers.forEach((supplier,i) => supplier.items.push({label:"ground freight charge", covers:["shipping"], amount:i ? "10" : "12",line:i ? 7 : 5}));
    expect(project(ledger, source).table).toContain("107.00");
  });

  it("requires a source-matched positive charge even when the base or an unrelated option names a component", () => {
    const source = [...lines];
    source[4] = "Kits: EUR 95. Ground handling fee: EUR 8 per booking. Optional reusable bags are available. Priority handling is optional.";
    source[6] = "Kits: EUR 105. Handling fee: EUR 8 per booking. Handling is optional for Hillport.";
    const err = "vendor_cost_source_ref:omitted_charge:suppliers[0].items[0]:5";
    const bundled = data(); bundled.suppliers.forEach(b => b.items[0].covers.push("handling"));
    expect(() => project(bundled,source)).toThrow(err);
    for (const amount of ["included","0","6","9","unknown"]) {
      const ledger = data();
      ledger.suppliers.forEach((b,i) => b.items.push({label:i ? "Handling fee" : "Ground handling fee", covers:["handling"], amount, line:i ? 7 : 5}));
      expect(() => project(ledger,source)).toThrow(err);
    }
    const extended = data();
    source[1] = "Buyer requires two bookings.";
    extended.suppliers.forEach((b,i) => b.items.push({label:i ? "Handling fee" : "Ground handling fee", covers:["handling"], amount:i ? "0" : "16", line:i ? 7 : 5}));
    expect(project(extended,source).table).toContain("111.00");
  });

  it.each([
    "One optional freight charge EUR 12 per shipment.",
    "One freight charge EUR 12 per shipment if expedited.",
    "One freight charge EUR 12 per shipment. Waived for this order.",
    "One freight charge EUR 12 per shipment.\nWaived for this order.",
    "One freight charge EUR 12 per shipment. Included in the kit total.",
    "One freight charge EUR 0 per shipment.",
  ])("does not add an expense for an optional, waived, included or zero charge: %s", clause => {
    const source=[...lines];source[4] += " " + clause;
    const ledger = data();
    if (clause.includes("\n")) { ledger.suppliers[1].headingLine++; ledger.suppliers[1].items[0].line++; }
    expect(project(ledger,source).table).toContain("95.00");
  });

  it("names the first invalid field and withholds arbitrary keys and values in repair feedback", () => {
    const invalid = data(); invalid.suppliers[0].items[0].covers = ["private supplied value"];
    const expected = "vendor_cost_ledger_field:value:suppliers[0].items[0].covers[0]";
    expect(() => project(invalid, lines)).toThrow(expected);
    expect(vendorLedgerFieldFeedback(expected)).toContain("without spaces");
    const extra = data();Object.assign(extra.decision.rules[0], {"untrusted key":"untrusted value"});
    const badKey = "vendor_cost_ledger_field:unknown_keys:decision.rules[0]";
    expect(() => project(extra,lines)).toThrow(badKey);
    expect(vendorLedgerFieldFeedback(badKey)).toContain("Remove keys outside");
    expect(vendorLedgerFieldFeedback("vendor_cost_ledger_field:unknown_keys:decision.private")).toBeUndefined();
    expect(() => project(invalid,lines,12)).toThrow("vendor_cost_invalid_decision_ledger");
  });
});
