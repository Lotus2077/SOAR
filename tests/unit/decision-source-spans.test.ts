import { describe, expect, it } from "vitest";
import {
  resolveDecisionSpan,
  sourceSentences,
  verifyDecisionFacts,
  verifyDecisionLabel,
} from "../../src/main/general-tasks/decision-source-spans";

function cite(source: string, quote: string, prefix = "") {
  const s = sourceSentences(source).find((s) => s.text.includes(quote) && s.text.includes(prefix));
  if (!s) throw Error("test citation absent: " + quote);
  return { sentenceId: s.id, quote };
}
function refs(source: string, quotes: Record<string, string>) {
  return Object.fromEntries(Object.entries(quotes).map(([k, v]) => [k, cite(source, v)]));
}
const purchasing = [
  "Operations needs 53 reusable tickets. Finance caps expense at $175.50. The cashier can release at most $89 at placement.",
  "Offer A / Birch Paper: 16 tickets in a $20.50 carton, with $6 setup and $2 freight per order. Pay 30% of the expense upfront plus a refundable $4 deposit.",
  "Offer B / Quartz Co: each carton holds 14 tickets and costs $19. Add a single $5 setup and $3 freight. At placement pay 40% of expense plus a refundable $6 deposit.",
].join("\n\n");
const purchaseRefs = refs(purchasing, {
  units: "53 reusable tickets",
  expense_cap_cents: "expense at $175.50",
  cash_cap_cents: "$89 at placement",
  a_pack_units: "16 tickets",
  a_pack_price_cents: "$20.50 carton",
  a_setup_cents: "$6 setup",
  a_freight_cents: "$2 freight",
  a_upfront_bps: "30% of the expense",
  a_refundable_deposit_cents: "refundable $4 deposit",
  b_pack_units: "14 tickets",
  b_pack_price_cents: "costs $19",
  b_setup_cents: "$5 setup",
  b_freight_cents: "$3 freight",
  b_upfront_bps: "40% of expense",
  b_refundable_deposit_cents: "refundable $6 deposit",
});
const staffing = [
  "Specialist queue — Stone Desk: 12 folders at 11 minutes per folder. The binder has 90 dedicated minutes.",
  "General queue — Seal Desk: 15 slips at 9 minutes per slip. The clerk has 85 dedicated minutes.",
  "Three float blocks are released. Each lasts 27 minutes.",
].join("\n");
const staffRefs = refs(staffing, {
  special_jobs: "12 folders",
  special_minutes_each: "11 minutes per folder",
  special_available_minutes: "90 dedicated minutes",
  general_jobs: "15 slips",
  general_minutes_each: "9 minutes per slip",
  general_available_minutes: "85 dedicated minutes",
  float_blocks_available: "Three float blocks",
  float_block_minutes: "Each lasts 27 minutes.",
});
const research = [
  "Independent group A used Morning Sheet. From 64 total sessions we excluded 8 repeat visits; there were 30 successes among eligible sessions.",
  "Independent group B used Evening Sheet. There were 37 successes after exclusions. The tally lists 70 total sessions and 6 excluded repeat visits.",
].join("\n");
const researchRefs = refs(research, {
  a_total: "64 total sessions",
  a_excluded: "8 repeat visits",
  a_success: "30 successes",
  b_total: "70 total sessions",
  b_excluded: "6 excluded repeat visits",
  b_success: "37 successes",
});
const exercises = [
  {
    family: "purchasing",
    source: purchasing,
    facts: purchaseRefs,
    left: "Birch Paper",
    right: "Quartz Co",
    x: "a_pack_price_cents",
    y: "b_pack_price_cents",
    same: "a_freight_cents",
    expected: 2050,
  },
  {
    family: "staffing",
    source: staffing,
    facts: staffRefs,
    left: "Stone Desk",
    right: "Seal Desk",
    x: "special_minutes_each",
    y: "general_minutes_each",
    same: "special_available_minutes",
    expected: 11,
  },
  {
    family: "research",
    source: research,
    facts: researchRefs,
    left: "Morning Sheet",
    right: "Evening Sheet",
    x: "a_total",
    y: "b_total",
    same: "a_success",
    expected: 64,
  },
] as const;
describe.each(exercises)(
  "exact $family fact witnesses",
  ({ family, source, facts, left, right, x, y, same, expected }) => {
    it("derives a calculator input and retains the exact source coordinates for value, unit, role and name", () => {
      const found = verifyDecisionFacts(family, source, facts);
      const sample = found.evidence.find((e) => e.field === x)!;
      expect(sample.value).toBe(expected);
      for (const e of found.evidence) {
        expect(source.slice(e.start, e.end)).toBe(e.quote);
        expect(source.slice(e.valueStart, e.valueEnd)).not.toBe("");
        expect(e.unit).toBeTruthy();
        for (const s of e.unitContext) expect(source.slice(s.start, s.end)).toBe(s.quote);
        if (e.entity) expect(source.slice(e.entity.start, e.entity.end)).toBe(e.entity.quote);
      }
      expect(verifyDecisionLabel(family, source, "first", cite(source, left)).label).toBe(left);
      expect(verifyDecisionLabel(family, source, "second", cite(source, right)).label).toBe(right);
    });
    it("rejects a real quantity belonging to the other role and a real amount with the wrong dimension", () => {
      for (const from of [y, same])
        expect(() => verifyDecisionFacts(family, source, { ...facts, [x]: facts[from] })).toThrow(/decision_fact/u);
    });
    it("rejects swapped or partial names, and a missing distinctive name", () => {
      expect(() => verifyDecisionLabel(family, source, "first", cite(source, right))).toThrow(
        "decision_label_attribution"
      );
      expect(() => verifyDecisionLabel(family, source, "second", cite(source, right.split(" ")[0]!))).toThrow(
        "decision_label_attribution"
      );
      expect(() => verifyDecisionLabel(family, source, "first", null)).toThrow("decision_label_attribution");
    });
  }
);
describe("sentence indexing and unit conversion", () => {
  it("preserves punctuation, CRLF offsets, abbreviations, UTF-16 characters and decimals", () => {
    const source = "🧾 Dr. Lane at Fern Co. offered $12.40.\r\n\r\nThe new quote is $14.20.";
    const rows = sourceSentences(source);
    expect(rows.map((s) => s.text)).toEqual(["🧾 Dr. Lane at Fern Co. offered $12.40.", "The new quote is $14.20."]);
    expect(rows.every((s) => source.slice(s.start, s.end) === s.text)).toBe(true);
  });
  it("rejects an ambiguous quote, partial word or numeric token, and invented sentence ID", () => {
    for (const q of [
      { sentenceId: 1, quote: "55" },
      { sentenceId: 1, quote: "5" },
      { sentenceId: 1, quote: "dget" },
      { sentenceId: 8, quote: "55" },
    ])
      expect(() => resolveDecisionSpan("Budget 55 against 55.", q)).toThrow(/decision_span/u);
  });
  it("does not treat a per-item amount, range endpoint or more precise decimal as a pack price", () => {
    for (const bad of ["$20.50 per ticket", "$20.50–$23.25", "$20.503"]) {
      const src = purchasing.replace("$20.50 carton", bad + " carton");
      expect(() =>
        verifyDecisionFacts("purchasing", src, { ...purchaseRefs, a_pack_price_cents: cite(src, bad) })
      ).toThrow(/decision_fact/u);
    }
  });
  it("withholds a conflicting supplier price on the current source", () => {
    const src = purchasing.replace("Pay 30%", "The carton costs $27. Pay 30%");
    const adjusted = Object.fromEntries(Object.entries(purchaseRefs).map(([k, v]) => [k, cite(src, v.quote)]));
    expect(() => verifyDecisionFacts("purchasing", src, adjusted)).toThrow("decision_fact_conflict");
  });
  it("refuses a quote contained in a rival or archived supplier sentence", () => {
    for (const injected of ["Rival Quartz Co quotes $31 per carton.", "Archived quote: $31 per carton."]) {
      const src = purchasing.replace("Pay 30%", injected + " Pay 30%");
      const adjusted = Object.fromEntries(Object.entries(purchaseRefs).map(([k, v]) => [k, cite(src, v.quote)]));
      expect(() =>
        verifyDecisionFacts("purchasing", src, { ...adjusted, a_pack_price_cents: cite(src, "$31 per carton") })
      ).toThrow(/decision_fact/u);
    }
  });
});

describe("table columns carry entity and dimension across rows", () => {
  const table = [
    "| Metric | Group B (Elm) | Group A (Pine) |",
    "| --- | --- | --- |",
    "| Total records | 72 | 60 |",
    "| Exclusions | 7 | 8 |",
    "| Eligible successes | 34 | 25 |",
  ].join("\n");
  const facts = refs(table, {
    a_total: "60",
    a_excluded: "8",
    a_success: "25",
    b_total: "72",
    b_excluded: "7",
    b_success: "34",
  });
  facts.b_excluded = cite(table, "7", "Exclusions");
  it("follows column headings in the source order even when B is first", () => {
    expect(verifyDecisionFacts("research", table, facts).data).toEqual({
      a_total: 60,
      a_excluded: 8,
      a_success: 25,
      b_total: 72,
      b_excluded: 7,
      b_success: 34,
    });
    expect(verifyDecisionLabel("research", table, "first", cite(table, "Pine")).label).toBe("Pine");
  });
  it("rejects the correct row in the wrong column", () => {
    expect(() => verifyDecisionFacts("research", table, { ...facts, a_total: facts.b_total })).toThrow(
      /decision_fact/u
    );
    expect(() => verifyDecisionLabel("research", table, "first", cite(table, "Elm"))).toThrow(/decision_label/u);
  });
});

describe("independently phrased scope and time units", () => {
  it("matches the whole token when a different number has the same prefix", () => {
    const source = "We have 6 slots lasting 65 minutes each.";
    const s = resolveDecisionSpan(source, { sentenceId: 1, quote: "6" });
    expect(source.slice(s.start, s.end)).toBe("6");
    expect(() => resolveDecisionSpan("A 0.65-minute cycle.", { sentenceId: 1, quote: "65" })).toThrow(
      "decision_span_invalid"
    );
  });
  it("converts a fractional hour into integral minutes and refuses fractions of a minute", () => {
    function withHours(hours: string) {
      const src = staffing.replace("85 dedicated minutes", hours + " hours of regular desk coverage");
      const facts = { ...staffRefs, general_available_minutes: cite(src, hours + " hours") };
      return verifyDecisionFacts("staffing", src, facts);
    }
    expect(withHours("2.25").data.general_available_minutes).toBe(135);
    expect(() => withHours("1.01")).toThrow("decision_fact_unit");
  });
  it("binds baseline and alternative names even when their observations arrive in reverse order", () => {
    const src = [
      "Blue tag, the alternative, reached 73 recipients and excluded 5 duplicate addresses.",
      "Of eligible recipients, 41 confirmed delivery.",
      "Orange tag, our baseline, reached 65 recipients and excluded 4 duplicates.",
      "In the baseline group 22 eligible recipients confirmed.",
    ].join("\n");
    const facts = refs(src, {
      a_total: "65 recipients",
      a_excluded: "4 duplicates",
      a_success: "22 eligible recipients",
      b_total: "73 recipients",
      b_excluded: "5 duplicate addresses",
      b_success: "41 confirmed",
    });
    expect(verifyDecisionFacts("research", src, facts).data).toEqual({
      a_total: 65,
      a_excluded: 4,
      a_success: 22,
      b_total: 73,
      b_excluded: 5,
      b_success: 41,
    });
    expect(verifyDecisionLabel("research", src, "second", cite(src, "Blue tag")).label).toBe("Blue tag");
    expect(() => verifyDecisionFacts("research", src, { ...facts, b_success: facts.a_success })).toThrow(
      "decision_fact_role"
    );
  });
});
