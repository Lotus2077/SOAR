import { z } from "zod";
import { operands, type Family } from "./calculation-values";

export interface SourceSentence {
  id: number;
  start: number;
  end: number;
  text: string;
}
export const decisionSpanSchema = z.strictObject({
  sentenceId: z.number().int().positive(),
  quote: z.string().min(1).max(4096),
});
export type DecisionSpan = z.infer<typeof decisionSpanSchema>;
export interface ResolvedDecisionSpan extends DecisionSpan {
  start: number;
  end: number;
}
export interface DecisionFactEvidence extends ResolvedDecisionSpan {
  field: string;
  value: number;
  unit: string;
  valueStart: number;
  valueEnd: number;
  entity: ResolvedDecisionSpan | null;
  unitContext: ResolvedDecisionSpan[];
}

const abbreviation = /(?:\b(?:Mr|Mrs|Ms|Dr|Prof|Sr|Jr|St|Co|Ltd|Inc|Corp|No|vs|e\.g|i\.e)|(?:\b[A-Z]\.)+[A-Z])\.$/iu;

/** Offsets are UTF-16 indices in the original attachment, including its unmodified line endings. */
export function sourceSentences(source: string): SourceSentence[] {
  const sentences: SourceSentence[] = [];
  let start = 0;
  function add(end: number) {
    const raw = source.slice(start, end);
    const text = raw.trim();
    if (text) {
      const offset = start + raw.indexOf(text);
      sentences.push({ id: sentences.length + 1, start: offset, end: offset + text.length, text });
    }
    start = end;
  }
  for (const match of source.matchAll(/\r\n|[\n\r]|[.!?]+["”')\]]*(?=\s|$)/gu)) {
    const end = match.index! + match[0].length;
    if (match[0] === "." && !/[\r\n]/u.test(source[end] ?? "") && abbreviation.test(source.slice(start, end))) continue;
    add(end);
  }
  add(source.length);
  return sentences;
}

function resolveIn(sentences: SourceSentence[], span: DecisionSpan): ResolvedDecisionSpan {
  const s = sentences[span.sentenceId - 1];
  if (!s || !span.quote.trim() || span.quote !== span.quote.trim()) throw Error("decision_span_invalid");
  const word = /[\p{L}\p{N}_]/u;
  let start: number | undefined;
  for (let i = s.text.indexOf(span.quote); i >= 0; i = s.text.indexOf(span.quote, i + 1)) {
    const end = i + span.quote.length;
    const cutsWord =
      (word.test(span.quote[0]!) && word.test(s.text[i - 1] ?? "")) ||
      (word.test(span.quote.at(-1)!) && word.test(s.text[end] ?? ""));
    const cutsDecimal =
      (/^\d/u.test(span.quote) && /\d[.,]$/u.test(s.text.slice(Math.max(0, i - 2), i))) ||
      (/\d$/u.test(span.quote) && /^[.,]\d/u.test(s.text.slice(end, end + 2)));
    if (cutsWord || cutsDecimal) continue;
    if (start !== undefined) throw Error("decision_span_ambiguous");
    start = i;
  }
  if (start === undefined) throw Error("decision_span_invalid");
  return { ...span, start: s.start + start, end: s.start + start + span.quote.length };
}

export function resolveDecisionSpan(source: string, span: DecisionSpan): ResolvedDecisionSpan {
  return resolveIn(sourceSentences(source), decisionSpanSchema.parse(span));
}

const offerFields = Object.keys(operands.purchasing.shape.a.shape);
const fields: Record<Family, string[]> = {
  purchasing: [
    "units",
    "expense_cap_cents",
    "cash_cap_cents",
    ...["a", "b"].flatMap((side) => offerFields.map((k) => side + "_" + k)),
  ],
  staffing: Object.keys(operands.staffing.shape),
  research: Object.keys(operands.research.omit({ min_n: true, min_lift_bp: true }).shape),
};
export function decisionFactSchema(family: Family) {
  return z.strictObject(Object.fromEntries(fields[family].map((k) => [k, decisionSpanSchema])));
}

type Role = "first" | "second";
type Heading = { role: Role; id: number; name: string; alias: string; column?: number };
type Cell = { text: string; start: number; end: number };
function cells(text: string): Cell[] {
  if (!text.includes("|") && !text.includes("\t")) return [];
  const result: Cell[] = [];
  for (const m of text.matchAll(/[^|\t]+/gu)) {
    const value = m[0].trim();
    if (value)
      result.push({
        text: value,
        start: m.index! + m[0].indexOf(value),
        end: m.index! + m[0].indexOf(value) + value.length,
      });
  }
  return result;
}
const container =
  /\b(?:packs?|packages?|boxes|box|cartons?|crates?|cases?|bundles?|trays?|bags?|rolls?|pallets?|sleeves?|kits?|lots?)\b/iu;
const stale =
  /\b(?:obsolete|superseded|archived|hypothetical|historical|last year|former policy|formerly|training example|previously|illustrative|withdrawn)\b/iu;
const shared =
  /\b(?:both (?:quotes|offers|vendors|suppliers|bids)|neither (?:supplier|offer|vendor)|for (?:either|both) (?:offers?|vendors?|suppliers?)|each (?:supplier|offer|vendor)|all (?:bidders|vendors|suppliers))\b/iu;

function roleDeclaration(family: Family, value: string): { role: Role; rest: string; alias: string } | undefined {
  const s = value.trimStart().replace(/^(?:[-*]\s+|\|\s*)/u, "");
  if (family === "staffing") {
    const match =
      /^(?:the\s+)?(special(?:ist|ized)?|priority|general|standard)\b(?:\s+(?:queue|lane|desk|team|work|stream|line|pool))?(?=\s*[:,|/—(–-]|\s+(?:is|has|handles|needs|receives|requires|had|worked)\b|$)/iu.exec(
        s
      );
    if (match)
      return {
        role: /^(?:general|standard)$/iu.test(match[1]) ? "second" : "first",
        rest: s.slice(match[0].length),
        alias: match[0],
      };
    const m =
      /^([^:;.!?\d]{1,70}?)\s*(?:\(|\[|[—|]|,\s*(?:the )?|\s+is (?:the )?)(special(?:ist)?|priority|general|standard)(?:\s+(?:queue|lane|desk|team|stream))?(?=[\s):,|\]—-])/iu.exec(
        s
      );
    if (m) return { role: /^(?:general|standard)$/iu.test(m[2]) ? "second" : "first", rest: m[1], alias: m[2] };
    return;
  }
  if (family === "research") {
    // A named baseline and intervention establish A/B even when neither arm is called by its letter.
    const named =
      /^([^:;.!?,]{1,70}?)\s*(?:,\s*(?:our|the)\s+|\s+(?:is|was|served as)\s+(?:the|our)\s+)(baseline|control|original|existing|alternative|intervention|new|revised)\b(?:\s+(?:group|arm|layout|version|condition|format))?(?=\s*[,.:;]|\s+(?:and|with)\b|$)/iu.exec(
        s
      );
    if (named)
      return {
        role: /^(?:baseline|control|original|existing)$/iu.test(named[2]) ? "first" : "second",
        rest: named[1],
        alias: named[2],
      };
  }
  const descriptor =
    family === "purchasing"
      ? "(?:supplier|vendor|bid|quote|offer|option)"
      : "(?:group|arm|cohort|variant|condition|version|format)";
  const explicit = new RegExp(
    "^(?:(?:the|independent|study|test|pilot|comparison|experimental|reference)\\s+){0,3}" +
      descriptor +
      "\\s+([AB])\\b",
    "iu"
  ).exec(s);
  const bare =
    /^([AB])\s*(?=[,.:|/(—–-]|\b(?:is|was|used|had|recorded|logged|has|received|includes?|represents?|tested)\b)/u.exec(
      s
    );
  const match = explicit ?? bare;
  if (
    match &&
    /^(?:['’]s\b|\s+(?:and|or|minus|less|than|must|shall|would|may|cannot|will|only|has to)\b)/iu.test(
      s.slice(match[0].length)
    )
  )
    return;
  if (match)
    return {
      role: match[1].toUpperCase() === "A" ? "first" : "second",
      rest: s.slice(match[0].length),
      alias: match[0].trim(),
    };
  const reversed = new RegExp(
    "^([^:;.!?\\d]{1,75}?)\\s*(?:\\(|\\[|[|—]|,?\\s+(?:was|is|means|designated|labelled|labeled)\\s+)\\s*(?:" +
      descriptor +
      "\\s+)?([AB])(?=\\s*[:|).,;\\]—]|\\s*$)",
    "iu"
  ).exec(s);
  if (reversed)
    return { role: reversed[2].toUpperCase() === "A" ? "first" : "second", rest: reversed[1], alias: reversed[2] };
}

function headingName(rest: string) {
  const s = rest
    .replace(/^[\s:,|/(\[—–-]+/u, "")
    .replace(/^(?:(?:was|is|used|uses|tested|called|labelled|labeled|named)\s+)+(?:the\s+)?/iu, "");
  if (
    /^(?:there (?:are|were)|(?:it |we )?(?:ha[ds]|have|recorded|logged|receive[ds]?|handl[es]+|needs?|requires?|offers?|charges?|quotes?)\b|\d|\$)/iu.test(
      s
    )
  )
    return "";
  const name = s
    .split(
      /[():;,|\[\]—–!?]|\.\s|\s+(?=\b(?:there (?:are|were)|with|at|had|has|have|includes?|needs?|received|handles?|quotes?|offers?|packs?|sells?|supplies|recorded|logged|processed|takes?|deals|is priced)\b)|\s+(?=\d)|\t/iu
    )[0]!
    .replace(/[.\s]+$/u, "")
    .trim();
  return name.length <= 100 ? name : "";
}
export function roleHeadings(family: Family, all: SourceSentence[]): Heading[] {
  const declared = all.flatMap<Heading>((s) => {
    const row = cells(s.text);
    if (row.length === 3) {
      const roles = row.slice(1).map((c) => roleDeclaration(family, c.text));
      if (roles[0] && roles[1] && roles[0].role !== roles[1].role) {
        return roles.map((d, i) => ({
          role: d!.role,
          id: s.id,
          name: headingName(d!.rest),
          alias: d!.alias,
          column: i + 1,
        }));
      }
    }
    const d = roleDeclaration(family, s.text);
    return d && !stale.test(s.text) ? [{ role: d.role, id: s.id, name: headingName(d.rest), alias: d.alias }] : [];
  });
  if (family === "purchasing" && !declared.length) {
    const rows = all.flatMap((s) => {
      if (stale.test(s.text) || !container.test(s.text)) return [];
      const m =
        /^([\p{Lu}\d][\p{L}\p{N} &.'’–-]{0,70}?)(?::|\s+(?:offers?|offered|quotes?|quoted|priced|prices|sells?|sold|supplies|supplied)\s)/u.exec(
          s.text
        );
      return m && !/\b(?:budget|request|purchase order|specification|policy)\b/iu.test(m[1])
        ? [{ id: s.id, name: m[1].trim() }]
        : [];
    });
    if (rows.length === 2)
      return rows.map((row, i) => ({ ...row, role: i === 0 ? "first" : "second", alias: row.name }));
  }
  return declared;
}

function uniqueHeading(heads: Heading[], side: Role) {
  const choices = heads.filter((h) => h.role === side);
  const names = new Set(choices.map((h) => h.name).filter(Boolean));
  if (!choices.length || names.size > 1) throw Error("decision_fact_role");
  return choices.find((h) => h.name) ?? choices[0]!;
}
function nameIn(s: string, name: string) {
  return (
    !!name &&
    new RegExp(
      "(?<![\\p{L}\\p{N}_])" + name.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&") + "(?![\\p{L}\\p{N}_])",
      "iu"
    ).test(s)
  );
}
function columnRole(all: SourceSentence[], heads: Heading[], id: number, offset: number) {
  const row = cells(all[id - 1]!.text);
  if (row.length !== 3) return;
  const header = heads.filter((h) => h.column !== undefined && h.id <= id).at(-1);
  if (!header || all.slice(header.id - 1, id).some((s) => cells(s.text).length !== 3)) return;
  const col = row.findIndex((c) => c.start <= offset && offset < c.end);
  const role = heads.find((h) => h.id === header.id && h.column === col)?.role;
  if (role) return { role, field: row[0]!, value: row[col]! };
}
function assignedRole(source: string, all: SourceSentence[], heads: Heading[], id: number, offset = 0) {
  const table = columnRole(all, heads, id, offset);
  if (table) return table.role;
  for (let i = id; i >= 1; i--) {
    const s = all[i - 1]!;
    if (i < id && /\r?\n[ \t]*\r?\n/u.test(source.slice(s.end, all[i]!.start))) break;
    const h = heads.find((h) => h.id === i && h.column === undefined);
    if (h) return h.role;
    const named = heads.filter((h) => h.name && nameIn(s.text, h.name));
    if (new Set(named.map((h) => h.role)).size === 1) return named[0]!.role;
  }
}
export function verifyDecisionLabel(family: Family, source: string, side: Role, span: DecisionSpan | null) {
  const all = sourceSentences(source),
    heads = roleHeadings(family, all),
    own = uniqueHeading(heads, side);
  if (!span) {
    if (own.name) throw Error("decision_label_attribution");
    return { label: "", evidence: null };
  }
  const evidence = resolveIn(all, decisionSpanSchema.parse(span)),
    label = evidence.quote;
  const plain = (v: string) =>
    v
      .replace(/^the\s+/iu, "")
      .trim()
      .toLowerCase();
  if (plain(own.name) !== plain(label) && (own.name || plain(label) !== plain(own.alias)))
    throw Error("decision_label_attribution");
  if (
    assignedRole(source, all, heads, evidence.sentenceId, evidence.start - all[evidence.sentenceId - 1]!.start) !==
      side ||
    heads.some((h) => h.role !== side && h.name && plain(h.name) === plain(label))
  )
    throw Error("decision_label_attribution");
  return { label, evidence };
}

type Quantity = {
  start: number;
  end: number;
  raw: string;
  value: number;
  kind: "number" | "money" | "share" | "none" | "full";
};
const ones = [
  "zero",
  "one",
  "two",
  "three",
  "four",
  "five",
  "six",
  "seven",
  "eight",
  "nine",
  "ten",
  "eleven",
  "twelve",
  "thirteen",
  "fourteen",
  "fifteen",
  "sixteen",
  "seventeen",
  "eighteen",
  "nineteen",
];
const tens = ["twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"];
const wordCount = "(?:" + tens.join("|") + ")(?:[ -](?:" + ones.slice(1, 10).join("|") + "))?|" + ones.join("|");
const quantityToken = new RegExp(
  "(?<![\\p{L}\\p{N}_.,+−–-])(?:(?:US\\s*\\$|\\$|USD\\s+)\\s*)?(?:\\d{1,3}(?:,\\d{3})+|\\d+)(?:\\.\\d+)?(?:(?:[ \\t]*%)|(?:[ \\t]+(?:percent|per cent|dollars?|cents?|USD|basis points?|bps)\\b))?(?![\\p{L}\\p{N}_]|[.,]\\d)|\\b(?:" +
    wordCount +
    "|no|none|free|waived|included at no cost|in full|full payment)\\b",
  "giu"
);
function scaledNumber(raw: string, scale: number) {
  const m = /^(\d+)(?:\.(\d+))?$/u.exec(raw.replaceAll(",", ""));
  if (!m || (m[2]?.length ?? 0) > (scale === 100 ? 2 : 0)) return NaN;
  const cents = BigInt(m[1]) * BigInt(scale) + BigInt((m[2] ?? "").padEnd(2, "0"));
  return cents <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(cents) : NaN;
}
function quantities(text: string): Quantity[] {
  return Array.from(text.matchAll(quantityToken), (m) => {
    const raw = m[0],
      lower = raw.toLowerCase(),
      start = m.index!;
    const numbers = /[\d,.]+/u.exec(raw)?.[0];
    let value: number,
      kind: Quantity["kind"] = "number";
    if (numbers) {
      const fraction = /%|percent|per cent/iu.test(raw);
      const bp = /\b(?:basis points?|bps)\b/iu.test(raw);
      const currency = /\$|\b(?:usd|dollars?|cents?)\b/iu.test(raw);
      kind = fraction || bp ? "share" : currency ? "money" : "number";
      value = scaledNumber(numbers, fraction || (currency && !/\bcents?\b/u.test(lower)) ? 100 : 1);
    } else if (/^(?:no|none|free|waived|included at no cost)$/u.test(lower)) {
      kind = "none";
      value = 0;
    } else if (/^(?:full payment|in full)$/u.test(lower)) {
      kind = "full";
      value = 10000;
    } else {
      const [head, tail] = lower.split(/[ -]/u);
      value = tens.includes(head)
        ? (tens.indexOf(head) + 2) * 10 + (tail ? ones.indexOf(tail) : 0)
        : ones.indexOf(head);
      if (
        /^\s+(?:hundred|thousand|million)\b/iu.test(text.slice(start + raw.length)) ||
        /\b(?:hundred|thousand|million)(?: and)?\s+$/iu.test(text.slice(0, start))
      )
        value = NaN;
    }
    return { raw, start, end: start + raw.length, kind, value };
  });
}

const packUnitName = (x: string) =>
  x
    .toLowerCase()
    .replace(/^boxes$/u, "box")
    .replace(/s$/u, "");
const fees: Record<string, RegExp> = {
  setup_cents: /\b(?:set[- ]?up|origination|activation|handling|administration|onboarding)\b/iu,
  freight_cents: /\b(?:freight|shipping|carriage|delivery|transport)\b/iu,
  refundable_deposit_cents: /\b(?:deposit|security bond)\b/iu,
};
const exclusions = /\b(?:exclud\w*|exclusions?|ineligible|remove[ds]?|discard\w*|disqualif\w*)\b/iu;
const successes =
  /\b(?:succe(?:ss\w*|ed\w*)|complet\w*|attend\w*|finish\w*|pass(?:ed|es)?|opened|correct\w*|resolved|found|achiev\w*|returned|responded|confirm\w*|renew\w*|chose|selected|reached|located)\b/iu;
const totals =
  /\b(?:total|record(?:ed|s)?|observations?|logs?|logged|raw|enrol\w*|sessions?|invitations?|recipients?|receipts?|trials?|visits?|participants?|entries|readings?|cases?|respondents?|people|customers?|users?|subjects?|tickets?|transactions?)\b/iu;
const minute = /\b(?:minutes?|mins?|hours?|hrs?)\b/iu;
const block = /\b(?:blocks?|slots?|shifts?)\b/iu;
const float = /\b(?:float(?:ing)?|flex(?:ible)?|relief|shared|reserve)\b/iu;
const individual =
  /\b(?:jobs?|tasks?|tickets?|requests?|items?|units?|records?|cases?|forms?|files?|slips?|orders?|appointments?|pieces?|applications?|inspections?|bookings?|packets?|reviews?)\b/iu;
const rateTime = /\b(?:per|each|apiece|individually|takes?|requiring|requires?|lasting)\b/iu;
const capacity =
  /\b(?:dedicated|available|capacity|staffed|allocation|assigned|reserved|regular (?:[\p{L}-]+ )?coverage|can (?:provide|supply|give|work)|on hand|on duty|budget(?:ed)? time|scheduled)\b/iu;
const demand =
  /\b(?:need(?:s|ed)?|request(?:s|ed)?|requir(?:e[ds]?|ement)|order(?:ed|ing)?|purchase|buy|buying|procure|supply|deliver|demand|target|cover|batch of|looking for)\b/iu;
const caps =
  /\b(?:cap(?:s|ped)?|ceilings?|limits?|budget|maximum|within|no more|up to|at most|allow(?:s|ed)?|cannot exceed|available|may spend|will spend|can release|must not exceed)\b/iu;
const cash =
  /\b(?:cash|till|cashier|up[- ]?front|at (?:order|booking|checkout|placement)|down payment|due (?:now|today)|pay(?:ment)? today)\b/iu;
const expense = /\b(?:expense|spend(?:ing)?|budget|cost|expenditure|outlay|all[- ]in|order total)\b/iu;
const negate = /\b(?:not|without|none|no|zero|waived|free)\b/iu;
type MeasureContext = { before: string; after: string; local: string; sentence: string; prior: string; q: Quantity };

function dimension(field: string, c: MeasureContext): string | undefined {
  const { q, before, after, local, sentence, prior } = c;
  const short = field.replace(/^(?:a_|b_|special_|general_)/u, "");
  if (short === "upfront_bps") {
    if (q.kind === "full" && /\b(?:placement|order|up[- ]?front|prepay|immediate|booking)\b/iu.test(sentence))
      return "basis points";
    if (
      q.kind === "share" &&
      /\b(?:placement|up[- ]?front|expense|prepay\w*|down payment|due|deposit percentage|pay(?:able)?|collect\w*|immediate)\b/iu.test(
        local + " " + sentence
      ) &&
      !/\b(?:discount|annual|tax|rebate|surcharge|balance)\b/iu.test(local)
    )
      return "basis points";
    return;
  }
  if (short === "expense_cap_cents" || short === "cash_cap_cents") {
    if (q.kind !== "money" || !caps.test(sentence)) return;
    const dual = /\bboth (?:caps|limits|ceilings|maximums)\b/iu.test(local);
    if (dual || (short === "cash_cap_cents" ? cash.test(local) : expense.test(local) && !cash.test(local)))
      return "USD cents";
    return;
  }
  if (Object.hasOwn(fees, short)) {
    if (q.kind !== "money" && q.kind !== "none" && !(q.kind === "number" && q.value === 0)) return;
    const applies = Object.entries(fees).filter(([, term]) => term.test(local));
    if (!applies.some(([key]) => key === short)) return;
    if (applies.length > 1 && !(q.value === 0 && negate.test(local))) return;
    if (short === "refundable_deposit_cents" && /\b(?:non[- ]?refundable|not refundable)\b/iu.test(local)) return;
    if (/\b(?:per (?:unit|item|pack|case|carton)|each (?:unit|item|pack))\b/iu.test(local)) return;
    return "USD cents";
  }
  if (short === "pack_units" || short === "pack_price_cents") {
    const pack =
      container.exec(local) ??
      container.exec(sentence) ??
      (/^\s*(?:each|one|these|it|they|the price|its)\b/iu.test(sentence) ? container.exec(prior) : null);
    if (!pack || /\b(?:rival|competitor|benchmark|sample price|example)\b/iu.test(sentence)) return;
    const packUnit = packUnitName(pack[0]);
    if (Object.values(fees).some((r) => r.test(local)) || /\b(?:rebate|tax|discount|surcharge)\b/iu.test(local)) return;
    if (short === "pack_price_cents") {
      const pricedUnit = /^\s*(?:per\s+|\/\s*|for each\s+|each\s+)([\p{L}-]+)/iu.exec(after);
      if (pricedUnit && !container.test(pricedUnit[1])) return;
      if (!container.test(local) && !/\b(?:costs?|price[ds]?|for|each|at|priced|sell\w*)\b/iu.test(local)) return;
      if (
        q.kind !== "money" ||
        /\b(?:per|for each|an?|each|\/)\s+(?:individual\s+)?(?:item|piece|unit|label|clip|sheet|tag|bottle|copy)\b|\bunit price\b|^\s*\/\s*(?!pack|case|box|carton|crate|bundle|sleeve)/iu.test(
          local
        )
      )
        return;
      return "USD cents/" + packUnit;
    }
    if (
      q.kind !== "number" ||
      q.value <= 0 ||
      /^\s+(?:packs?|cartons?|crates?|cases?|boxes|trays?|sleeves?)\s+(?:of|for|per|were|to cover)\b/iu.test(after)
    )
      return;
    const linkedPrice = /^\s+(?:[\p{L}-]+\s+){1,4}in\s+(?:a|one|each)\s+\$/iu.test(sentence.slice(q.end));
    if (!container.test(local) && !linkedPrice) return;
    return "items/" + packUnit;
  }
  if (short === "units") {
    if (
      q.kind !== "number" ||
      !demand.test(local) ||
      (/^(?:zero|one)$/iu.test(q.raw) && /\b(?:supplier|vendor|order|setup|freight|deposit|payment)\b/iu.test(after)) ||
      /^\s*(?:packs?|boxes|cartons?|crates?|bundles?|cases?)\b/iu.test(after)
    )
      return;
    return "items";
  }
  if (short === "float_block_minutes" || short === "float_blocks_available") {
    const inherited =
      /^(?:each|one|they|their|these|a block|each block)\b/iu.test(sentence) && float.test(prior) && block.test(prior);
    if (!((float.test(sentence) && block.test(sentence)) || inherited)) return;
    if (q.kind !== "number" && !(q.kind === "none" && short === "float_blocks_available")) return;
    if (short === "float_block_minutes" && minute.test(local)) return "minutes/block";
    if (
      short === "float_blocks_available" &&
      !/^\s*[-‑ ]?\s*(?:minutes?|mins?)\b/iu.test(after) &&
      (block.test(local) || (/\btotal\b/iu.test(local) && block.test(sentence))) &&
      !/^\s+(?:lane|team|queue)\b/iu.test(after) &&
      !/\b(?:additional (?:blocks? )?needed|deficit|request additional)\b/iu.test(local)
    )
      return "blocks";
    return;
  }
  if (short === "jobs" || short === "minutes_each" || short === "available_minutes") {
    if (q.kind !== "number" && q.kind !== "none") return;
    if (
      (float.test(sentence) && block.test(sentence)) ||
      (/^(?:each|one|these|they)\b/iu.test(sentence) && float.test(prior) && block.test(prior))
    )
      return;
    if (minute.test(local)) {
      if (short === "minutes_each" && rateTime.test(local) && !capacity.test(local)) return "minutes/job";
      if (short === "available_minutes" && capacity.test(local) && !rateTime.test(local)) return "minutes";
    }
    if (
      short === "jobs" &&
      !/^\s*[-‑ ]?\s*(?:minutes?|mins?)\b/iu.test(after) &&
      !minute.test(local) &&
      !block.test(local) &&
      (individual.test(local) || rateTime.test(sentence))
    )
      return "jobs";
    return;
  }
  if (q.kind !== "number" && q.kind !== "none") return;
  const observation = local
    .replace(/\breached(?=\s+[\d,]+\s+(?:recipients?|participants?|households?|addresses?|people)\b)/iu, "contacted")
    .split(/\b(?:after|among|following|before subtracting)\b/iu)[0]!;
  const excluded = exclusions.test(observation);
  if (short === "excluded" && excluded) return "excluded records";
  if (short === "success" && successes.test(observation) && !excluded) return "eligible successes";
  if (short === "total" && totals.test(observation) && !excluded && !successes.test(observation)) return "records";
}

const boundary = /[,;|]|\b(?:and|but|whereas|plus|with|of which)\b/iu;
function contextFor(s: SourceSentence, prior: string, qs: Quantity[], i: number): MeasureContext {
  const q = qs[i]!;
  const prefix = s.text.slice(i ? qs[i - 1]!.end : 0, q.start);
  const suffix = s.text.slice(q.end, qs[i + 1]?.start);
  let before = prefix.split(boundary).at(-1)!;
  let after = suffix.split(boundary)[0]!;
  // A subject and predicate between two quantities introduce the following fact.
  const nextPredicate = /\b(?:we|they|the team)\s+(?:excluded|logged|recorded|removed|counted|discarded)\b/iu;
  const predicate = nextPredicate.exec(before);
  if (predicate) before = before.slice(predicate.index);
  after = after.split(nextPredicate)[0]!;
  // Keep a grammatically coordinated fee waiver attached to all named charges.
  if (
    q.value === 0 &&
    /^\s+(?:(?:refundable|security|setup|set-up|shipping|freight|handling|deposit|delivery|fees?|and|or)\b[\s,/]*)+[.;]?\s*$/iu.test(
      suffix
    )
  )
    after = suffix;
  // The separator between consecutive measures belongs to neither; dimension words preceding it belong to the earlier quantity.
  if (
    i &&
    !caps.test(before) &&
    !cash.test(before) &&
    /\b(?:at|of which|among|out of|requiring|taking)\s*$/iu.test(before)
  )
    before = before.replace(/^.*?\b(at|of which|among|out of|requiring|taking)\s*$/iu, "$1 ");
  if (i && /\bfrom\s*$/iu.test(before)) before = "from ";
  if (i && /\b(?:minutes?|mins?) for\s*$/iu.test(before)) before = "";
  return { q, before, after, local: before + q.raw + after, sentence: s.text, prior };
}
function isRange(c: MeasureContext) {
  const before = c.sentence.slice(0, c.q.start),
    after = c.sentence.slice(c.q.end);
  return (
    /(?:\d[\d,.]*\s*(?:[-–—]|to|through|or)\s*(?:USD|\$)?\s*|\bbetween\s+\$?[\d.,]+\s+and\s*)$/iu.test(before) ||
    /^\s*(?:[-–—]|to|through|or)\s*(?:USD|\$)?\s*\d/iu.test(after) ||
    /(?:[-−–]|\b(?:minus|negative|approximately|roughly|estimated|circa))\s*$/iu.test(before)
  );
}
function sideOf(field: string): Role | undefined {
  if (/^(a|special)_/u.test(field)) return "first";
  if (/^(b|general)_/u.test(field)) return "second";
}
/** Convert an exact source duration to whole calculator minutes without binary floating-point rounding. */
function hoursInMinutes(q: Quantity): number {
  const decimal = /^(\d[\d,]*)(?:\.(\d+))?$/u.exec(q.raw);
  if (!decimal) return q.value * 60; // A spelled-out integral number of hours.
  const fraction = (decimal[2] ?? "").replace(/0+$/u, "");
  if (fraction.length > 12) return NaN;
  const numerator = BigInt(decimal[1]!.replaceAll(",", "") + fraction) * 60n;
  const denominator = 10n ** BigInt(fraction.length);
  const minutes = numerator / denominator;
  return numerator % denominator === 0n && minutes <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(minutes) : NaN;
}

type FactCandidate = { sentenceId: number; valueStart: number; valueEnd: number; value: number; unit: string };
function collectCandidates(family: Family, source: string, all: SourceSentence[], headings: Heading[]) {
  const result = new Map(fields[family].map((f) => [f, [] as FactCandidate[]]));
  for (const s of all) {
    if (stale.test(s.text)) continue;
    const qs = quantities(s.text);
    for (const [i, raw] of qs.entries()) {
      const table = columnRole(all, headings, s.id, raw.start);
      const role = assignedRole(source, all, headings, s.id, raw.start);
      const c = contextFor(s, all[s.id - 2]?.text ?? "", qs, i);
      if (table) {
        const label = table.field.text;
        const cell = table.value.text;
        c.before = label + " " + s.text.slice(table.value.start, raw.start);
        c.after = s.text.slice(raw.end, table.value.end);
        c.sentence = c.local = label + " " + cell;
        if (raw.kind === "number" && /^\d[\d,.]*$/u.test(raw.raw)) {
          const money = /\b(?:USD|dollars?|cents?)\b|\$/iu.test(label);
          const share = /%|\b(?:percent|bps|basis points)\b/iu.test(label);
          if (money || share)
            c.q = {
              ...raw,
              kind: money ? "money" : "share",
              value: scaledNumber(raw.raw, /\b(?:cents?|bps|basis points)\b/iu.test(label) ? 1 : 100),
            };
        }
      }
      const hours = family === "staffing" && raw.kind === "number" && /^\s*[-‑]?\s*(?:hours?|hrs?)\b/iu.test(c.after);
      if (hours) c.q = { ...c.q, value: hoursInMinutes(raw) };
      const q = c.q;
      if (
        !Number.isSafeInteger(q.value) ||
        q.value < 0 ||
        isRange({ ...c, sentence: s.text }) ||
        /\b(?:pending|unspecified|unconfirmed|not (?:yet )?(?:set|confirmed|quoted|given|available|stated)|unknown|not provided|no (?:amount|quote|price) (?:was |is )?(?:given|provided))\b/iu.test(
          c.local
        )
      )
        continue;
      for (const field of fields[family]) {
        const side = sideOf(field);
        if (
          !/cap_cents|available/u.test(field) &&
          /\b(?:at least|at most|up to|no (?:more|fewer) than|more than|less than)\s*$/iu.test(s.text.slice(0, q.start))
        )
          continue;
        if (
          field === "units" &&
          role &&
          !/^(?:we (?:need|require|request)|our (?:order|demand))\b|\b(?:buyer|purchaser|whole order|total order|total demand)\b/iu.test(
            s.text
          )
        )
          continue;
        if (side) {
          const common = family === "purchasing" && shared.test(s.text) && !/^(?:a|b)_pack_/u.test(field);
          if (!common && side !== role) continue;
          if (!table && !common && headings.some((h) => h.role !== side && h.name && nameIn(s.text, h.name))) continue;
        }
        const unit = dimension(field, c);
        if (unit !== undefined && (!hours || unit.startsWith("minutes")))
          result
            .get(field)!
            .push({ sentenceId: s.id, valueStart: s.start + q.start, valueEnd: s.start + q.end, value: q.value, unit });
      }
    }
  }
  return result;
}
export function verifyDecisionFacts(family: Family, source: string, facts: unknown) {
  const submitted = decisionFactSchema(family).parse(facts);
  const all = sourceSentences(source),
    heads = roleHeadings(family, all);
  uniqueHeading(heads, "first");
  uniqueHeading(heads, "second");
  const choices = collectCandidates(family, source, all, heads);
  const data: Record<string, unknown> = family === "purchasing" ? { a: {}, b: {} } : {};
  const evidence: DecisionFactEvidence[] = [];
  for (const field of fields[family]) {
    const span = resolveIn(all, submitted[field]!);
    const options = choices.get(field)!;
    const within = options.filter(
      (c) => c.sentenceId === span.sentenceId && c.valueStart >= span.start && c.valueEnd <= span.end
    );
    if (!within.length) {
      const side = sideOf(field);
      if (
        side &&
        side !== assignedRole(source, all, heads, span.sentenceId, span.start - all[span.sentenceId - 1]!.start) &&
        !shared.test(all[span.sentenceId - 1]!.text)
      )
        throw Error("decision_fact_role");
      throw Error("decision_fact_unit");
    }
    if (new Set(within.map((c) => c.value + ":" + c.unit)).size !== 1) throw Error("decision_fact_value");
    const c = within[0]!;
    // A source containing two different operative values for the same role/dimension supplies no unique answer.
    if (options.some((other) => other.value !== c.value || other.unit !== c.unit))
      throw Error("decision_fact_conflict");
    const side = sideOf(field);
    const heading = side ? uniqueHeading(heads, side) : undefined;
    const entity = heading ? resolveIn(all, { sentenceId: heading.id, quote: heading.name || heading.alias }) : null;
    const sentence = all[span.sentenceId - 1]!;
    const contexts = [sentence];
    const previous = all[span.sentenceId - 2];
    const inheritedBlock =
      field === "float_block_minutes" && !float.test(sentence.text) && previous && float.test(previous.text);
    const inheritedPack =
      field.endsWith("pack_price_cents") && !container.test(sentence.text) && previous && container.test(previous.text);
    if (previous && (inheritedBlock || inheritedPack)) contexts.unshift(previous);
    evidence.push({
      ...span,
      field,
      value: c.value,
      unit: c.unit,
      valueStart: c.valueStart,
      valueEnd: c.valueEnd,
      entity,
      unitContext: contexts.map((s) => ({ sentenceId: s.id, quote: s.text, start: s.start, end: s.end })),
    });
    if (family === "purchasing" && /^(?:a|b)_/u.test(field))
      (data[field[0]!] as Record<string, number>)[field.slice(2)] = c.value;
    else data[field] = c.value;
  }
  if (family === "purchasing") {
    for (const role of ["a", "b"]) {
      const containerOf = (field: string) => evidence.find((x) => x.field === role + "_" + field)!.unit.split("/")[1];
      if (containerOf("pack_units") !== containerOf("pack_price_cents")) throw Error("decision_fact_unit");
    }
  }
  const schema = family === "research" ? operands.research.omit({ min_n: true, min_lift_bp: true }) : operands[family];
  return { data: schema.parse(data) as Record<string, unknown>, evidence };
}
