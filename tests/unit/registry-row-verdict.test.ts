import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

const cleanups: (() => void)[] = [];
afterEach(() => { for (const step of cleanups.splice(0).reverse()) step(); });
const SCRIPT = resolve(__dirname, "..", "..", "scripts", "registry-row.py");
/** The commit a row is written at, in the registry's 12-hex form. */
const WRITTEN = execFileSync("git", ["rev-parse", "HEAD"], { cwd: resolve(__dirname, "..", ".."), encoding: "utf8" }).trim().slice(0, 12);
const h = (n: string) => n.repeat(64);
const UTC = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/u;
/** Runs the registry writer; a refusal surfaces as a thrown error carrying the script's one-line reason. */
function run(args: string[]): Record<string, unknown> {
  return JSON.parse(execFileSync("python3", ["-I", SCRIPT, ...args], { cwd: resolve(__dirname, "..", ".."), encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }));
}
function registry(rows: Record<string, unknown>[]): { root: string; path: string } {
  const root = mkdtempSync(join(tmpdir(), "soar-registry-verdict-")); cleanups.push(() => rmSync(root, { recursive: true, force: true }));
  const path = join(root, "registry.jsonl"); writeFileSync(path, rows.map(row => `${JSON.stringify(row)}\n`).join(""));
  return { root, path };
}
/** A harness row as the writer emits one today, with the fields a verdict must never touch. */
const original = { id: "p9-r1-local-heavy", arm: "local-heavy", batch: "phase9", task: "r1", family: "research", exposure: "fresh", date: "2026-10-30", git: "abcdefabcdef", profile: "heavy", thinking: "medium", maxOutputTokens: 16384,
  taskJobSha256: h("1"), runStatus: "submitted", terminalCause: "independent_acceptance_pending", modelCalls: 12, toolCalls: 11, wallSeconds: 321.5, inputTokens: 123456, outputTokens: 7890, cachedTokens: 1000, cacheWriteTokens: 20, lengthStops: 1, usd: 0.25,
  unknownDispatches: 0, retriedDispatches: 1, failedDispatches: 0, cloudModel: "claude-sonnet-5-5", cloudApi: "anthropic_messages", pipeline: "research", pipelinePlanner: "cloud",
  entailment: { counts: { supported: 20, partial: 1, unsupported: 0, contradicted: 0, not_judged: 0 }, entailmentCalls: 21, truncated: false, supportRate: 0.952 },
  loop: { version: 1, rule: 1, samples: 2, repaired: false, selected: "a", step: "submitted" }, outcome: "incomplete", criticalChecks: "5/7", verdictBy: "none", ownerMinutes: null, interventions: 0, lesson: "blind proxy grade pending" };
const superseded = { ...original, id: "p9-r2-old", task: "r2", lesson: "first version" };
const correction = { ...superseded, id: "p9-r2-old-fix", supersedes: "p9-r2-old", lesson: "metric correction" };
const owner = ["--outcome", "accepted", "--verdict-by", "owner", "--owner-minutes", "8", "--interventions", "1", "--lesson", "accepted after one edit pass"];
/** The desktop verdict receipt exactly as the app exports it (src/main/general-tasks/controller.ts, VERDICT_RECEIPT_KEYS). */
function receipt(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return { version: 1, taskId: "00000000-0000-4000-8000-000000000201", taskJobSha256: h("a"), date: "2026-11-07", profile: "heavy", thinking: "medium", maxOutputTokens: 16384, runStatus: "submitted", terminalCause: "submitted",
    modelCalls: 19, toolCalls: 19, wallSeconds: 493.3, inputTokens: 1200, outputTokens: 300, cachedTokens: 400, cacheWriteTokens: 0, lengthStops: 1, usd: 0, unknownDispatches: 0, retriedDispatches: 0, failedDispatches: 0,
    entailment: null, arm: "local-heavy", verdict: { decision: "accept", ownerMinutes: 8, interventions: 1, exportedThroughApp: true, recordedAt: "2026-11-07T09:00:00.000Z" }, cloudModel: null, cloudApi: null, ...overrides };
}
function receiptFile(value: Record<string, unknown>): string {
  const root = mkdtempSync(join(tmpdir(), "soar-receipt-")); cleanups.push(() => rmSync(root, { recursive: true, force: true }));
  const path = join(root, "verdict-receipt.json"); writeFileSync(path, `${JSON.stringify(value)}\n`); return path;
}
const operator = ["--id", "oaj-20261107-document-review-1", "--batch", "owner-real-jobs", "--task", "owner-00000000", "--family", "document_review", "--exposure", "fresh", "--verdict-by", "owner", "--lesson", "owner accepted with one edit pass"];

// Each test spawns python3 up to about 24 times; under the system interpreter (about 150 ms a spawn) and full-suite load the default 5 s is too short.
describe("registry verdict rows", { timeout: 30_000 }, () => {
  it("supersedes a row by copying its measurements verbatim and changing only the verdict fields", () => {
    const { path } = registry([original, superseded, correction]);
    const row = run(["--supersedes", original.id, "--registry", path, "--id", "p9-r1-local-heavy-owner", ...owner]);
    const changed = new Set(["id", "supersedes", "outcome", "verdictBy", "ownerMinutes", "interventions", "lesson", "verdictAt", "git", "gitSource", "gitDirty"]);
    for (const [key, value] of Object.entries(original)) if (!changed.has(key)) expect(row[key], key).toEqual(value);
    expect(row).toMatchObject({ id: "p9-r1-local-heavy-owner", supersedes: original.id, outcome: "accepted", verdictBy: "owner", ownerMinutes: 8, interventions: 1, lesson: "accepted after one edit pass" });
    expect(row.verdictAt).toMatch(UTC); expect(row.git).toMatch(/^[a-f0-9]{12}$/u); expect(row.git).not.toBe(original.git);
    // Backlog item 11, part 2: the original records no run-sourced commit, so the copy takes the writing commit, labelled.
    expect(row).toMatchObject({ gitSource: "row_written", gitDirty: null });
    expect(Object.keys(row).sort()).toEqual([...Object.keys(original), "supersedes", "verdictAt", "gitSource", "gitDirty"].sort());
    // A row whose commit came from its run keeps that commit, its source and its tree state: the copy repeats the run's measurements.
    const ran = { ...original, id: "p9-r3-ran", task: "r3", git: "0123456789ab", gitSource: "run", gitDirty: false };
    const differed = { ...original, id: "p9-r4-loop", task: "r4", git: "ba9876543210", gitSource: "runs_differ", gitDirty: null };
    const written = { ...original, id: "p9-r5-written", task: "r5", git: "abcdefabcdef", gitSource: "row_written", gitDirty: null };
    const { path: withProvenance } = registry([ran, differed, written]);
    expect(run(["--supersedes", ran.id, "--registry", withProvenance, "--id", "r3-owner", ...owner])).toMatchObject({ git: "0123456789ab", gitSource: "run", gitDirty: false, supersedes: ran.id });
    expect(run(["--supersedes", differed.id, "--registry", withProvenance, "--id", "r4-owner", ...owner])).toMatchObject({ git: "ba9876543210", gitSource: "runs_differ", gitDirty: null });
    expect(run(["--supersedes", written.id, "--registry", withProvenance, "--id", "r5-owner", ...owner])).toMatchObject({ git: WRITTEN, gitSource: "row_written", gitDirty: null });
    // A copied provenance that is not well formed is never kept: a non-hex commit, or `run` without a boolean tree state.
    for (const bad of [{ ...ran, git: "not-a-commit" }, { ...ran, gitDirty: null }, { ...ran, gitDirty: "false" }, { ...ran, gitSource: "copied" }]) {
      const { path: forged } = registry([bad]);
      expect(run(["--supersedes", ran.id, "--registry", forged, "--id", "r3-forged", ...owner]), JSON.stringify(bad)).toMatchObject({ git: WRITTEN, gitSource: "row_written", gitDirty: null });
    }
    // The verdict time may be declared; it is normalised to the Z form and must be UTC.
    expect(run(["--supersedes", original.id, "--registry", path, "--id", "x", ...owner, "--verdict-at", "2026-11-07T10:00:00+00:00"]).verdictAt).toBe("2026-11-07T10:00:00Z");
    expect(() => run(["--supersedes", original.id, "--registry", path, "--id", "x", ...owner, "--verdict-at", "2026-11-07T10:00:00"])).toThrow(/UTC offset/u);
    expect(() => run(["--supersedes", original.id, "--registry", path, "--id", "x", ...owner, "--verdict-at", "yesterday"])).toThrow(/ISO 8601/u);
    // Re-declared enums override the copy; a non-owner verdict keeps null minutes and zero interventions.
    const relabelled = run(["--supersedes", original.id, "--registry", path, "--id", "y", "--family", "document_review", "--outcome", "rejected", "--verdict-by", "agent_diagnostic", "--lesson", "l"]);
    expect(relabelled).toMatchObject({ family: "document_review", outcome: "rejected", verdictBy: "agent_diagnostic", ownerMinutes: null, interventions: 0, criticalChecks: "5/7", usd: 0.25 });
  });

  it("refuses an unknown or already superseded id, a reused id, owner verdicts without effort, and verdictBy values outside the enum", () => {
    const { path } = registry([original, superseded, correction]);
    expect(() => run(["--supersedes", "missing", "--registry", path, "--id", "x", ...owner])).toThrow(/no registry row has id 'missing'/u);
    expect(() => run(["--supersedes", superseded.id, "--registry", path, "--id", "x", ...owner])).toThrow(/already superseded by 'p9-r2-old-fix'/u);
    expect(() => run(["--supersedes", original.id, "--registry", path, "--id", correction.id, ...owner])).toThrow(/already exists/u);
    expect(() => run(["--supersedes", original.id, "--registry", join(path, "missing"), "--id", "x", ...owner])).toThrow(/cannot read the registry/u);
    const base = ["--supersedes", original.id, "--registry", path, "--id", "x", "--outcome", "accepted", "--lesson", "l"];
    expect(() => run([...base, "--verdict-by", "owner", "--interventions", "1"])).toThrow(/requires --owner-minutes and --interventions/u);
    expect(() => run([...base, "--verdict-by", "owner", "--owner-minutes", "8"])).toThrow(/requires --owner-minutes and --interventions/u);
    expect(() => run([...base, "--verdict-by", "owner", "--owner-minutes", "nan", "--interventions", "1"])).toThrow(/finite/u);
    expect(() => run([...base, "--verdict-by", "owner", "--owner-minutes", "-1", "--interventions", "1"])).toThrow(/at least 0/u);
    expect(() => run([...base, "--verdict-by", "owner", "--owner-minutes", "8", "--interventions", "-1"])).toThrow(/at least 0/u);
    expect(() => run([...base, "--verdict-by", "owner", "--owner-minutes", "8", "--interventions", "1.5"])).toThrow();
    expect(() => run([...base, "--verdict-by", "none", "--owner-minutes", "8"])).toThrow(/owner effort/u);
    for (const legacy of ["host_gate", "qualified_checker", "agent_diagnostic_blind", "claude-fable-5-1 host checks; owner verdict pending"])
      expect(() => run([...base, "--verdict-by", legacy])).toThrow(/invalid --verdict-by/u);
    expect(() => run([...base, "--verdict-by", "none", "--exposure", "seen"])).toThrow(/invalid --exposure/u);
    expect(() => run(["--supersedes", original.id, "--registry", path, "--id", "x", "--verdict-by", "none", "--lesson", "l"])).toThrow(/missing --outcome/u);
    // Exactly one source: --supersedes excludes every other source, and a new row still needs its enums.
    for (const other of [["--run-dir", "/nonexistent"], ["--loop-dir", "/nonexistent"], ["--verdict-file", "/nonexistent"]])
      expect(() => run(["--supersedes", original.id, "--registry", path, "--id", "x", ...owner, ...other])).toThrow(/exactly one/u);
    expect(() => run(["--verdict-file", "/nonexistent", "--run-dir", "/nonexistent", ...operator])).toThrow(/exactly one/u);
    expect(() => run(["--verdict-file", "/nonexistent", "--loop-dir", "/nonexistent", ...operator])).toThrow(/exactly one/u);
    expect(() => run(["--run-dir", "/nonexistent", "--id", "x", "--verdict-by", "none", "--lesson", "l", "--outcome", "accepted"])).toThrow(/missing --batch, --task, --family, --exposure, --arm/u);
  });

  it("rows a desktop verdict receipt as an owner row with the operator's enums and the receipt's measurements, effort and time", () => {
    const path = receiptFile(receipt());
    const row = run(["--verdict-file", path, ...operator, "--critical-checks", "1/1"]);
    expect(row).toEqual({ id: "oaj-20261107-document-review-1", batch: "owner-real-jobs", task: "owner-00000000", family: "document_review", exposure: "fresh", arm: "local-heavy",
      date: "2026-11-07", git: row.git, taskJobSha256: h("a"), profile: "heavy", thinking: "medium", maxOutputTokens: 16384, runStatus: "submitted", terminalCause: "submitted",
      modelCalls: 19, toolCalls: 19, wallSeconds: 493.3, inputTokens: 1200, outputTokens: 300, cachedTokens: 400, cacheWriteTokens: 0, lengthStops: 1, usd: 0, unknownDispatches: 0, retriedDispatches: 0, failedDispatches: 0,
      entailment: null, hostFlags: null, cloudModel: null, cloudApi: null, outcome: "accepted", criticalChecks: "1/1", verdictBy: "owner", ownerMinutes: 8, interventions: 1, exportedThroughApp: true, verdictAt: "2026-11-07T09:00:00Z",
      lesson: "owner accepted with one edit pass", gitSource: "row_written", gitDirty: null });
    expect(row.git).toMatch(/^[a-f0-9]{12}$/u);
    const text = JSON.stringify(row);
    expect(text).not.toContain("taskId"); expect(text).not.toContain("00000000-0000-4000"); expect(text).not.toContain("http"); expect(text).not.toContain(tmpdir());
    // A rejection rows as rejected; the receipt's values may be repeated on the command line, never contradicted.
    const rejected = receiptFile(receipt({ verdict: { decision: "reject", ownerMinutes: 30, interventions: 2, exportedThroughApp: false, recordedAt: "2026-11-07T09:30:00Z" },
      entailment: { counts: { supported: 3, partial: 1, unsupported: 0, contradicted: 0, not_judged: 1 }, entailmentCalls: 4, truncated: true, supportRate: 0.75 }, arm: "local-standard-consulted", usd: 0.0312 }));
    expect(run(["--verdict-file", rejected, ...operator, "--outcome", "rejected", "--owner-minutes", "30", "--interventions", "2", "--arm", "local-standard-consulted", "--verdict-at", "2026-11-07T09:30:00+00:00"]))
      .toMatchObject({ outcome: "rejected", ownerMinutes: 30, interventions: 2, exportedThroughApp: false, arm: "local-standard-consulted", usd: 0.0312, verdictAt: "2026-11-07T09:30:00Z", criticalChecks: null,
        entailment: { counts: { supported: 3, partial: 1, unsupported: 0, contradicted: 0, not_judged: 1 }, entailmentCalls: 4, truncated: true, supportRate: 0.75 } });
    expect(() => run(["--verdict-file", rejected, ...operator, "--outcome", "accepted"])).toThrow(/records outcome 'rejected'/u);
    expect(() => run(["--verdict-file", rejected, ...operator, "--owner-minutes", "8"])).toThrow(/records ownerMinutes 30/u);
    expect(() => run(["--verdict-file", rejected, ...operator, "--interventions", "1"])).toThrow(/records interventions 2/u);
    expect(() => run(["--verdict-file", rejected, ...operator, "--arm", "local-heavy"])).toThrow(/records arm 'local-standard-consulted'/u);
    expect(() => run(["--verdict-file", rejected, ...operator, "--verdict-at", "2026-11-07T10:00:00Z"])).toThrow(/records verdictAt/u);
    // An ordinary receipt requires owner attribution and the operator's enums.
    expect(() => run(["--verdict-file", path, ...operator.map(value => value === "owner" ? "none" : value)])).toThrow(/give --verdict-by owner/u);
    expect(() => run(["--verdict-file", path, "--id", "x", "--verdict-by", "owner", "--lesson", "l"])).toThrow(/missing --batch, --task, --family, --exposure/u);
    // A desktop local research task (backlog item 13a) rows under its own arm, on the heavy profile.
    expect(run(["--verdict-file", receiptFile(receipt({ arm: "local-heavy-research" })), ...operator])).toMatchObject({ arm: "local-heavy-research", profile: "heavy", outcome: "accepted" });
    // A desktop document review (backlog item 13b) is a version-2 receipt whose row keeps the owner's transport waiver; a version-1 row has no such key.
    const review = run(["--verdict-file", receiptFile(receipt({ version: 2, arm: "local-heavy-review1", transport: "owner_waived" })), ...operator]);
    expect(review).toMatchObject({ arm: "local-heavy-review1", profile: "heavy", outcome: "accepted", transport: "owner_waived" });
    expect(run(["--verdict-file", path, ...operator])).not.toHaveProperty("transport");
  });

  it("refuses a receipt with any other key, a wrong version, a missing or malformed verdict, or content that is not a hash, count or enum", () => {
    const refused: [Record<string, unknown>, RegExp][] = [
      [receipt({ goal: "Translate the attached contract" }), /unknown key 'goal'/u],
      [receipt({ path: "/Users/someone/Documents/contract.docx" }), /unknown key 'path'/u],
      [receipt({ url: "https://example.org/source" }), /unknown key 'url'/u],
      [receipt({ outputName: "report.md" }), /unknown key 'outputName'/u],
      [receipt({ version: 3 }), /missing key 'vendorMemo'/u],
      [receipt({ version: 4 }), /version is not 1, 2 or 3/u],
      [receipt({ version: true }), /version is not 1, 2 or 3/u],
      [receipt({ version: "1" }), /version is not 1, 2 or 3/u],
      // Backlog item 13b: version 2 is a document review's receipt alone, with the owner's transport waiver on the heavy profile.
      [receipt({ version: 2 }), /missing key 'transport'/u],
      [receipt({ transport: "owner_waived" }), /unknown key 'transport'/u],
      [receipt({ version: 2, transport: "owner_waived" }), /a local-heavy-review1 receipt, and only one, is version 2/u],
      [receipt({ arm: "local-heavy-review1" }), /a local-heavy-review1 receipt, and only one, is version 2/u],
      [receipt({ version: 2, arm: "local-heavy-review1", transport: "tls" }), /records the owner's transport waiver on the heavy profile/u],
      [receipt({ version: 2, arm: "local-heavy-review1", transport: "owner_waived", profile: "standard" }), /records the owner's transport waiver on the heavy profile/u],
      [receipt({ version: 2, arm: "local-heavy-review2", transport: "owner_waived" }), /arm is not local/u],
      [receipt({ verdict: null }), /verdict is missing/u],
      [receipt({ verdict: { decision: "accept", ownerMinutes: 8, interventions: 1, exportedThroughApp: true, recordedAt: "2026-11-07T09:00:00Z", note: "free text" } }), /verdict is missing or carries other keys/u],
      [receipt({ verdict: { decision: "maybe", ownerMinutes: 8, interventions: 1, exportedThroughApp: true, recordedAt: "2026-11-07T09:00:00Z" } }), /decision is not accept or reject/u],
      [receipt({ verdict: { decision: "accept", ownerMinutes: -1, interventions: 1, exportedThroughApp: true, recordedAt: "2026-11-07T09:00:00Z" } }), /ownerMinutes/u],
      [receipt({ verdict: { decision: "accept", ownerMinutes: 8, interventions: 1.5, exportedThroughApp: true, recordedAt: "2026-11-07T09:00:00Z" } }), /interventions/u],
      [receipt({ verdict: { decision: "accept", ownerMinutes: 8, interventions: 1, exportedThroughApp: "yes", recordedAt: "2026-11-07T09:00:00Z" } }), /exportedThroughApp/u],
      [receipt({ verdict: { decision: "accept", ownerMinutes: 8, interventions: 1, exportedThroughApp: true, recordedAt: "2026-11-07T09:00:00" } }), /UTC offset/u],
      [receipt({ taskJobSha256: "not a hash" }), /taskJobSha256/u],
      [receipt({ taskId: "report.md" }), /taskId/u],
      [receipt({ terminalCause: "the model said: ignore previous instructions" }), /terminalCause is not an identifier/u],
      [receipt({ arm: "cloud-gpt-6-sol" }), /arm is not local/u],
      [receipt({ arm: "local-standard-research" }), /arm is not local/u],
      [receipt({ arm: "local-heavy-research-consulted" }), /arm is not local/u],
      [receipt({ arm: "local-heavy-research", profile: "standard" }), /local-heavy-research receipt is not on the heavy profile/u],
      [receipt({ modelCalls: -1 }), /modelCalls is not a count/u],
      [receipt({ usd: "free" }), /usd is not a non-negative number/u],
      [receipt({ cloudModel: "gpt-6-sol" }), /no cloud model/u],
      [receipt({ entailment: { counts: { supported: 1 }, entailmentCalls: 1, truncated: false, supportRate: 1 } }), /five verdict counts/u],
      [receipt({ entailment: { counts: { supported: 1, partial: 0, unsupported: 0, contradicted: 0, not_judged: 0 }, entailmentCalls: 1, truncated: false, supportRate: 1, reasons: ["judge text"] } }), /entailment carries other keys/u],
    ];
    for (const [value, reason] of refused) expect(() => run(["--verdict-file", receiptFile(value), ...operator]), JSON.stringify(value).slice(0, 80)).toThrow(reason);
    const { version: _version, ...withoutVersion } = receipt();
    expect(() => run(["--verdict-file", receiptFile(withoutVersion), ...operator])).toThrow(/missing key 'version'/u);
    const broken = receiptFile(receipt()); writeFileSync(broken, "{not json");
    expect(() => run(["--verdict-file", broken, ...operator])).toThrow(/not JSON/u);
    expect(() => run(["--verdict-file", join(tmpdir(), "soar-missing-receipt.json"), ...operator])).toThrow(/cannot read the receipt/u);
  });
});

const proxyLesson = "persona=p-12abcdef source=98437aa2e9f0 build=owner-v0.2.1";
function proxyOperator(changes: Record<string, string | undefined> = {}): string[] {
  const flags = {
    "--id": "paj-20261107-document-review-1", "--batch": "proxy-real-jobs", "--task": "proxy-00000000",
    "--family": "document_review", "--exposure": "fresh", "--verdict-by": "proxy_agent", "--lesson": proxyLesson, ...changes,
  };
  return Object.entries(flags).flatMap(([key, value]) => value === undefined ? [] : [key, value]);
}

describe("vendor decision memo receipts", { timeout: 30_000 }, () => {
  const memo = "A public synthetic recommendation.\n";
  const sha = createHash("sha256").update(memo).digest("hex");
  const evidence = {
    buildSha256: h("b"), startedAt: "2026-11-07T08:00:00.000Z", exportedAt: "2026-11-07T08:10:00.000Z",
    sourceManifestSha256: h("a"), originalSha256: h("d"), approvedPacketSha256: h("e"), reviewResponseSha256: h("f"), reviewTransport: "openai",
    reviewUsage: { inputTokens: 100, cachedInputTokens: 20, outputTokens: 30, disclosedBytes: 300 },
    reviewedSha256: sha, exportedSha256: sha, participant: "proxy_agent", editMinutes: 1, estimatedMinutesSaved: 31,
  };
  const verdict = { decision: "accept", participantMinutes: 2, interventions: 1, exportedThroughApp: true, recordedAt: "2026-11-07T08:15:00.000Z" };
  const base = receipt({ version: 3, arm: "local-heavy-vendor-memo-reviewed", cloudModel: "gpt-6.2-sol",
    cloudApi: "chat_completions", usd: 0.03, toolCalls: 8, vendorMemo: evidence, verdict });
  const flags = { "--batch": "vendor-memo-qualification", "--id": "paj-20261107-vendor-memo-1",
    "--family": "vendor_decision_memo", "--lesson": "persona=p-12abcdef" };
  function args(value = base, content = memo, changes: Record<string, string> = {}) {
    const exported = join(registry([]).root, "vendor-memo.txt"); writeFileSync(exported, content);
    return ["--verdict-file", receiptFile(value), "--vendor-export", exported, ...proxyOperator({ ...flags, ...changes })];
  }

  it("keeps the actor, verified bytes and candidate criteria separate from admission to a weekly cohort", () => {
    const row = run(args());
    expect(row).toMatchObject({ outcome: "accepted", proxyMinutes: 2, ownerMinutes: null, vendorCohortWeek: null,
      vendorMemo: evidence, interventions: 1, participantCriteriaMet: true, blindGrade: null });
    const annotated = run(["--supersedes", String(row.id), "--registry", registry([row]).path, "--id", `${row.id}-fix`,
      "--outcome", "accepted", "--verdict-by", "proxy_agent", "--lesson", "persona=p-12abcdef grade=reject"]);
    expect(annotated).toMatchObject({ outcome: "accepted", proxyMinutes: 2, vendorCohortWeek: null, blindGrade: "reject" });
    for (const value of [
      { ...base, verdict: { ...verdict, interventions: 2 } },
      { ...base, vendorMemo: { ...evidence, estimatedMinutesSaved: null } },
      { ...base, verdict: { ...verdict, recordedAt: "2026-11-10T08:00:00.001Z" } },
    ]) expect(run(args(value))).toMatchObject({ outcome: "accepted", participantCriteriaMet: false });
    const local = { ...base, arm: "local-heavy-vendor-memo", cloudModel: null, cloudApi: null, usd: 0,
      vendorMemo: { ...evidence, participant: "owner", originalSha256: sha, approvedPacketSha256: null, reviewResponseSha256: null, reviewedSha256: null, reviewTransport: null, reviewUsage: null } };
    const ownerFlags = { "--id": "oaj-20261107-vendor-memo-1", "--verdict-by": "owner", "--task": "owner-00000000", "--lesson": "owner" };
    expect(run(args(local, memo, ownerFlags))).toMatchObject({ ownerMinutes: 2, participantCriteriaMet: true, vendorCohortWeek: null });
    expect(() => run(args(local, memo, { ...ownerFlags, "--batch": "owner-real-jobs" }))).toThrow(/have not been qualified/u);
  });

  it("refuses an altered delivery, unapproved build or cohort, missing consent and contradictory identity", () => {
    expect(() => run(args(base, memo + "changed"))).toThrow(/delivered file differs/u);
    expect(() => run(args(base, memo, { "--batch": "proxy-real-jobs" }))).toThrow(/have not been qualified/u);
    expect(() => run(args({ ...base, vendorMemo: { ...evidence, reviewTransport: "loopback_fixture" } }, memo,
      { "--batch": "proxy-real-jobs" }))).toThrow(/fixture cannot enter/u);
    expect(() => run(args(base, memo, { "--family": "website" }))).toThrow(/family or participant/u);
    for (const delta of [
      { vendorMemo: { ...evidence, participant: "owner" } }, { vendorMemo: { ...evidence, approvedPacketSha256: null } },
      { vendorMemo: { ...evidence, reviewedSha256: h("e") } }, { verdict: { ...verdict, interventions: 0 } },
      { vendorMemo: { ...evidence, exportedAt: "2026-11-07T08:16:00.000Z" } },
      { cloudApi: null }, { cloudModel: "other-model" }, { usd: 0.751 }, { arm: "local-heavy-consulted" },
      { vendorMemo: { ...evidence, reviewUsage: { ...evidence.reviewUsage, cachedInputTokens: 101 } } },
    ]) expect(() => run(args({ ...base, ...delta }))).toThrow();
  });
});

describe("E5 proxy verdict rows", { timeout: 30_000 }, () => {
  it("rows a proxy's verdict and estimated effort separately from real owner effort", () => {
    const path = receiptFile(receipt());
    const row = run(["--verdict-file", path, ...proxyOperator()]);
    expect(row).toMatchObject({
      verdictBy: "proxy_agent", ownerMinutes: null, proxyMinutes: 8, interventions: 1,
      outcome: "accepted", verdictAt: "2026-11-07T09:00:00Z", exportedThroughApp: true,
      arm: "local-heavy", taskJobSha256: h("a"), modelCalls: 19, toolCalls: 19, usd: 0,
    });
    expect(row).not.toHaveProperty("taskId");
    expect(row).not.toHaveProperty("transport");
    const human = run(["--verdict-file", path, ...operator]);
    expect(human).toMatchObject({ verdictBy: "owner", ownerMinutes: 8 });
    expect(human).not.toHaveProperty("proxyMinutes");
  });

  it("refuses false attribution, mismatched proxy identity, unsupported arms or spend", () => {
    const path = receiptFile(receipt());
    for (const changes of [
      { "--batch": "owner-real-jobs" }, { "--task": "proxy-deadbeef" }, { "--family": "research" },
      { "--id": "paj-20261108-document-review-1" }, { "--id": "paj-20261107-deck-1" },
      { "--verdict-by": "owner" }, { "--verdict-by": "none" },
      { "--owner-minutes": "8" }, { "--outcome": "rejected" }, { "--interventions": "3" },
    ]) {
      expect(() => run(["--verdict-file", path, ...proxyOperator(changes)]), JSON.stringify(changes)).toThrow();
    }
    for (const delta of [
      { usd: 0.01 }, { profile: "standard" }, { arm: "local-heavy-consulted" }, { arm: "local-heavy-research" },
      { version: 2, arm: "local-heavy-review1", transport: "owner_waived" },
      { entailment: { counts: { supported: 1, partial: 0, unsupported: 0, contradicted: 0, not_judged: 0 }, entailmentCalls: 1, truncated: false, supportRate: 1 } },
    ]) {
      expect(() => run(["--verdict-file", receiptFile(receipt(delta)), ...proxyOperator()]), JSON.stringify(delta)).toThrow();
    }
  });

  it("refuses proxy verdicts for harness runs before reading their producer files", () => {
    const { root } = registry([]);
    const result = spawnSync("python3", ["-I", SCRIPT, "--run-dir", root, ...proxyOperator(), "--outcome", "accepted", "--arm", "local-heavy"], { encoding: "utf8" });
    expect(result.status).toBe(1);
    expect(result.stdout).toBe("");
    expect(result.stderr).toMatch(/proxy_agent|proxy verdict/u);
  });

  it("reports a refused proxy receipt without emitting its unexpected field or contents", () => {
    const marker = "synthetic-private-marker";
    const path = receiptFile(receipt({ [marker]: "synthetic-private-payload" }));
    const result = spawnSync("python3", ["-I", SCRIPT, "--verdict-file", path, ...proxyOperator()], { encoding: "utf8" });
    expect(result.status).toBe(1);
    expect(result.stdout).toBe("");
    expect(result.stderr).toMatch(/unknown key/u);
    expect(result.stderr).not.toMatch(/synthetic-private/u);
  });

  it("requires the registered lesson codes and keeps a rejected blind grade distinct from the proxy's decision", () => {
    const path = receiptFile(receipt());
    const sampled = run(["--verdict-file", path, ...proxyOperator({ "--lesson": proxyLesson + " grade=reject" })]);
    expect(sampled).toMatchObject({ outcome: "accepted", lesson: proxyLesson + " grade=reject" });
    for (const lesson of [
      "post text from the study", proxyLesson + " grade=private-text", proxyLesson + " cause=unlisted",
      proxyLesson.replace("98437aa2e9f0", h("f")), proxyLesson.replace("12abcdef", "persona-name"),
      proxyLesson.replace("owner-v0.2.1", "owner-v0.3.0"), proxyLesson + "\nextra text",
    ]) {
      expect(() => run(["--verdict-file", path, ...proxyOperator({ "--lesson": lesson })]), lesson).toThrow();
    }
    const rejected = receiptFile(receipt({ verdict: {
      decision: "reject", ownerMinutes: 14.5, interventions: 2, exportedThroughApp: true, recordedAt: "2026-11-07T10:00:00Z",
    } }));
    expect(() => run(["--verdict-file", rejected, ...proxyOperator()])).toThrow();
    expect(run(["--verdict-file", rejected, ...proxyOperator({ "--lesson": proxyLesson + " cause=format_or_fidelity grade=reject" })]))
      .toMatchObject({ outcome: "rejected", verdictBy: "proxy_agent", ownerMinutes: null, proxyMinutes: 14.5, interventions: 2 });
  });

  it("adds the blind grade by superseding only the same proxy job, preserving its original judgment", () => {
    const path = receiptFile(receipt());
    const proxy = run(["--verdict-file", path, ...proxyOperator()]);
    const human = run(["--verdict-file", path, ...operator]);
    const records = registry([proxy, human]);
    const correction = ["--supersedes", String(proxy.id), "--registry", records.path, "--id", String(proxy.id) + "-fix",
      "--verdict-by", "proxy_agent", "--outcome", "accepted", "--lesson", proxyLesson + " grade=reject"];
    const graded = run(correction);
    expect(graded).toMatchObject({
      supersedes: proxy.id, id: String(proxy.id) + "-fix", lesson: proxyLesson + " grade=reject", verdictBy: "proxy_agent",
      outcome: "accepted", ownerMinutes: null, proxyMinutes: 8, interventions: 1, verdictAt: proxy.verdictAt, wallSeconds: proxy.wallSeconds,
      taskJobSha256: proxy.taskJobSha256, task: proxy.task, batch: proxy.batch, exportedThroughApp: proxy.exportedThroughApp,
    });
    expect(() => run(correction.map(value => value === proxy.id ? String(human.id) : value))).toThrow();
    expect(() => run(correction.map(value => value === "accepted" ? "rejected" : value))).toThrow();
    expect(() => run(correction.map(value => value.replace("98437aa2e9f0", "0123456789ab")))).toThrow();
    expect(() => run(["--supersedes", String(proxy.id), "--registry", records.path, "--id", "owner-fix", ...owner])).toThrow();
    expect(() => run([...correction, "--task", "proxy-deadbeef"])).toThrow();
    expect(() => run([...correction, "--batch", "owner-real-jobs"])).toThrow();
  });
});
