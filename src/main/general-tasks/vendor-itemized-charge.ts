// A whole-order ledger must account for explicitly priced, discrete commercial
// charges. Free-form rates, alternatives and qualified prices stay with the reader.
const categories = "setup|freight|delivery|handling|shipping|installation";
const label = "((?:[\\p{L}-]+ ){0,3}?(" + categories + ")(?: (?:charge|fee))?)";
const price = "(USD|EUR|GBP|CAD|AUD|[$£€])\\s*(\\d+(?:,\\d{3})*(?:\\.\\d{1,2})?)";
const basis = " per (?:order|shipment|booking|delivery)";
const statement = new RegExp("^(?:(?:one|a|an) " + label + "\\s*(?:[:=]|of|is)?\\s+|" + label + "\\s*[:=]\\s*)" + price + basis + "[.!]?$", "iu");
const qualifier = /\b(?:if|unless|when|may|optional|conditional|waiv\w*|subject to|instead|refund\w*|credit(?:s|ed)?|estimated|includ(?:ed|es)|alternative|discount\w*|no (?:charge|cost))\b/iu;
const anaphora = /^(?:(?:it|this (?:fee|charge)|the (?:fee|charge))\s+(?:(?:is|will be)\s+)?)?(?:waived|optional|included|credited|refundable|discounted|inapplicable|not applicable)(?:[.!]?$|\s+(?:for|in|when|if|unless|under|with|on|at)\b)/iu;
const namedWaiver = new RegExp("^(?:(?:the|our|all|every) )?((?:[\\p{L}-]+ ){0,3}?(?:" + categories + "))(?: (?:charges?|fees?))?\\s*(?::\\s*|(?:is|are|will be)\\s+)(?:fully\\s+)?(?:waived|included|optional|credited|refundable|discounted|inapplicable|not applicable)\\b", "iu");

function cents(value: string): bigint {
  const [units, fraction = ""] = value.replaceAll(",", "").split(".");
  return BigInt(units) * 100n + BigInt(fraction.padEnd(2, "0"));
}

export function explicitQuoteCharge(clause: string) {
  const m = statement.exec(clause.trim());
  if (!m || qualifier.test(clause)) return;
  const amount = cents(m[6]);
  const description = (m[1] ?? m[3]).toLowerCase().replace(/ (?:charge|fee)$/u, "");
  if (amount > 0n) return { clause: clause.trim().toLowerCase(), description, kind: (m[2] ?? m[4]).toLowerCase(), currency: m[5].toUpperCase(), amount };
}

export function chargeExceptions(documents: string[], competitorOnly: (clause: string) => boolean): Set<string> {
  const exceptions = new Set<string>();
  for (const text of documents) {
    let previous: string | undefined;
    for (const raw of text.split(/[\r\n;]|(?<=[.!?])\s+/u)) {
      const clause = raw.trim();
      if (qualifier.test(clause) && !competitorOnly(clause)) {
        const waiver = namedWaiver.exec(clause);
        if (waiver) exceptions.add(waiver[1].toLowerCase());
        if (/^(?:all|every) (?:surcharges?|fees?|charges?) (?:are|is|will be) (?:waived|included|optional|credited)\b/iu.test(clause)) exceptions.add("all");
        if (previous && anaphora.test(clause)) exceptions.add(previous);
      }
      previous = explicitQuoteCharge(clause)?.description;
    }
  }
  return exceptions;
}

type Row = { label: string; amount: string; kind?: string };
export function pricedChargeAccountedFor(charge: NonNullable<ReturnType<typeof explicitQuoteCharge>>, rows: Row[], currency: string) {
  const sameCurrency = charge.currency === currency || (charge.currency === "$" && ["USD", "CAD", "AUD"].includes(currency)) ||
    (charge.currency === "£" && currency === "GBP") || (charge.currency === "€" && currency === "EUR");
  if (!sameCurrency) return true; // This check cannot establish the converted price.
  return rows.some(row => {
    const name = row.label.toLowerCase();
    if (row.kind === "deposit" || !name.split(/[^\p{L}]+/u).includes(charge.kind) || !charge.clause.includes(name) ||
        !/^\d+(?:\.\d{1,2})?$/u.test(row.amount)) return false;
    // The cited charge is per discrete order/booking/shipment. The source may
    // call for several. A positive whole multiple is necessary, not sufficient
    // evidence of the actual number; buyer acceptance remains independent.
    const extended = cents(row.amount);
    return extended > 0n && extended % charge.amount === 0n;
  });
}
