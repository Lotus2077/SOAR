import { z } from "zod";
import { explicitQuoteCharge, pricedChargeAccountedFor, chargeExceptions } from "./vendor-itemized-charge";

export const lineFields = {
  line: z.number().int().optional(),
  endLine: z.number().int().optional(),
  quote: z.string().min(1).max(8192).optional(),
};
type Selection = { source?: string; line?: number; endLine?: number; quote?: string };
type Item = Selection & { label: string; amount: string; kind?: string };
type Bid = {
  name: string; source: string; headingLine?: number; items: Item[]; terms: Selection[];
  signing?: Selection; quotedExpenseTotal?: Selection;
};
type Source = { index: number; name: string };
type Resolve = (name: string) => Source;
type Doc = Source & { lines: string[]; owners: (number | undefined)[]; headings: (number | undefined)[]; unresolved: Set<number>; buyerCovers: Set<number>; shared: number[] };
type Span = { start: number; end: number; text: string; doc: Doc };
type Reason = "ambiguous" | "missing" | "range" | "supplier" | "text" | "label" | "source" | "omitted_charge";
type Match = { doc: Doc; line: number };

export const sourceLineWriterInstructions = [
  "Use physical source lines instead of copying paragraph text. Number each original input from 1, including blank lines (nl -ba). $goal counts the same way. Keep original filenames.",
  'For example: "decision":{"rules":[{"source":"brief.txt","line":2}]}, supplier "terms":[{"line":4,"endLine":5}], "signing":{"line":7}, and charge {"label":"Delivery","covers":["delivery"],"amount":"95","line":3}. An independently stated full expense can use "quotedExpenseTotal":{"amount":"185","line":8}. Each line is local to its named source. endLine is optional and inclusive.',
  'Use the actual headings to distinguish suppliers in a combined file; "headingLine":4 on a supplier identifies its named heading. A priced fee, signing statement or supplier condition must belong to that supplier or clearly shared terms. For unknown/not_applicable only, a competing fee can name the missing category. Never borrow a competitor’s actual price.',
  "A short unique verbatim excerpt in quote can identify the complete source line. Preserve the supplier’s own fee wording and use the exact label within the selected line. On an ambiguous reference inspect the named field and choose its source line. Give your recommendation and its deciding terms in the memo.",
].join("\n");

function fail(reason: Reason, path: string, lines: number[] = []): never {
  throw new Error(`vendor_cost_source_ref:${reason}:${path}:${[...new Set(lines)].slice(0, 6).join(",")}`);
}
export function vendorSourceReferenceFeedback(code: string): string | undefined {
  const match = /^vendor_cost_source_ref:(ambiguous|missing|range|supplier|text|label|source|omitted_charge):(decision\.rules\[\d{1,2}\]|suppliers\[\d{1,2}\](?:\.(?:headingLine|signing|quotedExpenseTotal|(?:items|terms)\[\d{1,2}\]))?):((?:\d{1,7}(?:,\d{1,7}){0,5})?)$/u.exec(code);
  if (!match) return;
  const descriptions: Record<Reason, string> = {
    ambiguous: "Several source lines match. Select the correct supplier section and line.",
    missing: "Supply a physical line or a unique verbatim excerpt from the source.",
    range: "Use 1-based existing nonblank source lines. endLine is inclusive.",
    supplier: "This line is outside the supplier's identified section. Inspect the source heading and choose its own or explicitly shared terms.",
    text: "The quoted excerpt does not occur in the selected source range. Supply the exact line number.",
    label: "The fee label must occur verbatim within its cited charge line, including any negative prefix.",
    omitted_charge: "This passage separately prices a mandatory charge outside the ledger rows. Add or correct its expense row with the original fee label, amount and line, then reconcile the other bids' coverage.",
    source: "Choose the actual selected input filename, or use $goal for a buyer rule.",
  };
  return `${code}. Fix ${match[2]}. ${descriptions[match[1] as Reason]}${match[3] ? ` Inspect line(s) ${match[3]}.` : ""}`;
}

function words(text: string): string {
  return text.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
}

function heading(text: string, previous: string): boolean {
  if (/^#{1,6}\s/u.test(text)) return true;
  // A stand-alone section title can introduce a different party, the buyer, or a policy.
  return !previous && text.length <= 110 && text.split(/\s+/u).length <= 12 && !/[.!?;,|]/u.test(text) &&
    !/\b[A-Z]{3}\s+\d|[$£€]\s*\d/u.test(text);
}
function escaped(text: string): string { return text.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&"); }

function namedHeading(normalized: string, name: string): boolean {
  // A corporate suffix may end in a period, and two quote blocks need not have
  // a blank separator. A sentence merely mentioning the company is not a heading.
  const outside = normalized.replace(" " + name + " ", " ").trim();
  return !outside || outside.split(" ").every(word => /^(?:bid|offer|quote|quotation|proposal|supplier|vendor|from|for|by|no|[a-z]?\d+)$/u.test(word));
}

export function vendorTableRow(text: string) {
  const content = text.trim().replace(/^\|\s*|\s*\|$/gu, "");
  const delimiter = ["|", "\t", ","].find(char => content.includes(char));
  const cells = delimiter ? content.split(delimiter).map(cell => cell.trim().replace(/^"|"$/gu, "")) : [];
  const partyColumn = cells.findIndex(cell => /^(?:supplier|vendor|bidder|company|contractor|provider|offer|quote|bid)(?: name)?$/iu.test(cell));
  return { delimiter, cells, partyColumn };
}

type Party = { index: number; name: string; raw: string };
type OfferHeading = { party?: Party; buyerCover?: boolean };

// An abbreviated subheading may continue an identified offer. The supplier list alone
// cannot establish that a short name in the source belongs to a longer name in a draft.
function offerHeading(text: string, cells: string[], parties: Party[], preceding?: Party): OfferHeading | undefined {
  if (text.length > 160) return;
  if (cells.length >= 2 && text.includes("|")) {
    const role = words(cells[0]);
    const buyerCover = /^buyer (?:request|brief) (?:with|and) (?:offer|bid|quote|proposal)$/u.test(role);
    if (buyerCover || /^(?:offer|bid|quote|proposal|quotation)$/u.test(role)) {
      const candidates = parties.filter(p => p.name === words(cells[1]));
      const metadata = cells.length === 2 || cells.length === 3 &&
        /^(?:quote|bid|offer|ref(?:erence)?)(?:\s+(?:id|no\.?|number))?[\s:#]+[\p{L}\d]+(?:[./-][\p{L}\d]+)*$/iu.test(cells[2]);
      return { party: metadata && candidates.length === 1 ? candidates[0] : undefined, buyerCover };
    }
  }
  const short = /^(?:#{1,6}\s+)?([\p{L}\d][\p{L}\d &'’.-]{0,80}?)\s+(?:quote|bid|offer|quotation|proposal)(?:\s+for\s+\d+(?:,\d{3})*(?:\s+units?)?)?\s*:?$/iu.exec(text);
  if (!short) return;
  const name = words(short[1]);
  const candidates = parties.filter(p => p.name === name || p.name.startsWith(name + " "));
  if (candidates.length === 1 && (candidates[0].name === name || preceding === candidates[0])) return { party: candidates[0] };
  return {};
}

function ownership(doc: Doc, bids: Bid[], version: 11 | 12 | 13): void {
  let current: number | undefined, section: number | undefined;
  let tableDelimiter: string | undefined, partyColumn = -1;
  let preceding: Party | undefined;
  const identities = bids.map((bid, index) => ({ index, name: words(bid.name), raw: bid.name }));
  for (const [i, text] of doc.lines.entries()) {
    const normalized = " " + words(text) + " ";
    const named = identities.filter(id => normalized.includes(" " + id.name + " "));
    let title = named.length === 1 && namedHeading(normalized, named[0].name) ? named[0] : undefined;
    // A CSV or other row-per-bid table can identify the vendor on each row.
    let row = named.filter(id => new RegExp(`^["']?${escaped(id.raw)}["']?\\s*[,|:;\\t]`, "iu").test(text));
    let otherSection = false;
    let cover: Party | undefined;
    if (version >= 12) {
      const table = vendorTableRow(text);
      const offer = version === 13 && !(tableDelimiter && table.delimiter === tableDelimiter && table.partyColumn < 0)
        ? offerHeading(text, table.cells, identities, preceding) : undefined;
      if (offer) {
        tableDelimiter = undefined;
        title = offer.buyerCover ? undefined : offer.party;
        cover = offer.buyerCover ? offer.party : undefined;
        // The cover introduces the supplier, but it and the buyer instructions
        // below it are common terms. Neither is a supplier-specific price list.
        if (cover) row = [];
        if (cover) doc.buyerCovers.add(i + 1);
        otherSection = true;
        if (!offer.party || offer.buyerCover) doc.unresolved.add(i + 1);
      } else if (table.partyColumn >= 0) {
        tableDelimiter = table.delimiter;
        partyColumn = table.partyColumn;
        otherSection = true;
      } else if (table.delimiter && table.delimiter === tableDelimiter) {
        row = identities.filter(id => words(table.cells[partyColumn] ?? "") === id.name);
        // Table cells identify only this row, even if they name a single supplier.
        title = undefined;
      } else {
        tableDelimiter = undefined;
        // A short "Company | quote ID / validity" title owns following lines, while
        // a row with a monetary amount owns only itself. A later policy title ends that section.
        if (table.delimiter === "|" && table.cells.length === 2 && text.length <= 160 &&
            !/[$£€¥₹]|\b(?:USD|CAD|AUD|GBP|EUR|JPY|INR)\b|[.!?;]$/iu.test(table.cells[1])) {
          title = named.length === 1 && words(table.cells[0]) === named[0].name ? named[0] : undefined;
          otherSection = !title;
        }
      }
    }
    const explicit = identities.filter(id => doc.shared.includes(id.index) && bids[id.index].headingLine === i + 1);
    if (explicit.length && (explicit.length !== 1 || title?.index !== explicit[0].index || text.length > 160))
      fail("supplier", `suppliers[${explicit[0].index}].headingLine`, [i + 1]);
    if (title || otherSection || (version < 13 || text) && heading(text, doc.lines[i - 1] ?? "")) {
      current = title?.index;
      preceding = cover ?? title;
      section = i + 1;
    }
    doc.owners.push(row.length === 1 ? row[0].index : current);
    doc.headings.push(row.length === 1 ? i + 1 : section);
  }
}

function lineRange(doc: Doc, start: number, end: number, path: string): Span {
  if (start < 1 || end < start || end > doc.lines.length || end - start >= 80 ||
    !doc.lines[start - 1] || !doc.lines[end - 1]) fail("range", path, [start, end]);
  const text = doc.lines.slice(start - 1, end).join("\n");
  if (text.length > 8192 || /[\p{Cf}\p{Zl}\p{Zp}]|[\u0000-\u0008\u000b-\u001f\u007f]/u.test(text)) fail("range", path, [start, end]);
  return { doc, start, end, text };
}
function findSnippet(doc: Doc, query: string): { start: number; end: number }[] {
  const parts = query.split(/\r\n?|\n/u).map(s => s.trim());
  if (!parts[0] || !parts.at(-1)) return [];
  const hits = [];
  for (let i = 0; i + parts.length <= doc.lines.length; i++) {
    if (parts.length === 1 ? doc.lines[i].includes(parts[0]) : doc.lines[i].endsWith(parts[0]) &&
      parts.slice(1, -1).every((part, j) => doc.lines[i + j + 1] === part) && doc.lines[i + parts.length - 1].startsWith(parts.at(-1)!))
      hits.push({ start: i + 1, end: i + parts.length });
  }
  return hits;
}

function sharedPolicy(doc: Doc, line: number): boolean {
  const header = doc.headings[line - 1];
  return /\b(?:common|shared|buyer|purchas(?:er|ing)|all (?:offers|bidders|vendors|suppliers)|both (?:offers|bidders|vendors|suppliers))\b/iu
    .test((header ? doc.lines[header - 1] : "") + "\n" + doc.lines[line - 1]);
}

export function resolveVendorSourceLines(bids: Bid[], rules: Selection[], inputNames: readonly string[], inputs: readonly string[], goal: string,
  resolve: Resolve, labelMatcher: (label: string) => RegExp, version: 11 | 12 | 13 = 11, currency?: string) {
  function doc(source: Source, text: string): Doc {
    return { ...source, lines: text.split(/\r\n?|\n/u).map(s => s.trim()), owners: [], headings: [], unresolved: new Set(), buyerCovers: new Set(), shared: [] };
  }
  const documents = inputNames.map((name, i) => doc(resolve(name), inputs[i] ?? ""));
  const request = doc({ index: -1, name: "request" }, goal);
  function lookup(name: string | undefined, path: string): Doc {
    if (name === "$goal") return request;
    if (!name) fail("source", path);
    let source: Source;
    try { source = resolve(name); } catch { fail("source", path); }
    return documents[source.index] ?? fail("source", path);
  }
  const origins = bids.map((bid, i) => {
    const origin = lookup(bid.source, `suppliers[${i}]`);
    if (origin.index < 0) fail("source", `suppliers[${i}]`);
    origin.shared.push(i);
    return origin;
  });
  for (const origin of documents) ownership(origin, bids, version);
  for (const [i, bid] of bids.entries()) {
    if (bid.headingLine !== undefined && (bid.headingLine < 1 || bid.headingLine > origins[i].lines.length || origins[i].owners[bid.headingLine - 1] !== i))
      fail("supplier", `suppliers[${i}].headingLine`, [bid.headingLine]);
  }
  function scoped(origin: Doc, line: number, bidder?: number, buyerTerms = false): boolean {
    if (bidder === undefined) return true;
    if (origin.index < 0) return false;
    const owner = origin.owners[line - 1];
    if (owner !== undefined) return owner === bidder;
    const section = origin.headings[line - 1] ?? 0;
    if (origin.unresolved.has(section)) return buyerTerms && origin.buyerCovers.has(section);
    if (origin.shared.length === 0) return true;
    if (origin.shared.length === 1) return origin.shared[0] === bidder;
    return sharedPolicy(origin, line);
  }
  function bind(ref: Selection, origin: Doc, path: string, bidder?: number, buyerTerms = false): Span {
    let span: Span;
    if (ref.line !== undefined) {
      span = lineRange(origin, ref.line, ref.endLine ?? ref.line, path);
      if (ref.quote !== undefined && !span.text.includes(ref.quote)) fail("text", path, [span.start]);
    } else {
      if (ref.endLine !== undefined || !ref.quote) fail("missing", path);
      const hits = findSnippet(origin, ref.quote);
      const allowed = hits.filter(h => Array.from({ length: h.end - h.start + 1 }, (_, i) => h.start + i)
        .every(line => !origin.lines[line - 1] || scoped(origin, line, bidder, buyerTerms)));
      if (!allowed.length) fail(hits.length ? "supplier" : "text", path, hits.map(h => h.start));
      if (allowed.length > 1) fail("ambiguous", path, allowed.map(h => h.start));
      span = lineRange(origin, allowed[0].start, allowed[0].end, path);
    }
    for (let line = span.start; line <= span.end; line++) if (origin.lines[line - 1] && !scoped(origin, line, bidder, buyerTerms)) fail("supplier", path, [line]);
    ref.quote = span.text;
    return span;
  }
  const itemRefs: string[][] = [];
  const borrowed = new Set<Item>();
  const cited = new Map<string, Span[]>();
  const remember = (span: Span) => {
    const key = JSON.stringify([span.doc.name, span.text]), previous = cited.get(key) ?? [];
    if (!previous.some(other => other.start === span.start && other.end === span.end)) cited.set(key, [...previous, span]);
  };
  for (const [i, rule] of rules.entries()) {
    const path = `decision.rules[${i}]`;
    remember(bind(rule, lookup(rule.source, path), path));
  }
  for (const [i, bid] of bids.entries()) {
    const origin = origins[i], parent = `suppliers[${i}]`;
    itemRefs[i] = [];
    const spans: Span[] = [];
    for (const [j, item] of bid.items.entries()) {
      const path = `${parent}.items[${j}]`, file = item.source ? lookup(item.source, path) : origin;
      if (file.index < 0) fail("source", path);
      const absent = item.amount === "not_applicable" || item.amount === "unknown", pattern = labelMatcher(item.label);
      let span: Span;
      if (item.line !== undefined || item.quote !== undefined || item.endLine !== undefined) {
        span = bind(item, file, path, absent ? undefined : i);
      } else {
        const matches: Match[] = [];
        const options = absent && !item.source ? [file, ...documents.filter(other => other !== file && other.shared.length)] : [file];
        for (const option of options) for (const [k, line] of option.lines.entries()) if (pattern.test(line)) matches.push({ doc: option, line: k + 1 });
        const own = matches.filter(m => scoped(m.doc, m.line, i));
        const available = own.length ? own : absent ? matches : [];
        if (!available.length) fail(matches.length ? "supplier" : "label", path, matches.map(m => m.line));
        if (available.length > 1) fail("ambiguous", path, available.map(m => m.line));
        const match = available[0];
        span = lineRange(match.doc, match.line, match.line, path);
        item.quote = span.text;
        if (match.doc !== file) item.source = inputNames[match.doc.index];
      }
      if (!pattern.test(span.text)) fail("label", path, [span.start]);
      spans.push(span);
      if (absent && new Set(span.doc.owners.slice(span.start - 1, span.end)).size > 1)
        fail("supplier", path, [span.start, span.end]);
      if (absent && !scoped(span.doc, span.start, i)) borrowed.add(item);
      const owner = span.doc.owners[span.start - 1];
      itemRefs[i][j] = `L${span.start}${span.end === span.start ? "" : "-" + span.end}${owner === undefined || owner === i ? "" : " (" + String.fromCharCode(65 + owner) + " category)"}`;
    }
    if (version === 13 && currency) {
      let exceptions: Set<string> | undefined;
      const examined = new Set<string>();
      for (const [j, span] of spans.entries()) {
        if (borrowed.has(bid.items[j])) continue;
        for (let line = span.start; line <= span.end; line++) {
          const key = span.doc.index + ":" + line;
          if (examined.has(key)) continue;
          examined.add(key);
          for (const clause of span.doc.lines[line - 1].split(/;|(?<=[.!?])\s+/u)) {
            const charge = explicitQuoteCharge(clause);
            if (!charge) continue;
            const rows = bid.items.filter((_, k) => spans[k].doc === span.doc && spans[k].start <= line && spans[k].end >= line);
            if (pricedChargeAccountedFor(charge, rows, currency)) continue;
            exceptions ??= chargeExceptions([goal, ...documents.map(d => d.lines.map((line, n) =>
              scoped(d, n + 1, i, true) ? line : "").join("\n"))], clause => {
              const normalized = " " + words(clause) + " ";
              const named = bids.filter(p => normalized.includes(" " + words(p.name) + " "));
              return named.length > 0 && !named.includes(bid);
            });
            if (!exceptions.has(charge.kind) && !exceptions.has(charge.description) && !exceptions.has("all"))
              fail("omitted_charge", parent + ".items[" + j + "]", [line]);
          }
        }
      }
    }
    for (const [field, ref] of [
      ...bid.terms.map((ref, j) => [`terms[${j}]`, ref] as const), ["signing", bid.signing] as const,
      ["quotedExpenseTotal", bid.quotedExpenseTotal] as const,
    ]) {
      if (!ref) continue;
      const path = `${parent}.${field}`;
      remember(bind(ref, ref.source ? lookup(ref.source, path) : origin, path, i, field.startsWith("terms[")));
    }
  }
  return { itemRefs, borrowed, cited, documents, request };
}
