import { describe, expect, it } from "vitest";
import { renderVendorCostMemo, renderVendorDecisionCostMemo } from "../../src/main/general-tasks/vendor-cost-table";

const filenames = ["input/01-stone.txt", "input/02-linen.txt", "input/03-buyer.txt"];
const condition = "The case is refundable only if all trays are returned clean and with intact seals.";
const policy = "Expense cap: GBP 150.\nSigning cash limit: GBP 40.\nChoose the lowest expense among offers meeting both.";
const sources = [
  ["Stage package: GBP 100.", "Total due at signing: GBP 60.", condition].join("\n"),
  ["Stage package: GBP 110.", "Total due at signing: GBP 35."].join("\n"),
  policy,
];
function fixture() {
  return {
    currency: "GBP",
    decision: { rules: [{ source: "buyer.txt", quote: "Choose the lowest expense among offers meeting both." }] },
    suppliers: [
      { name: "Stone", source: "stone.txt", items: [
        { label: "Stage package", covers: ["room", "av"], amount: "100", quote: "Stage package: GBP 100." },
      ], terms: [] as {quote: string; source?: string}[], signing: { quote: "Total due at signing: GBP 60." } },
      { name: "Linen", source: "linen.txt", items: [
        { label: "Stage package", covers: ["room", "av"], amount: "110", quote: "Stage package: GBP 110." },
      ], terms: [] as {quote: string; source?: string}[], signing: { quote: "Total due at signing: GBP 35." } },
    ],
  };
}
function markup(data: unknown, intro = "Decision memo") {
  return [intro, "```vendor-costs", JSON.stringify(data), "```", "Notify the buyer."].join("\n");
}
function project(data = fixture(), texts = sources, names = filenames, goal = "Choose a stage package.") {
  return renderVendorDecisionCostMemo(markup(data), names, texts, goal);
}

describe("v10 source-bound purchasing decisions", () => {
  it("preserves the complete material return clause, commercial labels and rationale across prose edits", () => {
    const { text, table } = project();
    expect(table).toContain("Lowest expense within the expense cap and signing cap: Linen. Stone exceeds signing cap.");
    expect(table).toContain(condition);
    expect(table).toContain("Total due at signing: GBP 35.");
    expect(table).toContain("Signing cash limit: GBP 40.");
    expect(table).toMatch(/Stage package\s+100\.00\s+110\.00/u);
    expect(text).not.toMatch(/room|\bav\b/iu);
    expect(renderVendorDecisionCostMemo(markup(fixture(), "Short"), filenames, sources, "").table).toBe(table);
  });

  it("keeps complete multiline refund conditions that were missing from model-supplied terms", () => {
    const refund = "Refund conditions:\n- retain the seal\n- return both pieces by Friday";
    const texts = [sources[0].replace(condition, refund), ...sources.slice(1)];
    expect(project(fixture(), texts).table).toContain(refund);
    const bad = fixture();
    bad.suppliers[0].terms = [{quote: "The case is refundable only if all trays are returned clean."}];
    expect(() => project(bad)).toThrow("vendor_cost_decision_source_quote");
  });

  it("rejects a label that mentions an additional service or turns a negative into a positive", () => {
    const bad = fixture();
    bad.suppliers[0].items[0].label = "Stage package and engineers";
    expect(() => project(bad)).toThrow("vendor_cost_fee_label_source");
    const label = "refundable";
    bad.suppliers[0].items[0] = {label, covers:["room", "av"], amount:"100", quote:"Nonrefundable booking: GBP 100."};
    expect(() => project(bad, [bad.suppliers[0].items[0].quote, ...sources.slice(1)])).toThrow("vendor_cost_fee_label_source");
  });

  it("excludes bids breaching a cap, preserves ties, and never claims a unique winner for unknown signing cash", () => {
    const bids = fixture();
    const texts = [...sources];
    texts[2] = policy.replace("GBP 40.", "GBP 20.");
    expect(project(bids, texts).table).toContain("No bid meets the expense cap and signing cap.");
    texts[2] = policy.replace("GBP 40.", "GBP 80.");
    texts[1] = texts[1].replace("GBP 110.", "GBP 100.");
    bids.suppliers[1].items[0].amount = "100";
    bids.suppliers[1].items[0].quote = "Stage package: GBP 100.";
    expect(project(bids, texts).table).toContain("Lowest expense within the expense cap and signing cap (tie): Stone, Linen.");
    const tentative = "The GBP 35 deposit may be due at signing or later, subject to confirmation.";
    bids.suppliers[1].signing = {quote: tentative};
    texts[1] = texts[1].replace("Total due at signing: GBP 35.", tentative);
    expect(project(bids, texts).table).toContain("unresolved because a required amount is unknown");
    expect(project(bids, texts).table).toContain(tentative);
  });

  it("preserves other wording, mixed currencies and conflicting policy without converting them into a ranking", () => {
    for (const limit of ["Signing cash limit: USD 40.", "Signing cash limit: GBP 40 unless the retainer is waived.",
      "Original signing limit GBP 90; maximum signing cash GBP 40.", "Signing cash limit: GBP 40.\nSigning cash limit: GBP 65."]) {
      const texts = [...sources];
      texts[2] = policy.replace("Signing cash limit: GBP 40.", limit);
      const output = project(fixture(), texts).table;
      expect(output).toContain("Financial ranking requires interpretation");
      expect(output).not.toContain("Lowest expense within");
      expect(output).toContain(limit.split("\n")[0]);
    }
  });

  it("compares costs in a shared source without assigning another supplier's signing evidence", () => {
    const bids = fixture(), texts = [sources.slice(0, 2).join("\n"), policy];
    for (const bid of bids.suppliers) bid.source = "quotes.txt";
    const names = ["input/01-quotes.txt", "input/02-buyer.txt"];
    const shared = project(bids, texts, names).table;
    expect(shared).toContain("Financial ranking requires interpretation");
    expect(shared.split(condition)).toHaveLength(2);
    for (const bid of bids.suppliers) {
      const signed = bid.name + ": " + bid.signing.quote;
      texts[0] = texts[0].replace(bid.signing.quote, signed);
      bid.signing.quote = signed;
    }
    expect(project(bids, texts, names).table).toContain("Stone: Total due at signing: GBP 60.");
    expect(project(bids, texts, names).table).not.toContain("Lowest expense");
  });

  it("preserves hyphenated negation and forbids contradicting a simple source price", () => {
    const bids = fixture();
    bids.suppliers[0].items[0].label = "refundable reservation fee";
    bids.suppliers[0].items[0].quote = "Non-refundable reservation fee: GBP 100.";
    expect(() => project(bids, [bids.suppliers[0].items[0].quote, ...sources.slice(1)])).toThrow("fee_label_source");
    const price = fixture();
    price.suppliers[0].items[0].amount = "90";
    expect(() => project(price)).toThrow("fee_amount_mismatch");
  });

  it("keeps a documented unit rate usable without issuing a host ranking on the extension", () => {
    const bids = fixture();
    const rate = "Daily stage rate: GBP 50.";
    bids.suppliers[0].items[0] = { label: "Daily stage rate", covers: ["room", "av"], amount: "100", quote: rate };
    const output = project(bids, [sources[0].replace("Stage package: GBP 100.", rate), ...sources.slice(1)]).table;
    expect(output).toContain("Daily stage rate");
    expect(output).toContain("Financial ranking requires interpretation");
  });

  it("does not rank an unexplained price line or treat a competing charge as this bidder's missing price", () => {
    const bids = fixture();
    const texts = [sources[0] + "\nInsurance fee: GBP 20.", ...sources.slice(1)];
    const output = project(bids, texts).table;
    expect(output).not.toContain("Lowest expense");
    expect(output).toContain("Financial ranking requires interpretation");
    bids.suppliers[0].items.push({ label: "Insurance fee", covers: ["insurance"], amount: "20", quote: "Insurance fee: GBP 20." });
    for (const missing of ["unknown", "not_applicable"]) {
      const incomplete = { label: "Insurance fee", covers: ["insurance"], amount: missing };
      const data = { ...bids, suppliers: [bids.suppliers[0], { ...bids.suppliers[1], items: [...bids.suppliers[1].items, incomplete] }] };
      const draft = renderVendorDecisionCostMemo(markup(data), filenames, texts, "");
      expect(draft.table).toMatch(missing === "unknown" ? /Insurance fee\s+20\.00\s+unknown/u : /Insurance fee\s+20\.00\s+n\/a/u);
    }
  });

  it("reads uncited buyer attachments and refuses to reinterpret supplier rules as buyer authority", () => {
    const bids = fixture();
    bids.decision.rules = [{ source: "$goal", quote: "Expense cap: GBP 150." }];
    const omitted = project(bids, sources, filenames, bids.decision.rules[0].quote).table;
    expect(omitted).toContain("expense cap and signing cap: Linen.");
    bids.decision.rules = [{source: "stone.txt", quote: "Expense cap: GBP 80."}];
    const docs = [sources[0] + "\nExpense cap: GBP 80.", sources[1], "Write a memo."];
    const fromVendor = project(bids, docs).table;
    expect(fromVendor).toContain("Source statement [stone.txt]: Expense cap: GBP 80.");
    expect(fromVendor).not.toContain("No bid meets");
    const other = project(fixture(), [...sources, "Expense cap: GBP 80."], [...filenames, "input/04-other.txt"]).table;
    expect(other).toContain("Financial ranking requires interpretation");
  });

  it("shows conflicting or conditional signing cash and never ranks a cherry-picked earlier value", () => {
    for (const caveat of ["CORRECTION — the earlier amount was withdrawn.\nTotal due at signing: GBP 30.",
      "For members the total due at signing is GBP 30."]) {
      const texts = [sources[0], sources[1] + "\n" + caveat, sources[2]];
      const outcome = project(fixture(), texts).table;
      expect(outcome).not.toContain("Lowest expense");
      expect(outcome).toContain(caveat.split("\n").at(-1));
    }
  });

  it("retains an unmarked next-sentence condition and a list of seven short conditions", () => {
    const more = "Receipt must be mailed within 48 hours.";
    const list = "Refund conditions:\n" + Array.from({length: 7}, (_, n) => `- return marked part ${n + 1}`).join("\n");
    const texts = [sources[0] + "\n" + more, sources[1] + "\n" + list, sources[2]];
    const output = project(fixture(), texts).table;
    expect(output).toContain(condition + "\n" + more);
    expect(output).toContain(list);
  });

  it("keeps ordinary price-only offers usable and the v9 bundle representation intact", () => {
    const bids = fixture();
    bids.decision.rules = [];
    const old = { currency: bids.currency, suppliers: bids.suppliers.map(bid => ({
      name: bid.name, source: bid.source, items: bid.items.map(({label, covers, amount}) => ({label, covers, amount})),
    })) };
    expect(renderVendorCostMemo(markup(old), filenames, sources).table).toContain("Stage package (av + room)");
    const current = project(bids);
    expect(current.table).toContain("Total expense");
    expect(project(bids, [sources[0], sources[1], "Compare only the offered prices."]).table).not.toContain("Lowest expense");
    expect(() => renderVendorCostMemo(markup(bids), filenames, sources)).toThrow("vendor_cost_invalid_ledger");
  });
});
