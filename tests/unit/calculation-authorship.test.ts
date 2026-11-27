import { describe, expect, it } from "vitest";
import { calculationBody, calculationFields, parseCalculationReply, renderCalculationAnswer } from "../../scripts/calculation-authorship";

describe("matched calculation authorship fixture", () => {
  it("preserves source bytes and uses the same code schema as the tool-free consultant", () => {
    expect(parseCalculationReply('{"code":"def calculate(data): return {}\\n"}', "code", "research"))
      .toEqual({ code: "def calculate(data): return {}\n" });
    const wire = JSON.parse(calculationBody("owned", "code-p", "code", "purchasing", "system", "generic", true));
    expect(wire.response_format.json_schema.schema).toEqual({ type: "object", properties: { code: { type: "string" } },
      required: ["code"], additionalProperties: false });
    expect(wire.messages.at(-1).content).toBe("generic");
  });
  it("renders typed amounts and rate differences from the named fields and rejects unknown fields", () => {
    const fields = calculationFields({ a: { upfront_bps: 1250 } }, { a_rate_bp: 1250, lift_bp: -9, pay_cents: 12345 });
    expect(renderCalculationAnswer("Pay {{result.pay_cents}}. Rate {{result.a_rate_bp}}, gain {{result.lift_bp}}. Upfront {{input.a.upfront_bps}}.", fields).text)
      .toBe("Pay $123.45. Rate 12.50%, gain -0.09 percentage points. Upfront 12.50%.");
    expect(() => renderCalculationAnswer("Pay {{result.unknown}}", fields)).toThrow("unknown_calculation_field");
    expect(() => renderCalculationAnswer("Done.", fields)).toThrow("unbound_template");
    expect(() => parseCalculationReply('{"a_n":true,"b_n":1,"a_rate_bp":0,"b_rate_bp":0,"lift_bp":0,"status":"hold"}', "reason", "research")).toThrow();
  });
});
