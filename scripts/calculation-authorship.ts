/** Controlled local fixture. These authoring and rendering contracts have no desktop release authority. */
import { z } from "zod";
import { canonical } from "../src/main/private-agent/contracts";
import { assertUniqueJsonObjectMembers } from "../src/shared/review-result-contract";
import { jsonSchemaResponseFormat, vllmCacheSalt } from "../src/main/private-agent/model";

import { operands, outputs, type Family } from "../src/main/general-tasks/calculation-values";
export { calculationFields, type Family } from "../src/main/general-tasks/calculation-values";

const writer = z.strictObject({ template: z.string().min(1).max(10000) });
const program = z.strictObject({ code: z.string().min(1).max(32000) });

export function parseCalculationReply(text: string, stage: "code" | "map" | "reason" | "write", family: Family) {
  assertUniqueJsonObjectMembers(text);
  const schema = { code: program, map: operands[family], reason: outputs[family], write: writer }[stage];
  return schema.parse(JSON.parse(text));
}
export function calculationBody(model: string, id: string, stage: "code" | "map" | "reason" | "write", family: Family,
  system: string, user: string, constrainedCode = false) {
  const schema = { code: program, map: operands[family], reason: outputs[family], write: writer }[stage];
  const { $schema: _dialect, ...generated } = z.toJSONSchema(schema);
  const json = stage === "code" ? { type: "object", properties: { code: { type: "string" } },
    required: ["code"], additionalProperties: false } : generated;
  return canonical({ model, messages: [{ role: "system", content: system }, { role: "user", content: user }],
    max_tokens: 8192, reasoning_effort: "medium", chat_template_kwargs: { enable_thinking: true, preserve_thinking: false },
    stream: true, stream_options: { include_usage: true }, cache_salt: vllmCacheSalt(id),
    ...(stage === "code" && !constrainedCode ? {} : { response_format: jsonSchemaResponseFormat({ name: stage, schema: json, strict: true }) }) });
}

export function renderCalculationAnswer(template: string, fields: Record<string, string>) {
  const used = new Set<string>();
  const text = template.replace(/\{\{\s*([\w.]+)\s*\}\}/gu, (_token, name: string) => {
    if (!Object.hasOwn(fields, name)) throw Error("unknown_calculation_field");
    used.add(name);
    return fields[name];
  });
  if (text.includes("{{") || text.includes("}}") || ![...used].some(key => key.startsWith("result."))) throw Error("unbound_template");
  return { text, used: [...used] };
}
