const repair = {
  vendor_decision_deadline_interval: "The elapsed hours in the memo conflict with the two dated source cutoffs. Quote the exact dates, local times and zones. Omit the optional duration or recalculate it.",
  vendor_decision_split_order: "A supplier's inability to cover every lot leaves individual lots open. Before ordering a more expensive all-lot alternative, check availability of the cheaper split and apply the buyer's cost rule. Omit an unrequested fallback if availability is unknown.",
} as const;

export function vendorDecisionGuidanceFeedback(code: string): string | undefined {
  return Object.hasOwn(repair, code) ? `${code}. ${repair[code as keyof typeof repair]}` : undefined;
}

function comparesSplitCosts(goal: string, sources: readonly string[]): boolean {
  const material = [goal, ...sources].join("\n");
  return /\bsplit(?:s|ting)?\b/iu.test(material) &&
    /\b(?:lowest|lower|least|minimum|cheapest)\s+(?:(?:total|overall|combined|delivered|feasible)\s+){0,2}(?:cost|price)|\bcosts?\s+(?:us\s+)?least\b/iu.test(material);
}

export function vendorDecisionGuidance(goal: string, _inputNames: readonly string[], sources: readonly string[]): string {
  const scope = "Answer the buyer's decision first. Keep exact source conditions, signer, prices and cutoff clocks. Include a fallback when the buyer or source requires one. Leave out optional elapsed times, surcharge predictions and extra deadlines unless established by the inputs.";
  return comparesSplitCosts(goal, sources) ? scope + " Compare allowed allocations on total cost. Follow any explicit continuity rule first. Otherwise, if availability changes, check which individual lots each supplier can still cover and select the cheapest feasible arrangement." : scope;
}

const clock = /\b(noon|midnight|(\d{1,2})(?::([0-5]\d))?\s*([ap])\.?m\.?|([01]\d|2[0-3]):([0-5]\d))(?!\w)/iu;
const months = "january february march april may june july august september october november december".split(" ");
const date = new RegExp(`\\b(?:(\\d{1,2}) (${months.join("|")}) (20\\d\\d)|(20\\d\\d)-(\\d{2})-(\\d{2}))\\b`, "iu");
const zones: Record<string, string> = {
  utc: "UTC", gmt: "UTC", eastern: "America/New_York", central: "America/Chicago",
  mountain: "America/Denver", pacific: "America/Los_Angeles",
};

// Check an exact duration only when all source clocks resolve to one unambiguous pair.
// Unrecognized dates, different zones, and daylight-saving changes are left to the writer.
function sourceIntervalHours(sources: readonly string[]): number | undefined {
  const times = new Set<number>();
  let firstZone: string | undefined;
  let firstOffset: string | undefined;
  for (const source of new Set(sources)) {
    for (const match of source.matchAll(new RegExp(clock, "giu"))) {
      const before = source.slice(0, match.index);
      const preceding = before.split(/[.!?;\n]/u).at(-1)!.split(/\b(?:by|until|before)\b/iu);
      const lead = preceding.at(-1)!.trim();
      if (preceding.length < 2 || lead && !date.test(lead)) return;
      const suffix = source.slice(match.index + match[0].length).split(/[.!?;\n]/u)[0];
      const context = lead + " " + suffix;
      const when = date.exec(context);
      const zoneWord = /\b(UTC|GMT|Eastern|Central|Mountain|Pacific)\b/iu.exec(context)?.[1];
      if (!when || !zoneWord) return;
      const zone = zones[zoneWord.toLowerCase()];
      if (firstZone && firstZone !== zone) return;
      firstZone = zone;
      const month = when[2] ? months.indexOf(when[2].toLowerCase()) : Number(when[5]) - 1;
      const day = Number(when[1] ?? when[6]);
      const start = Date.UTC(Number(when[3] ?? when[4]), month, day);
      if (month < 0 || month > 11 || new Date(start).getUTCDate() !== day) return;
      // Include the UTC day on either side to account for the local clock's offset.
      const fmt = new Intl.DateTimeFormat("en", { timeZone: zone, timeZoneName: "longOffset" });
      for (const stamp of [start - 86_400_000, start + 86_400_000]) {
        const offset = fmt.formatToParts(stamp).find(p => p.type === "timeZoneName")?.value;
        if (!offset || firstOffset && firstOffset !== offset) return;
        firstOffset = offset;
      }
      if (match[2] && (Number(match[2]) < 1 || Number(match[2]) > 12)) return;
      const hour = match[5] ? Number(match[5]) : match[2] ? Number(match[2]) % 12 + (match[4].toLowerCase() === "p" ? 12 : 0)
        : match[1].toLowerCase() === "noon" ? 12 : 0;
      times.add(start + (hour * 60 + Number(match[3] ?? match[6] ?? 0)) * 60_000);
    }
  }
  if (times.size === 2) return (Math.max(...times) - Math.min(...times)) / 3_600_000;
}

const intervalClaim = /\b(?:cut[- ]?off|deadline)(?:\s+(?:is|falls?|comes?))?\s+(?:(about|approximately|roughly)\s+)?(\d+(?:\.\d+)?)\s+hours?\s+(?:after|before|earlier than|later than)\s+(?:the\s+)?(?:(?:earlier|later|other) (?:bid |offer )?(?:deadline|cut[- ]?off)\b|((?:other (?:bid|offer|supplier)|[\p{L}-]+(?: [\p{L}-]+){0,3}?))['’]s\b)/giu;

const amount = /(USD|EUR|GBP|[$£€])\s*(\d+(?:,\d{3})*(?:\.\d{1,2})?)/u;

// A partial loss of coverage doesn't eliminate every split. Hold only an explicit
// more-expensive whole order with a cheaper split deferred to a subsequent failure.
function defersCheaperSplit(text: string): boolean {
  const partialLoss = /\bif\b[^.!?:;]{0,90}\b(?:cannot|can't|can’t|unable to)\s+(?:confirm|cover|serve|supply|hold)\s+(?:both|all)\b/iu;
  const immediateOrder = /^(?:\s*[\w -]{0,35}[:,]\s*)(?:then\s+)?(?:place|book|order|award|assign|send)\s+(?:both|all)\b/iu;
  const nextFailure = /[.!?;]\s*(?:only\s+)?if\b[^.!?;,]{0,90}\b(?:cannot|can't|can’t|fails?|unavailable|unable)\b[^.!?;,]{0,70},/iu;
  for (const block of text.split(/\n\s*\n/u)) {
    const paragraph = block.replace(/\s+/gu, " ");
    const partial = partialLoss.exec(paragraph);
    if (!partial) continue;
    const branch = paragraph.slice(partial.index + partial[0].length);
    if (!immediateOrder.test(branch)) continue;
    const next = nextFailure.exec(branch);
    if (!next) continue;
    const order = branch.slice(0, next.index);
    const later = branch.slice(next.index + next[0].length).split(/[;!?]|\.(?!\d)/u)[0];
    const wholePrice = new RegExp(`\\b(?:at|for|totals?|costs?)\\s+${amount.source}(?!\\d|[,.]\\d|\\s+(?:per|each)\\b)`, "iu").exec(order);
    const splitPrice = new RegExp(`${amount.source}\\s+(?:mixed|split)\\b|\\b(?:mixed|split)\\s+(?:arrangement|order|option)?\\s*(?:at|for|costs?|totals?)\\s+${amount.source}`, "iu").exec(later);
    if (!wholePrice || !splitPrice) continue;
    const [unit, number] = splitPrice[1] ? [splitPrice[1], splitPrice[2]] : [splitPrice[3], splitPrice[4]];
    if (unit === wholePrice[1] && Number(number.replaceAll(",", "")) < Number(wholePrice[2].replaceAll(",", ""))) return true;
  }
  return false;
}

export function assertVendorDecisionGuidance(text: string, goal: string, _inputNames: readonly string[],
  sources: readonly string[], protectedComparison?: string): void {
  const actionProse = protectedComparison ? text.replace(protectedComparison, "\n\n") : text;
  const prose = actionProse.replace(/\s+/gu, " ");
  const headings = sources.flatMap(source => source.split(/\n\s*\n/u).filter(block => clock.test(block))
    .map(block => block.trim().split(/[|\n]/u)[0].toLowerCase()));
  const claims = [...prose.matchAll(intervalClaim)].filter(m => !m[3] || /^other /iu.test(m[3]) ||
    headings.some(name => name === m[3].toLowerCase() || name.startsWith(m[3].toLowerCase() + " ")));
  if (claims.length) {
    const hours = sourceIntervalHours([goal, ...sources]);
    if (hours !== undefined && claims.some(m => Math.abs(Number(m[2]) - hours) > (m[1] ? 0.5 : 0)))
      throw new Error("vendor_decision_deadline_interval");
  }
  // A source-provided contingency can override the general cost objective. Refrain
  // from ranking its alternatives whenever the inputs specify a fallback scenario.
  const sourceContingency = [goal, ...sources].some(s => /\b(?:continuity|fallback|back[- ]?up|contingency|withdraw\w*|unavailable|before splitting)\b/iu.test(s)
    || /\b(?:if|unless)\b[^.!?;\n]{0,150}\b(?:cannot|can't|can’t|unable|fails?)\b/iu.test(s));
  if (!sourceContingency && comparesSplitCosts(goal, sources) && defersCheaperSplit(actionProse)) throw new Error("vendor_decision_split_order");
}
