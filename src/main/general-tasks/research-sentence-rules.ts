import { z } from "zod";
import { roleHeadings, sourceSentences, type SourceSentence } from "./decision-source-spans";
import {
  attributedStatement, namedCutoff, passageFields, passageSample, provesRole, researchPolicySentences,
  researchPolicyValues, ResearchPassageRepairError, verifySampleShortfalls,
  type ResearchPassageField,
} from "./research-rule-evidence";

const sentenceId = z.number().int().positive().nullable();
export const researchRuleIdsSchema = z.strictObject({
  samplePassage: sentenceId, directionPassage: sentenceId,
  advancePassage: sentenceId, holdPassage: sentenceId,
});
export type ResearchRuleIds = z.infer<typeof researchRuleIdsSchema>;

// Resolve words such as "new layout" from their declarations, never from presumed
// synonyms or textual order. The same entity map is used to verify the measured counts.
function declaredAliases(sentences: SourceSentence[], active: boolean[]) {
  const aliases = new Map<string, { side: string; id: number }>();
  for (const heading of roleHeadings("research", sentences)) {
    if (!active[heading.id - 1]) continue;
    const side = heading.role === "first" ? "a" : "b";
    const label = heading.alias.toLowerCase();
    const names = new Set([heading.name.toLowerCase()]);
    if (/^(?:baseline|control|original|existing|alternative|intervention|new|revised)$/u.test(label)) {
      // Keep an explicit noun ("new layout") together with its qualifier.
      const declared = new RegExp("\\b" + label + "(?: (?:group|arm|layout|version|condition|format))?\\b", "u")
        .exec(sentences[heading.id - 1]!.text.toLowerCase());
      if (declared) names.add(declared[0]);
    }
    for (const name of names) {
      if (name.length < 2 || /^(?:the )?(?:group|arm) [ab]$/u.test(name)) continue;
      const other = aliases.get(name);
      if (other && other.side !== side) throw Error("research_passage_competing_direction");
      aliases.set(name, { side, id: heading.id });
    }
  }
  const patterns = [...aliases.keys()].sort((a, b) => b.length - a.length)
    .map(name => name.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&"));
  const match = patterns.length ? new RegExp("(?<![\\p{L}\\p{N}_])(?:" + patterns.join("|") + ")(?![\\p{L}\\p{N}_])", "gu") : undefined;
  return (statement: string, used: Set<number>) => match ? statement.replace(match, name => {
    const alias = aliases.get(name)!;
    used.add(alias.id);
    return alias.side;
  }) : statement;
}

// Keep the complete sentence for scope and conflict checks. Only normalize constructions with
// the same actor, comparison, outcome and equality behavior as the shared policy interpreter.
function ruleStatement(raw: string, precedingFloor: number | undefined) {
  let body = raw
    .replace(/^(?:if|when) (?:the )?eligible count (?:in|for) (?:either|any) (?:arm|group) /u, "if the eligible count of either group ")
    .replace(/^(if|when) (?:either|any) eligible count /u, "$1 the eligible count of either group ")
    .replace(/(?:[;,] ?|^)(?:a short (?:arm|group)|(?:either|any) (?:arm|group) falling short) (?:yields?|means?|results? in) /u, "; if either is short, record ")
    .replace(/\b(?:arm|group) ([ab])'s(?=\s+(?:in|as) (?:percentage|basis) points?)/gu, "group $1's rate")
    .replace(/\b([ab])'s(?=\s+(?:in|as) (?:percentage|basis) points?)/gu, "$1's rate")
    .replace(/\breaches (\d+(?:\.\d+)? (?:basis points?|percentage points?|bps?|pp)) or (?:more|higher|above)\b/gu, "is at least $1")
    .replace(/\b(?:it|that (?:gain|difference|change)) falls below\b/gu, "it is below");

  // A threshold may be the subject and the decision its predicate.
  body = body.replace(/^(.+?) (?:warrants?|justif(?:ies|y)|calls? for) (advancing|holding) (?:the )?b$/u,
    (_match, condition: string, action: string) => (action === "advancing" ? "advance" : "hold") + " b if " + condition);

  // Negation of the relative interpretation leaves the explicit signed subtraction in force.
  body = body.replace(/(\bin percentage points?),? (?:and )?not (?:as )?(?:a |the )?(?:percentage|percent) of (?:group |arm )?[ab]$/u, "$1");

  // Repeated sample gates must agree with the immediately preceding eligible-count policy.
  const countedGate = /^(?:(?:with|when|if|once) both (?:eligible )?(?:counts|samples|groups|arms)(?: (?:are|have|have reached|contain))? (?:at least|at or above) (\d+(?:,\d{3})*)(?: eligible [\p{L}-]+)?),\s*/u.exec(body);
  if (countedGate) {
    if (precedingFloor === undefined || precedingFloor !== Number(countedGate[1]!.replaceAll(",", ""))) {
      throw Error("research_passage_competing_sample");
    }
    body = body.slice(countedGate[0].length);
  }
  if (precedingFloor !== undefined) {
    body = body.replace(/^(?:when|if|once|after) (?:both|each|both (?:groups|arms)) (?:meet|meets|clear|clears|pass|passes|satisfy|satisfies) (?:that|this|the sample) (?:requirement|minimum|floor|gate),\s*/u, "");
  }

  // A leading or trailing role label in a decision table has exactly the scope of its row.
  body = body.replace(/^\|\s*([^|]+?)\s*\|\s*([^|]+?)\s*\|$/u, "$1: $2")
    .replace(/^(?:decision|status|verdict)\s*[:=]\s*(?=advance|hold)/u, "")
    .replace(/\b(?:decision|verdict|status)\s*[:=]\s*(advance|hold)$/u, "$1")
    .replace(/\s*(?:=>|→)\s*(advance|hold)$/u, ", $1");
  return attributedStatement(body, precedingFloor !== undefined);
}

export function verifyResearchRuleIds(source: string, input: unknown) {
  const rules = researchRuleIdsSchema.parse(input);
  const sentences = sourceSentences(source);
  let priorFloor: number | undefined;
  const statements = researchPolicySentences(sentences);
  const bindAliases = declaredAliases(sentences, statements.map(s => s.active));
  const context = statements.map((sentence, index) => {
    const precedingSample = priorFloor !== undefined;
    const aliases = new Set<number>();
    const referencesRoles = /\b(?:advanc(?:e|ing)|hold(?:ing)?|gain|lift|differenc(?:e|es)|rates?|subtract(?:ing)?)\b/u.test(sentence.body);
    const statement = referencesRoles ? bindAliases(sentence.body, aliases) : sentence.body;
    const body = sentence.active ? ruleStatement(statement, priorFloor) : sentence.body;
    priorFloor = sentence.active ? passageSample(body) : undefined;
    return { ...sentence, index, body, quoted: body, precedingSample, aliases };
  });
  verifySampleShortfalls(context);

  const select = (field: ResearchPassageField) => {
    const id = rules[field];
    if (id === null) return undefined;
    const index = id - 1;
    const selection = context[index];
    return selection?.active && provesRole(field, selection, context) ? selection : undefined;
  };
  const selected = new Map(passageFields.map(field => [field, select(field)]));
  const missing = passageFields.filter(field => !selected.get(field));
  if (missing.length > 1) throw Error("research_passage_multiple_unbound");
  const faulty = missing[0];
  if (faulty) {
    // A retry is eligible only if changing that one sentence really could resolve the
    // entire policy. The alternative stays on the host and is never used as the answer.
    const alternatives = context.filter(s => s.active && provesRole(faulty, s, context));
    if (alternatives.length !== 1) throw Error("research_passage_no_unique_policy");
    selected.set(faulty, alternatives[0]!);
  }
  const sample = selected.get("samplePassage")!;
  const direction = selected.get("directionPassage")!;
  const advance = selected.get("advancePassage")!;
  const hold = selected.get("holdPassage")!;
  const data = researchPolicyValues(context, sample, direction, advance, hold);
  if (faulty) throw new ResearchPassageRepairError(faulty);

  const evidence = passageFields.map(field => ({ field, ...sentences[selected.get(field)!.index]! }));
  for (const field of passageFields) {
    for (const aliasId of selected.get(field)!.aliases) {
      evidence.push({ field, ...sentences[aliasId - 1]! });
    }
  }
  // A pair of decisions can cite a separately stated gain cutoff in a neighboring sentence.
  // Record that source span too, so it is possible to review the unit and comparison together.
  for (const field of ["advancePassage", "holdPassage"] as const) {
    const at = selected.get(field)!.index;
    for (const i of [at - 1, at + 1]) {
      if (context[i]?.active && namedCutoff(context[i]!.body) === data.min_lift_bp) {
        evidence.push({ field, ...sentences[i]! });
      }
    }
  }
  return { data, evidence };
}
