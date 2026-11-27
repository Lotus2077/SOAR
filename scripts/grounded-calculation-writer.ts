import { z } from "zod";
import { canonical } from "../src/main/private-agent/contracts";
import { jsonSchemaResponseFormat } from "../src/main/private-agent/model";
import { assertUniqueJsonObjectMembers } from "../src/shared/review-result-contract";
import { calculationBody, calculationFields, parseCalculationReply, type Family } from "./calculation-authorship";

interface WriterInput {
  family: Family;
  brief: string;
  source: string;
  data: Record<string, unknown>;
  calculation: Record<string, unknown>;
}

// Only the host writes decision prose. The model selects names and complete source passages.
const selection = z.strictObject({
  firstLabel: z.string().max(100),
  secondLabel: z.string().max(100),
  guidance: z.enum(["stated", "unstated", "ambiguous"]),
  passages: z.array(z.number().int().positive()),
});

const roles: Record<Family, [string, string]> = {
  purchasing: ["Offer A", "Offer B"],
  staffing: ["Specialist lane", "General lane"],
  research: ["Group A", "Group B"],
};

const instruction = `Select evidence for a short decision note. The host will show the verified numerical decision.
For firstLabel and secondLabel, in the given role order, copy the shortest distinctive business name exactly from the source. Preserve opaque identifiers. Never invent an expansion, rename a group, or infer an alias from context alone. Use an empty string for a role when there is no clear name beyond its generic role.
Select the fewest whole source passages needed to explain what follows from this result: actors, permission or recommendation, conditions, timing, status, and any material limits. Include a relevant caveat and any passage needed to interpret a pronoun, exception or superseding term. Leave out arithmetic already summarized and unrelated or superseded policies. The brief is a request, not evidence of authority.
Use stated for supported operating terms, ambiguous for conflicting or unclear operational terms, and unstated with an empty passage list when the source gives none. Each selected number refers to one entire numbered source passage. Return only the requested JSON selection.`;

function sourcePassages(source: string): string[] {
  return source.split(/\r?\n[ \t]*\r?\n/u).map(p => p.trim()).filter(Boolean);
}

export function buildGroundedRequest(model: string, id: string, input: WriterInput): string {
  const passages = sourcePassages(input.source).map((text, index) => ({ number: index + 1, text }));
  const user = canonical({
    brief: input.brief, sourcePassages: passages, labelRoles: roles[input.family],
    data: input.data, calculation: input.calculation,
  });
  const wire = JSON.parse(calculationBody(model, id, "write", input.family, instruction, user));
  const { $schema: _dialect, ...schema } = z.toJSONSchema(selection);
  wire.response_format = jsonSchemaResponseFormat({ name: "evidence_selection", schema, strict: true });
  return canonical(wire);
}

function sourceLabel(label: string, role: string, source: string): string {
  if (!label) return role;
  const name = label.trim();
  if (!name || /[\r\n\u0000-\u001f]/u.test(name)) throw Error("invalid_source_label");
  // Anchor the entire name, so a substring inside another name cannot pass as its own label.
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");
  if (!new RegExp(`(?<![\\p{L}\\p{N}_])${escaped}(?![\\p{L}\\p{N}_])`, "u").test(source)) {
    throw Error("unknown_source_label");
  }
  if (role === name || role.endsWith(" " + name)) return role;
  return `${role} (${name})`;
}

function decision(input: WriterInput, first: string, second: string): string {
  const data = parseCalculationReply(JSON.stringify(input.data), "map", input.family);
  const result = parseCalculationReply(JSON.stringify(input.calculation), "reason", input.family);
  const field = calculationFields(input.data, input.calculation);

  if ("a_packs" in result && "expense_cap_cents" in data) {
    const offer = (key: "a" | "b", name: string) => {
      const limits = [];
      if (result[`${key}_expense_cents`] > data.expense_cap_cents) limits.push("expense");
      if (result[`${key}_due_cents`] > data.cash_cap_cents) limits.push("placement cash");
      const finding = limits.length ? `over the ${limits.join(" and ")} limit` : "within both limits";
      return `${name}: ${result[`${key}_packs`]} whole packs, ${field[`result.${key}_expense_cents`]} expense, ` +
        `${field[`result.${key}_due_cents`]} due at placement (${finding}).`;
    };
    const action = result.choice === null ? "Neither offer qualifies. No placement payment is recommended." :
      `Recommended under the stated selection rule: ${result.choice === "A" ? first : second}. Placement cash for that offer is ${field["result.pay_cents"]}.`;
    return [action, offer("a", first), offer("b", second),
      `Limits: ${field["input.expense_cap_cents"]} economic expense and ${field["input.cash_cap_cents"]} cash at placement. Refundable deposits affect placement cash only.`].join("\n");
  }

  if ("special_blocks" in result && "float_block_minutes" in data) {
    const lane = (key: "special" | "general", name: string) =>
      `${name}: ${result[`${key}_work_minutes`]} minutes of work, ${result[`${key}_blocks`]} float blocks in the allocation, ` +
      `${result[`${key}_uncovered_minutes`]} minutes uncovered.`;
    return [result.covered ? "The proposed allocation covers both lanes." : "The proposed allocation leaves work uncovered.",
      lane("special", first), lane("general", second),
      `Unassigned float blocks: ${result.spare_blocks}. Additional whole blocks required for full coverage: ${result.additional_blocks}. Each block is ${data.float_block_minutes} minutes.`].join("\n");
  }

  if ("a_rate_bp" in result && "min_n" in data) {
    const outcome = {
      advance: "Advance under the stated rule. Both the eligible sample minimum and the exact gain threshold are met.",
      hold: "Hold under the stated rule. Both groups meet the sample minimum, but the exact gain is below the threshold.",
      insufficient: "Insufficient eligible observations under the stated rule.",
    }[result.status];
    return [outcome, `${first}: ${result.a_n} eligible, rate ${field["result.a_rate_bp"]}.`,
      `${second}: ${result.b_n} eligible, rate ${field["result.b_rate_bp"]}.`,
      `B minus A: ${field["result.lift_bp"]}. The decision compares the original fractions against a threshold of ${field["input.min_lift_bp"]}, with at least ${data.min_n} eligible in each group. Rates and gain are rounded independently for display.`].join("\n");
  }
  throw Error("incompatible_calculation_family");
}

export function renderGroundedReply(text: string, input: WriterInput): string {
  assertUniqueJsonObjectMembers(text);
  const picked = selection.parse(JSON.parse(text));
  const [first, second] = roles[input.family];
  if (picked.firstLabel && picked.firstLabel.trim() === picked.secondLabel.trim()) throw Error("ambiguous_source_labels");
  const summary = decision(input, sourceLabel(picked.firstLabel, first, input.source), sourceLabel(picked.secondLabel, second, input.source));
  if ((picked.guidance === "unstated") !== (picked.passages.length === 0)) throw Error("missing_source_scope");
  if (picked.guidance === "unstated") return summary;
  const passages = sourcePassages(input.source);
  const numbers = new Set(picked.passages);
  if (numbers.size !== picked.passages.length || picked.passages.some(n => n > passages.length)) throw Error("invalid_source_passages");
  const excerpts = passages.filter((_p, index) => numbers.has(index + 1));
  const heading = picked.guidance === "ambiguous" ? "Source terms requiring clarification" : "Relevant source terms";
  return [summary, heading, ...excerpts].join("\n\n");
}
