import { z } from "zod";

export type Family = "purchasing" | "staffing" | "research";
const integer = z.number().int().safe();
const amount = integer.nonnegative();
const quote = z.strictObject({ pack_units: amount.positive(), pack_price_cents: amount, setup_cents: amount,
  freight_cents: amount, refundable_deposit_cents: amount, upfront_bps: amount.max(10000) });
export const operands = {
  purchasing: z.strictObject({ units: amount.positive(), expense_cap_cents: amount, cash_cap_cents: amount, a: quote, b: quote }),
  staffing: z.strictObject({ special_jobs: amount, special_minutes_each: amount, general_jobs: amount, general_minutes_each: amount,
    special_available_minutes: amount, general_available_minutes: amount, float_blocks_available: amount, float_block_minutes: amount.positive() }),
  research: z.strictObject({ a_total: amount, a_excluded: amount, a_success: amount, b_total: amount, b_excluded: amount,
    b_success: amount, min_n: amount.positive(), min_lift_bp: amount }),
};
export const outputs = {
  purchasing: z.strictObject({ a_packs: amount, b_packs: amount, a_expense_cents: amount, b_expense_cents: amount,
    a_due_cents: amount, b_due_cents: amount, choice: z.enum(["A", "B"]).nullable(), pay_cents: amount.nullable() }),
  staffing: z.strictObject({ special_work_minutes: amount, general_work_minutes: amount, special_blocks: amount, general_blocks: amount,
    special_uncovered_minutes: amount, general_uncovered_minutes: amount, spare_blocks: amount, additional_blocks: amount, covered: z.boolean() }),
  research: z.strictObject({ a_n: amount, b_n: amount, a_rate_bp: amount.nullable(), b_rate_bp: amount.nullable(),
    lift_bp: integer.nullable(), status: z.enum(["insufficient", "advance", "hold"]) }),
};

function display(key: string, value: unknown): string {
  if (value === null) return "not applicable";
  if (typeof value !== "number") return String(value);
  const minor = BigInt(Math.abs(value));
  const scaled = (minor / 100n).toString() + "." + (minor % 100n).toString().padStart(2, "0");
  if (key.endsWith("_cents")) return (value < 0 ? "-$" : "$") + scaled;
  if (key.endsWith("lift_bp")) return (value < 0 ? "-" : value > 0 ? "+" : "") + scaled + " percentage points";
  if (key.endsWith("_bp") || key.endsWith("_bps")) return scaled + "%";
  return String(value);
}
export function calculationFields(mapping: Record<string, unknown>, result: Record<string, unknown>) {
  const fields: Record<string, string> = {};
  const visit = (prefix: string, values: Record<string, unknown>) => {
    for (const [key, value] of Object.entries(values)) {
      const name = prefix + "." + key;
      if (value !== null && typeof value === "object") visit(name, value as Record<string, unknown>);
      else fields[name] = display(key, value);
    }
  };
  visit("input", mapping);
  visit("result", result);
  return fields;
}
