import { GeneralTaskCalculationSchema, type GeneralTaskCalculation } from "../../shared/general-task-contracts";
import { buildMappingPacket, buildDesktopMappingPacket, buildSelectionPacket, parseDecisionMapping, parseDesktopDecisionMapping,
  calculateDecision, renderGroundedReply, renderDesktopGroundedReply } from "../general-tasks/calculated-decision";
import { canonical, digest, exactText } from "./contracts";

export { GeneralTaskCalculationSchema };
export type CalculationStage = "mapping" | "selection";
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
export const calculationRevisions = { 15: 2, 16: 3, 17: 4, 18: 5, 19: 6 } as const;
const revisionVersions = { 2: 15, 3: 16, 4: 17, 5: 18, 6: 19 } as const;
type CalculationVersion = 14 | keyof typeof calculationRevisions;
export function calculationVersion(revision?: keyof typeof revisionVersions): CalculationVersion {
  return revision === undefined ? 14 : revisionVersions[revision];
}
export function hasCalculationRevision(version: number): version is keyof typeof calculationRevisions {
  return Object.hasOwn(calculationRevisions, version);
}

/** Only two broker replies can advance this job. Rebuild the same state from the original inputs on resume or export. */
export class CalculationWriting {
  private mapped?: { data: Record<string, unknown>; calculation: Record<string, unknown> };
  private selected?: { content: string; answer: string };
  constructor(private readonly family: GeneralTaskCalculation, private readonly brief: string, private readonly source: string, private readonly version: CalculationVersion) {}

  get stage(): CalculationStage | undefined { return this.selected ? undefined : this.mapped ? "selection" : "mapping"; }
  packet() {
    if (this.selected) throw Error("calculation_replies_invalid");
    if (this.mapped) return buildSelectionPacket({ family: this.family, brief: this.brief, source: this.source, ...this.mapped });
    return this.version === 14 ? buildMappingPacket(this.family, this.brief, this.source)
      : buildDesktopMappingPacket(this.family, this.brief, this.source, calculationRevisions[this.version]);
  }
  accept(stage: unknown, content: unknown, finishReason: unknown) {
    if (stage !== this.stage || typeof content !== "string" || finishReason !== "stop") throw Error("calculation_reply_invalid");
    if (stage === "mapping") {
      const data = this.version === 14 ? parseDecisionMapping(content, this.family)
        : parseDesktopDecisionMapping(content, this.family, this.source, calculationRevisions[this.version]);
      this.mapped = { data, calculation: calculateDecision(this.family, data) };
    } else if (stage === "selection" && this.mapped) {
      const render = this.version >= 15 ? renderDesktopGroundedReply : renderGroundedReply;
      this.selected = { content, answer: render(content, { family: this.family, brief: this.brief, source: this.source, ...this.mapped }) };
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
      selectionSha256: digest(this.selected.content), answerSha256: digest(this.selected.answer) } };
  }
}
