import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { VERDICT_RECEIPT_CHECKED_KEYS, VERDICT_RECEIPT_KEYS } from "../../src/main/general-tasks/controller";

const cleanups: (() => void)[] = [];
afterEach(() => { for (const step of cleanups.splice(0).reverse()) step(); });
const SCRIPT = resolve(__dirname, "..", "..", "scripts", "registry-row.py");
const h = (n: string) => n.repeat(64);
/** Runs the registry writer; a refusal surfaces as a thrown error carrying the script's one-line reason. */
function run(args: string[]): Record<string, unknown> {
  return JSON.parse(execFileSync("python3", ["-I", SCRIPT, ...args], { cwd: resolve(__dirname, "..", ".."), encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }));
}
function file(name: string, text: string): string {
  const root = mkdtempSync(join(tmpdir(), "soar-registry-cloud-check-")); cleanups.push(() => rmSync(root, { recursive: true, force: true }));
  const path = join(root, name); writeFileSync(path, text); return path;
}
const receiptFile = (value: Record<string, unknown>) => file("verdict-receipt.json", `${JSON.stringify(value)}\n`);
/** A version 1 desktop verdict receipt, as tests/unit/registry-row-verdict.test.ts builds one. */
function receipt(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return { version: 1, taskId: "00000000-0000-4000-8000-000000000201", taskJobSha256: h("a"), date: "2026-11-07", profile: "heavy", thinking: "medium", maxOutputTokens: 16384, runStatus: "submitted", terminalCause: "submitted",
    modelCalls: 19, toolCalls: 19, wallSeconds: 493.3, inputTokens: 1200, outputTokens: 300, cachedTokens: 400, cacheWriteTokens: 0, lengthStops: 1, usd: 0, unknownDispatches: 0, retriedDispatches: 0, failedDispatches: 0,
    entailment: null, arm: "local-heavy", verdict: { decision: "accept", ownerMinutes: 8, interventions: 1, exportedThroughApp: true, recordedAt: "2026-11-07T09:00:00.000Z" }, cloudModel: null, cloudApi: null, ...overrides };
}
const CHECK = { model: "fixture-checker-model", calls: 2, outcome: "passed", override: null, usd: 0.0123 };
/** A cloud-checked task's receipt (VERDICT_RECEIPT_CHECKED_KEYS): version 3, a -checked arm and the check's own part. */
function checked(overrides: Record<string, unknown> = {}, check: Record<string, unknown> = {}): Record<string, unknown> {
  return receipt({ version: 3, arm: "local-heavy-checked", usd: 0.0123, cloudCheck: { ...CHECK, ...check }, ...overrides });
}
const without = (value: Record<string, unknown>, key: string) => Object.fromEntries(Object.entries(value).filter(([name]) => name !== key));
const operator = ["--id", "cct-20261107-deck-1", "--batch", "cloud-check-trial", "--task", "panel-00000001", "--family", "deck", "--exposure", "fresh", "--verdict-by", "owner",
  "--lesson", "owner accepted the checked deck"];
const proxyOperator = ["--id", "paj-20261107-document-review-1", "--batch", "proxy-real-jobs", "--task", "proxy-00000000", "--family", "document_review", "--exposure", "fresh",
  "--verdict-by", "proxy_agent", "--lesson", "persona=p-12abcdef source=98437aa2e9f0 build=owner-v0.2.1"];
function expectRefused(value: Record<string, unknown>, reason: RegExp): void {
  expect(() => run(["--verdict-file", receiptFile(value), ...operator]), JSON.stringify(value.cloudCheck ?? value.arm).slice(0, 120)).toThrow(reason);
}
/** Built at runtime so no e-mail-shaped literal sits in this file. */
const withUser = (user: string, rest: string) => [user, rest].join("@");

// Each test spawns python3 up to about 25 times (about 150 ms a spawn under the system interpreter, more under full-suite load).
describe("registry rows of cloud-checked desktop tasks", { timeout: 60_000 }, () => {
  it("rows a version 3 receipt under its -checked arm and keeps the check's model, calls, outcome, override and USD", () => {
    expect([...VERDICT_RECEIPT_CHECKED_KEYS]).toEqual([...VERDICT_RECEIPT_KEYS, "cloudCheck"]);
    expect(Object.keys(checked()).sort()).toEqual([...VERDICT_RECEIPT_CHECKED_KEYS].sort());
    const row = run(["--verdict-file", receiptFile(checked()), ...operator]);
    expect(row).toEqual({ id: "cct-20261107-deck-1", batch: "cloud-check-trial", task: "panel-00000001", family: "deck", exposure: "fresh", arm: "local-heavy-checked",
      date: "2026-11-07", git: row.git, taskJobSha256: h("a"), profile: "heavy", thinking: "medium", maxOutputTokens: 16384, runStatus: "submitted", terminalCause: "submitted",
      modelCalls: 19, toolCalls: 19, wallSeconds: 493.3, inputTokens: 1200, outputTokens: 300, cachedTokens: 400, cacheWriteTokens: 0, lengthStops: 1, usd: 0.0123, unknownDispatches: 0,
      retriedDispatches: 0, failedDispatches: 0, entailment: null, hostFlags: null, cloudModel: null, cloudApi: null, cloudCheck: CHECK, outcome: "accepted", criticalChecks: null,
      verdictBy: "owner", ownerMinutes: 8, interventions: 1, exportedThroughApp: true, verdictAt: "2026-11-07T09:00:00Z", lesson: "owner accepted the checked deck",
      gitSource: "row_written", gitDirty: null });
    const text = JSON.stringify(row);
    for (const absent of ["taskId", "00000000-0000-4000", "http", tmpdir(), "version", "transport"]) expect(text, absent).not.toContain(absent);
    // The operator may repeat the receipt's arm, never contradict it.
    expect(run(["--verdict-file", receiptFile(checked()), ...operator, "--arm", "local-heavy-checked"])).toMatchObject({ arm: "local-heavy-checked" });
    expect(() => run(["--verdict-file", receiptFile(checked()), ...operator, "--arm", "local-heavy"])).toThrow(/records arm 'local-heavy-checked'/u);
    // Every checked arm: either profile, consulted or not, and local research on the heavy profile.
    for (const [arm, profile] of [["local-standard-checked", "standard"], ["local-heavy-consulted-checked", "heavy"], ["local-standard-consulted-checked", "standard"],
      ["local-heavy-research-checked", "heavy"]]) {
      expect(run(["--verdict-file", receiptFile(checked({ arm, profile })), ...operator]), arm).toMatchObject({ arm, profile, cloudCheck: CHECK });
    }
  });

  it("rows a held checked task with its override, and a check that never sent, in every check state", () => {
    const held = checked({ runStatus: "incomplete", terminalCause: "held_unsupported", usd: 0.05,
      verdict: { decision: "reject", ownerMinutes: 12, interventions: 0, exportedThroughApp: true, recordedAt: "2026-11-07T10:00:00Z" } },
    { calls: 3, outcome: "held_unsupported", override: { count: 2, failingUnits: 3, state: "held_unsupported" }, usd: 0.05 });
    expect(run(["--verdict-file", receiptFile(held), ...operator])).toMatchObject({ runStatus: "incomplete", terminalCause: "held_unsupported", outcome: "rejected", usd: 0.05,
      cloudCheck: { model: "fixture-checker-model", calls: 3, outcome: "held_unsupported", override: { count: 2, failingUnits: 3, state: "held_unsupported" }, usd: 0.05 } });
    // An override may list no failing unit (an infrastructure hold), and a check may have made no call and cost nothing.
    const outcomes = ["not_checked", "passed", "failed", "held_unsupported", "check_unavailable", "check_refused", "check_too_large", "check_unreadable"];
    for (const outcome of outcomes) {
      const value = checked({ usd: 0 }, { calls: 0, outcome, usd: 0, override: { count: 1, failingUnits: 0, state: outcome } });
      expect(run(["--verdict-file", receiptFile(value), ...operator]), outcome).toMatchObject({ cloudCheck: { calls: 0, outcome, usd: 0, override: { count: 1, failingUnits: 0, state: outcome } } });
    }
    // Model names as providers write them, to 128 characters.
    for (const model of ["A", "org/model:tag-1.0", "m".repeat(128)]) expect(run(["--verdict-file", receiptFile(checked({}, { model })), ...operator]), model).toMatchObject({ cloudCheck: { model } });
  });

  it("refuses a -checked arm outside version 3, and a version 3 receipt outside a -checked arm or without its check", () => {
    const only = /a -checked receipt, and only one, is version 3/u;
    expectRefused(checked({ arm: "local-heavy" }), only);
    expectRefused(checked({ arm: "local-heavy-research" }), only);
    expectRefused(checked({ arm: "local-heavy-review1" }), only);
    expectRefused(receipt({ arm: "local-heavy-checked" }), only);
    expectRefused(receipt({ arm: "local-heavy-research-checked" }), only);
    expectRefused(receipt({ version: 2, arm: "local-heavy-checked", transport: "owner_waived" }), only);
    // A document review is never checked, and no other arm takes the suffix.
    for (const arm of ["local-heavy-review1-checked", "cloud-checked", "local-heavy-checked-consulted", "local-heavy-checked-checked", "local-standard-research-checked"]) {
      expectRefused(checked({ arm }), /arm is not local/u);
    }
    expectRefused(without(checked(), "cloudCheck"), /missing key 'cloudCheck'/u);
    expectRefused(receipt({ cloudCheck: CHECK }), /unknown key 'cloudCheck'/u);
    expectRefused(receipt({ version: 2, arm: "local-heavy-review1", transport: "owner_waived", cloudCheck: CHECK }), /unknown key 'cloudCheck'/u);
    expectRefused(checked({ transport: "owner_waived" }), /unknown key 'transport'/u);
    expectRefused(checked({ version: 4 }), /version is not 1, 2 or 3/u);
    // The receipt's own fields keep their rules: a checked task's run still has no cloud model of its own.
    expectRefused(checked({ cloudModel: "fixture-checker-model" }), /no cloud model/u);
  });

  it("refuses a check part with any key but model, calls, outcome, override and usd", () => {
    const keys = /cloudCheck carries other keys than model, calls, outcome, override and usd/u;
    for (const extra of [{ failingUnits: 2 }, { note: "free text from the checker" }, { deliverableSha256: h("b") }]) expectRefused(checked({}, extra), keys);
    for (const key of Object.keys(CHECK)) expectRefused(checked({ cloudCheck: without(CHECK, key) }), keys);
    for (const value of [null, [], "passed", 1]) expectRefused(checked({ cloudCheck: value }), keys);
  });

  it("refuses more than three calls, an unknown outcome, a model that is not a name, or negative USD", () => {
    for (const calls of [4, -1, 1.5, true, "2", null]) expectRefused(checked({}, { calls }), /cloudCheck calls is not a count of at most 3/u);
    for (const outcome of ["unknown", "PASSED", "held", "", null, 1, []]) expectRefused(checked({}, { outcome }), /cloudCheck outcome is not a check state/u);
    for (const model of ["", " model", "fixture checker", "-model", "model\n", "m".repeat(129), withUser("checker", "example.test"), ["https:", "", "api.example.test", "model"].join("/"), "org//model", null, 7]) {
      expectRefused(checked({}, { model }), /cloudCheck model is not a model name/u);
    }
    for (const usd of [-0.01, "0.01", null, true]) expectRefused(checked({}, { usd }), /cloudCheck usd is not a non-negative number/u);
  });

  it("refuses an override that is not null or a count of at least one, a count of failing units and a check state", () => {
    const override = { count: 1, failingUnits: 3, state: "held_unsupported" };
    for (const changes of [{ count: 0 }, { count: -1 }, { count: 1.5 }, { count: true }, { failingUnits: -1 }, { failingUnits: 2.5 }, { failingUnits: "3" }]) {
      expectRefused(checked({}, { override: { ...override, ...changes } }), /cloudCheck override count or failingUnits is not a count/u);
    }
    for (const value of [{ ...override, note: "x" }, without(override, "state"), without(override, "count"), [], "yes", true, 0]) {
      expectRefused(checked({}, { override: value }), /cloudCheck override is not null or count, failingUnits and state/u);
    }
    for (const state of ["bogus", "", null]) expectRefused(checked({}, { override: { ...override, state } }), /cloudCheck override state is not a check state/u);
  });

  it("holds a checked research arm to the heavy profile, as it holds the unchecked one", () => {
    expectRefused(receipt({ arm: "local-heavy-research", profile: "standard" }), /local-heavy-research receipt is not on the heavy profile/u);
    expectRefused(checked({ arm: "local-heavy-research-checked", profile: "standard" }), /is not on the heavy profile/u);
  });

  it("refuses a version 3 receipt on the E5 proxy path, whose counted jobs are local only, without echoing the check", () => {
    for (const value of [checked(), checked({ usd: 0 }, { calls: 0, outcome: "not_checked", usd: 0 })]) {
      const result = spawnSync("python3", ["-I", SCRIPT, "--verdict-file", receiptFile(value), ...proxyOperator], { encoding: "utf8" });
      expect(result.status).toBe(1); expect(result.stdout).toBe("");
      expect(result.stderr).toMatch(/a proxy verdict requires a submitted version 1 desktop task on the plain local Heavy route/u);
      expect(result.stderr).not.toContain("fixture-checker-model");
    }
    // A version 1 receipt carrying a check is refused there too, as any unknown key is.
    expect(() => run(["--verdict-file", receiptFile(receipt({ cloudCheck: CHECK })), ...proxyOperator])).toThrow(/unknown key in the proxy receipt/u);
    // The plain local Heavy receipt still rows there.
    expect(run(["--verdict-file", receiptFile(receipt()), ...proxyOperator])).toMatchObject({ verdictBy: "proxy_agent", arm: "local-heavy" });
  });

  it("keeps the check when a correction supersedes a checked row", () => {
    const original = run(["--verdict-file", receiptFile(checked({}, { override: { count: 1, failingUnits: 2, state: "failed" } })), ...operator]);
    const registry = file("registry.jsonl", `${JSON.stringify(original)}\n`);
    const corrected = run(["--supersedes", String(original.id), "--registry", registry, "--id", `${String(original.id)}-fix`, "--outcome", "rejected", "--verdict-by", "owner",
      "--owner-minutes", "9", "--interventions", "1", "--lesson", "owner corrected the verdict"]);
    expect(corrected).toMatchObject({ supersedes: original.id, outcome: "rejected", arm: "local-heavy-checked", cloudCheck: original.cloudCheck, usd: original.usd });
    expect(corrected.cloudCheck).toEqual({ ...CHECK, override: { count: 1, failingUnits: 2, state: "failed" } });
  });
});
