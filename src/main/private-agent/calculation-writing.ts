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

/** Only two broker replies can advance this job. Rebuild the same state from the original inputs on resume or export. */
export class CalculationWriting {
  private mapped?: { data: Record<string, unknown>; calculation: Record<string, unknown> };
  private selected?: { content: string; answer: string };
  constructor(private readonly family: GeneralTaskCalculation, private readonly brief: string, private readonly source: string, private readonly version: 14 | 15 | 16 | 17) {}

  private get revision(): 2 | 3 | 4 { return this.version === 17 ? 4 : this.version === 16 ? 3 : 2; }

  get stage(): CalculationStage | undefined { return this.selected ? undefined : this.mapped ? "selection" : "mapping"; }
  packet() {
    if (this.selected) throw Error("calculation_replies_invalid");
    if (this.mapped) return buildSelectionPacket({ family: this.family, brief: this.brief, source: this.source, ...this.mapped });
    return this.version === 14 ? buildMappingPacket(this.family, this.brief, this.source)
      : buildDesktopMappingPacket(this.family, this.brief, this.source, this.revision);
  }
  accept(stage: unknown, content: unknown, finishReason: unknown) {
    if (stage !== this.stage || typeof content !== "string" || finishReason !== "stop") throw Error("calculation_reply_invalid");
    if (stage === "mapping") {
      const data = this.version >= 15 ? parseDesktopDecisionMapping(content, this.family, this.source, this.revision) : parseDecisionMapping(content, this.family);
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
