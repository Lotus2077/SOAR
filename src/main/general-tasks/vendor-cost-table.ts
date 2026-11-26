import { z } from "zod";
import { assertUniqueJsonObjectMembers } from "../../shared/review-result-contract";
import { decisionInstructions, decisionSchema, decisionSupplierFields, labelMatcher, renderDecision, sourceQuote } from "./vendor-decision";
import { lineFields, resolveVendorSourceLines, sourceLineWriterInstructions } from "./vendor-source-reference";

export const vendorCostInstructions = [
  "In the memo, put one fenced vendor-costs JSON block where the comparison table should appear. The desktop replaces it with the cost rows and calculated expense totals. Give the recommendation, conditions, relevant cash requirements, responsibilities and deadlines in ordinary concise prose outside the block. Do not repeat the comparison table in prose.",
  'Format: a line of three backticks followed by vendor-costs, then JSON like {"currency":"USD","suppliers":[{"name":"Example","source":"quote.txt","items":[{"label":"Rental and freight","covers":["rental","freight"],"amount":"180.00"}]}]}, then a line of three backticks. Supply every actual bid.',
  "For each supplier enter nonoverlapping, extended expense amounts for the whole requested purchase. Use the same set of lowercase component keys across all suppliers. A bundled price covers every component it includes in ONE row. A separately priced item gets its own row. No subtotals, totals or cells computed again from these amounts.",
  'Use a signed decimal STRING, such as "12.50" or "-5.00", in the one common currency. Use "included" for included charges, "0.00" for a documented zero, "not_applicable" when the item applies only to other offers, and "unknown" for a missing required price. Keep refundable deposits or credited advance payments separate with optional "kind":"deposit". They do not increase the expense total. A nonrefundable charge belongs in expenses.',
  'If a source independently states the complete expense for the SAME purchase and quantities on one line with its ISO currency, add "quotedExpenseTotal":{"amount":"180.00","quote":"The whole order total is USD 180.00."} to that supplier. Copy the real full line verbatim. Omit this field for partial quotes, signing cash, different quantities, or costs that must be added separately. The desktop checks the statement against the source and compares it with the sum.',
  'Use the original selected filename for each supplier, dropping the input/NN- import prefix. An item drawn from a different selected file can specify its own "source". Keep labels short and use exact source amounts or calculated quantity × rate extensions. Use the memo prose for any necessary calculation basis or qualifications.'
].join("\n");

const decimal = z.string().regex(/^-?(?:0|[1-9][0-9]{0,11})(?:\.[0-9]{1,2})?$/u);
const amount = z.union([decimal, z.enum(["included", "not_applicable", "unknown"])]);
const label = z.string().trim().min(1).max(180).refine(s => !/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}|`]/u.test(s));
const item = z.object({
  label: label.pipe(z.string().max(72)),
  covers: z.array(z.string().regex(/^[a-z][a-z0-9]*(?:[-_][a-z0-9]+)*$/u).max(48)).min(1).max(32),
  amount,
  kind: z.enum(["expense", "deposit"]).optional(),
  source: label.optional(),
}).strict();
const supplier = z.object({
    name: label, source: label, items: z.array(item).min(1).max(80),
    quotedExpenseTotal: z.object({
      amount: decimal, quote: z.string().min(1).max(800).regex(/^[^\p{Cc}\p{Cf}\p{Zl}\p{Zp}]+$/u),
    }).strict().optional(),
}).strict();
const ledgerSchema = z.object({
  currency: z.string().regex(/^[A-Z]{3}$/u),
  suppliers: z.array(supplier).min(2).max(16),
}).strict();
const decisionLedger = ledgerSchema.extend({
  decision: decisionSchema,
  suppliers: z.array(supplier.extend({
    ...decisionSupplierFields,
    items: z.array(item.extend({ quote: sourceQuote.optional() })).min(1).max(80),
  })).min(2).max(16),
});

export const vendorDecisionCostInstructions = [
  "Put one fenced vendor-costs JSON block where the desktop should print the decision evidence and comparison. Put your concise recommendation and operational next actions outside. Do not restate a weaker reason than the actual constraints or duplicate financial rows.",
  ...vendorCostInstructions.split("\n").slice(1, -1),
  decisionInstructions,
].join("\n");

const lineRef = z.object({ ...lineFields, source: label.optional() }).strict();
const referencedLedger = ledgerSchema.extend({
  decision: z.object({ rules: z.array(lineRef.extend({ source: label })).max(12) }).strict(),
  suppliers: z.array(supplier.extend({
    headingLine: lineFields.line,
    items: z.array(item.extend(lineFields)).min(1).max(80),
    terms: z.array(lineRef).max(12).default([]), signing: lineRef.optional(),
    quotedExpenseTotal: z.object({ ...lineFields, amount: decimal }).strict().optional(),
  })).min(2).max(16),
});
export const vendorSourceLineInstructions = [
  "Put one fenced vendor-costs JSON block where the desktop should print the decision evidence and cost comparison. Give your concise recommendation and next action outside it.",
  ...vendorCostInstructions.split("\n").slice(1, 4), sourceLineWriterInstructions,
].join("\n");

// Zod's schema supplies the field path. Raw keys from the submitted JSON and
// raw Zod messages must never cross the repair boundary.
const ledgerPath = /^(?:ledger|currency|decision|suppliers)(?:\[\d{1,2}\]|\.(?:rules|name|source|items|terms|signing|quotedExpenseTotal|headingLine|label|amount|kind|line|endLine|quote|covers)){0,6}$/u;

export function vendorLedgerFieldFeedback(code: string): string | undefined {
  const match = /^vendor_cost_ledger_field:(unknown_keys|value):([A-Za-z0-9.[\]]+)$/u.exec(code);
  if (!match || !ledgerPath.test(match[2])) return;
  const path = match[2];
  let repair = "Check the required type and fields against the cost-block example.";
  if (match[1] === "unknown_keys") repair = "Remove keys outside the documented schema at this object. Keep explanations in the memo prose.";
  else if (/\.covers(?:\[\d+\])?$/u.test(path)) repair = "Use an array of lowercase component identifiers. Each starts with a letter and uses letters, digits, hyphens or underscores, without spaces.";
  else if (path.endsWith(".amount")) repair = "Supply a decimal string for the extended amount. For item amounts use a documented special value only when it applies.";
  else if (/\.(?:line|endLine|headingLine)$/u.test(path)) repair = "Supply a 1-based physical source line as an integer.";
  return `${code}. Fix ${path}. ${repair}`;
}
type Ledger = z.infer<typeof ledgerSchema>;
type Supplier = Ledger["suppliers"][number];
type Row = { label: string; values: string[] };

function fail(code: string): never { throw new Error(`vendor_cost_${code}`); }

// Match malformed openers as well so marked drafts cannot escape through the plain-text route.
export function hasVendorCostBlock(draft: string): boolean {
  return /[`~]+[ \t]*vendor[-_ ]?costs?\b|^[ \t]*vendor-costs[ \t]*\r?$/imu.test(draft);
}

function selectedSource(source: string, inputNames: readonly string[]): { name: string; index: number } {
  const matches = inputNames.flatMap((input, index) => {
    const imported = /^input\/(\d{2}-(.+))$/u.exec(input);
    return source === input || (imported && (source === imported[1] || source === imported[2])) ? [index] : [];
  });
  if (matches.length !== 1) fail("unselected_or_ambiguous_source");
  const index = matches[0], input = inputNames[index];
  const original = input.replace(/^input\/\d{2}-/u, "");
  // Retain the unique import prefix when two user selections had the same basename.
  const name = inputNames.some(other => other !== input && other.replace(/^input\/\d{2}-/u, "") === original)
    ? input.replace(/^input\//u, "") : original;
  return { name, index };
}

function minorUnits(value: string): bigint {
  const [whole, fraction = ""] = value.replace(/^-/, "").split(".");
  const cents = BigInt(whole) * 100n + BigInt(fraction.padEnd(2, "0"));
  return value.startsWith("-") ? -cents : cents;
}

function money(cents: bigint): string {
  const abs = cents < 0n ? -cents : cents;
  const whole = (abs / 100n).toString().replace(/\B(?=(\d{3})+(?!\d))/gu, ",");
  return `${cents < 0n ? "-" : ""}${whole}.${(abs % 100n).toString().padStart(2, "0")}`;
}

function verifyQuotedTotal(bid: Supplier, sourceText: string | undefined, currency: string, sum: bigint | undefined) {
  const claimed = bid.quotedExpenseTotal;
  if (!claimed) return;
  // Exact full line, once in the supplier's own source. A substring could drop a trailing exclusion.
  if (!sourceText || sourceText.split(/\r\n?|\n/u).filter(line => line.trim() === claimed.quote).length !== 1)
    fail("quoted_total_source");
  const line = claimed.quote;
  // Only an explicitly currency-labelled amount is a machine-checkable reference here.
  // Symbols such as "$" identify multiple currencies.
  const amounts = [...line.matchAll(/(?<![\p{L}\p{N}.,+−-])(?:([A-Z]{3})[ \t]+(-?\d[\d,]*(?:\.\d+)?)|(-?\d[\d,]*(?:\.\d+)?)[ \t]+([A-Z]{3}))(?![\p{L}\p{N}]|[.,]\d)/gu)];
  if (amounts.length !== 1) fail("quoted_total_amount");
  const match = amounts[0], token = match[2] ?? match[3];
  const heading = line.slice(0, match.index).trim().replace(/\s*(?:[:=]|\bis|\bequals|\bcomes to)\s*$/iu, "").trim();
  const suffix = line.slice(match.index + match[0].length).trim();
  // Accept self-contained whole-order assertions. Signing cash, conditional prices,
  // a per-unit rate or a trailing exclusion have a different basis.
  const wholeOrder = /^(?:the )?(?:(?:(?:whole|entire|full|complete) )?(?:order|purchase|contract|project|job|event) (?:total(?: (?:price|cost|expense))?|price|cost|expense)|(?:grand total|total (?:price|cost|expense)|all[- ]in (?:price|cost|expense)) for (?:this |the )?(?:(?:whole|entire|full|complete) )?(?:order|purchase|contract|project|job|event))$/iu;
  if (!wholeOrder.test(heading) || !/^[.!]?$/u.test(suffix)) fail("quoted_total_scope");
  if ((match[1] ?? match[4]) !== currency || !/^-?(?:0|[1-9]\d*|[1-9]\d{0,2}(?:,\d{3})+)(?:\.\d{1,2})?$/u.test(token) ||
      !decimal.safeParse(token.replace(/,/gu, "")).success || minorUnits(token.replace(/,/gu, "")) !== minorUnits(claimed.amount))
    fail("quoted_total_amount");
  if (sum !== minorUnits(claimed.amount)) fail("quoted_total_mismatch");
}

function comparison(ledger: Ledger, inputNames: readonly string[], sourceTexts: readonly string[], sourceLabels = false, lineRefs?: string[][]) {
  const { suppliers } = ledger;
  const expenses = new Map<string, Row>(), deposits = new Map<string, Row>();
  const totals: string[] = [], legend: string[] = [], sources: string[] = [];
  const expenseTotals: (bigint | undefined)[] = [];
  const names = new Set<string>();
  let requiredCoverage: string | undefined;
  for (const [index, bid] of suppliers.entries()) {
    const name = bid.name.normalize("NFKC").toLowerCase();
    if (names.has(name)) fail("duplicate_supplier");
    names.add(name);
    const origin = selectedSource(bid.source, inputNames);
    legend.push(`${String.fromCharCode(65 + index)} = ${bid.name} [${origin.name}]`);
    const covered = new Set<string>(), expenseKeys: string[] = [], labels = new Set<string>();
    let total = 0n, known = true;
    for (const [chargeIndex, charge] of bid.items.entries()) {
      const deposit = charge.kind === "deposit";
      const keys = charge.covers.map(key => key.replace(/_/gu, "-")).sort();
      const labelKey = charge.label.normalize("NFKC").replace(/\s+/gu, " ").toLowerCase();
      if (/^(?:sub[- ]?totals?|totals?|grand totals?)(?:\b|$)/u.test(labelKey) || keys.some(key => /^(?:sub-?total|total|grand-total)s?$/u.test(key)))
        fail("summary_as_component");
      if (labels.has(labelKey)) fail("duplicate_item_label");
      labels.add(labelKey);
      for (const key of keys) {
        if (covered.has(key)) fail("overlapping_components");
        covered.add(key);
        if (!deposit) expenseKeys.push(key);
      }
      let display = charge.amount;
      if (display === "unknown") {
        if (!deposit) known = false;
      } else if (display === "not_applicable") {
        display = "n/a";
      } else if (display !== "included") {
        const cents = minorUnits(charge.amount);
        if (!deposit) total += cents;
        display = money(cents);
      }
      const citation = charge.source ? selectedSource(charge.source, inputNames) : origin;
      if (citation.index !== origin.index) {
        if (!sources.includes(citation.name)) sources.push(citation.name);
        display += ` [${sources.indexOf(citation.name) + 1}]`;
      }
      const group = deposit ? deposits : expenses;
      // Different bundles can have the same commercial label. Keep their contents visible.
      const title = !sourceLabels && keys.length > 1 ? `${charge.label} (${keys.join(" + ")})` : charge.label;
      const id = sourceLabels ? title.toLowerCase() : JSON.stringify([title.toLowerCase(), keys]);
      const row = group.get(id) ?? { label: title, values: Array<string>(suppliers.length).fill("—") };
      row.values[index] = lineRefs ? `${display} [${lineRefs[index][chargeIndex]}]` : display;
      group.set(id, row);
    }
    if (expenseKeys.length === 0) fail("no_expenses");
    const coverage = expenseKeys.sort().join(" ");
    if (requiredCoverage !== undefined && requiredCoverage !== coverage) fail("missing_component");
    requiredCoverage = coverage;
    verifyQuotedTotal(bid, lineRefs ? bid.quotedExpenseTotal?.quote : sourceTexts[origin.index], ledger.currency, known ? total : undefined);
    expenseTotals.push(known ? total : undefined);
    totals.push(known ? money(total) : "unknown");
  }
  const headings = suppliers.map((_, i) => String.fromCharCode(65 + i));
  const rows: Row[] = [{ label: "Expense", values: headings }, ...expenses.values(), { label: "Total expense", values: totals }];
  if (deposits.size) rows.push({ label: "Deposits / advances (separate)", values: headings }, ...deposits.values());
  const widths = headings.map((_, i) => Math.max(...rows.map(row => row.values[i].length)));
  const labelWidth = Math.max(...rows.map(row => row.label.length));
  const table = rows.map(row => [row.label.padEnd(labelWidth), ...row.values.map((v, i) => v.padStart(widths[i]))].join("  "));
  return { table: [`Cost comparison (${ledger.currency})`, ...legend, ...table, ...sources.map((source, i) => `[${i + 1}] ${source}`)].join("\n"), expenseTotals };
}

/** Replace one marked block and return the exact bytes protected from editing/review. */
function projectCostBlock(draft: string, render: (value: unknown) => string): { text: string; table: string } {
  if (Buffer.byteLength(draft) > 1024 * 1024) fail("draft_size");
  const block = /^[ \t]{0,3}```vendor-costs[ \t]*\r?\n([\s\S]*?)^[ \t]{0,3}```[ \t]*(?=\r?$)/mu.exec(draft);
  if (!block || Buffer.byteLength(block[1]) > 128 * 1024) fail("invalid_block");
  const before = draft.slice(0, block.index), after = draft.slice(block.index + block[0].length);
  if (hasVendorCostBlock(before) || hasVendorCostBlock(after)) fail("multiple_blocks");
  let value: unknown;
  try {
    assertUniqueJsonObjectMembers(block[1]);
    value = JSON.parse(block[1]);
  } catch { fail("invalid_json"); }
  const text = render(value);
  const table = block[0].includes("\r\n") ? text.replace(/\n/gu, "\r\n") : text;
  if (Buffer.byteLength(before) + Buffer.byteLength(table) + Buffer.byteLength(after) > 1024 * 1024) fail("render_size");
  return { text: before + table + after, table };
}

/** The v9 projection is still used to open, resume and export persisted v9 tasks. */
export function renderVendorCostMemo(draft: string, inputNames: readonly string[], sourceTexts: readonly string[] = []): { text: string; table: string } {
  return projectCostBlock(draft, value => {
    const parsed = ledgerSchema.safeParse(value);
    if (!parsed.success) fail("invalid_ledger");
    return comparison(parsed.data, inputNames, sourceTexts).table;
  });
}

export function renderVendorDecisionCostMemo(draft: string, inputNames: readonly string[], sourceTexts: readonly string[], goal: string): { text: string; table: string } {
  return projectCostBlock(draft, value => {
    const parsed = decisionLedger.safeParse(value);
    if (!parsed.success) fail("invalid_decision_ledger");
    const ledger = parsed.data;
    const costs = comparison(ledger, inputNames, sourceTexts, true);
    const decision = renderDecision(ledger, costs.expenseTotals, inputNames, sourceTexts, goal, name => selectedSource(name, inputNames));
    return [...decision, costs.table].join("\n");
  });
}

/** A v11 reference is resolved against the frozen source bytes before projection. */
export function renderVendorSourceLineMemo(draft: string, inputNames: readonly string[], sourceTexts: readonly string[], goal: string, version: 11 | 12 | 13 = 11): { text: string; table: string } {
  return projectCostBlock(draft, value => {
    const parsed = referencedLedger.safeParse(value);
    if (!parsed.success) {
      if (version === 13) {
        const issue = parsed.error.issues[0];
        const path = issue.path.map((key, i) => typeof key === "number" ? `[${key}]` : (i ? "." : "") + String(key)).join("") || "ledger";
        if (ledgerPath.test(path)) fail(`ledger_field:${issue.code === "unrecognized_keys" ? "unknown_keys" : "value"}:${path}`);
      }
      fail("invalid_decision_ledger");
    }
    const data = parsed.data, resolve = (name: string) => selectedSource(name, inputNames);
    // A reference repair cannot reconcile unequal business scopes. Surface that
    // actionable structural error before asking the writer to select citations.
    const scopes = data.suppliers.map(bid => bid.items.filter(row => row.kind !== "deposit")
      .flatMap(row => row.covers.map(key => key.replace(/_/gu, "-"))).sort().join(" "));
    if (scopes.some(scope => scope !== scopes[0])) fail("missing_component");
    const refs = resolveVendorSourceLines(data.suppliers, data.decision.rules, inputNames, sourceTexts, goal, resolve, labelMatcher, version, data.currency);
    const resolved = <T extends { quote?: string }>(ref: T) => {
      if (!ref.quote) fail("source_ref_missing");
      return { ...ref, quote: ref.quote };
    };
    const ledger = { ...data, decision: { rules: data.decision.rules.map(resolved) }, suppliers: data.suppliers.map(bid => ({
      ...bid, terms: bid.terms.map(resolved), signing: bid.signing && resolved(bid.signing),
      quotedExpenseTotal: bid.quotedExpenseTotal && resolved(bid.quotedExpenseTotal),
    })) };
    const costs = comparison(ledger, inputNames, sourceTexts, true, refs.itemRefs);
    return [...renderDecision(ledger, costs.expenseTotals, inputNames, sourceTexts, goal, resolve, refs), costs.table].join("\n");
  });
}
