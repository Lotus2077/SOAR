import { assertUniqueJsonObjectMembers } from "../../shared/review-result-contract";
import type { Family } from "./calculation-values";

type Values = Record<string, unknown>;
type Role = "first" | "second";
type Region = { text: string; designation: string };
type Regions = Record<Role, Region>;
const sides = ["first", "second"] as const;

function attributionFailure(): never { throw Error("decision_operand_attribution"); }

// Field patterns only capture a quantity attached to a named dimension in its own role's text.
// Separators exclude compound or negative values; a suffix of 1,200 must never become 200.
const number = String.raw`(?<![\p{L}\p{N}.,+−–-])(?<n>(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?)(?![\p{L}\p{N}]|[.,]\d)`;
const money = String.raw`(?<![−–+\d-])(?:US\s*\$|\$|USD\s+)\s*${number}`;
const wordNumbers: Record<string, number> = {
  zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9,
  ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16,
  seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20, thirty: 30, forty: 40, fifty: 50,
  sixty: 60, seventy: 70, eighty: 80, ninety: 90,
};
const countWord = "(?:" + [...Object.keys(wordNumbers), "hundred", "thousand", "million"].join("|") + ")";
const words = new RegExp("\\b" + countWord + "(?:[ -]+(?:and[ -]+)?" + countWord + ")*\\b", "giu");
function wordCount(phrase: string): string {
  const parts = phrase.split(/[ -]+/u);
  if (parts.length === 1 && Object.hasOwn(wordNumbers, parts[0]!)) return String(wordNumbers[parts[0]!]);
  const [tens, ones] = parts.map(part => wordNumbers[part] ?? -1);
  if (parts.length === 2 && tens >= 20 && tens % 10 === 0 && ones > 0 && ones < 10) return String(tens + ones);
  // Withhold an unsupported compound as a whole instead of interpreting the last word as the count.
  return " unparsed-number ";
}
const stale = /\b(?:archived|superseded|obsolete|no longer in force|withdrawn|training example|former policy)\b/iu;

function normalized(text: string) {
  return text.split(/(?<=[.;!?])\s+/u)
    .filter(sentence => !stale.test(sentence))
    .join(" ")
    .toLowerCase()
    .replace(/\bcash-at-placement\b/gu, "cash at placement")
    .replace(/\ba pair of\b/gu, "two")
    .replace(/[’‘]/gu, "'")
    .replace(/[\u00a0\u202f]/gu, " ")
    .replace(words, wordCount);
}

function evidence(text: string, patterns: string[], scale = 1, ceiling = false): Set<number> {
  const found = new Set<number>();
  for (const pattern of patterns) {
    for (const match of text.matchAll(new RegExp(pattern, "dgiu"))) {
      const [start, end] = match.indices!.groups!.n!;
      // Neither endpoint of a quoted range establishes the single operative quantity.
      if (/(?:\d[\d,.]*\s*(?:[-–—]|to|through|or)\s*|\bbetween\s+(?:[$]|usd\s*)?\d[\d,.]*\s+and\s+)(?:[$]|usd\s*)?$/iu.test(text.slice(0, start)) ||
          /^\s*(?:[-–—]|to|through|or)\s*(?:[$]|usd\s*)?\d/iu.test(text.slice(end))) attributionFailure();
      const prefix = text.slice(0, start);
      if (/\b(?:minus|negative|roughly|approximately|at least|no fewer than)\s*(?:\$|usd\s*)?$/iu.test(prefix) ||
          !ceiling && /\b(?:up to|at most|no more than)\s*(?:\$|usd\s*)?$/iu.test(prefix)) attributionFailure();
      const str = match.groups!.n.replace(/,/gu, "");
      const [whole, decimal = ""] = str.split(".");
      if (decimal.length > (scale === 1 ? 0 : 2)) attributionFailure();
      const v = BigInt(whole) * BigInt(scale) + BigInt((decimal + "00").slice(0, 2));
      if (v > BigInt(Number.MAX_SAFE_INTEGER)) attributionFailure();
      found.add(Number(v));
    }
  }
  return found;
}
function verify(expected: unknown, values: Set<number>) {
  if (typeof expected !== "number" || !Number.isSafeInteger(expected) || values.size !== 1 || !values.has(expected)) attributionFailure();
}

const researchHeader = /^(?:(?:group|arm|cohort|variant|format)\s+)?([AB])(?=\s*(?:[,:|/—–(-]|\b(?:is|was|had|has|used|tested|included|recorded|logged|received|saw|enrolled)\b))|^[^.:;]{1,65}?\b(?:was|is|designated|labeled|labelled)\s+(?:group |arm )?([AB])(?=\s*[.:;,]|\s*$)/iu;
const purchaseHeader = /^(?:(?:offer|supplier|vendor|quote|option|bid)\s+([AB])\b|([AB])\s*[:.,|/()—–-])/iu;
const staffingHeader = /^(?:the\s+)?(special(?:ist)?|priority|general)(?:\s+(?:lane|queue|work|desk|team|jobs?|line|requests?|stream))?(?=\s*[:/,(—–-]|\s+(?:is|has|handles|receives|needs|requires|lane|queue|work|desk)\b)/iu;
function declaredRole(family: Family, text: string): Role | undefined {
  const m = (family === "research" ? researchHeader : family === "staffing" ? staffingHeader : purchaseHeader).exec(text);
  if (!m) return;
  return /^(?:A|special(?:ist)?|priority)$/iu.test(m[1] ?? m[2]) ? "first" : "second";
}
function designation(row: string) {
  // Keep the declaring name, stopping before its measured values or the supplier's quoted terms.
  const segments = row.split(/:\s*/u);
  let header = segments[0]!;
  if (segments.length > 1 && /^(?:(?:offer|vendor|supplier|group|arm)\s+)?[AB]$|^(?:special(?:ist)?|general|priority)(?: (?:queue|lane))?$/iu.test(header.trim()))
    header += " " + segments[1]!;
  return header.split(/\s+\b(?:offers?|quotes?|supplies|sells|there (?:were|are)|it (?:has|recorded)|with \d|had \d|has \d)\b|;|(?<!\bCo|\bInc|\bLtd)\.(?=\s|$)|\b\d+\b/iu)[0]!.trim();
}
function regions(family: Family, source: string, mappingContent?: string): Regions {
  // A buyer may put both roles on a single line, or may name a role on its own line.
  const lines = source.split(/\r?\n/u);
  const markers: { index: number; role: Role; text: string }[] = [];
  const units: string[] = [];
  for (const line of lines) {
    for (const part of line.split(/(?<=[.!?;])\s+(?=(?:Group|Arm|Cohort|Offer|Quote|Supplier|Special(?:ist)?|General|Priority)\b)/u)) {
      const t = part.trim().replace(/^(?:[-*]\s+|\|\s*)/u, "");
      const role = declaredRole(family, t);
      if (role) markers.push({ index: units.length, role, text: t });
      units.push(t);
    }
  }
  if (family === "purchasing" && markers.length === 0) {
    // The quote reader has already established supplier ownership and order for these two rows.
    const raw = mappingContent ? JSON.parse(mappingContent).operands : undefined;
    const quoteRows = raw ? [raw.a?.offerLine, raw.b?.offerLine] : lines.flatMap((line, i) =>
      /^[\p{Lu}][\p{L}\p{N} &'.’–-]{0,70}(?::|\s+(?:quotes?|offers?|supplies|sells)\b)/u.test(line) &&
      /\b(?:pack|box|carton|crate|bundle|pallet|case|tray|bag|roll)s?\b/iu.test(line) && /\$|\bUSD\b/u.test(line) ? [i + 1] : []);
    if (quoteRows.length !== 2 || !quoteRows.every(Number.isSafeInteger) || quoteRows[0] < 1 || quoteRows[0] >= quoteRows[1] || quoteRows[1] > lines.length) attributionFailure();
    return Object.fromEntries(sides.map((side, i) => {
      const line = lines[quoteRows[i] - 1]?.trim();
      if (!line || !Number.isSafeInteger(quoteRows[i])) attributionFailure();
      return [side, { text: line, designation: designation(line) }];
    })) as Regions;
  }
  return Object.fromEntries(sides.map(side => {
    const hits = markers.filter(m => m.role === side);
    if (hits.length !== 1) attributionFailure();
    const m = hits[0]!;
    // Continue a multi-line record within its paragraph, until another role or a policy/header.
    let end = m.index + 1;
    while (end < units.length && units[end] && !/\b(?:float|flex) blocks?\b/iu.test(units[end]!) && !markers.some(x => x.index === end) &&
      !/^(?:the (?:desk|roster|study|director|protocol)|both\b|apply\b|if\b|once\b|calculate\b|a basis point\b)/iu.test(units[end]!)) end++;
    return [side, { text: units.slice(m.index, end).join(" "), designation: designation(m.text) }];
  })) as Regions;
}

const exclusion = "(?:excluded|exclusions?|ineligible|removed|discarded)";
const observation = "(?:records?|readings?|sessions?|visits?|cases?|invitations?|observations?|trials?|entries|participants?|responses?|tickets?|forms?|mailings?|bookings?)";
const successful = "(?:success(?:es|ful)?|complet(?:ed|ions?)|opened|found|finding|passed|achieved|finished|succeeded|resolved|reached|chose|selected|responded|renewals?|confirmations?)";
function research(data: Values, by: Regions) {
  for (const side of sides) {
    const pre = side === "first" ? "a" : "b";
    const t = normalized(by[side].text);
    const excluded = evidence(t, [
      number + String.raw`\s+(?:(?!\band\b)[\p{L}/'-]+\s+){0,4}${exclusion}\b`,
      String.raw`\b${exclusion}\s*(?:(?:count|records?|visits?)\s*)?(?:[:=]|(?:were|was|is|are|of)\s+)?\s*${number}`,
      number + String.raw`\s+(?:were\s+)?(?:training|ineligible)\b`,
    ]);
    if (/\b(?:no (?:records? |sessions? )?(?:were )?(?:excluded|exclusions)|none (?:were )?excluded)\b/u.test(t)) excluded.add(0);
    verify(data[pre + "_excluded"], excluded);
    verify(data[pre + "_success"], evidence(t, [
      number + String.raw`\s+(?:(?!\b(?:and|excluding|of|with|from)\b)[\p{L}'-]+\s+){0,5}${successful}\b`,
      String.raw`\b(?:eligible\s+)?(?:successful\s+[\p{L}'-]+|successes|completions)\s*(?:[:=]|(?:were|was|is|are|of)\s+)?\s*${number}`,
    ]));
    verify(data[pre + "_total"], evidence(t, [
      number + String.raw`\s+(?:original|recorded|logged|total|enrolled|initial|raw)\b`,
      number + String.raw`\s+(?:(?:visitor|user|customer|participant|service)\s+)?${observation}\s+(?:were\s+)?(?:recorded|logged|enrolled|collected|in total)\b`,
      String.raw`\b(?:of|had|with|recorded|logged|included|enrolled|total(?: was| is| of)?|there (?:were|are))\s*[:=]?\s*${number}\s+(?:(?:recorded|original|visitor|customer)\s+)?${observation}\b`,
      String.raw`\b(?:total(?:\s+${observation})?|records logged)\s*[:=]\s*${number}`,
      // An unqualified field is a total only at a field boundary: "excluded records:" has its own meaning.
      String.raw`(?:^|[.;:,|])\s*${observation}\s*[:=]\s*${number}`,
      String.raw`(?:^|[:;])\s*${number}\s+(?:(?:visitor|user|customer)\s+)?(?:records?|sessions?|visits?|observations?|invitations?|trials?|readings?)\s*[,;]`,
    ]));
  }
}

const feeNames = { setup_cents: "(?:set[- ]?up|origination|setup charge|setup fee)", freight_cents: "(?:freight|shipping|delivery fee)", refundable_deposit_cents: "(?:deposit|security deposit)" };
function fee(t: string, shared: string, name: string) {
  const between = "(?:[a-z’'-]+[ -]){0,3}";
  const v = evidence(t, [
    money + String.raw`\s+(?:(?:refundable|one-time|flat|order|bin|tote|crate|rack|transit|carton|pallet[- ]share|equipment|container|returnable)\s+){0,3}${name}\b`,
    money + String.raw`\s+for\s+(?:the\s+)?(?:refundable\s+)?${name}\b`,
    String.raw`\b${name}(?:\s+(?:fee|charge|cost))?\s*(?:(?:is|was|equals|of|at|costs|runs|totals)\s+|[:=]\s*)?${money}`,
    ...(name === feeNames.refundable_deposit_cents ? [String.raw`\brefundable\s+${money}\s+${between}deposit\b`] : []),
  ], 100);
  for (const clause of (t + ". " + shared).split(/[.;!?]|\bbut\b/u)) {
    const free = /\b(?:no|zero|0|without)\s+((?:(?:freight|shipping|delivery fee|setup|set-up|one-time|fees?|charges?|refundable|deposit|and|or|[,/]\s*)[\s,/]*)+)\b/u.exec(clause);
    if (free && new RegExp("\\b" + name + "\\b", "iu").test(free[1])) v.add(0);
    if (new RegExp("\\b" + name + "(?: (?:cost|charge|fee))? (?:is |was )?(?:free|waived|included|zero|0)(?![.\\d])\\b", "iu").test(clause)) v.add(0);
  }
  return v;
}
const spending = "(?:economic |order |total )?expense";
const cash = "(?:(?:placement|upfront|immediate) cash|cash(?: (?:(?:due|available) )?at placement)?|payment at placement)";
function cap(t: string, unit: string) {
  return evidence(t, [
    String.raw`\b${unit}\s*(?:(?:limit|ceiling|cap|budget|available|maximum)\s*)?(?:(?:is|of|equals|may be|must be)\s+)?(?:(?:limited to|up to|cannot exceed|must not exceed|can be at most|no more than|capped at)\s+)?[:=]?\s*${money}`,
    money + String.raw`\s+(?:(?:in|of|on|for)\s+)?${unit}\b`,
    ...(unit===cash ? [String.raw`\b(?:up to|limit of|maximum of)\s+${money}\s+at placement\b`] : []),
  ], 100, true);
}
function purchasing(data: Values, source: string, by: Regions) {
  const t = normalized(source);
  const rows = t.split(/(?<=[.!?])\s+|\n/u);
  const shared = rows.filter(s => /\b(?:both (?:quotes|offers|suppliers|bids)|neither (?:supplier|offer)|for (?:both|either) (?:offers?|quotes?|suppliers?))\b/u.test(s)).join(". ");
  const global = rows.filter(s => /\b(?:caps?|ceilings?|limit(?:s|ed)?|budget|available|up to|(?:cannot|must not) exceed|no more than|at most|maximum|capped)\b/u.test(s)).join("\n");
  const quantity = evidence(t, [String.raw`\b(?:need(?:s)?|require(?:s)?|(?:a )?batch of|order (?:is )?for|supply|procure|purchase|buy|cover all|demand(?: is| of)?|order quantity(?: is| of)?|request(?: is)? for)\s+${number}\s+(?!whole |packs?\b|cases?\b|cartons?\b|%)`]);
  verify(data.units, quantity);
  const expenseCap = cap(global, spending);
  const cashCap = cap(global, cash);
  for (const s of rows) {
    for (const value of evidence(s, [String.raw`\bboth (?:limits|caps|ceilings) (?:are|equal|stand at)\s+${money}`], 100)) {
      expenseCap.add(value);
      cashCap.add(value);
    }
  }
  verify(data.expense_cap_cents, expenseCap);
  verify(data.cash_cap_cents, cashCap);
  for (const side of sides) {
    const rival = requiredName(by[side === "first" ? "second" : "first"]);
    const ownTerms = by[side].text.split(/(?<=[.;!?])\s+/u).filter(sentence =>
      !/\b(?:our|the) (?:rival|competitor|other supplier)\b/iu.test(sentence) && !(rival && containsLabel(sentence, rival)));
    const part = normalized(ownTerms.join(" "));
    const offer = data[side === "first" ? "a" : "b"] as Values;
    if (!offer) attributionFailure();
    for (const [key, name] of Object.entries(feeNames)) verify(offer[key], fee(part, shared, name));
    const upfront = evidence(part, [
      number + String.raw`\s*(?:%|percent)\s+(?:of (?:the )?(?:order |total )?(?:expense|cost|price|invoice)|(?:due |payable )?(?:upfront|up front|at placement))`,
      String.raw`\b(?:pay|pays|payment|upfront|placement cash)\s*(?:is|at|of)?\s*${number}\s*%`,
      String.raw`\b(?:up[ -]?front|placement)\s+(?:share|portion|percentage|fraction)(?:\s+of\s+(?:the\s+)?(?:total\s+)?(?:expense|cost|price|invoice))?\s*(?:is|equals|of|[:=])\s*${number}\s*(?:%|percent\b)`,
    ], 100);
    if (/\b(?:full payment|pay in full|payment in full|100%)\s+(?:at placement|up[ -]?front)/u.test(part + " " + shared)) upfront.add(10000);
    verify(offer.upfront_bps, upfront);
  }
}

function staffing(data: Values, source: string, by: Regions) {
  for (const side of sides) {
    const pre = side === "first" ? "special" : "general";
    const t = normalized(by[side].text);
    verify(data[pre + "_jobs"], evidence(t, [
      number + String.raw`\s+\d+\s*[- ]\s*minute\s+(?:jobs?|tasks?|appointments?|cases?)\b`,
      number + String.raw`\s+(?!dedicated\b|minutes?\b|float\b|block\b)[\p{L}'-]+(?:\s+[\p{L}'-]+){0,2}\s*(?:,\s*(?:each |budgeted |estimated )?(?:at|needs|takes|requires)|\s+(?:at|taking|requiring|each))\b`,
      number + String.raw`\s+(?:jobs?|requests?|appointments?|tickets?|audits?|bundles?|volumes?|packets?|lots?|cases?|tasks?|items?|checks?|orders?|batches?)\b`,
    ]));
    verify(data[pre + "_minutes_each"], evidence(t,  [number + String.raw`\s*[- ]\s*minute\s+(?:jobs?|tasks?|appointments?|cases?)\b`,
      number + String.raw`\s*[- ]?\s*(?:minutes?|mins?)\s+(?:for each|per|each|apiece)\b`,
      String.raw`\b(?:at|each (?:takes?|taking|requires?|requiring|needs?|needing)|budgeted at|per (?:job|item|case)[:=])\s*${number}\s*(?:minutes?|mins?)\b`]));
    verify(data[pre + "_available_minutes"], evidence(t, [
      number + String.raw`\s+(?:dedicated|available|staffed)(?:\s+[\p{L}'-]+){0,3}\s+(?:minutes?|mins?)\b`,
      number + String.raw`\s+(?:minutes?|mins?)\s+(?:dedicated|available|from the|for (?!each\b))\b`,
      String.raw`\b(?:dedicated|available|staffed) (?:time|capacity)(?: available)?\s*(?:is|of|equals|[:=])\s*${number}\s+(?:minutes?|mins?)\b`,
      String.raw`\b(?:dedicated (?:[\p{L}'-]+\s+){0,3}(?:time (?:is|of)|can provide)|can give (?:this work|that queue|this lane)|(?:clerk|specialist|worker|team|lane) (?:has|gets|can supply)|availability[:=])\s*${number}\s+(?:minutes?|mins?)\b`,
    ]));
  }
  const t = normalized(source);
  const blocks = evidence(t, [
    number + String.raw`\s+(?:(?:whole|released|available|additional|booked|uncommitted)\s+)*(?:float|floating|flex|relief|shared)\s+blocks?\b`,
    number + String.raw`\s+(?:\d+\s*[- ]\s*minute\s+)(?:float|floating|flex|relief|shared)\s+blocks?\b`,
    String.raw`\b(?:float|flex|relief|shared) blocks?\s+(?:available|released)\s*[:=]\s*${number}`,
  ]);
  verify(data.float_blocks_available, blocks);
  const length = evidence(t, [number + String.raw`\s*[- ]\s*minute\s+(?:float|floating|flex|shared|relief)\s+blocks?\b`,
    String.raw`\b(?:float|floating|flex|shared|relief) blocks?\s*(?:[,;]\s*)?(?:(?:of|lasting|last|are|is|at|each (?:lasts|is))\s+)?${number}\s+minutes?\b`,
    String.raw`\b(?:a|each|1) (?:float |flex )?block (?:is|has|lasts|provides)\s+${number}\s+minutes?\b`,
    String.raw`\b(?:float|relief|flex) blocks?\.\s+each (?:lasts|is)\s*${number}\s+minutes?\b`,
    number + String.raw`\s+minutes?\s+(?:per (?:float )?block|per (?:flex|relief) block)\b`]);
  verify(data.float_block_minutes, length);
}

export function verifyDecisionOperands(family: Family, source: string, data: Values, mappingContent?: string): void {
  const by = regions(family, source, mappingContent);
  if (family === "research") research(data, by);
  else if(family === "purchasing") purchasing(data, source, by);
  else staffing(data, source, by);
}

const operatingTerms = [
  /\b(?:sign[- ]off|consent|counter[- ]?sign(?:ature|ed)?|authori[sz](?:e[ds]?|ation|ing|es)|approv(?:e[ds]?|al|ing)|permission|permitted)\b/iu,
  /\b(?:subject to (?:a |the |separate )?(?:review|vote|release)|separate (?:vote|review|decision)|(?:signature|approval) (?:line|still|pending))\b/iu,
  /\b(?:may (?:request|release|approve|order|pay|place|refer|prepare|circulate|send|move|use|transfer|schedule)|only (?:the )?[\w -]{1,50}\b(?:can|may))\b/iu,
  /\b(?:after|before|unless|until|pending|once)\b[^.!?\n]{0,85}\b(?:confirm|book|sign|roll call|releas|permit|approv)/iu,
  /\b(?:has|have) (?:not|yet to) (?:been )?(?:confirmed|paid|booked|sent|placed|signed|approved)\b/iu,
];

function requiredName(region: Region): string | undefined {
  // Only a name explicitly introduced in the role heading makes the generic role insufficient.
  const head = region.designation
    .replace(/^(?:(?:the\s+)?(?:special(?:ist)?|priority|general)(?:\s+(?:lane|queue|work))?|(?:(?:Offer|Quote|Supplier|Vendor|Group|Arm|Cohort)\s+)?[AB])(?=\s|[,/(:|—–-]|$)/iu, "")
    .replace(/^\s*[,/(:|—–-]?\s*(?:(?:is|was|named|called|labelled|labeled)\s+)?/iu, "");
  const name = /^(?:[\p{Lu}\d][\p{L}\p{N}'’.+&-]*(?:\s+(?:&\s+)?[\p{Lu}\d][\p{L}\p{N}'’.+&-]*)*)/u.exec(head)?.[0]?.trim();
  if (!name || /^(?:A|B|The|Its|There|Each|This|That)$/u.test(name)) return;
  return name.replace(/\.$/u, "");
}

function containsLabel(text: string, label: string) {
  const escaped = label.replace(/[.*+?^$\{\}()|[\]\\]/gu, "\\$&");
  return new RegExp("(?<![\\p{L}\\p{N}_])" + escaped + "(?![\\p{L}\\p{N}_])", "iu").test(text);
}

const genericLabels: Record<Family, Record<Role, RegExp>> = {
  purchasing: { first: /^(?:Offer )?A$/iu, second: /^(?:Offer )?B$/iu },
  research: { first: /^(?:Group )?A$/iu, second: /^(?:Group )?B$/iu },
  staffing: { first: /^(?:special(?:ist)?|priority)(?: lane| queue| work)?$/iu, second: /^general(?: lane| queue| work)?$/iu },
};

export function verifyDecisionSelection(family: Family, source: string, _data: Values, selectionContent: string, mappingContent?: string): void {
  assertUniqueJsonObjectMembers(selectionContent);
  const pick = JSON.parse(selectionContent) as { firstLabel: string; secondLabel: string; passages: number[]; guidance: string };
  if (!Array.isArray(pick.passages) || ![pick.firstLabel, pick.secondLabel].every(s => typeof s === "string"))
    throw Error("decision_label_attribution");
  const by = regions(family, source, mappingContent);
  for (const side of sides) {
    const label = (side === "first" ? pick.firstLabel : pick.secondLabel).trim();
    const own = by[side];
    const other = by[side === "first" ? "second" : "first"];
    const required = requiredName(own);
    if (required && !containsLabel(label, required)) throw Error("decision_label_attribution");
    if (label && !genericLabels[family][side].test(label) &&
        (!containsLabel(own.designation, label) || containsLabel(other.designation, label))) throw Error("decision_label_attribution");
  }

  const passages = source.split(/\r?\n[ \t]*\r?\n/u).map(p => p.trim()).filter(Boolean);
  verifyOperatingPassages(passages, pick.passages);
}

/** Check the same governing terms at the granularity the writer actually displays. */
export function verifyOperatingPassages(passages: string[], selectedNumbers: number[], extraTerm?: RegExp) {
  for (const [index, passage] of passages.entries()) {
    const selected = selectedNumbers.includes(index + 1);
    const governing = passage.split(/(?<=[.;!?])\s+/u).some(sentence => !stale.test(sentence) && (operatingTerms.some(term => term.test(sentence)) || extraTerm?.test(sentence)));
    if (governing && !selected) throw Error("decision_governing_terms_omitted");
    if (selected && stale.test(passage) && !/\b(?:current|operative|instead|now|replaced by)\b/iu.test(passage))
      throw Error("decision_governing_terms_omitted");
  }
}
