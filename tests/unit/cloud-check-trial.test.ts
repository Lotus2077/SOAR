import { randomUUID } from "node:crypto";
import { existsSync, linkSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resolveCloudCheckProfile, type CloudCheckProfile } from "../../src/main/general-tasks/cloud-check-config";
import type { CloudCheckLedgerReport } from "../../src/main/general-tasks/cloud-check-ledger";
import type { CloudCheckStopMarkers } from "../../src/main/general-tasks/cloud-check-stop-marker";
import { PrivateCheckpointStore } from "../../src/main/private-agent/checkpoints";
import { CLOUD_CHECK_PURPOSE, cloudCheckDeliverableSha256, prepareCloudCheck } from "../../src/main/private-agent/cloud-check";
import type { CloudCheckExtraction } from "../../src/main/private-agent/cloud-check-extract";
import { digest } from "../../src/main/private-agent/contracts";
import { workspaceInputPath } from "../../scripts/cloud-check-harness";
import { RERUN_SUFFIX, armUnits, batchStop, checkFigures, earnsRerun, ledgerIssue, metricTotal, parsePlan, parseTrialArguments, readPlanTasks, rebuildArms, registerTrial, runTrial,
  trialRegistration, worstCallMicrousd, type RebuiltArm, type RunRecord, type TrialDependencies, type TrialHost, type TrialSignal } from "../../scripts/cloud-check-trial";
import { IDLE_RETRY_MS, SIGNAL_REPEAT_MS } from "../../scripts/experiment-launcher";

const cleanups: (() => void)[] = [];
afterEach(() => { for (const done of cleanups.splice(0).reverse()) done(); });
function folder(): string {
  const path = mkdtempSync(join(tmpdir(), "soar-cloud-check-trial-")); cleanups.push(() => rmSync(path, { recursive: true, force: true }));
  return path;
}
const MODEL = "fixture-check-model", COMMIT = "c".repeat(40), RUNTIME = "r".repeat(64), IMAGE = `sha256:${"b".repeat(64)}`;
const START = Date.parse("2026-12-07T10:00:00.000Z"), UNTIL = START + 6 * 3_600_000;
/** Text that must never reach a record or the log: the checker's failing unit and reason, the brief, the notes and the deliverables. */
const SECRET_TEXT = "Quillon Ashgrove approved 41 seats", SECRET_REASON = "The notes give 40 seats, not 41.";
const BRIEF = "Write a one-paragraph memo on the synthetic Ostrava pilot's seats.", NOTES = "The pilot has 40 seats.";
const DRAFT = `# Memo\n\n${SECRET_TEXT}.\n`, REVISED = "# Memo\n\nThe pilot has 40 seats.\n";
/** A ready profile on the loopback fixture, never contacted: the fake host stands in for the controller. Fixture values only. */
const PROFILE: CloudCheckProfile = (() => {
  const fields = { ENDPOINT: "http://127.0.0.1:9/trial-fixture/v1/chat/completions", LOOPBACK_FIXTURE: "true", MODEL, ACCOUNT_ID: "acct-fixture-trial", CREDENTIAL_VERSION: "1",
    API_KEY: "fixture-trial-key-51c0", INPUT_MICROUSD_PER_MILLION: "2000000", OUTPUT_MICROUSD_PER_MILLION: "10000000", TIMEOUT_MS: "60000", PRIVATE_MARKERS: "Quillon Ashgrove",
    ALLOCATION_MICROUSD: "30000000", CAMPAIGN_ID: "trial-fixture", LEDGER_DIR: tmpdir() };
  const resolved = resolveCloudCheckProfile({ NODE_ENV: "test", ...Object.fromEntries(Object.entries(fields).map(([name, value]) => [`SOAR_CLOUD_CHECK_${name}`, value])) });
  if (!resolved) throw new Error("the fixture profile is not ready");
  return resolved;
})();
const OPEN_LEDGER: CloudCheckLedgerReport = { status: "open", reason: "fixture", settledMicrousd: 0, unsettled: { count: 0, microusd: 0 }, remainingMicrousd: 30_000_000,
  calls: { reserved: 0, settled: 0, released: 0, overrun: 0 }, overrun: false, integrity: "ok",
  campaign: { id: "trial-fixture", providerId: "fixture", credentialMetadataId: "fixture", matchesProfile: true, createdAt: "2026-12-07T09:00:00.000Z" } };
const metricsText = (running: number, waiting: number, finished: number) =>
  `# HELP x\nvllm:num_requests_running{model_name="m"} ${running}\nvllm:num_requests_waiting{model_name="m"} ${waiting}\nvllm:request_success_total{finished_reason="stop"} ${finished}\n`;

/** The container's extraction stood in for by one block a non-empty line, read from the very bytes passed. */
function extraction(requested: readonly { path: string; role: "source" | "deliverable" }[], files: ReadonlyMap<string, Buffer>): CloudCheckExtraction {
  return { version: 1, unreadable: [], documents: requested.map(item => {
    const lines = files.get(item.path)!.toString("utf8").split("\n").map(line => line.trim()).filter(Boolean);
    return item.role === "source" ? { path: item.path, role: "source", format: "text", blocks: lines.map(text => ({ type: "line", text })) }
      : { path: item.path, role: "deliverable", format: "markdown", blocks: lines.map(text => ({ type: "paragraph", text })) };
  }) } as CloudCheckExtraction;
}
type Row = ReturnType<TrialHost["dispatches"]>[number];
/** One check of a run: its files under output/, the verdict, and whether a call was sent (with its reply code). */
interface Step { output: Record<string, string>; outcome: "passed" | "failed" | "held"; hold?: string; cause?: string; send?: boolean; reply?: string; rules?: string[];
  /** A verdict that names other files than the checkpoint holds. */
  wrongDigest?: true }
interface Scenario { steps: Step[]; status: "submitted" | "incomplete" | "cancelled"; reason: string; during?: (id: string) => void }
/** The controller and its stores, faked: a run writes the runner's events and saves its snapshots in a real checkpoint store. */
class FakeHost implements TrialHost {
  readonly records = new Map<string, { status: string; reason: string; goal: string; inputs: { path: string; bytes: Buffer }[] }>();
  readonly log = new Map<string, Record<string, unknown>[]>();
  readonly rows = new Map<string, Row[]>();
  readonly created: string[] = []; readonly started: string[] = []; readonly cancelled: string[] = [];
  report: CloudCheckLedgerReport = OPEN_LEDGER; markers: CloudCheckStopMarkers = { status: "absent" }; checkModel: string | null = MODEL;
  scenarios: Scenario[] = []; createError: Error | undefined; closed = false; endpointRequests = 0;
  extractWith: TrialHost["extract"] = async (requested, files) => extraction(requested, files);
  readonly checkpointRoot = folder();
  async availability() { return { execution: true, local: true, checkModel: this.checkModel }; }
  create(input: { goal: string; inputPaths: string[]; outputName: string }) {
    if (this.createError) throw this.createError;
    const id = randomUUID(), inputs = input.inputPaths.map((path, index) => ({ path: workspaceInputPath(index, basename(path)), bytes: readFileSync(path) }));
    this.records.set(id, { status: "queued", reason: "queued", goal: input.goal, inputs }); this.created.push(id);
    return { id, inputs: inputs.map(file => ({ path: file.path, sha256: digest(file.bytes) })), checkModel: this.checkModel };
  }
  start(id: string) { this.started.push(id); const scenario = this.scenarios.shift(); if (!scenario) throw new Error("no_scenario"); this.simulate(id, scenario); }
  async wait() { /* the fake run ends within start */ }
  cancel(id: string) { this.cancelled.push(id); Object.assign(this.records.get(id)!, { status: "cancelled", reason: "cancelled" }); }
  task(id: string) { const record = this.records.get(id); return record && { status: record.status, reason: record.reason, goal: record.goal }; }
  taskIds() { return [...this.records.keys()]; }
  events(id: string) { return this.log.get(id) ?? []; }
  dispatches(id: string) { return this.rows.get(id) ?? []; }
  checkpoints(id: string) { return new PrivateCheckpointStore(this.checkpointRoot, id); }
  ledger() { return this.report; }
  stopMarkers() { return this.markers; }
  extract(requested: { path: string; role: "source" | "deliverable" }[], files: ReadonlyMap<string, Buffer>) { return this.extractWith(requested, files); }
  async close() { this.closed = true; }
  private simulate(id: string, scenario: Scenario) {
    const record = this.records.get(id)!, contextId = randomUUID(), store = this.checkpoints(id), events: Record<string, unknown>[] = [], rows: Row[] = [];
    events.push({ type: "session_started", privateContextId: contextId });
    let calls = 0;
    for (const step of scenario.steps) {
      const outputs = Object.entries(step.output).map(([name, text]) => ({ path: `output/${name}`, bytes: Buffer.from(text) }));
      const snapshot = store.save([...record.inputs, ...outputs]), snapshotSha256 = store.fingerprint(snapshot), deliverableSha256 = cloudCheckDeliverableSha256(outputs);
      if (step.send !== false) {
        const requested = [...record.inputs.map(file => ({ path: file.path, role: "source" as const })), ...outputs.map(file => file.path).sort().map(path => ({ path, role: "deliverable" as const }))];
        const prepared = prepareCloudCheck({ config: PROFILE.model, brief: record.goal, publicSourcePaths: new Set(),
          extraction: extraction(requested, new Map([...record.inputs, ...outputs].map(file => [file.path, file.bytes]))) as Extract<CloudCheckExtraction, { documents: unknown }> });
        const operationId = randomUUID(), dispatchId = randomUUID(); calls += 1; this.endpointRequests += 0;
        events.push({ type: "cloud_check_started", contextId, operationId, call: calls, reask: false, trigger: "finish", deliverableSha256, bodySha256: prepared.bodySha256,
          bodyBytes: prepared.bodyBytes, reservedMicrousd: prepared.reserveMicrousd, units: prepared.units.length });
        rows.push({ id: dispatchId, purpose: CLOUD_CHECK_PURPOSE, status: "settled", destinationId: "desktop_cloud_check", feeMicrousd: 4000, reservedFeeMicrousd: prepared.reserveMicrousd });
        events.push({ type: "cloud_check_finished", contextId, operationId, result: "settled", dispatchId, feeMicrousd: 4000, actualMicrousd: 4000, finishReason: "stop",
          usage: { promptTokens: 1000, completionTokens: 200, cachedInputTokens: 0 }, reply: step.reply ?? "valid" });
      }
      events.push({ type: "cloud_check_verdict", contextId, trigger: "finish", deliverableSha256: step.wrongDigest ? digest("other files") : deliverableSha256, snapshotSha256,
        outcome: step.outcome, revise: step.outcome === "failed", judged: step.outcome !== "held", calls,
        ...(step.outcome === "held" ? { hold: step.hold, cause: step.cause } : {}), ...(step.rules ? { rules: step.rules } : {}),
        ...(step.outcome === "failed" ? { counts: { units: 2, consequential: 1, failing: 1 },
          failing: [{ unit: "U2", file: "output/memo.md", type: "sentence", text: SECRET_TEXT, kind: "number", status: "unsupported", reason: SECRET_REASON }] } : {}) });
      events.push({ type: "checkpoint", contextId, snapshot, sha256: snapshotSha256 });
    }
    rows.push({ id: randomUUID(), purpose: "general task", status: "settled", destinationId: "desktop_local", reservedFeeMicrousd: 0 });
    this.log.set(id, events); this.rows.set(id, rows);
    Object.assign(record, { status: scenario.status, reason: scenario.reason });
    scenario.during?.(id);
  }
}
const PASSING: Scenario = { steps: [{ output: { "memo.md": DRAFT }, outcome: "failed" }, { output: { "memo.md": REVISED }, outcome: "passed" }], status: "submitted", reason: "submitted" };
const passedFirst = (): Scenario => ({ steps: [{ output: { "memo.md": REVISED }, outcome: "passed" }], status: "submitted", reason: "submitted" });
const heldInfrastructure = (): Scenario => ({ steps: [{ output: { "memo.md": REVISED }, outcome: "held", hold: "check_unavailable", cause: "transport_failed", send: false }],
  status: "incomplete", reason: "check_unavailable" });

/** A plan with its task folders: brief.md, input/notes.txt and task.json each. */
function writePlan(runs: { id: string; task: string }[], changes: Record<string, unknown> = {}): string {
  const base = folder();
  for (const task of new Set(runs.map(run => run.task))) {
    const directory = join(base, "tasks", task); mkdirSync(join(directory, "input"), { recursive: true });
    writeFileSync(join(directory, "brief.md"), `${BRIEF}\n`); writeFileSync(join(directory, "input", "notes.txt"), `${NOTES}\n`);
    writeFileSync(join(directory, "task.json"), JSON.stringify({ id: task, family: "document_review" }));
  }
  const plan = join(base, "plan.json");
  writeFileSync(plan, JSON.stringify({ version: 1, name: "dry-run-fixture", stopRules: "dry_run", flaggedReruns: true, batchCapUsd: 9.5, projectedMinutes: 20,
    runs: runs.map(run => ({ id: run.id, task: `tasks/${run.task}`, family: "document_review", outputName: "memo.md", run: 1 })), ...changes }));
  return plan;
}
function signals() {
  const listeners = new Set<(signal: TrialSignal) => void>();
  return { subscribe: (listener: (signal: TrialSignal) => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; },
    emit: (signal: TrialSignal) => { for (const listener of listeners) listener(signal); } };
}
function harness(host: FakeHost, changes: Partial<TrialDependencies> = {}) {
  const clock = { now: START }, metrics: (string | null)[] = [], sleeps: number[] = [];
  const deps: TrialDependencies = { now: () => clock.now, sleep: async ms => { sleeps.push(ms); clock.now += ms; }, gitState: () => ({ commit: COMMIT, dirty: false }),
    headOnMain: () => true, lock: () => ({ release() { /* fake */ } }), startInhibitor: async () => ({ kind: "test", stop() { /* fake */ } }),
    readMetrics: async () => metrics.length ? metrics.shift()! : metricsText(0, 0, host.endpointRequests), runtimeIdentity: () => RUNTIME, profile: () => PROFILE,
    imageId: () => IMAGE, openHost: async () => host, ...changes };
  return { deps, clock, metrics, sleeps, signals: signals() };
}
const stateFolder = () => join(folder(), "state");
const readJson = (path: string): Record<string, unknown> => JSON.parse(readFileSync(path, "utf8")) as Record<string, unknown>;
const logEvents = (state: string) => readFileSync(join(state, "trial.jsonl"), "utf8").trim().split("\n").map(line => JSON.parse(line) as Record<string, unknown>);
/** Every string a record holds: codes, digests, times, IDs. Never a sentence, a path or a quote. */
const ALLOWED = [/^[a-z][a-z0-9_]{0,79}$/u, /^[0-9a-f]{40}$/u, /^[0-9a-f]{64}$/u, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/u,
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/u, /^[A-Z][A-Za-z0-9_-]{0,47}$/u];
function strings(value: unknown, found: string[] = []): string[] {
  if (typeof value === "string") found.push(value);
  else if (Array.isArray(value)) for (const item of value) strings(item, found);
  else if (value && typeof value === "object") for (const item of Object.values(value)) strings(item, found);
  return found;
}

describe("the trial's arguments and plan", () => {
  it("takes --plan, --state and --until once each, with a zoned time ahead and within two days", () => {
    expect(parseTrialArguments(["--plan", "p.json", "--state", "s", "--until", "2026-12-07T16:00:00Z"], START)).toMatchObject({ until: Date.parse("2026-12-07T16:00:00Z") });
    expect(parseTrialArguments(["--", "--plan", "p.json", "--state", "s", "--until", "2026-12-08T01:00:00+08:00"], START).until).toBe(Date.parse("2026-12-07T17:00:00Z"));
    for (const until of ["2026-12-07T09:00:00Z", "2026-12-10T10:00:00Z"]) expect(() => parseTrialArguments(["--plan", "p", "--state", "s", "--until", until], START)).toThrow("trial_until_invalid");
    for (const bad of [["--plan", "p", "--state", "s", "--until", "2026-12-07T16:00:00"], ["--plan", "p", "--state", "s"], ["--plan", "p", "--plan", "p", "--state", "s", "--until", "2026-12-07T16:00:00Z"]])
      expect(() => parseTrialArguments(bad, START)).toThrow("trial_arguments_invalid");
  });
  it("resolves each task folder inside the plan's folder and registers the plan by its bytes", () => {
    const path = writePlan([{ id: "D01-1", task: "D01" }]), bytes = readFileSync(path), plan = parsePlan(bytes, path);
    expect(plan).toMatchObject({ name: "dry-run-fixture", stopRules: "dry_run", flaggedReruns: true, batchCapMicrousd: 9_500_000, projectedMs: 1_200_000, sha256: digest(bytes) });
    expect(plan.runs[0]!.directory).toBe(join(path, "..", "tasks", "D01"));
    expect(readPlanTasks(plan).get("D01-1")).toMatchObject({ brief: BRIEF, record: { id: "D01", family: "document_review" } });
  });
  it("refuses an escaping task folder, repeated or reserved run IDs, a cap above USD 30 and unknown fields", () => {
    const path = writePlan([{ id: "D01-1", task: "D01" }]), plan = JSON.parse(readFileSync(path, "utf8")) as Record<string, unknown>;
    const run = (plan.runs as Record<string, unknown>[])[0]!;
    for (const changed of [{ runs: [{ ...run, task: "../outside" }] }, { runs: [run, { ...run, id: "d01-1" }] }, { runs: [{ ...run, id: `D01${RERUN_SUFFIX}` }] },
      { batchCapUsd: 31 }, { gold: true }, { runs: [{ ...run, outputName: "memo.exe" }] }])
      expect(() => parsePlan(Buffer.from(JSON.stringify({ ...plan, ...changed })), path)).toThrow("plan_invalid");
  });
  it("refuses a task whose task.json names another family, and an input with a second link", () => {
    const path = writePlan([{ id: "D01-1", task: "D01" }]), plan = parsePlan(readFileSync(path), path);
    writeFileSync(join(plan.runs[0]!.directory, "task.json"), JSON.stringify({ id: "D01", family: "deck" }));
    expect(() => readPlanTasks(plan)).toThrow("task_family_mismatch");
    writeFileSync(join(plan.runs[0]!.directory, "task.json"), JSON.stringify({ id: "D01", family: "document_review" }));
    linkSync(join(plan.runs[0]!.directory, "input", "notes.txt"), join(folder(), "second-link.txt"));
    expect(() => readPlanTasks(plan)).toThrow("task_input_linked");
  });
  it("registers a batch once; a later window must bring the same plan, build, profile, image and tasks", () => {
    const path = writePlan([{ id: "D01-1", task: "D01" }]), plan = parsePlan(readFileSync(path), path), tasks = readPlanTasks(plan), state = folder();
    const current = trialRegistration({ plan, tasks, commit: COMMIT, runtimeIdentity: RUNTIME, profileIdentity: PROFILE.identity, imageId: IMAGE });
    expect(registerTrial(state, current)).toBe("ok");
    expect(registerTrial(state, current)).toBe("ok");
    expect(registerTrial(state, { ...current, planSha256: digest("another plan") })).toBe("plan_changed");
    expect(registerTrial(state, { ...current, commit: "d".repeat(40) })).toBe("commit_changed");
    expect(registerTrial(state, { ...current, runtimeIdentity: digest("another build") })).toBe("runtime_changed");
    expect(registerTrial(state, { ...current, tasks: { "D01-1": { ...current.tasks["D01-1"]!, briefSha256: digest("another brief") } } })).toBe("task_changed");
  });
});

describe("the arms", () => {
  function run(steps: { output: Record<string, string>; outcome: string; wrongDigest?: true }[]) {
    const store = new PrivateCheckpointStore(folder(), randomUUID()), contextId = randomUUID(), events: Record<string, unknown>[] = [];
    const inputs = [{ path: "input/01-notes.txt", bytes: Buffer.from(NOTES) }];
    for (const step of steps) {
      const outputs = Object.entries(step.output).map(([name, text]) => ({ path: `output/${name}`, bytes: Buffer.from(text) }));
      const snapshot = store.save([...inputs, ...outputs]), sha256 = store.fingerprint(snapshot);
      events.push({ type: "cloud_check_verdict", contextId, deliverableSha256: step.wrongDigest ? digest("x") : cloudCheckDeliverableSha256(outputs), snapshotSha256: sha256,
        outcome: step.outcome, trigger: "finish" }, { type: "checkpoint", contextId, snapshot, sha256 });
    }
    return { store, events };
  }
  it("rebuild arm A from the first verdict's checkpoint and arm B from the last, each matching its verdict's digest", () => {
    const { store, events } = run([{ output: { "memo.md": DRAFT }, outcome: "failed" }, { output: { "memo.md": REVISED }, outcome: "passed" }]);
    const arms = rebuildArms(events, store);
    expect(arms.a!.files).toEqual([{ path: "output/memo.md", bytes: Buffer.from(DRAFT) }]);
    expect(arms.b!.files).toEqual([{ path: "output/memo.md", bytes: Buffer.from(REVISED) }]);
    expect([arms.a!.sha256, arms.b!.sha256, arms.finalSha256]).toEqual([events[0]!.deliverableSha256, events[2]!.deliverableSha256, events[2]!.deliverableSha256]);
  });
  it("close on a digest that differs, a missing or altered snapshot, and a checkpoint whose bytes changed", () => {
    expect(() => rebuildArms(run([{ output: { "memo.md": DRAFT }, outcome: "passed", wrongDigest: true }]).events, run([]).store)).toThrow();
    const mismatch = run([{ output: { "memo.md": DRAFT }, outcome: "passed", wrongDigest: true }]);
    expect(() => rebuildArms(mismatch.events, mismatch.store)).toThrow("arm_digest_mismatch");
    const missing = run([{ output: { "memo.md": DRAFT }, outcome: "passed" }]);
    expect(() => rebuildArms(missing.events.filter(event => event.type !== "checkpoint"), missing.store)).toThrow("arm_snapshot_missing");
    const altered = run([{ output: { "memo.md": DRAFT }, outcome: "passed" }]);
    (altered.events[1]!.snapshot as { bytes: number }[])[0]!.bytes += 1;
    expect(() => rebuildArms(altered.events, altered.store)).toThrow("arm_snapshot_invalid");
    const store = folder(), jobId = randomUUID(), checkpoints = new PrivateCheckpointStore(store, jobId), contextId = randomUUID();
    const outputs = [{ path: "output/memo.md", bytes: Buffer.from(DRAFT) }], snapshot = checkpoints.save(outputs), sha256 = checkpoints.fingerprint(snapshot);
    writeFileSync(join(store, jobId, digest(Buffer.from(DRAFT))), Buffer.from(DRAFT.toUpperCase()));
    expect(() => rebuildArms([{ type: "cloud_check_verdict", contextId, deliverableSha256: cloudCheckDeliverableSha256(outputs), snapshotSha256: sha256, outcome: "passed" },
      { type: "checkpoint", contextId, snapshot, sha256 }], checkpoints)).toThrow("arm_checkpoint_invalid");
  });
  it("are absent when no deliverable reached a passing verification", () => {
    expect(rebuildArms([{ type: "session_started" }], run([]).store)).toEqual({ a: null, b: null, finalSha256: null });
  });
});

describe("the arms' units", () => {
  const sources = [{ path: "input/01-notes.txt", bytes: Buffer.from(`${NOTES}\n`) }];
  const arm = (text = REVISED): RebuiltArm => { const files = [{ path: "output/memo.md", bytes: Buffer.from(text) }];
    return { verdict: {}, snapshotSha256: digest("s"), sha256: cloudCheckDeliverableSha256(files), files }; };
  const sent = (value: RebuiltArm) => {
    const prepared = prepareCloudCheck({ config: PROFILE.model, brief: BRIEF, publicSourcePaths: new Set(), extraction: extraction([{ path: sources[0]!.path, role: "source" },
      { path: "output/memo.md", role: "deliverable" }], new Map([[sources[0]!.path, sources[0]!.bytes], ["output/memo.md", value.files[0]!.bytes]])) as Extract<CloudCheckExtraction, { documents: unknown }> });
    return { type: "cloud_check_started", deliverableSha256: value.sha256, bodySha256: prepared.bodySha256, units: prepared.units.length };
  };
  const units = (value: RebuiltArm, sends: Record<string, unknown>[], extract = async (requested: { path: string; role: "source" | "deliverable" }[], files: ReadonlyMap<string, Buffer>) =>
    extraction(requested, files) as CloudCheckExtraction | undefined) => armUnits({ arm: value, sources, brief: BRIEF, config: PROFILE.model, sends, extract });
  it("are the check's own, by ID, when the request built again equals the one the check sent", async () => {
    const value = arm(), result = await units(value, [sent(value)]);
    expect(result).toEqual({ code: "matched", units: [{ id: "U1", file: "output/memo.md", type: "sentence", text: "# Memo" },
      { id: "U2", file: "output/memo.md", type: "sentence", text: "The pilot has 40 seats." }] });
  });
  it("are written as unsent when the check never sent those files", async () => {
    expect(await units(arm(), [])).toMatchObject({ code: "unsent", units: [{ id: "U1" }, { id: "U2" }] });
  });
  it("are never written when the request differs from the one sent, or the extraction fails or reads less", async () => {
    const value = arm();
    expect(await units(value, [{ ...sent(value), bodySha256: digest("another body") }])).toEqual({ code: "units_mismatch" });
    expect(await units(value, [{ ...sent(value), units: 3 }])).toEqual({ code: "units_mismatch" });
    expect(await units(value, [], async () => undefined)).toEqual({ code: "units_unavailable" });
    expect(await units(value, [], async () => { throw new Error("docker down"); })).toEqual({ code: "units_unavailable" });
    expect(await units(value, [], async requested => ({ version: 1, documents: [], unreadable: [] }) as unknown as CloudCheckExtraction)).toEqual({ code: "units_unavailable" });
    const unreadable = async (requested: { path: string; role: "source" | "deliverable" }[], files: ReadonlyMap<string, Buffer>) => {
      const read = extraction(requested, files) as Extract<CloudCheckExtraction, { documents: unknown }>;
      return { ...read, documents: read.documents.filter(document => document.role === "source"), unreadable: [{ path: "output/memo.md", role: "deliverable", reason: "format" }] } as CloudCheckExtraction;
    };
    expect(await units(value, [], unreadable)).toEqual({ code: "units_unreadable" });
    expect(await units(value, [sent(value)], unreadable)).toEqual({ code: "units_mismatch" });
  });
});

describe("the figures and the stop rules", () => {
  it("hold codes and counts, never the checker's text", () => {
    const contextId = randomUUID(), own = [
      { type: "cloud_check_started", contextId, operationId: "o1", reask: false, deliverableSha256: "a" },
      { type: "cloud_check_finished", contextId, operationId: "o1", result: "settled", reply: "reply_cut_off", finishReason: "length", feeMicrousd: 524_288, actualMicrousd: 524_288 },
      { type: "cloud_check_started", contextId, operationId: "o2", reask: true, deliverableSha256: "a" },
      { type: "cloud_check_finished", contextId, operationId: "o2", result: "settled", reply: "valid", finishReason: "stop", feeMicrousd: 4000, actualMicrousd: 4000,
        usage: { promptTokens: 1000, completionTokens: 200, cachedInputTokens: 0 } },
      { type: "cloud_check_verdict", contextId, outcome: "failed", trigger: "finish", revise: true, judged: true, deliverableSha256: "a", counts: { units: 2, consequential: 1, failing: 1 },
        failing: [{ text: SECRET_TEXT, reason: SECRET_REASON }] },
      { type: "cloud_check_verdict", contextId, outcome: "held", hold: "check_refused", cause: "scan_hit", rules: ["email", "not_a_rule"], trigger: "finish", deliverableSha256: "b" }];
    const figures = checkFigures(own, [{ id: "d", purpose: CLOUD_CHECK_PURPOSE, status: "settled", destinationId: "desktop_cloud_check", feeMicrousd: 4000, reservedFeeMicrousd: 524_288 }]);
    expect(figures).toMatchObject({ state: "check_refused", calls: 2, reasks: 1, revisions: 1, rechecks: 1, settledMicrousd: 4000, hold: "check_refused", cause: "scan_hit",
      scanRules: ["email"], scanHits: 1, infrastructureHold: true, modelMismatch: false, sizeOrFormatHold: false, cutOffs: 1, invalidReplies: 1, callsNotAtUsage: 1 });
    expect(JSON.stringify(figures)).not.toMatch(/Quillon|seats/u);
  });
  const record = (check: Partial<RunRecord["check"]> = {}, rest: Partial<RunRecord> = {}): RunRecord => ({ flaggedRerunOf: null, failures: [],
    armA: { sha256: "a" } as RunRecord["armA"], ...rest,
    check: { infrastructureHold: false, modelMismatch: false, sizeOrFormatHold: false, cutOffs: 0, invalidReplies: 0, callsNotAtUsage: 0, reasks: 0, scanRules: [], ...check } } as RunRecord);
  it("stop both batches on a model mismatch, a closed record, a call not at its usage, a scan hit other than an e-mail address and a cancel with no rerun to come", () => {
    for (const rules of ["dry_run", "panel"] as const) {
      expect(batchStop([record()], rules, true)).toBeNull();
      expect(batchStop([record({ modelMismatch: true })], rules, true)).toBe("model_mismatch");
      expect(batchStop([record({}, { failures: ["arm_digest_mismatch"] })], rules, true)).toBe("run_failed_closed");
      expect(batchStop([record({ callsNotAtUsage: 1 })], rules, true)).toBe("call_not_at_usage");
      expect(batchStop([record({ scanRules: ["local_path"] })], rules, true)).toBe("scan_hit");
      expect(batchStop([record({ scanRules: ["email"], infrastructureHold: true })], rules, true)).toBeNull();
      // The owner's cancel waits for its flagged rerun; a cancelled rerun, or a cancel without reruns, stops the batch.
      const cancelled = record({}, { cancelledByOwner: true, armA: null });
      expect(batchStop([cancelled], rules, true)).toBeNull();
      expect(batchStop([cancelled], rules, false)).toBe("run_cancelled");
      expect(batchStop([cancelled, record({}, { flaggedRerunOf: "D01-1", cancelledByOwner: true })], rules, true)).toBe("run_cancelled");
    }
  });
  it("stop the panel after more than 6 infrastructure holds, and the dry run as soon as a condition of its pass rule fails", () => {
    const holds = (count: number) => Array.from({ length: count }, () => record({ infrastructureHold: true }));
    expect(batchStop(holds(6), "panel", true)).toBeNull();
    expect(batchStop(holds(7), "panel", true)).toBe("infrastructure_holds");
    expect(batchStop(holds(1), "dry_run", true)).toBeNull();
    expect(batchStop(holds(2), "dry_run", true)).toBe("infrastructure_holds");
    expect(batchStop([record({ infrastructureHold: true }, { flaggedRerunOf: "D01-1" })], "dry_run", true)).toBe("rerun_held");
    expect(batchStop([record({ sizeOrFormatHold: true })], "dry_run", true)).toBe("size_or_format_hold");
    expect(batchStop([record({ cutOffs: 1 })], "dry_run", true)).toBe("reply_cut_off");
    expect(batchStop([record({ reasks: 1 }), record()], "dry_run", true)).toBeNull();
    expect(batchStop([record({ reasks: 1 }), record({ reasks: 1 })], "dry_run", true)).toBe("replies");
    expect(batchStop([record({ invalidReplies: 2 })], "dry_run", true)).toBe("replies");
    expect(batchStop([record({}, { armA: null }), record()], "dry_run", true)).toBeNull();
    expect(batchStop([record({}, { armA: null }), record({}, { armA: null })], "dry_run", true)).toBe("drafts");
    expect(batchStop([record({ sizeOrFormatHold: true, cutOffs: 3 }), record({}, { armA: null }), record({}, { armA: null })], "panel", true)).toBeNull();
  });
  it("count a run lost to the runtime as an infrastructure hold, the owner's cancel as none, and each plan run's draft once", () => {
    const lost = (rest: Partial<RunRecord> = {}) => record({}, { lost: "runtime_lost", armA: null, ...rest });
    const many = (count: number, make: () => RunRecord) => Array.from({ length: count }, make);
    // A lost run counts toward the panel's six and the dry run's one, as the check's own holds do.
    expect(batchStop(many(6, () => lost()), "panel", true)).toBeNull();
    expect(batchStop([...many(4, () => lost()), ...many(3, () => record({ infrastructureHold: true }))], "panel", true)).toBe("infrastructure_holds");
    expect(batchStop([lost()], "dry_run", true)).toBeNull();
    expect(batchStop([lost(), record({ infrastructureHold: true })], "dry_run", true)).toBe("infrastructure_holds");
    // A lost flagged rerun is a rerun held again: with its lost run, that is the dry run's second hold.
    expect(batchStop([lost(), lost({ flaggedRerunOf: "D01-1" })], "dry_run", true)).toBe("infrastructure_holds");
    // The owner's cancel is never a hold, even when a check was cut: seven of them do not stop the panel. The rerun that replaces one is
    // the plan run's last attempt, so in the dry run that rerun held is a rerun held.
    expect(batchStop(many(7, () => record({ infrastructureHold: true }, { cancelledByOwner: true })), "panel", true)).toBeNull();
    const cancelled = record({}, { cancelledByOwner: true, armA: null }), heldRerun = record({ infrastructureHold: true }, { flaggedRerunOf: "D01-1" });
    expect(batchStop([cancelled, heldRerun], "dry_run", true)).toBe("rerun_held");
    expect(batchStop([cancelled, lost({ flaggedRerunOf: "D01-1" })], "dry_run", true)).toBe("rerun_held");
    expect(batchStop([cancelled, heldRerun], "panel", true)).toBeNull();
    // Condition 2 counts each plan run once, by its standing attempt: a run that earned a flagged rerun is replaced by it.
    const missed = () => record({}, { armA: null });
    expect(batchStop([lost(), record({}, { flaggedRerunOf: "D01-1" }), missed()], "dry_run", true)).toBeNull();
    expect(batchStop([cancelled, missed()], "dry_run", true)).toBeNull();
    expect(batchStop([lost(), record({}, { flaggedRerunOf: "D01-1", armA: null }), missed()], "dry_run", true)).toBe("drafts");
    expect(batchStop([lost(), missed()], "dry_run", false)).toBe("drafts");
  });
  it("never give a flagged rerun a rerun of its own, whether it was held, lost or cancelled", () => {
    const ends: [string, Partial<RunRecord["check"]>, Partial<RunRecord>][] = [["held", { infrastructureHold: true }, {}], ["lost", {}, { lost: "runtime_lost" }],
      ["cancelled", {}, { cancelledByOwner: true }]];
    for (const [end, check, rest] of ends) {
      expect(earnsRerun(record(check, rest)), end).toBe(true);
      expect(earnsRerun(record(check, { ...rest, flaggedRerunOf: "D01-1" })), end).toBe(false);
    }
  });
  it("read the ledger, the worst case and the endpoint's counter as the card and the launcher do", () => {
    const need = 3 * worstCallMicrousd(PROFILE.model);
    expect(worstCallMicrousd(PROFILE.model)).toBe(524_288);
    expect(ledgerIssue(OPEN_LEDGER, need)).toBeNull();
    expect(ledgerIssue({ ...OPEN_LEDGER, status: "absent" }, need)).toBe("ledger_absent");
    expect(ledgerIssue({ ...OPEN_LEDGER, campaign: { ...OPEN_LEDGER.campaign!, matchesProfile: false } }, need)).toBe("ledger_campaign_mismatch");
    expect(ledgerIssue({ ...OPEN_LEDGER, integrity: "failed" }, need)).toBe("ledger_integrity");
    expect(ledgerIssue({ ...OPEN_LEDGER, calls: { ...OPEN_LEDGER.calls!, overrun: 1 } }, need)).toBe("ledger_overrun");
    expect(ledgerIssue({ ...OPEN_LEDGER, stop: { cause: "scan_hit", at: "2026-12-07T09:00:00.000Z" } }, need)).toBe("ledger_stopped");
    expect(ledgerIssue({ ...OPEN_LEDGER, unsettled: { count: 1, microusd: 524_288 } }, need)).toBe("ledger_unsettled");
    expect(ledgerIssue({ ...OPEN_LEDGER, remainingMicrousd: need - 1 }, need)).toBe("allocation_low");
    expect(metricTotal(metricsText(0, 0, 7) + 'vllm:request_success_total{finished_reason="length"} 2\n', "vllm:request_success_total")).toBe(9);
    expect(metricTotal("vllm:num_requests_running 0\n", "vllm:request_success_total")).toBeNull();
    expect(metricTotal(null, "vllm:request_success_total")).toBeNull();
  });
});

describe("the trial", () => {
  // The trial prints each log line as it writes it; the tests read the log file instead.
  beforeEach(() => { vi.spyOn(console, "log").mockImplementation(() => {}); });
  afterEach(() => { vi.restoreAllMocks(); });
  async function trial(runs: { id: string; task: string }[], host: FakeHost, options: { changes?: Partial<TrialDependencies>; plan?: Record<string, unknown>; until?: number;
    setup?: (state: string, h: ReturnType<typeof harness>) => void } = {}) {
    const plan = writePlan(runs, options.plan), state = stateFolder(), h = harness(host, options.changes);
    mkdirSync(state, { recursive: true }); options.setup?.(state, h);
    const outcome = await runTrial({ planPath: plan, stateDirectory: state, until: options.until ?? UNTIL }, h.deps, h.signals);
    return { outcome, state, h, plan };
  }
  it("runs a plan to its end and writes both arms, their units and a record of codes and counts only", async () => {
    const host = new FakeHost(); host.scenarios.push({ ...PASSING, during: () => { host.endpointRequests += 5; } });
    const { outcome, state } = await trial([{ id: "D01-1", task: "D01" }], host);
    // The window's spend includes its last run: two calls settled at 4,000 µUSD each.
    expect(outcome).toMatchObject({ state: "done", code: "plan_complete", ran: 1, recorded: 1, spentMicrousd: 8000 });
    const runDirectory = join(state, "runs", "D01-1"), record = readJson(join(runDirectory, "record.json")) as unknown as RunRecord;
    expect(record).toMatchObject({ run: "D01-1", planRun: "D01-1", flaggedRerunOf: null, family: "document_review", taskId: "D01", status: "submitted", reason: "submitted",
      commit: COMMIT, jobId: host.created[0], failures: [], finalSameAsB: true, local: { modelCalls: 1, endpointRequests: 5 },
      check: { state: "passed", calls: 2, reasks: 0, revisions: 1, rechecks: 1, settledMicrousd: 8000, infrastructureHold: false, callsNotAtUsage: 0 },
      armA: { outcome: "failed", trigger: "finish", files: 1, units: { code: "matched", count: 2 } },
      armB: { outcome: "passed", delivered: true, sameAsA: false, files: 1, units: { code: "matched", count: 2 } } });
    expect(readFileSync(join(runDirectory, "arm-a", "output", "memo.md"), "utf8")).toBe(DRAFT);
    expect(readFileSync(join(runDirectory, "arm-b", "output", "memo.md"), "utf8")).toBe(REVISED);
    expect(statSync(join(runDirectory, "arm-a", "output", "memo.md")).mode & 0o777).toBe(0o600);
    expect(readJson(join(runDirectory, "started.json"))).toMatchObject({ run: "D01-1", jobId: host.created[0] });
    // Each arm's units: the check's own IDs and text, beside its files, joined to the record by the deliverable's digest.
    const unitsA = readJson(join(runDirectory, "arm-a", "units.json")), unitsB = readJson(join(runDirectory, "arm-b", "units.json"));
    expect(unitsA).toEqual({ schemaVersion: 1, deliverableSha256: record.armA!.sha256, units: [{ id: "U1", file: "output/memo.md", type: "sentence", text: "# Memo" },
      { id: "U2", file: "output/memo.md", type: "sentence", text: `${SECRET_TEXT}.` }] });
    expect(unitsB).toMatchObject({ deliverableSha256: record.armB!.sha256, units: [{ id: "U1" }, { id: "U2", text: "The pilot has 40 seats." }] });
    // The record and the log hold no text: every string is a code, a digest, a time or an ID.
    for (const text of [readFileSync(join(runDirectory, "record.json"), "utf8"), readFileSync(join(state, "trial.jsonl"), "utf8")])
      expect(text).not.toMatch(/Quillon|seats|Ostrava|Memo|memo\.md/u);
    for (const value of strings(record)) expect(ALLOWED.some(pattern => pattern.test(value)), value).toBe(true);
    expect(host.closed).toBe(true);
    expect(logEvents(state).map(event => event.event)).toEqual(["trial_started", "idle_check", "run_admitted", "run_recorded", "trial_stopped"]);
    expect(logEvents(state).at(-1)).toMatchObject({ code: "plan_complete", spentMicrousd: 8000 });
    expect(record.cancelledByOwner).toBe(false);
  });
  it("starts nothing on a STOP file, at --until, past the batch cap, on a ledger that is not clear or on a stop marker", async () => {
    const cases: [string, (host: FakeHost) => void, Parameters<typeof trial>[2]][] = [
      ["stop_file", () => {}, { setup: state => writeFileSync(join(state, "STOP"), "") }],
      ["until_reached", () => {}, { until: START + 19 * 60_000 }],
      ["batch_cap_reached", host => { host.records.set("earlier", { status: "submitted", reason: "submitted", goal: "", inputs: [] });
        host.rows.set("earlier", [{ id: "x", purpose: CLOUD_CHECK_PURPOSE, status: "settled", destinationId: "desktop_cloud_check", feeMicrousd: 7_000_000, reservedFeeMicrousd: 524_288 },
          { id: "y", purpose: CLOUD_CHECK_PURPOSE, status: "committed", destinationId: "desktop_cloud_check", reservedFeeMicrousd: 1_000_000 }]); }, {}],
      ["ledger_unsettled", host => { host.report = { ...OPEN_LEDGER, unsettled: { count: 1, microusd: 524_288 } }; }, {}],
      ["ledger_stopped", host => { host.report = { ...OPEN_LEDGER, stop: { cause: "scan_hit", at: "2026-12-07T09:00:00.000Z" } }; }, {}],
      ["allocation_low", host => { host.report = { ...OPEN_LEDGER, remainingMicrousd: 1_000_000 }; }, {}],
      ["stop_marker", host => { host.markers = { status: "read", markers: [{ campaignId: "trial-fixture", rules: ["private_marker"], stoppedAt: "2026-12-07T09:00:00.000Z" }] }; }, {}],
      ["stop_marker_unreadable", host => { host.markers = { status: "unreadable" }; }, {}],
    ];
    for (const [code, prepare, options] of cases) {
      const host = new FakeHost(); prepare(host); host.scenarios.push(passedFirst());
      const { outcome, state } = await trial([{ id: "D01-1", task: "D01" }], host, options);
      expect(outcome, code).toMatchObject({ state: "stopped", code, ran: 0 });
      expect(host.created, code).toEqual([]);
      expect(existsSync(join(state, "runs", "D01-1")), code).toBe(false);
    }
    // A cleared marker blocks nothing.
    const host = new FakeHost(); host.scenarios.push(passedFirst());
    host.markers = { status: "read", markers: [{ campaignId: "older", rules: ["local_path"], stoppedAt: "2026-12-01T00:00:00.000Z", cleared: { campaignId: "trial-fixture", at: "2026-12-02T00:00:00.000Z" } }] };
    expect((await trial([{ id: "D01-1", task: "D01" }], host)).outcome).toMatchObject({ code: "plan_complete", ran: 1 });
  });
  it("waits while the endpoint is busy or unreadable, and starts once three reads 20 s apart are idle", async () => {
    const host = new FakeHost(); host.scenarios.push(passedFirst());
    const { outcome, state, h } = await trial([{ id: "D01-1", task: "D01" }], host, { setup: (_state, value) => {
      value.metrics.push(metricsText(1, 0, 0), null, metricsText(0, 0, 0), metricsText(0, 2, 0)); } });
    expect(outcome).toMatchObject({ code: "plan_complete", ran: 1 });
    expect(logEvents(state).filter(event => event.event === "idle_check").map(event => event.result)).toEqual(["busy", "unavailable", "busy", "idle"]);
    expect(h.sleeps.filter(ms => ms === IDLE_RETRY_MS)).toHaveLength(3);
  });
  it("never starts while the endpoint stays busy, and stops at --until", async () => {
    const host = new FakeHost(); host.scenarios.push(passedFirst());
    const { outcome } = await trial([{ id: "D01-1", task: "D01" }], host, { changes: { readMetrics: async () => metricsText(0, 1, 0) } });
    expect(outcome).toMatchObject({ state: "stopped", code: "until_reached", ran: 0 });
    expect(host.created).toEqual([]);
  });
  it("closes a run whose verdict names other files than its checkpoint, and runs nothing after it", async () => {
    const host = new FakeHost();
    host.scenarios.push({ steps: [{ output: { "memo.md": REVISED }, outcome: "passed", wrongDigest: true }], status: "submitted", reason: "submitted" }, passedFirst());
    const { outcome, state } = await trial([{ id: "D01-1", task: "D01" }, { id: "D02-1", task: "D02" }], host);
    expect(outcome).toMatchObject({ state: "stopped", code: "run_failed_closed", ran: 1 });
    expect(readJson(join(state, "runs", "D01-1", "record.json"))).toMatchObject({ failures: ["arm_digest_mismatch"], armA: null, armB: null });
    expect(existsSync(join(state, "runs", "D01-1", "arm-a"))).toBe(false);
    expect(host.started).toHaveLength(1);
  });
  it("records a units failure and stops, when the extraction cannot rebuild the request the check sent", async () => {
    const host = new FakeHost(); host.scenarios.push(passedFirst(), passedFirst());
    host.extractWith = async () => undefined;
    const { outcome, state } = await trial([{ id: "D01-1", task: "D01" }, { id: "D02-1", task: "D02" }], host);
    expect(outcome).toMatchObject({ code: "run_failed_closed", ran: 1 });
    expect(readJson(join(state, "runs", "D01-1", "record.json"))).toMatchObject({ failures: ["units_unavailable"], armA: { units: { code: "units_unavailable", count: null } } });
    expect(existsSync(join(state, "runs", "D01-1", "arm-a", "output", "memo.md"))).toBe(true);
    expect(existsSync(join(state, "runs", "D01-1", "arm-a", "units.json"))).toBe(false);
  });
  it("replaces a run held for its infrastructure by one flagged rerun, run next", async () => {
    const host = new FakeHost(); host.scenarios.push(heldInfrastructure(), passedFirst(), passedFirst());
    const { outcome, state } = await trial([{ id: "D01-1", task: "D01" }, { id: "D02-1", task: "D02" }], host);
    expect(outcome).toMatchObject({ state: "done", code: "plan_complete", ran: 3, recorded: 3 });
    expect(readJson(join(state, "runs", "D01-1", "record.json"))).toMatchObject({ status: "incomplete", reason: "check_unavailable",
      check: { infrastructureHold: true, hold: "check_unavailable", cause: "transport_failed", calls: 0 }, armA: { outcome: "held", units: { code: "unsent" } },
      armB: { delivered: false, sameAsA: true } });
    expect(readJson(join(state, "runs", `D01-1${RERUN_SUFFIX}`, "record.json"))).toMatchObject({ planRun: "D01-1", flaggedRerunOf: "D01-1", status: "submitted" });
    expect(logEvents(state).filter(event => event.event === "run_admitted").map(event => event.run)).toEqual(["D01-1", `D01-1${RERUN_SUFFIX}`, "D02-1"]);
  });
  it("stops the dry run when the flagged rerun is held again", async () => {
    const host = new FakeHost(); host.scenarios.push(heldInfrastructure(), heldInfrastructure(), passedFirst());
    const { outcome } = await trial([{ id: "D01-1", task: "D01" }, { id: "D02-1", task: "D02" }], host);
    expect(outcome).toMatchObject({ state: "stopped", code: "infrastructure_holds", ran: 2 });
  });
  it("lets a running run end on the first signal and starts nothing after it", async () => {
    const host = new FakeHost();
    const { outcome, state } = await trial([{ id: "D01-1", task: "D01" }, { id: "D02-1", task: "D02" }], host, { setup: (_state, h) => {
      host.scenarios.push({ ...passedFirst(), during: () => { h.signals.emit("SIGINT"); h.signals.emit("SIGINT"); } }, passedFirst()); } });
    expect(outcome).toMatchObject({ state: "stopped", code: "signal", ran: 1 });
    expect(host.cancelled).toEqual([]);
    expect(readJson(join(state, "runs", "D01-1", "record.json"))).toMatchObject({ status: "submitted", cancelledByOwner: false });
    expect(logEvents(state).map(event => event.event)).toContain("signal_repeated");
  });
  it("cancels the running run on a second signal SIGNAL_REPEAT_MS after the first, and never on a hangup", async () => {
    const host = new FakeHost();
    const { outcome, state } = await trial([{ id: "D01-1", task: "D01" }], host, { setup: (_state, h) => {
      host.scenarios.push({ ...passedFirst(), during: () => { h.signals.emit("SIGHUP"); h.clock.now += SIGNAL_REPEAT_MS; h.signals.emit("SIGHUP"); h.signals.emit("SIGTERM"); } }); } });
    expect(outcome).toMatchObject({ code: "signal", ran: 1 });
    expect(host.cancelled).toEqual([host.created[0]]);
    expect(readJson(join(state, "runs", "D01-1", "record.json"))).toMatchObject({ status: "cancelled", cancelledByOwner: true });
  });
  it("refuses before any run without a ready profile, a clean tree on main, the check, or the plan it registered", async () => {
    const refusals: [string, Partial<TrialDependencies>][] = [["profile_missing", { profile: () => undefined }], ["profile_invalid", { profile: () => "invalid" }],
      ["image_missing", { imageId: () => undefined }], ["tree_dirty", { gitState: () => ({ commit: COMMIT, dirty: true }) }], ["commit_unknown", { gitState: () => null }],
      ["head_not_on_main", { headOnMain: () => false }], ["runtime_unavailable", { runtimeIdentity: () => { throw new Error("general_runtime_unavailable"); } }],
      ["trial_locked", { lock: () => { throw new Error("loop_locked"); } }], ["inhibitor_failed", { startInhibitor: async () => null }]];
    for (const [code, changes] of refusals) {
      const host = new FakeHost();
      expect((await trial([{ id: "D01-1", task: "D01" }], host, { changes })).outcome, code).toMatchObject({ state: "refused", code });
      expect(host.created, code).toEqual([]);
    }
    const unchecked = new FakeHost(); unchecked.checkModel = null;
    expect((await trial([{ id: "D01-1", task: "D01" }], unchecked)).outcome).toMatchObject({ state: "refused", code: "check_unavailable" });
    // A second window with another plan in the same state folder.
    const host = new FakeHost(); host.scenarios.push(passedFirst());
    const first = await trial([{ id: "D01-1", task: "D01" }], host);
    const changed = writePlan([{ id: "D01-1", task: "D01" }, { id: "D02-1", task: "D02" }]);
    expect(await runTrial({ planPath: changed, stateDirectory: first.state, until: UNTIL }, harness(new FakeHost()).deps, signals())).toMatchObject({ state: "refused", code: "plan_changed" });
  });
  it("stops on a run folder without a record, and on a create the controller refuses", async () => {
    const orphan = new FakeHost(); orphan.scenarios.push(passedFirst());
    const left = await trial([{ id: "D01-1", task: "D01" }], orphan, { setup: state => mkdirSync(join(state, "runs", "D01-1"), { recursive: true }) });
    expect(left.outcome).toMatchObject({ state: "stopped", code: "run_folder_without_record" });
    expect(orphan.created).toEqual([]);
    const refused = new FakeHost(); refused.createError = new Error("general_task_input_limit");
    const created = await trial([{ id: "D01-1", task: "D01" }], refused);
    expect(created.outcome).toMatchObject({ state: "stopped", code: "create_failed" });
    expect(logEvents(created.state).find(event => event.event === "run_not_created")).toMatchObject({ code: "general_task_input_limit" });
    expect(existsSync(join(created.state, "runs", "D01-1"))).toBe(false);
    // A run whose stores cannot be read after it ended: no record, so the next window stops on its folder.
    const unread = new FakeHost(); unread.scenarios.push(passedFirst(), passedFirst());
    unread.events = () => { throw new Error("database_closed"); };
    const unrecorded = await trial([{ id: "D01-1", task: "D01" }, { id: "D02-1", task: "D02" }], unread);
    expect(unrecorded.outcome).toMatchObject({ state: "stopped", code: "record_failed", ran: 1 });
    expect(logEvents(unrecorded.state).find(event => event.event === "run_not_recorded")).toMatchObject({ run: "D01-1", code: "database_closed" });
    expect(existsSync(join(unrecorded.state, "runs", "D01-1", "record.json"))).toBe(false);
    expect(await runTrial({ planPath: unrecorded.plan, stateDirectory: unrecorded.state, until: UNTIL }, harness(unread).deps, signals()))
      .toMatchObject({ state: "stopped", code: "run_folder_without_record" });
  });
  it("cancels a created task that did not take the check, and never starts it", async () => {
    const host = new FakeHost(); host.scenarios.push(passedFirst());
    let calls = 0;
    host.availability = async () => ({ execution: true, local: true, checkModel: MODEL });
    const create = host.create.bind(host);
    host.create = input => { calls += 1; return { ...create(input), checkModel: null }; };
    const { outcome } = await trial([{ id: "D01-1", task: "D01" }], host);
    expect(outcome).toMatchObject({ state: "stopped", code: "check_not_bound", ran: 0 });
    expect([calls, host.started.length, host.cancelled]).toEqual([1, 0, [host.created[0]]]);
  });

  it("asks the controller before each run, and ends a window it cannot run with no run consumed", async () => {
    // Ready at the start and for the first run; then Docker quits before the second. The next window resumes at that run.
    const host = new FakeHost(); host.scenarios.push(passedFirst(), passedFirst());
    const ready = host.availability.bind(host);
    let asks = 0;
    host.availability = async () => (++asks === 3 ? { execution: false, local: true, checkModel: MODEL } : ready());
    const { outcome, state, plan } = await trial([{ id: "D01-1", task: "D01" }, { id: "D02-1", task: "D02" }], host);
    expect(outcome).toMatchObject({ state: "stopped", code: "execution_unavailable", ran: 1, recorded: 1 });
    expect([host.created.length, existsSync(join(state, "runs", "D02-1"))]).toEqual([1, false]);
    expect(await runTrial({ planPath: plan, stateDirectory: state, until: UNTIL }, harness(host).deps, signals())).toMatchObject({ state: "done", code: "plan_complete",
      ran: 1, recorded: 2 });
    // The check turned off between the start and the run ends the window the same way.
    const unchecked = new FakeHost(); unchecked.scenarios.push(passedFirst());
    let calls = 0;
    unchecked.availability = async () => ({ execution: true, local: true, checkModel: ++calls === 1 ? MODEL : null });
    expect((await trial([{ id: "D01-1", task: "D01" }], unchecked)).outcome).toMatchObject({ state: "stopped", code: "check_unavailable", ran: 0 });
    expect(unchecked.created).toEqual([]);
  });
  it("counts a run lost to the local runtime as an infrastructure hold, whatever its verdicts, and runs its flagged rerun next", async () => {
    const lostRuns: Scenario[] = [{ steps: [], status: "incomplete", reason: "runtime_unavailable" },
      { steps: [], status: "incomplete", reason: "execution_context_unavailable" },
      // A failed verdict, then the local model's endpoint or Docker died during the revision: arm B is not the task's last word.
      { steps: [{ output: { "memo.md": DRAFT }, outcome: "failed" }], status: "incomplete", reason: "model_unavailable" },
      { steps: [{ output: { "memo.md": DRAFT }, outcome: "failed" }], status: "incomplete", reason: "runtime_failure_progress_preserved" }];
    for (const stopRules of ["dry_run", "panel"] as const) {
      for (const lostRun of lostRuns) {
        const host = new FakeHost(), label = `${stopRules} ${lostRun.reason}`; host.scenarios.push(lostRun, passedFirst(), passedFirst());
        const { outcome, state } = await trial([{ id: "D01-1", task: "D01" }, { id: "D02-1", task: "D02" }], host, { plan: { stopRules } });
        expect(outcome, label).toMatchObject({ state: "done", code: "plan_complete", ran: 3, recorded: 3 });
        expect(readJson(join(state, "runs", "D01-1", "record.json")), label).toMatchObject({ status: "incomplete", reason: lostRun.reason, lost: "runtime_lost",
          failures: [], check: { infrastructureHold: false } });
        expect(readJson(join(state, "runs", `D01-1${RERUN_SUFFIX}`, "record.json")), label).toMatchObject({ flaggedRerunOf: "D01-1", status: "submitted", lost: null });
        expect(logEvents(state).filter(event => event.event === "run_admitted").map(event => event.run), label).toEqual(["D01-1", `D01-1${RERUN_SUFFIX}`, "D02-1"]);
      }
    }
  });
  it("treats a lost flagged rerun as a rerun held again, and counts a lost run with no rerun when reruns are off", async () => {
    const lost = (): Scenario => ({ steps: [], status: "incomplete", reason: "runtime_unavailable" });
    const admitted = (state: string) => logEvents(state).filter(event => event.event === "run_admitted").map(event => event.run);
    const two = [{ id: "D01-1", task: "D01" }, { id: "D02-1", task: "D02" }];
    // The dry run: the lost run and its lost rerun are two holds.
    const dry = new FakeHost(); dry.scenarios.push(lost(), lost(), passedFirst());
    const first = await trial(two, dry);
    expect(first.outcome).toMatchObject({ state: "stopped", code: "infrastructure_holds", ran: 2, recorded: 2 });
    // The panel counts both, gives the plan run no third attempt, and goes on.
    const panel = new FakeHost(); panel.scenarios.push(lost(), lost(), passedFirst());
    const second = await trial(two, panel, { plan: { stopRules: "panel" } });
    expect(second.outcome).toMatchObject({ state: "done", code: "plan_complete", ran: 3, recorded: 3 });
    expect(admitted(second.state)).toEqual(["D01-1", `D01-1${RERUN_SUFFIX}`, "D02-1"]);
    // Reruns off: each lost run counts, none is rerun, and the dry run stops at its second hold.
    const off = new FakeHost(); off.scenarios.push(lost(), lost(), passedFirst());
    const third = await trial([...two, { id: "D03-1", task: "D03" }], off, { plan: { flaggedReruns: false } });
    expect(third.outcome).toMatchObject({ state: "stopped", code: "infrastructure_holds", ran: 2, recorded: 2 });
    expect(admitted(third.state)).toEqual(["D01-1", "D02-1"]);
  });
  it("creates nothing when a signal or the STOP file comes while the counter is read after run_admitted", async () => {
    const cases: [string, (h: ReturnType<typeof harness>, state: string) => void][] = [["signal", h => h.signals.emit("SIGINT")],
      ["stop_file", (_h, state) => writeFileSync(join(state, "STOP"), "")]];
    for (const [code, act] of cases) {
      const host = new FakeHost(); host.scenarios.push(passedFirst());
      const { outcome, state } = await trial([{ id: "D01-1", task: "D01" }], host, { setup: (folderPath, h) => {
        // Reads 1 to 3 are the idle check's; read 4 is the counter's, after run_admitted.
        const read = h.deps.readMetrics;
        let reads = 0;
        h.deps.readMetrics = async () => { reads += 1; if (reads === 4) act(h, folderPath); return read(); };
      } });
      expect(outcome, code).toMatchObject({ state: "stopped", code, ran: 0 });
      expect([host.created, host.started], code).toEqual([[], []]);
      expect(existsSync(join(state, "runs", "D01-1")), code).toBe(false);
      expect(logEvents(state).map(event => event.event), code).toContain("run_admitted");
    }
  });
  /** The reader's extraction of a deliverable with a stylesheet: `.css` is outside its list of extensions, so that file reads as unreadable "format". */
  const cssUnreadable: TrialHost["extract"] = async (requested, files) => {
    const read = extraction(requested, files) as Extract<CloudCheckExtraction, { documents: unknown }>;
    return { ...read, documents: read.documents.filter(document => !document.path.endsWith(".css")),
      unreadable: requested.filter(item => item.path.endsWith(".css")).map(item => ({ path: item.path, role: item.role, reason: "format" })) } as CloudCheckExtraction;
  };
  const withStylesheet = { "memo.md": REVISED, "style.css": "p { margin: 0; }\n" };
  it("keeps an arm the check itself held unread, with no units and no failure: the panel goes on, and the dry run stops on the hold", async () => {
    const expected = { panel: { state: "done", code: "plan_complete", ran: 2 }, dry_run: { state: "stopped", code: "size_or_format_hold", ran: 1 } };
    for (const stopRules of ["panel", "dry_run"] as const) {
      // A writer that also wrote a stylesheet: the check held the files `check_unreadable` before any call (card section 2).
      const host = new FakeHost(); host.extractWith = cssUnreadable;
      host.scenarios.push({ steps: [{ output: withStylesheet, outcome: "held", hold: "check_unreadable", cause: "format", send: false }], status: "incomplete",
        reason: "check_unreadable" }, passedFirst());
      const { outcome, state } = await trial([{ id: "D01-1", task: "D01" }, { id: "D02-1", task: "D02" }], host, { plan: { stopRules } });
      expect(outcome, stopRules).toMatchObject(expected[stopRules]);
      expect(readJson(join(state, "runs", "D01-1", "record.json")), stopRules).toMatchObject({ failures: [], check: { sizeOrFormatHold: true, infrastructureHold: false },
        armA: { outcome: "held", hold: "check_unreadable", units: { code: "units_unreadable", count: null } } });
      expect(["memo.md", "style.css"].map(name => existsSync(join(state, "runs", "D01-1", "arm-a", "output", name))), stopRules).toEqual([true, true]);
      expect(existsSync(join(state, "runs", "D01-1", "arm-a", "units.json")), stopRules).toBe(false);
    }
  });
  it("stops both batches on units it cannot read when the check did not hold those files unread itself", async () => {
    for (const stopRules of ["dry_run", "panel"] as const) {
      // The check held for its infrastructure before reading anything, while the harness reads the files as unreadable: the two disagree.
      const host = new FakeHost(); host.extractWith = cssUnreadable;
      host.scenarios.push({ steps: [{ output: withStylesheet, outcome: "held", hold: "check_unavailable", cause: "deadline_before_check", send: false }],
        status: "incomplete", reason: "check_unavailable" }, passedFirst());
      const { outcome, state } = await trial([{ id: "D01-1", task: "D01" }, { id: "D02-1", task: "D02" }], host, { plan: { stopRules } });
      expect(outcome, stopRules).toMatchObject({ state: "stopped", code: "run_failed_closed", ran: 1 });
      expect(readJson(join(state, "runs", "D01-1", "record.json")), stopRules).toMatchObject({ failures: ["units_unreadable"],
        armA: { units: { code: "units_unreadable", count: null } } });
      expect(existsSync(join(state, "runs", "D01-1", "arm-a", "output", "style.css")), stopRules).toBe(true);
      expect(existsSync(join(state, "runs", "D01-1", "arm-a", "units.json")), stopRules).toBe(false);
    }
  });
  /** Docker quitting: the controller then reports no execution, and the units' extraction, which runs in a container, throws. */
  function dockerOf(host: FakeHost) {
    const docker = { up: true }, ready = host.availability.bind(host), extract = host.extractWith;
    host.availability = async () => (docker.up ? ready() : { execution: false, local: true, checkModel: MODEL });
    host.extractWith = async (requested, files) => { if (!docker.up) throw new Error("general_runtime_unavailable"); return extract(requested, files); };
    return docker;
  }
  const admittedRuns = (state: string) => logEvents(state).filter(event => event.event === "run_admitted").map(event => event.run);
  it("counts a run held for its infrastructure as a hold when Docker is still down to rebuild its units, and reruns it once Docker is back", async () => {
    const runs = [{ id: "D01-1", task: "D01" }, { id: "D02-1", task: "D02" }];
    // Docker quits during the revision: the local model's call fails (a run lost to the runtime), or the check's own extraction does.
    const ends: [string, Scenario, Record<string, unknown>][] = [
      ["lost", { steps: [{ output: { "memo.md": DRAFT }, outcome: "failed" }], status: "incomplete", reason: "runtime_failure_progress_preserved" },
        { lost: "runtime_lost", check: { infrastructureHold: false } }],
      ["held", { steps: [{ output: { "memo.md": DRAFT }, outcome: "failed" },
        { output: { "memo.md": REVISED }, outcome: "held", hold: "check_unavailable", cause: "extraction_unavailable", send: false }], status: "incomplete", reason: "check_unavailable" },
        { lost: null, check: { infrastructureHold: true, hold: "check_unavailable", cause: "extraction_unavailable" } }]];
    for (const stopRules of ["dry_run", "panel"] as const) {
      for (const [end, scenario, expected] of ends) {
        const label = `${stopRules} ${end}`, host = new FakeHost(), docker = dockerOf(host);
        host.scenarios.push({ ...scenario, during: () => { docker.up = false; } }, passedFirst(), passedFirst());
        const { outcome, state, plan } = await trial(runs, host, { plan: { stopRules } });
        // The run is recorded with its arms and no units, and no failure; the window then ends before the rerun, with no run consumed.
        expect(outcome, label).toMatchObject({ state: "stopped", code: "execution_unavailable", ran: 1, recorded: 1 });
        expect(readJson(join(state, "runs", "D01-1", "record.json")), label).toMatchObject({ status: "incomplete", failures: [], ...expected,
          armA: { units: { code: "units_unavailable", count: null } }, armB: { units: { code: "units_unavailable", count: null } } });
        expect(existsSync(join(state, "runs", "D01-1", "arm-a", "output", "memo.md")), label).toBe(true);
        expect(existsSync(join(state, "runs", "D01-1", "arm-a", "units.json")), label).toBe(false);
        // Docker is back: the next window runs the flagged rerun first, then the rest of the plan.
        docker.up = true;
        expect(await runTrial({ planPath: plan, stateDirectory: state, until: UNTIL }, harness(host).deps, signals()), label).toMatchObject({ state: "done",
          code: "plan_complete", ran: 2, recorded: 3 });
        expect(admittedRuns(state), label).toEqual(["D01-1", `D01-1${RERUN_SUFFIX}`, "D02-1"]);
      }
    }
  });
  /** The reader's extraction with one more paragraph in each deliverable: a request other than the one the check sent. */
  const oneMoreParagraph: TrialHost["extract"] = async (requested, files) => {
    const read = extraction(requested, files) as Extract<CloudCheckExtraction, { documents: unknown }>;
    return { ...read, documents: read.documents.map(document => (document.role === "deliverable"
      ? { ...document, blocks: [...document.blocks, { type: "paragraph", text: "One more paragraph." }] } : document)) } as CloudCheckExtraction;
  };
  it("still stops both batches on the units of a run that stands, and on units that differ from the check's on a run held for its infrastructure", async () => {
    const runs = [{ id: "D01-1", task: "D01" }, { id: "D02-1", task: "D02" }];
    for (const stopRules of ["dry_run", "panel"] as const) {
      // A run that ended on its own, then Docker quit before its units were rebuilt: the batch stops, in this window and every later one.
      const host = new FakeHost(), docker = dockerOf(host);
      host.scenarios.push({ ...passedFirst(), during: () => { docker.up = false; } }, passedFirst());
      const { outcome, state, plan } = await trial(runs, host, { plan: { stopRules } });
      expect(outcome, stopRules).toMatchObject({ state: "stopped", code: "run_failed_closed", ran: 1 });
      expect(readJson(join(state, "runs", "D01-1", "record.json")), stopRules).toMatchObject({ status: "submitted", lost: null, check: { infrastructureHold: false },
        failures: ["units_unavailable"], armA: { units: { code: "units_unavailable" } } });
      docker.up = true;
      expect(await runTrial({ planPath: plan, stateDirectory: state, until: UNTIL }, harness(host).deps, signals()), stopRules).toMatchObject({ state: "stopped",
        code: "run_failed_closed", ran: 0 });
      // A run lost to the runtime whose units differ from the ones the check sent: the harness and the check disagree.
      const differs = new FakeHost(); differs.extractWith = oneMoreParagraph;
      differs.scenarios.push({ steps: [{ output: { "memo.md": DRAFT }, outcome: "failed" }], status: "incomplete", reason: "runtime_failure_progress_preserved" }, passedFirst());
      const mismatch = await trial(runs, differs, { plan: { stopRules } });
      expect(mismatch.outcome, stopRules).toMatchObject({ state: "stopped", code: "run_failed_closed", ran: 1 });
      expect(readJson(join(mismatch.state, "runs", "D01-1", "record.json")), stopRules).toMatchObject({ lost: "runtime_lost", failures: ["units_mismatch"],
        armA: { units: { code: "units_mismatch", count: null } } });
    }
  });
  it("registers the batch only in a window that could run: a refused first window pins nothing", async () => {
    const image = `sha256:${"e".repeat(64)}`;
    const cases: [string, (host: FakeHost) => Partial<TrialDependencies>][] = [["inhibitor_failed", () => ({ startInhibitor: async () => null })],
      ["host_unavailable", () => ({ openHost: async () => { throw new Error("database is locked"); } })],
      ["execution_unavailable", host => { host.availability = async () => ({ execution: false, local: true, checkModel: MODEL }); return {}; }],
      ["check_unavailable", host => { host.checkModel = null; return {}; }]];
    for (const [code, prepare] of cases) {
      const host = new FakeHost(), first = await trial([{ id: "D01-1", task: "D01" }], host, { changes: prepare(host) });
      expect(first.outcome, code).toMatchObject({ state: "refused", code });
      expect(existsSync(join(first.state, "registration.json")), code).toBe(false);
      // The next window may bring another image, and it registers the batch.
      const next = new FakeHost(); next.scenarios.push(passedFirst());
      expect(await runTrial({ planPath: first.plan, stateDirectory: first.state, until: UNTIL }, harness(next, { imageId: () => image }).deps, signals()), code)
        .toMatchObject({ state: "done", code: "plan_complete", ran: 1 });
      expect(readJson(join(first.state, "registration.json")), code).toMatchObject({ imageId: image });
    }
  });
  /** The owner's two signals during a run: the first stops new starts, the second, SIGNAL_REPEAT_MS later, cancels the run. */
  const cancelledBy = (h: ReturnType<typeof harness>, scenario: Scenario = passedFirst()): Scenario =>
    ({ ...scenario, during: () => { h.signals.emit("SIGINT"); h.clock.now += SIGNAL_REPEAT_MS; h.signals.emit("SIGINT"); } });
  it("records the owner's cancel during a check as cancelled, never as a hold, and runs its one flagged rerun first in the next window", async () => {
    const host = new FakeHost();
    const { outcome, state, plan } = await trial([{ id: "D01-1", task: "D01" }, { id: "D02-1", task: "D02" }], host, { setup: (_state, h) => {
      host.scenarios.push(cancelledBy(h, { steps: [{ output: { "memo.md": REVISED }, outcome: "held", hold: "check_unavailable", cause: "deadline_before_check", send: false }],
        status: "incomplete", reason: "check_unavailable" })); } });
    expect(outcome).toMatchObject({ state: "stopped", code: "signal", ran: 1, recorded: 1 });
    expect(host.cancelled).toEqual([host.created[0]]);
    expect(readJson(join(state, "runs", "D01-1", "record.json"))).toMatchObject({ status: "cancelled", cancelledByOwner: true, lost: null,
      check: { hold: "check_unavailable", cause: "deadline_before_check", infrastructureHold: false } });
    // The owner starts the next window: the flagged rerun runs first, then the rest of the plan.
    host.scenarios.push(passedFirst(), passedFirst());
    expect(await runTrial({ planPath: plan, stateDirectory: state, until: UNTIL }, harness(host).deps, signals())).toMatchObject({ state: "done", code: "plan_complete",
      ran: 2, recorded: 3 });
    expect(logEvents(state).filter(event => event.event === "run_admitted").map(event => event.run)).toEqual(["D01-1", `D01-1${RERUN_SUFFIX}`, "D02-1"]);
    expect(readJson(join(state, "runs", `D01-1${RERUN_SUFFIX}`, "record.json"))).toMatchObject({ flaggedRerunOf: "D01-1", status: "submitted" });
  });
  it("stops the batch on a cancelled flagged rerun, and on a cancel when reruns are off", async () => {
    const runs = [{ id: "D01-1", task: "D01" }, { id: "D02-1", task: "D02" }];
    // Reruns off: the next window stops before anything starts.
    const off = new FakeHost();
    const first = await trial(runs, off, { plan: { flaggedReruns: false }, setup: (_state, h) => { off.scenarios.push(cancelledBy(h)); } });
    expect(first.outcome).toMatchObject({ code: "signal", ran: 1, recorded: 1 });
    off.scenarios.push(passedFirst());
    expect(await runTrial({ planPath: first.plan, stateDirectory: first.state, until: UNTIL }, harness(off).deps, signals())).toMatchObject({ state: "stopped",
      code: "run_cancelled", ran: 0, recorded: 1 });
    expect(off.created).toHaveLength(1);
    // Reruns on: the rerun runs first in the next window; cancelled too, it stops every window after.
    const on = new FakeHost();
    const second = await trial(runs, on, { setup: (_state, h) => { on.scenarios.push(cancelledBy(h)); } });
    const rerunWindow = harness(on); on.scenarios.push(cancelledBy(rerunWindow));
    expect(await runTrial({ planPath: second.plan, stateDirectory: second.state, until: UNTIL }, rerunWindow.deps, rerunWindow.signals)).toMatchObject({ code: "signal",
      ran: 1, recorded: 2 });
    expect(readJson(join(second.state, "runs", `D01-1${RERUN_SUFFIX}`, "record.json"))).toMatchObject({ flaggedRerunOf: "D01-1", cancelledByOwner: true });
    on.scenarios.push(passedFirst());
    expect(await runTrial({ planPath: second.plan, stateDirectory: second.state, until: UNTIL }, harness(on).deps, signals())).toMatchObject({ state: "stopped",
      code: "run_cancelled", ran: 0, recorded: 2 });
    expect(on.created).toHaveLength(2);
  });
  it("leaves a run as it ended when the owner's cancel did not take effect: no cancel recorded, no rerun and no stop", async () => {
    const runs = [{ id: "D01-1", task: "D01" }, { id: "D02-1", task: "D02" }];
    // As the controller: it refuses to cancel a task that already ended, and a session that had already submitted still ends submitted.
    const late: [string, (host: FakeHost) => void][] = [["refused", host => { host.cancel = () => { throw new Error("general_task_terminal"); }; }],
      ["accepted", host => { host.cancel = id => { host.cancelled.push(id); }; }]];
    for (const [cancel, controller] of late) {
      const host = new FakeHost(); controller(host);
      const first = await trial(runs, host, { setup: (_state, h) => { host.scenarios.push(cancelledBy(h)); } });
      expect(first.outcome, cancel).toMatchObject({ state: "stopped", code: "signal", ran: 1, recorded: 1, spentMicrousd: 4000 });
      expect(readJson(join(first.state, "runs", "D01-1", "record.json")), cancel).toMatchObject({ status: "submitted", cancelledByOwner: false, lost: null, failures: [],
        armB: { delivered: true } });
      expect(logEvents(first.state).filter(event => event.event === "run_cancel_refused"), cancel)
        .toEqual(cancel === "refused" ? [expect.objectContaining({ run: "D01-1", code: "general_task_terminal" })] : []);
      // The next window goes on with the plan: the delivered run is not run again, and nothing is spent on it.
      host.scenarios.push(passedFirst());
      expect(await runTrial({ planPath: first.plan, stateDirectory: first.state, until: UNTIL }, harness(host).deps, signals()), cancel).toMatchObject({ state: "done",
        code: "plan_complete", ran: 1, recorded: 2, spentMicrousd: 8000 });
      expect(admittedRuns(first.state), cancel).toEqual(["D01-1", "D02-1"]);
    }
  });
  it("never counts a run the owner cancelled as lost, whatever reason the controller stored", async () => {
    // The cancel took effect as the run failed: the controller's catch stores the cancel with the failure's reason, here one of the host's.
    const host = new FakeHost();
    host.cancel = id => { host.cancelled.push(id); host.records.get(id)!.status = "cancelled"; };
    const { outcome, state } = await trial([{ id: "D01-1", task: "D01" }], host, { setup: (_state, h) => { host.scenarios.push(cancelledBy(h,
      { steps: [{ output: { "memo.md": DRAFT }, outcome: "failed" }], status: "incomplete", reason: "runtime_failure_progress_preserved" })); } });
    expect(outcome).toMatchObject({ state: "stopped", code: "signal", ran: 1 });
    expect(readJson(join(state, "runs", "D01-1", "record.json"))).toMatchObject({ status: "cancelled", reason: "runtime_failure_progress_preserved",
      cancelledByOwner: true, lost: null, failures: [] });
  });
  /** A run in revision after a failed verdict: arm A and arm B are the draft the check sent. */
  const revising = (): Scenario => ({ steps: [{ output: { "memo.md": DRAFT }, outcome: "failed" }], status: "incomplete", reason: "runtime_failure_progress_preserved" });
  /** Docker quits during the run, then the owner cancels it, and the cancel takes effect. */
  const cancelledAsDockerQuits = (h: ReturnType<typeof harness>, docker: { up: boolean }, scenario: Scenario): Scenario => {
    const cancel = cancelledBy(h, scenario);
    return { ...cancel, during: id => { docker.up = false; cancel.during!(id); } };
  };
  it("keeps the units a cancelled run could not get off the failures, and reruns it first once Docker is back", async () => {
    const runs = [{ id: "D01-1", task: "D01" }, { id: "D02-1", task: "D02" }];
    for (const stopRules of ["dry_run", "panel"] as const) {
      const host = new FakeHost(), docker = dockerOf(host);
      const { outcome, state, plan } = await trial(runs, host, { plan: { stopRules }, setup: (_state, h) => { host.scenarios.push(cancelledAsDockerQuits(h, docker, revising())); } });
      expect(outcome, stopRules).toMatchObject({ state: "stopped", code: "signal", ran: 1, recorded: 1 });
      expect(readJson(join(state, "runs", "D01-1", "record.json")), stopRules).toMatchObject({ status: "cancelled", cancelledByOwner: true, lost: null, failures: [],
        armA: { units: { code: "units_unavailable", count: null } }, armB: { units: { code: "units_unavailable", count: null } } });
      for (const arm of ["arm-a", "arm-b"]) {
        expect(existsSync(join(state, "runs", "D01-1", arm, "output", "memo.md")), `${stopRules} ${arm}`).toBe(true);
        expect(existsSync(join(state, "runs", "D01-1", arm, "units.json")), `${stopRules} ${arm}`).toBe(false);
      }
      docker.up = true; host.scenarios.push(passedFirst(), passedFirst());
      expect(await runTrial({ planPath: plan, stateDirectory: state, until: UNTIL }, harness(host).deps, signals()), stopRules).toMatchObject({ state: "done",
        code: "plan_complete", ran: 2, recorded: 3 });
      expect(admittedRuns(state), stopRules).toEqual(["D01-1", `D01-1${RERUN_SUFFIX}`, "D02-1"]);
    }
  });
  it("stops on a cancel with no rerun to come, when Docker was down for its units, with run_cancelled and no failure", async () => {
    const runs = [{ id: "D01-1", task: "D01" }, { id: "D02-1", task: "D02" }];
    for (const stopRules of ["dry_run", "panel"] as const) {
      // Reruns off: the cancelled run is its task's only attempt.
      const off = new FakeHost(), offDocker = dockerOf(off);
      const first = await trial(runs, off, { plan: { stopRules, flaggedReruns: false }, setup: (_state, h) => {
        off.scenarios.push(cancelledAsDockerQuits(h, offDocker, revising())); } });
      expect(readJson(join(first.state, "runs", "D01-1", "record.json")), stopRules).toMatchObject({ cancelledByOwner: true, failures: [],
        armA: { units: { code: "units_unavailable" } } });
      offDocker.up = true;
      expect(await runTrial({ planPath: first.plan, stateDirectory: first.state, until: UNTIL }, harness(off).deps, signals()), stopRules).toMatchObject({ state: "stopped",
        code: "run_cancelled", ran: 0, recorded: 1 });
      // A cancelled flagged rerun: the check held D01-1 for its infrastructure, and the owner cancels its rerun as Docker quits.
      const on = new FakeHost(), onDocker = dockerOf(on);
      const second = await trial(runs, on, { plan: { stopRules }, setup: (_state, h) => { on.scenarios.push(heldInfrastructure(), cancelledAsDockerQuits(h, onDocker, revising())); } });
      expect(second.outcome, stopRules).toMatchObject({ code: "signal", ran: 2, recorded: 2 });
      expect(readJson(join(second.state, "runs", `D01-1${RERUN_SUFFIX}`, "record.json")), stopRules).toMatchObject({ flaggedRerunOf: "D01-1", cancelledByOwner: true,
        failures: [], armA: { units: { code: "units_unavailable" } } });
      onDocker.up = true;
      expect(await runTrial({ planPath: second.plan, stateDirectory: second.state, until: UNTIL }, harness(on).deps, signals()), stopRules).toMatchObject({ state: "stopped",
        code: "run_cancelled", ran: 0, recorded: 2 });
    }
  });
  it("still stops the batch on a cancelled run's units that differ from the check's, or that it cannot read where the check held none unread", async () => {
    const runs = [{ id: "D01-1", task: "D01" }, { id: "D02-1", task: "D02" }];
    const disagreements: [string, TrialHost["extract"], Scenario][] = [["units_mismatch", oneMoreParagraph, revising()],
      ["units_unreadable", cssUnreadable, { steps: [{ output: withStylesheet, outcome: "held", hold: "check_unavailable", cause: "deadline_before_check", send: false }],
        status: "incomplete", reason: "check_unavailable" }]];
    for (const stopRules of ["dry_run", "panel"] as const) {
      for (const [code, extract, scenario] of disagreements) {
        const label = `${stopRules} ${code}`, host = new FakeHost(); host.extractWith = extract;
        const { outcome, state, plan } = await trial(runs, host, { plan: { stopRules }, setup: (_state, h) => { host.scenarios.push(cancelledBy(h, scenario)); } });
        expect(outcome, label).toMatchObject({ code: "signal", ran: 1 });
        expect(readJson(join(state, "runs", "D01-1", "record.json")), label).toMatchObject({ cancelledByOwner: true, failures: [code], armA: { units: { code } } });
        host.scenarios.push(passedFirst(), passedFirst());
        expect(await runTrial({ planPath: plan, stateDirectory: state, until: UNTIL }, harness(host).deps, signals()), label).toMatchObject({ state: "stopped",
          code: "run_failed_closed", ran: 0 });
      }
    }
  });
  it("closes a run whose check events no session context claims", async () => {
    const host = new FakeHost();
    host.scenarios.push({ ...passedFirst(), during: id => { host.log.set(id, host.log.get(id)!.filter(event => event.type !== "session_started")); } });
    const { outcome, state } = await trial([{ id: "D01-1", task: "D01" }], host);
    expect(outcome).toMatchObject({ state: "stopped", code: "run_failed_closed", ran: 1 });
    expect(readJson(join(state, "runs", "D01-1", "record.json"))).toMatchObject({ failures: ["submitted_not_checked", "context_unknown"], armA: null, check: { calls: 0 } });
  });
  it("records no endpoint request count when the counter fell during the run, as after a restart", async () => {
    const host = new FakeHost(); host.endpointRequests = 10;
    host.scenarios.push({ ...passedFirst(), during: () => { host.endpointRequests = 3; } });
    const { state } = await trial([{ id: "D01-1", task: "D01" }], host);
    expect(readJson(join(state, "runs", "D01-1", "record.json"))).toMatchObject({ local: { endpointRequests: null } });
  });
  it("reports the batch's figures on every way out, the last run's included", async () => {
    const host = new FakeHost(), runs = [{ id: "D01-1", task: "D01" }, { id: "D02-1", task: "D02" }];
    // A first signal during the run lets it end; the window then stops with that run counted.
    const first = await trial(runs, host, { setup: (_state, h) => { host.scenarios.push({ ...passedFirst(), during: () => { h.signals.emit("SIGINT"); } }); } });
    expect(first.outcome).toMatchObject({ state: "stopped", code: "signal", ran: 1, recorded: 1, spentMicrousd: 4000, meanSettledMicrousd: 4000 });
    expect(logEvents(first.state).at(-1)).toMatchObject({ event: "trial_stopped", recorded: 1, meanSettledMicrousd: 4000 });
    // The STOP file written during the next window's run.
    host.scenarios.push({ ...passedFirst(), during: () => { writeFileSync(join(first.state, "STOP"), ""); } });
    expect(await runTrial({ planPath: first.plan, stateDirectory: first.state, until: UNTIL }, harness(host).deps, signals())).toMatchObject({ state: "stopped",
      code: "stop_file", ran: 1, recorded: 2, spentMicrousd: 8000, meanSettledMicrousd: 4000 });
    // A later window refused at its start still reports the batch so far.
    rmSync(join(first.state, "STOP")); host.checkModel = null;
    expect(await runTrial({ planPath: first.plan, stateDirectory: first.state, until: UNTIL }, harness(host).deps, signals())).toMatchObject({ state: "refused",
      code: "check_unavailable", ran: 0, recorded: 2, spentMicrousd: 8000, meanSettledMicrousd: 4000 });
  });
});
