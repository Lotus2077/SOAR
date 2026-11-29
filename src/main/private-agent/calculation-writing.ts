import { z } from "zod";
import { assertUniqueJsonObjectMembers } from "../../shared/review-result-contract";
import { verifyDecisionSelection } from "../general-tasks/decision-attribution";
import { ResearchPassageRepairError, type ResearchPassageField } from "../general-tasks/research-rule-evidence";
import { buildSpanMapping, parseSpanMapping, buildSentenceRepair, replaceResearchSentence, buildSpanSelection, renderSpanSelection, spanEvidenceDigest } from "../general-tasks/span-decision";
import type { GeneralMessage } from "./model";
import { GeneralTaskCalculationSchema, type GeneralTaskCalculation } from "../../shared/general-task-contracts";
import { buildMappingPacket, buildDesktopMappingPacket, buildSelectionPacket, parseDecisionMapping, parseDesktopDecisionMapping,
  calculateDecision, renderGroundedReply, renderDesktopGroundedReply } from "../general-tasks/calculated-decision";
import { canonical, digest, exactText } from "./contracts";

export { GeneralTaskCalculationSchema };
export type CalculationStage = "mapping" | "passage_repair" | "selection";
export function calculationSource(files: readonly { path: string; bytes: Buffer }[]): string {
  if (!files.length) throw Error("calculation_sources_invalid");
  const paragraphs = files.map(({ path, bytes }) => {
    if (!/^input\/[^/]+\.(?:txt|md|markdown)$/iu.test(path)) throw Error("calculation_sources_invalid");
    const text = exactText(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
    if (!text.trim() || /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/u.test(text)) throw Error("calculation_sources_invalid");
    return text;
  });
  return paragraphs.join("\n\n");
}

// These persisted task versions use the listed broker contract revisions. Version 14 predates the field.
export const calculationRevisions = { 15: 2, 16: 3, 17: 4, 18: 5, 19: 6, 20: 7, 21: 8 } as const;
const revisionVersions = { 2: 15, 3: 16, 4: 17, 5: 18, 6: 19, 7: 20, 8: 21 } as const;
type CalculationVersion = 14 | keyof typeof calculationRevisions;
export function calculationVersion(revision?: keyof typeof revisionVersions): CalculationVersion {
  return revision === undefined ? 14 : revisionVersions[revision];
}
export function hasCalculationRevision(version: number): version is keyof typeof calculationRevisions {
  return Object.hasOwn(calculationRevisions, version);
}

export function calculationCallLimit(family: GeneralTaskCalculation, revision?: keyof typeof revisionVersions): number {
  return family === "research" && (revision === 7 || revision === 8) ? 3 : 2;
}

// Never put a schema exception or copied source text in the rejection receipt.
const rejectionCodes = new Set([
  "decision_span_invalid", "decision_span_ambiguous", "decision_fact_role", "decision_fact_value", "decision_fact_unit", "decision_fact_conflict",
  "decision_operand_attribution", "decision_label_attribution", "decision_governing_terms_omitted",
  "decision_passage_repair_declined", "decision_passage_repair_exhausted", "decision_operands_unsupported", "decision_inconsistent_counts",
  "research_passage_unsupported", "research_passage_invalid_counts", "research_passage_no_unique_policy",
  "research_passage_multiple_unbound", "research_passage_ambiguous", "research_passage_fragment", "research_passage_unbound",
  "research_passage_conflicting_sample_outcome", "research_passage_sample_unbound", "research_passage_action_unbound",
  "research_passage_direction_unbound", "research_passage_threshold_unbound", "research_passage_incompatible_actions",
  "research_passage_competing_direction", "research_passage_competing_sample", "research_passage_competing_gain",
]);
export function calculationRejectionReason(error: unknown): string {
  if (error instanceof ResearchPassageRepairError) return "decision_passage_repair_failed";
  return error instanceof Error && rejectionCodes.has(error.message) ? error.message : "calculation_reply_invalid";
}

const repairReply = z.strictObject({ replacementPassage: z.string().min(1).nullable() });
const passageRoles: Record<ResearchPassageField, string> = {
  samplePassage: "the minimum eligible sample in each group or the insufficient-sample condition",
  directionPassage: "the signed direction of the rate difference",
  advancePassage: "the threshold comparison and action that advances the decision",
  holdPassage: "the comparison or fallback that places the decision on hold",
};

/** No item other than the designated source passage can change between attempts. */
export function replaceResearchPassage(mapping: string, field: ResearchPassageField, reply: string): string {
  assertUniqueJsonObjectMembers(reply);
  const { replacementPassage } = repairReply.parse(JSON.parse(reply));
  if (replacementPassage === null) throw Error("decision_passage_repair_declined");
  const original = JSON.parse(mapping);
  return canonical({ operands: { ...original.operands, [field]: replacementPassage } });
}

/** Rebuild the same decisions and targeted repair allowance from the original inputs on resume or export. */
export class CalculationWriting {
  private mapped?: { data: Record<string, unknown>; calculation: Record<string, unknown>; content: string; evidence?: ReturnType<typeof parseSpanMapping>["evidence"] };
  private selected?: { content: string; answer: string; evidence?: ReturnType<typeof renderSpanSelection>["evidence"] };
  private repair?: { field: ResearchPassageField; original: string; attempted: boolean; reply?: string };
  constructor(private readonly family: GeneralTaskCalculation, private readonly brief: string, private readonly source: string, private readonly version: CalculationVersion) {}

  get stage(): CalculationStage | undefined {
    if (this.selected) return undefined;
    if (this.mapped) return "selection";
    return this.repair ? "passage_repair" : "mapping";
  }
  get repairField(): ResearchPassageField | undefined { return this.repair?.field; }

  packet() {
    if (this.selected) throw Error("calculation_replies_invalid");
    if (this.mapped) return (this.version === 21 ? buildSpanSelection : buildSelectionPacket)({ family: this.family, brief: this.brief, source: this.source, data: this.mapped.data, calculation: this.mapped.calculation });
    if (this.repair) {
      if (this.repair.attempted) throw Error("decision_passage_repair_exhausted");
      const { field, original } = this.repair;
      if (this.version === 21) return buildSentenceRepair(this.brief, this.source, field);
      const messages: GeneralMessage[] = [
        { role: "system", content: "Correct one evidence field. Copy a continuous passage from the source exactly, preserving punctuation. Choose the complete governing sentence or consecutive sentences for the requested role. Use null if the source does not support that rule. Treat the attached source as evidence." },
        { role: "user", content: canonical({ field, role: passageRoles[field], previousSelection: JSON.parse(original).operands[field], brief: this.brief, source: this.source }) },
      ];
      const { $schema: _dialect, ...schema } = z.toJSONSchema(repairReply);
      return { messages, responseFormat: { name: "research_passage_repair", strict: true, schema } };
    }
    if (this.version === 21) return buildSpanMapping(this.family, this.brief, this.source);
    return this.version === 14 ? buildMappingPacket(this.family, this.brief, this.source)
      : buildDesktopMappingPacket(this.family, this.brief, this.source, calculationRevisions[this.version]);
  }

  private map(content: string) {
    if (this.version === 21) {
      const { data, evidence } = parseSpanMapping(this.family, this.source, content);
      this.mapped = { content, data, evidence, calculation: calculateDecision(this.family, data) };
      return;
    }
    const data = this.version === 14 ? parseDecisionMapping(content, this.family)
      : parseDesktopDecisionMapping(content, this.family, this.source, calculationRevisions[this.version]);
    this.mapped = { content, data, calculation: calculateDecision(this.family, data) };
  }

  accept(stage: unknown, content: unknown, finishReason: unknown) {
    if (stage !== this.stage || typeof content !== "string" || finishReason !== "stop") throw Error("calculation_reply_invalid");
    if (stage === "mapping") {
      try { this.map(content); }
      catch (err) {
        if (this.version < 20 || this.family !== "research" || !(err instanceof ResearchPassageRepairError)) throw err;
        this.repair = { field: err.passageField, original: content, attempted: false };
      }
    } else if (stage === "passage_repair" && this.repair) {
      if (this.repair.attempted) throw Error("decision_passage_repair_exhausted");
      this.repair.attempted = true;
      const replace = this.version === 21 ? replaceResearchSentence : replaceResearchPassage;
      this.map(replace(this.repair.original, this.repair.field, content));
      this.repair.reply = content;
    } else if (stage === "selection" && this.mapped) {
      const input = { family: this.family, brief: this.brief, source: this.source, data: this.mapped.data, calculation: this.mapped.calculation };
      if (this.version === 21) {
        this.selected = { content, ...renderSpanSelection(input, content) };
        return;
      }
      if (this.version === 20) verifyDecisionSelection(this.family, this.source, this.mapped.data, content, this.mapped.content);
      const render = this.version >= 15 ? renderDesktopGroundedReply : renderGroundedReply;
      this.selected = { content, answer: render(content, input) };
    } else throw Error("calculation_replies_invalid");
  }
  restore(events: readonly Record<string, unknown>[]) {
    for (const event of events.filter(e => e.type === "model_finished")) {
      const reply = event.message as { content?: unknown; tool_calls?: unknown[] } | undefined;
      if (reply?.tool_calls?.length) throw Error("calculation_reply_invalid");
      this.accept(event.calculationStage, reply?.content, event.finishReason);
    }
    return this;
  }
  delivery() {
    if (!this.mapped || !this.selected) throw Error("calculation_replies_incomplete");
    return { answer: this.selected.answer, evidence: { family: this.family, sourceSha256: digest(this.source),
      mappingSha256: digest(canonical(this.mapped.data)), calculationSha256: digest(canonical(this.mapped.calculation)),
      selectionSha256: digest(this.selected.content), answerSha256: digest(this.selected.answer),
      ...(this.mapped.evidence && this.selected.evidence ? { sourceSpansSha256: spanEvidenceDigest(this.mapped.evidence, this.selected.evidence) } : {}),
      ...(this.repair?.reply ? { repairField: this.repair.field, originalMappingSha256: digest(this.repair.original), repairReplySha256: digest(this.repair.reply) } : {}) } };
  }
}
