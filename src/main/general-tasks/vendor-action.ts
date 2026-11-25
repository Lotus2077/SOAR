/** Preserve the terms of an identifiable, priced contingency in the buyer's actionable prose. */
export const vendorActionInstructions = "When the buyer needs a priced fallback, give its action, exact price and price basis, responsible person, applicable approval and booking deadline together in the memo prose. Keep conditional or revised terms explicit. A bid table alone is insufficient.";

const repair = {
  vendor_cost_action_amount_missing: "Put the fallback's source price and currency beside the action in the memo prose. Do not substitute a bid price, omit the figure or change the pricing basis.",
  vendor_cost_action_terms_missing: "In the fallback instruction, include the source's responsible person, approval or funding terms, price basis and reservation deadline where specified. Keep the action and these terms together.",
  vendor_cost_action_ambiguous: "The identified fallback has conflicting, revised or qualified terms. Identify the applicable source-backed option. If the price is unresolved or withdrawn, defer booking until the terms are confirmed.",
} as const;

export function vendorActionFeedback(code: string): string | undefined {
  if (Object.hasOwn(repair, code)) return `${code}. ${repair[code as keyof typeof repair]}`;
  return undefined;
}

const contingency = /\b(?:fall[ -]?back|contingency|back[- ]?up (?:plan|arrangement|booking|option)|plan b)\b/iu;
const conditional = /\bif\b[^.!?\n]{0,115}\b(?:cannot|can't|can’t|no\b|neither\b|both\b.{0,28}\bfail|unavailable|ineligible)\b/iu;
const action = /\b(?:book(?:ing)?|reserv(?:e|ation)|hir(?:e|ed|ing)|rent(?:al|ed|ing)?|extend|extension|arrange|schedule|secure|activate|retain|engage|charter|lease|exercise)\b/iu;
const price = /(?<![\p{L}\p{N}])([−-]?)(?:(USD|CAD|AUD|NZD|GBP|EUR|CHF|JPY|CNY)\s*([$€£¥])?\s*|([$€£¥])\s*)(-?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?)(?![\p{L}\p{N}]|[.,]\d)/giu;
const symbolCurrency: Record<string, string> = { "£": "GBP", "€": "EUR" };
const changed = /\b(?:supersed\w*|withdrawn|replac(?:ed|es)|cancelled|canceled|unconfirmed|tentative|revised|pending approval|subject to (?:final )?(?:approval|confirmation))\b/iu;
const buyerDocument = /(?:^|[\s_.\/-])(?:buyer|customer|brief|request|instructions?|requirements?)(?:$|[\s_.\/-])/iu;
const deferral = /\b(?:do not|do not yet|don['’]t|cannot|cannot yet|must not|will not|should not|no need to)\s+(?:book|reserve|hire|rent|engage|commit|activate)|\b(?:hold off|wait|defer|await|postpone|withhold|decline|skip)\b|\bno (?:booking|commitment|payment|action) (?:is|should be) (?:authorised|authorized|permitted|made|taken|needed)\b/iu;
const imperative = /(?:^|[.!?;:]\s*|,\s*(?:then\s+)?)(?:(?:please|immediately|then)\s+)?(?:book|reserve|hire|rent|lease|extend|arrange|secure|schedule|charter|activate)\b|\b(?:must|should|will|has to|needs to|is to|please)\s+(?:book|reserve|hire|rent|lease|extend|arrange|secure|schedule|charter|activate)\b/iu;
const conditionalCourse = /\b(?:if|only when|should neither|only as needed|in the event)\b/iu;
const primaryAccepted = /\b(?:place|issue|release|approve) (?:the |a )?(?:purchase order|po)\b|\b(?:award|select|choose) (?:the )?(?:qualified |eligible )?(?:bid|offer|supplier)\b/iu;
const basis = /\bper\s+(?:[\d.,]+\s+)?(?:person|unit|item|day|night|hour|week|month|trip|mile|km)s?\b|\/\s*(?:h(?:ou)?r|day|night|week|month|person|unit|trip|mile|km)s?\b/giu;
const weekday = "(?:mon(?:day)?|tue(?:sday)?|wed(?:nesday)?|thu(?:rsday)?|fri(?:day)?|sat(?:urday)?|sun(?:day)?)";
const deadline = new RegExp(`\\b(?:by|before|no later than)\\s+(?:the\\s+)?((?:(?:end of|close of(?: business)?(?: on)?|eod)\\s+)?(?:day\\s+\\d+|${weekday}|\\d{4}-\\d{2}-\\d{2})(?:\\s+at\\s+\\d{1,2}(?::\\d{2})?(?:\\s*[ap]m)?(?:\\s+(?:utc|gmt|pst|pdt|est|edt))?)?)\\b`, "giu");
const actor = /(?:^|[.!?]\s+)(?:the\s+)?([\p{L}][\p{L}’'-]*(?:\s+[\p{L}][\p{L}’'-]*){0,3})\s+(?:must|has to|needs to|is (?:authorised|authorized) to|will)\s+(?:book|reserve|hire|rent|arrange|schedule|secure|approve|authori[sz]e|sign)\b/giu;
const fund = /\b(?:approved|authori[sz]ed)\s+((?:[\p{L}-]+\s+){0,2}(?:budget|fund|account|allowance))\b/giu;

function normalized(text: string): string {
  return text.toLowerCase().normalize("NFKC").replace(/[‐‑‒–—-]/gu, " ").replace(/\beod\b/gu, "end of")
    .replace(/\b(?:authorised|authorized)\b/gu, "approved").replace(/\s+/gu, " ").trim();
}

function prices(text: string): Set<string> {
  return new Set([...text.matchAll(price)].map(m => {
    const number = m[5].replace(/,/gu, "").replace(/\.0+$/u, "").replace(/(\.\d*?[1-9])0+$/u, "$1");
    const unit = m[2]?.toUpperCase() ?? (symbolCurrency[m[4]] ?? m[4]);
    return `${unit} ${m[1] ? "-" : ""}${number}`;
  }));
}

// Prefer an explicitly labelled section. Unlabelled conditional sentences are also supported
// when they actually instruct a fallback action. Arbitrary competing bid prices are outside this check.
function sourceActions(text: string, filename: string): string[] {
  const blocks = text.trim().split(/\r?\n\s*\r?\n/u);
  const result: string[] = [];
  for (let i = 0; i < blocks.length; i++) {
    const block = blocks[i].trim();
    const [first, ...rest] = block.split(/\r?\n/u);
    const heading = first.length <= 100 && contingency.test(first) && prices(first).size === 0 &&
      (rest.length > 0 || !/[.!?]$/u.test(first));
    let terms: string;
    if (heading) {
      const body = rest.join("\n").trim();
      terms = body || blocks[i + 1]?.trim() || "";
    }
    else if (contingency.test(filename) || contingency.test(first) || conditional.test(first)) terms = block;
    else continue;
    if (!action.test(terms) || prices(terms).size === 0) continue;
    // A separate follow-up can qualify the same booking. Stop at a new quote, new action or unrelated paragraph.
    let adjacent = i + (heading && !rest.length ? 2 : 1);
    for (; adjacent < blocks.length; adjacent++) {
      const next = blocks[adjacent].trim();
      if (next.includes("\n") || !(/\b(?:book|reserve|hire|rent|approve)\s+(?:it|this|that)\b/iu.test(next) ||
          /^(?:this (?:booking|expense|hire)|the (?:booking deadline|reservation deadline|booking fee|charge for (?:this|the) booking))\b/iu.test(next))) break;
      terms += "\n" + next;
    }
    result.push(terms);
  }
  return result;
}

function actionText(prose: string): string[] {
  // Join visually wrapped memo lines. Avoid letting an adjacent bid's price satisfy a booking instruction.
  return prose.split(/\r?\n\s*\r?\n/u).map(p => p.trim().replace(/\s+/gu, " ")).filter(p => action.test(p));
}

function actionAmounts(paragraph: string): Set<string> {
  const sentences = paragraph.split(/(?<=[.!?])\s+/u);
  const operative = sentences.filter(s => action.test(s) || contingency.test(s) ||
    /^(?:the |its |this |that )?(?:cost|price|charge|fee|rate|amount|fixed price)\b/iu.test(s));
  return prices(operative.join(" "));
}

function boundaryPhrase(text: string, phrase: string): boolean {
  const escaped = normalized(phrase).replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");
  return new RegExp(`(?<![\\p{L}\\p{N}])${escaped}(?![\\p{L}\\p{N}])`, "u").test(text);
}

// Keep a plainly stated object with the action. Omit pronouns, commands with no object,
// and complex grammatical constructions rather than guessing what they refer to.
const passiveObject = /(?:^|[.!?]\s+)(?:the|an?|our)\s+(([\p{L}-]+\s+){0,3}[\p{L}-]+)\s+(?:can|may|must|will|should)\s+be\s+(?:hired|booked|rented|reserved|leased|extended)\b/giu;
const activeObject = /\b(?:book|reserve|hire|rent|lease|extend|schedule|charter)\s+(?:the|a|an|our)\s+(([\p{L}-]+\s+){0,3}?[\p{L}-]+)(?=\s+(?:at|by|before|for|to|from|using|if|only|with)\b|[.;,!?]|$)/giu;

function priceBasis(text: string): string {
  const units = [...text.matchAll(basis)].map(m => normalized(m[0]).replace(/^(?:per\s+|\/\s*)/u, "").replace(/s$/u, "")
    .replace(/^(?:h|hr)$/u, "hour"));
  return [...new Set(units)].sort().join(",");
}

function actionObjects(source: string): string[] {
  return [...source.matchAll(passiveObject), ...source.matchAll(activeObject)].map(m => m[1]);
}

function explicitTerms(source: string, paragraph: string): boolean {
  const memo = normalized(paragraph);
  const deadlines = [...source.matchAll(deadline)].map(m => normalized(m[1]));
  const statedDeadlines = [...paragraph.matchAll(deadline)].map(m => normalized(m[1]));
  if (deadlines.length && statedDeadlines.some(d => !deadlines.includes(d))) return false;
  const phrases = [...deadlines, ...[...source.matchAll(actor)].map(m => m[1])];
  if (phrases.some(term => !boundaryPhrase(memo, term))) return false;
  const objects = actionObjects(source);
  if (objects.length && !objects.some(object => boundaryPhrase(memo, object))) return false;
  const operativeObjects = [...paragraph.matchAll(activeObject)].map(m => normalized(m[1]));
  if (objects.length && operativeObjects.some(o => !objects.some(object => boundaryPhrase(o, object)))) return false;
  if (priceBasis(source) !== priceBasis(paragraph)) return false;
  return [...source.matchAll(fund)].every(m => boundaryPhrase(memo, m[1]) &&
    /\bapproved\b/u.test(memo) && !/\b(?:not|never)\s+(?:(?:yet|already)\s+)?approved\b/u.test(memo));
}

export function assertVendorActionEvidence(text: string, goal: string, inputNames: readonly string[],
  sources: readonly string[], protectedComparison?: string): void {
  const prose = protectedComparison ? text.replace(protectedComparison, "\n\n") : text;
  const documents = [goal, ...sources.filter((_, i) => buyerDocument.test(inputNames[i] ?? ""))];
  const requested = documents.some(d => contingency.test(d) || conditional.test(d) && action.test(d));
  const paragraphs = actionText(prose);
  if (!requested && !paragraphs.some(p => contingency.test(p) || conditional.test(p))) return;
  const sections = [...new Set([goal, ...sources].flatMap((source, i) => sourceActions(source, i === 0 ? "" : inputNames[i-1] ?? "")))];
  if (!sections.length) return;

  // Ignore prices in an unrelated bid paragraph. Unlabelled short directives remain eligible;
  // this also prevents an unrelated source quote elsewhere from curing an incorrect instruction.
  const objects = sections.flatMap(actionObjects);
  const relevant = paragraphs.filter(p => contingency.test(p) || conditional.test(p) || imperative.test(p) ||
    objects.some(object => boundaryPhrase(normalized(p), object)));
  const directives = relevant.filter(p => imperative.test(p) || !deferral.test(p));
  const contested = sections.some(s => changed.test(s) || prices(s).size !== 1);
  if (!directives.length && contested && deferral.test(prose)) return;
  const primaryGoesAhead = prose.split(/(?<=[.!?])\s+/u).some(s => primaryAccepted.test(s) &&
    !/\b(?:not|never|cannot|against|whether|should we|if)\b/iu.test(s));
  if (!directives.length && primaryGoesAhead && (documents.some(d => conditionalCourse.test(d)) || sections.every(s => conditionalCourse.test(s)))) return;
  if (contested) throw new Error("vendor_cost_action_ambiguous");

  // For several live alternatives require a source-supported action, without directing the buyer to exercise every option.
  const priced = directives.filter(p => actionAmounts(p).size > 0);
  if (!priced.length) throw new Error("vendor_cost_action_amount_missing");
  for (const p of priced) {
    const amounts = actionAmounts(p);
    const candidates = sections.filter(section => amounts.size === 1 && amounts.has([...prices(section)][0]));
    if (!candidates.length) throw new Error("vendor_cost_action_amount_missing");
    if (!candidates.some(section => explicitTerms(section, p))) throw new Error("vendor_cost_action_terms_missing");
  }
  if (directives.some(p => imperative.test(p) && !priced.includes(p))) throw new Error("vendor_cost_action_amount_missing");
}
