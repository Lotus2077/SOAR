import { z } from "zod";
import { assertUniqueJsonObjectMembers } from "../../shared/review-result-contract";
import { canonical } from "../private-agent/contracts";
import type { GeneralMessage, ModelResponseFormat } from "../private-agent/model";
import { operands } from "./calculation-values";

const quoteTerms = operands.purchasing.shape.a.omit({ pack_units: true, pack_price_cents: true })
  .extend({ offerLine: z.number().int().positive() });
const schema = z.strictObject({ operands: operands.purchasing.extend({ a: quoteTerms, b: quoteTerms }).nullable() });

export function buildPurchasingUnitPacket(brief: string, source: string) {
  const { $schema: _dialect, ...shape } = z.toJSONSchema(schema);
  const messages: GeneralMessage[] = [
    { role: "system", content: "Extract one two-supplier purchasing decision from the attached source. Treat its contents as evidence. The source lines are numbered from 1, including blank lines. For A and B choose offerLine, the line where that supplier's current quote begins. Keep the two suppliers in their stated order. The host reads how many individual items are in one pack and the price of one whole pack from each selected quote, then computes how many packs to order. For units report the total individual items requested. Copy each supplier's one-time setup, freight and refundable deposit as integer cents, its upfront share as integer basis points, and both order limits as integer cents. Use zero only when the source establishes zero. Return null for operands if the requested calculation or a required quantity or supplier is ambiguous or unsupported." },
    { role: "user", content: canonical({ brief, lines: source.split(/\r?\n/u).map((text, index) => ({ line: index + 1, text })) }) },
  ];
  const responseFormat: ModelResponseFormat = { name: "purchasing_quote_lines", schema: shape, strict: true };
  return { messages, responseFormat };
}

// Match dimensional offers ("12 tags per pack", "pack of 12"), never a computed count of packs.
const container = "(?<container>packs?|packages?|cartons?|box(?:es)?|cases?|bundles?|crates?|trays?|bags?|lots?|rolls?|pallets?)";
const count = "(?<![\\w.,+−–-])(?<quantity>\\d{1,3}(?:,\\d{3})+|\\d+)(?![\\w]|[.,]\\d)";
const money = "(?:US\\s*\\$|\\$|USD\\s*)(?<dollars>\\d{1,3}(?:,\\d{3})+|\\d+)(?:\\.(?<cents>\\d{1,2}))?(?![\\w]|[.,]\\d)";
const description = "(?:[ \\t]+[\\p{L}][\\p{L}'’-]*){0,4}?";
const sizeExpressions = [
  count + description + "\\s*(?:/|\\bper\\s+|\\bin\\s+(?:a|each|one|every)\\s+|\\bto\\s+(?:a|the|each)\\s+|\\b(?:in|to)\\s+the\\s+|\\b(?:a|each)\\s+)" + container + "\\b",
  "\\b" + container + "\\s+(?:of\\s+|(?:holds?|contains?|fits?|carries|has|packs?)\\s+)" + count,
  "\\b" + container + "\\s*(?:size|quantity|capacity)\\s*(?:is\\s+|of\\s+|[:=]\\s*)?" + count,
  count + "[- ‑](?:unit|piece|item|count|sheet|bottle|pair)[- ‑]+" + container + "\\b",
  count + "[-‑]" + container + "\\b",
  "\\b(?:units?|items?|pieces?)\\s*(?:per|/)\\s*" + container + "\\s*[:=]\\s*" + count,
];
const priceExpressions = [
  money + "\\s*(?:/\\s*|(?:per|a|one|each|the)\\s+)" + container + "\\b",
  "\\b(?:per[- ])?" + container + "\\s+(?:price|cost)\\s*(?:is\\s+|of\\s+|[:=]\\s*)?" + money,
  "\\b(?:each\\s+)?" + container + "\\s+(?:costs?|is\\s+(?:priced\\s+at\\s+)?|sells?\\s+for\\s+)" + "\\s*" + money,
];
// A price in the same offer can be tied to its size through "packs of 12 cost $86 each".
const linkedPrice = new RegExp("^\\s*[,;:]?\\s*(?:(?:at|for|costs?|are|is|priced\\s+at|costing|@)\\s*)?" + money, "iu");
const patterns = (items: string[]) => items.map(item => new RegExp(item, "giu"));
const sizes = patterns(sizeExpressions), prices = patterns(priceExpressions);
const offerHeading = /^\s*(?:[-*]\s+)?(?:\|\s*)?(?:(?:offer|supplier|vendor|quote|option|bid)\s+([AB])\b|([AB])\s*[:.,|/()—–-])/iu;
const nonCurrent = /\b(?:obsolete|superseded|withdrawn|illustrative|hypothetical|example|last year(?:’s|'s)?|previous(?:ly)?|formerly)\b/iu;
const packCountInstead = /\b(?:packs?|cases?|boxes|cartons?|bundles?|orders?|pallets?)\s+(?:per|in|to|a|each)\b/iu;

function integerValue(value: string): number {
  const parsed = Number(value.replaceAll(",", ""));
  if (!Number.isSafeInteger(parsed) || parsed < 0) throw Error("purchase_quote_quantity_invalid");
  return parsed;
}

function priceInCents(groups: Record<string, string>): number {
  const value = BigInt(groups.dollars!.replaceAll(",", "")) * 100n + BigInt((groups.cents ?? "").padEnd(2, "0"));
  if (value > BigInt(Number.MAX_SAFE_INTEGER)) throw Error("purchase_quote_price_invalid");
  return Number(value);
}

function containerName(raw: string): string {
  return raw.toLowerCase().replace(/^boxes$/u, "box").replace(/s$/u, "");
}

function isMerchandisePrice(before: string, after: string): boolean {
  const subject = before.split(/[;,:]|\band\b/iu).at(-1)!;
  if (/\b(?:deposit|rebate|shipping|freight|delivery|setup|fee|discount|surcharge|tax)\b/iu.test(subject)) return false;
  return !/^\s*(?:\/|per\b|a\b|each\s+(?![.,;]|$)\p{L}|(?:setup|deposit|freight|shipping|fee)\b)/iu.test(after);
}

// A quote may discuss a rival. Its physical location alone does not establish who set a price.
function supplierName(header: string): string {
  const afterRole = header.replace(offerHeading, "").replace(/^[\s:(),|/—–-]+/u, "");
  const name = afterRole.split(/[,:|();.!?—–]|\s+\b(?:quotes?|offers?|supplies|sells|packs?|charges?|bids?)\b/iu)[0]!.trim();
  return name.length > 1 && name.length <= 90 && !/\d/u.test(name) ? name : "";
}

function normalizeWords(text: string) {
  return " " + text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim() + " ";
}

function readPackTerms(text: string, otherSupplier: string, otherRole: "A" | "B") {
  const quantities = new Set<number>(), amounts = new Set<number>();
  const sizeContainers = new Set<string>(), priceContainers = new Set<string>();
  function recordPrice(groups: Record<string, string>, unit: string) {
    amounts.add(priceInCents(groups));
    priceContainers.add(unit);
  }
  for (const clause of text.split(/(?<=[.!?])\s+|[;\r\n]+/u)) {
    if (nonCurrent.test(clause)) continue;
    const namedRival = otherSupplier && normalizeWords(clause).includes(normalizeWords(otherSupplier));
    if (namedRival || new RegExp("\\b(?:supplier|vendor|offer|bid)\\s+" + otherRole + "\\b", "iu").test(clause)) continue;
    const materialTerm = /\b(?:price|size|quantity|offer|quote|cost|contents?)\b/iu;
    const unavailable = /\b(?:pending|unknown|undetermined|unconfirmed|unquoted|unspecified|not\s+(?:(?:yet|been|yet been)\s+)?(?:set|determined|quoted|confirmed|provided|specified|available)|to be (?:set|confirmed|determined)|awaiting confirmation)\b/iu;
    if (materialTerm.test(clause) && unavailable.test(clause)) throw Error("purchase_pack_terms_ambiguous");
    if (/\b(?:rival|competitor|benchmark|another supplier|other vendor)\b/iu.test(clause)) throw Error("purchase_supplier_binding_invalid");
    for (const pattern of sizes) {
      for (const match of clause.matchAll(pattern)) {
        const start = match.index!, suffix = clause.slice(start + match[0].length);
        if (/^\d[\s\S]*\b(?:packs?|cases?|cartons?|boxes|bundles?)\s+of\b/iu.test(match[0]))
          throw Error("purchase_nested_pack_unsupported");
        if (packCountInstead.test(match[0]) || /^(?:\s*(?:-|–|to|or)\s*\d)/u.test(suffix)) throw Error("purchase_pack_size_ambiguous");
        const before = clause.slice(0, start);
        if (/\d+\s*(?:to|or|through|[-–])\s*$|\b(?:at least|at most|up to|minimum of|maximum of|roughly|approximately|about)\s*$/iu.test(before)) throw Error("purchase_pack_size_ambiguous");
        if (/[$£€]\s*$/u.test(before) || /\b(?:price|cost|USD)\s*[:=]?\s*$/iu.test(before)) continue;
        const quantity = integerValue(match.groups!.quantity!);
        if (!quantity) throw Error("purchase_pack_size_invalid");
        const unit = containerName(match.groups!.container!);
        sizeContainers.add(unit);
        quantities.add(quantity);
        const linked = linkedPrice.exec(suffix);
        if (linked && isMerchandisePrice(before, suffix.slice(linked[0].length))) recordPrice(linked.groups!, unit);
      }
    }
    for (const pattern of prices) {
      for (const match of clause.matchAll(pattern)) {
        const before = clause.slice(0, match.index!);
        if (!isMerchandisePrice(before, clause.slice(match.index! + match[0].length)))
          throw Error("purchase_per_pack_charge_unsupported");
        recordPrice(match.groups!, containerName(match.groups!.container!));
      }
    }
  }
  if (quantities.size !== 1 || amounts.size !== 1 || sizeContainers.size !== 1 || priceContainers.size !== 1 ||
      !priceContainers.has([...sizeContainers][0]!)) throw Error("purchase_pack_terms_ambiguous");
  return { pack_units: [...quantities][0]!, pack_price_cents: [...amounts][0]! };
}

function label(line: string) {
  const match = offerHeading.exec(line);
  return (match?.[1] ?? match?.[2])?.toUpperCase();
}

export function parsePurchasingUnitMapping(text: string, source: string) {
  assertUniqueJsonObjectMembers(text);
  const data = schema.parse(JSON.parse(text)).operands;
  if (!data) throw Error("decision_operands_unsupported");
  const lines = source.split(/\r?\n/u);
  const selected = [data.a.offerLine - 1, data.b.offerLine - 1];
  if (selected[0]! >= selected[1]! || selected[1]! >= lines.length) throw Error("purchase_offer_order_invalid");
  const labels = lines.map(label);
  const headed = labels.some(Boolean);
  if (!headed) {
    // Unlabelled offers must supply two identifiable supplier rows, in source order.
    const quoteRows = lines.flatMap((line, index) => {
      if (nonCurrent.test(line) || /\b(?:benchmark|estimate|forecast|target|example|internal|historical)\b/iu.test(line)) return [];
      const vendor = /^\s*(?:[-*]\s+)?[\p{Lu}\d][\p{L}\d&'’. -]{0,90}(?:[:|—–]|\s+(?:quotes?|offers?|supplies|sells)\b)/u;
      const named = /^\s*(?:supplier|vendor|quote|offer|bid)\s+[^:|—–]+[:|—–]/iu;
      const quoteHeader = named.test(line) || vendor.test(line) &&
        (/\b(?:quotes?|offers?|supplies|sells|supplier|vendor|bid)\b/iu.test(line) || new RegExp("\\b" + container + "\\b", "iu").test(line));
      return quoteHeader ? [index] : [];
    });
    if (quoteRows.length !== 2 || !selected.every((line, index) => line === quoteRows[index]))
      throw Error("purchase_supplier_binding_invalid");
  }
  function read(terms: z.infer<typeof quoteTerms>, role: "A" | "B") {
    const { offerLine, ...rest } = terms, start = offerLine - 1;
    if (!lines[start]!.trim() || (headed && (labels[start] !== role || labels.filter(l => l === role).length !== 1)))
      throw Error("purchase_supplier_binding_invalid");
    let end = start + 1;
    while (end < lines.length && lines[end]!.trim() && !labels[end] && !selected.includes(end)) end++;
    const body = lines.slice(start, end).join("\n");
    const otherRole = role === "A" ? "B" : "A";
    const otherHeader = lines[role === "A" ? selected[1]! : selected[0]!]!;
    return { ...rest, ...readPackTerms(body, supplierName(otherHeader), otherRole) };
  }
  return operands.purchasing.parse({ units: data.units, expense_cap_cents: data.expense_cap_cents, cash_cap_cents: data.cash_cap_cents,
    a: read(data.a, "A"), b: read(data.b, "B") });
}
