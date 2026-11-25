import { z } from "zod";
import type { resolveVendorSourceLines } from "./vendor-source-reference";

export const sourceQuote = z.string().min(1).max(700).refine(text =>
  text.split("\n").length <= 6 && text.split("\n").every(line => line.length > 0 && !/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(line)));
const reference = z.object({ source: z.string().min(1).max(180), quote: sourceQuote }).strict();
const supplierReference = reference.extend({ source: reference.shape.source.optional() });
export const decisionSchema = z.object({ rules: z.array(reference).max(12) }).strict();
export const decisionSupplierFields = {
  terms: z.array(supplierReference).max(12).default([]),
  signing: supplierReference.optional(),
};

export const decisionInstructions = [
  'Add "decision":{"rules":[{"source":"$goal","quote":"..."}]} to the same cost ledger. Use $goal for the actual user goal or the original selected filename for a buyer brief. Copy the buyer’s selection criteria, financial limits, and any material eligibility rules in full. An ordinary price-only comparison can use an empty rules array.',
  'For each actual charge use a concise commercial label copied EXACTLY from that charge’s source line. Internal covers identifiers are never shown. Add "quote":"<complete original line>" to the item to disambiguate repeated labels or support a multiline description. Use the original supplier filename, or the item’s own source filename for shared charges.',
  'A supplier may add "signing":{"quote":"<exact statement of the amount due at signing>"} and "terms":[{"quote":"<complete material condition>"}]. An optional source filename specifies a selected attachment. Include all material conditions and continuations, especially for refunds, deposits, cancellations and deadlines. Multiple suppliers can use one quote file. Copy complete original lines including qualifications, in source order, without paraphrase. Preserve material terms through page fitting; shorten surrounding prose.',
  'The desktop prints the evidence in the source’s own language. It can compare simple explicit expense and signing caps with prices or signing totals in the same ISO currency. Where terms need interpretation, make the source-supported recommendation yourself and describe its actual basis. Do not infer when a deposit is due or convert a conditional amount into an unconditional total.',
].join("\n");

type Ref = z.infer<typeof reference>;
type LineRef = z.infer<typeof supplierReference>;
type Bid = {
  name: string; source: string;
  items: { label: string; source?: string; amount: string; quote?: string }[];
  terms: LineRef[]; signing?: LineRef;
};
type Source = { name: string; index: number };
type Resolve = (name: string) => Source;
type Basis = "expense" | "signing";
type Document = { lines: string[]; positions: Map<string, number[]> };
type Evidence = { name: string; quote: string; buyer: boolean };
function fail(reason: string): never { throw new Error(`vendor_cost_${reason}`); }

function document(text: string): Document {
  const lines = text.split(/\r\n?|\n/u).map(line => line.trim());
  const positions = new Map<string, number[]>();
  for (const [index, line] of lines.entries()) {
    const seen = positions.get(line);
    if (seen) seen.push(index);
    else positions.set(line, [index]);
  }
  return { lines, positions };
}

function completeQuote(doc: Document, quote: string): string {
  const pieces = quote.split("\n");
  const starts = doc.positions.get(pieces[0]) ?? [];
  if (starts.filter(i => pieces.every((line, j) => line === doc.lines[i + j])).length !== 1) fail("decision_source_quote");
  return quote;
}

export function labelMatcher(label: string): RegExp {
  const escaped = label.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");
  // Ordinary compound words and negative qualifiers are part of the fee description.
  return new RegExp(`(?<![\\p{L}\\p{N}\\p{Pd}])(?<!\\b(?:[Nn]ot|[Nn]on|[Nn]o|[Ww]ithout|[Ee]xcluding)\\s)${escaped}(?![\\p{L}\\p{N}\\p{Pd}])`, "u");
}

const capHint = /\b(?:budget|expense|spend(?:ing)?|cash|signing|up[- ]?front)\b.{0,45}\b(?:cap|ceiling|limit|at most|not (?:to )?exceed|no more than)\b|\b(?:maximum|cap|ceiling|limit)\b.{0,30}\b(?:expense|spend(?:ing)?|signing|up[- ]?front)\b/iu;
const refundHint = /\b(?:(?:non[- ]?)?refund(?:able|ed|s)?|forfeit(?:ure|ed|s)?|return(?:s|ed)?|cancell?ation)\b/iu;
const paymentHint = /\b(?:signing|on signature|up[- ]?front)\b/iu;
const changedTerms = /\b(?:amend(?:ed|ment)|supersed\w*|replac(?:ed|es)|correct(?:ed|ion)|withdrawn|revis(?:ed|ion))\b/iu;
const buyerFilename = /(?:^|[-_. ])(?:buyer|customer|brief|purchasing|procurement|request|policy)(?:[-_. ]|$)/iu;

function commercialConditions(doc: Document, owners?: (number | undefined)[]): string[] {
  const evidence: string[] = [];
  for (let i = 0; i < doc.lines.length; i++) {
    const line = doc.lines[i];
    if (!refundHint.test(line)) continue;
    // A following sentence or bulleted list can add a deadline or required condition
    // without repeating the words "refund" or "return". Retain it through paragraph end.
    let end = i;
    while (end + 1 < doc.lines.length && doc.lines[end + 1] !== "" && (!owners || owners[end + 1] === owners[i])) end++;
    const quote = doc.lines.slice(i, end + 1).join("\n");
    evidence.push(quote);
    i = end;
  }
  return evidence;
}

// Interpretation is optional. Free-form policy and payment language stays verbatim even
// when its currency, timing, qualifiers or objective cannot be reduced to a scalar.
function statementAmount(line: string, heading: RegExp, currency: string): bigint | undefined {
  const prefix = heading.exec(line);
  if (!prefix) return;
  const assertion = line.slice(prefix[0].length).trim().replace(/^(?:[:=]\s*|(?:is|of)\s+)/iu, "");
  const match = /^([A-Z]{3})\s+(0|[1-9]\d{0,11}|[1-9]\d{0,2}(?:,\d{3}){1,3})(?:\.(\d{1,2}))?\.?$/u.exec(assertion);
  if (!match || match[1] !== currency) return;
  return BigInt(match[2].replace(/,/gu, "")) * 100n + BigInt((match[3] ?? "").padEnd(2, "0"));
}

function declaredCents(value: string): bigint | undefined {
  const match = /^(-?)(\d+)(?:\.(\d{1,2}))?$/u.exec(value);
  if (!match) return;
  const cents = BigInt(match[2]) * 100n + BigInt((match[3] ?? "").padEnd(2, "0"));
  return match[1] ? -cents : cents;
}

function plainFeeAmount(line: string, label: string, currency: string): bigint | undefined {
  if (!line.startsWith(label) || /\b(?:rate|per|each|unit|hourly|daily|weekly|monthly|yearly)\b/iu.test(label)) return;
  const match = /^\s*[:=]\s*([A-Z]{3})\s+(-?(?:0|[1-9]\d{0,11}|[1-9]\d{0,2}(?:,\d{3}){1,3})(?:\.\d{1,2})?)\.?$/u.exec(line.slice(label.length));
  return match?.[1] === currency ? declaredCents(match[2].replace(/,/gu, "")) : undefined;
}
const expenseHeading = /^(?:the )?(?:(?:total )?(?:expense|spending|spend|budget) (?:cap|ceiling|limit)|maximum (?:total )?(?:expense|spend(?:ing)?))\b/iu;
const signingHeading = /^(?:the )?(?:(?:signing cash|cash (?:due |required )?at signing|signing|up[- ]?front cash) (?:cap|ceiling|limit)|maximum (?:cash (?:due |required )?at signing|signing cash))\b/iu;
const paymentHeading = /^(?:the )?(?:(?:total|cash|amount|payment) (?:due|required|payable) (?:at|on) signing|total signing (?:cash|payment)|signing cash (?:due|required))\b/iu;

function financialComparison(caps: Map<Basis, bigint>, names: string[], expenses: readonly (bigint | undefined)[],
  signing: readonly (bigint | undefined)[]): string {
  const failed: string[] = [], ranked: { name: string; cost: bigint }[] = [];
  let unknown = false;
  for (const [i, name] of names.entries()) {
    const cost = expenses[i], cash = signing[i], expenseCap = caps.get("expense"), signingCap = caps.get("signing");
    const exclusions: string[] = [];
    if (expenseCap !== undefined && cost !== undefined && cost > expenseCap) exclusions.push("expense cap");
    if (signingCap !== undefined && cash !== undefined && cash > signingCap) exclusions.push("signing cap");
    if (exclusions.length) failed.push(`${name} exceeds ${exclusions.join(" and ")}.`);
    else if (cost === undefined || signingCap !== undefined && cash === undefined) unknown = true;
    else ranked.push({ name, cost });
  }
  const scope = [...caps.keys()].map(key => `${key} cap`).join(" and ");
  let result: string;
  if (unknown) result = `Ranking under the ${scope} is unresolved because a required amount is unknown.`;
  else if (!ranked.length) result = `No bid meets the ${scope}.`;
  else {
    const lowest = ranked.reduce((min, bid) => bid.cost < min ? bid.cost : min, ranked[0].cost);
    const winners = ranked.filter(bid => bid.cost === lowest).map(bid => bid.name);
    result = `Lowest expense within the ${scope}${winners.length > 1 ? " (tie)" : ""}: ${winners.join(", ")}.`;
  }
  return [result, ...failed].join(" ");
}

export function renderDecision(ledger: { currency: string; decision: { rules: Ref[] }; suppliers: Bid[] },
  expenses: readonly (bigint | undefined)[], inputNames: readonly string[], sourceTexts: readonly string[], goal: string, resolve: Resolve,
  references?: ReturnType<typeof resolveVendorSourceLines>): string[] {
  const docs = sourceTexts.map(document), buyerGoal = document(goal);
  // V11 already checked the physical range, including its supplier section. Identical
  // wording elsewhere in a combined file does not invalidate that selected range.
  const checked = references ? (_doc: Document, quote: string) => quote : completeQuote;
  function lookup(name: string): Source & { doc: Document } {
    if (name === "$goal") return { name: "request", index: -1, doc: buyerGoal };
    const source = resolve(name), doc = docs[source.index];
    if (!doc) fail("decision_source_quote");
    return { ...source, doc };
  }
  const rules = new Map<string, Evidence>(), terms = new Map<string, Evidence>();
  const protect = (group: Map<string, Evidence>, name: string, quote: string, buyer = false) => {
    if (quote.length > 8192 || quote.split("\n").some(line => /[\p{Cf}\p{Zl}\p{Zp}]|[\u0000-\u0008\u000b-\u001f\u007f]/u.test(line))) fail("commercial_condition_size");
    group.set(JSON.stringify([name, quote]), { name, quote, buyer });
  };
  const origins = ledger.suppliers.map(bid => lookup(bid.source));
  const vendorDocs = new Set(origins.map(origin => origin.index));
  // An arbitrary attachment can contain a supplier's internal policy. Show its
  // words with attribution, but never use them as buyer authority for ranking.
  const isBuyer = (source: Source) => source.index < 0 || !vendorDocs.has(source.index) && buyerFilename.test(source.name);
  for (const rule of ledger.decision.rules) {
    const origin = lookup(rule.source);
    protect(rules, origin.name, checked(origin.doc, rule.quote), isBuyer(origin));
  }
  // Re-read independent attachments even when the writer overlooked every line in one.
  for (const origin of [lookup("$goal"), ...inputNames.map(lookup)]) {
    for (const line of origin.doc.lines) if (capHint.test(line)) protect(rules, origin.name, line, isBuyer(origin));
    if (origin.index >= 0) for (const quote of commercialConditions(origin.doc, references?.documents[origin.index].owners)) protect(terms, origin.name, quote);
  }
  const caps = new Map<Basis, bigint>();
  let uncertainCap = false;
  for (const rule of rules.values()) {
    for (const line of rule.quote.split("\n")) {
      if (!capHint.test(line)) continue;
      const expense = statementAmount(line, expenseHeading, ledger.currency);
      const signing = statementAmount(line, signingHeading, ledger.currency);
      const basis = expense !== undefined ? "expense" : "signing";
      const value = expense ?? signing;
      if (!rule.buyer || value === undefined || caps.has(basis) && caps.get(basis) !== value) uncertainCap = true;
      else caps.set(basis, value);
    }
  }
  const signing: (bigint | undefined)[] = [];
  let costsGrounded = true;
  for (const [i, bid] of ledger.suppliers.entries()) {
    const origin = origins[i];
    const declaredLines = new Set<string>();
    for (const charge of bid.items) {
      const source = charge.source ? lookup(charge.source) : origin;
      if (source.index < 0) fail("fee_label_source");
      const matches = labelMatcher(charge.label);
      let evidence: string | undefined, borrowedLabel = references?.borrowed.has(charge) ?? false;
      if (charge.quote !== undefined) {
        evidence = checked(source.doc, charge.quote);
        if (!matches.test(evidence)) fail("fee_label_source");
      } else {
        // A missing component can be named from another offer. This makes the absence
        // explicit while retaining the source's commercial wording for that category.
        const candidates = charge.amount === "unknown" || charge.amount === "not_applicable"
          ? [source.doc, ...[...vendorDocs].filter(index => index !== source.index).map(index => docs[index])] : [source.doc];
        for (const candidate of candidates) {
          const lines = candidate.lines.filter(line => matches.test(line));
          if (lines.length === 1) { evidence = lines[0]; borrowedLabel = candidate !== source.doc; break; }
        }
        if (!evidence) fail("fee_label_source");
      }
      const stated = borrowedLabel ? undefined : plainFeeAmount(evidence, charge.label, ledger.currency);
      if (references && !borrowedLabel) {
        // A selected range or row-per-bid prefix must not hide a checkable price
        // that would have been checked when quoted as a single commercial line.
        const supplierPrefix = new RegExp(`^["']?${bid.name.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&")}["']?\\s*[,|:;\\t]\\s*`, "iu");
        for (const line of evidence.split("\n")) {
          const rowAmount = plainFeeAmount(line.replace(supplierPrefix, ""), charge.label, ledger.currency);
          if (rowAmount !== undefined && rowAmount !== declaredCents(charge.amount)) fail("fee_amount_mismatch");
        }
      }
      if (stated !== undefined && stated !== declaredCents(charge.amount)) fail("fee_amount_mismatch");
      // Pricing by quantity, another currency, a shared quote or an amended line
      // needs interpretation. Show the computed ledger but do not issue a host ranking.
      if (!borrowedLabel && source.index === origin.index) declaredLines.add(evidence);
      if (stated === undefined || source.index !== origin.index || origins.filter(other => other.index === source.index).length !== 1 ||
        source.doc.lines.filter(line => plainFeeAmount(line, charge.label, ledger.currency) !== undefined).length !== 1) costsGrounded = false;
    }
    for (const term of bid.terms) {
      const source = term.source ? lookup(term.source) : origin;
      if (source.index < 0) fail("commercial_term_source");
      protect(terms, source.name, checked(source.doc, term.quote));
    }
    const paymentLines = origin.doc.lines.filter(line => paymentHint.test(line));
    for (const line of paymentLines) protect(terms, origin.name, line);
    if (origin.doc.lines.some(line => changedTerms.test(line))) costsGrounded = false;
    // Another numeric quote line could be an omitted mandatory charge, quantity
    // or credit. A superlative needs a complete understood price, not a partial sum.
    if (origin.doc.lines.some(line => /\d/u.test(line) && !paymentHint.test(line) && !declaredLines.has(line))) costsGrounded = false;
    let cash: bigint | undefined;
    if (bid.signing) {
      const source = bid.signing.source ? lookup(bid.signing.source) : origin;
      if (source.index < 0) fail("signing_source");
      const quote = checked(source.doc, bid.signing.quote);
      protect(terms, source.name, quote);
      const own = origin.index === source.index && origins.filter(other => other.index === source.index).length === 1;
      const named = quote.startsWith(bid.name + ": ");
      if ((own || named) && paymentLines.every(line => line === quote)) cash = statementAmount(named ? quote.slice(bid.name.length + 2) : quote, paymentHeading, ledger.currency);
    }
    signing.push(cash);
  }
  function caption(name: string, quote: string): string {
    if (!references) return name;
    const supplied = references.cited.get(JSON.stringify([name, quote]));
    const doc = supplied?.[0].doc ?? (name === "request" ? references.request : references.documents.find(d => d.name === name));
    if (!doc) return name;
    const parts = quote.split("\n");
    const spans = supplied ?? doc.lines.flatMap((line, i) => line === parts[0] && parts.every((part, j) => doc.lines[i + j] === part)
      ? [{ start: i + 1, end: i + parts.length }] : []);
    if (!spans.length) return name;
    return name + " " + spans.map(({start, end}) => {
      const supplier = doc.owners[start - 1];
      return `L${start}${start === end ? "" : "-" + end}${supplier === undefined ? "" : " · " + ledger.suppliers[supplier].name}`;
    }).join(", ");
  }
  const lines = [...rules.values()].map(({ name, quote, buyer }) => `${buyer ? "Buyer rule" : "Source statement"} [${caption(name, quote)}]: ${quote}`);
  if (caps.size && !uncertainCap && costsGrounded) lines.push(financialComparison(caps, ledger.suppliers.map(bid => bid.name), expenses, signing));
  else if (uncertainCap || caps.size) lines.push("Financial ranking requires interpretation of the quoted limits or charges.");
  lines.push(...[...terms.values()].filter(({name, quote}) => !references || !rules.has(JSON.stringify([name, quote])))
    .map(({ name, quote }) => `[${caption(name, quote)}] ${quote}`));
  return lines;
}
