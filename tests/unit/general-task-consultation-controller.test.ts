import Database from "better-sqlite3";
import { randomUUID } from "node:crypto";
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { GeneralTaskController, type GeneralTaskControllerOptions } from "../../src/main/general-tasks/controller";
import { resolveConsultantProfile } from "../../src/main/general-tasks/consultant-config";
import { resolveCloudCheckProfile } from "../../src/main/general-tasks/cloud-check-config";
import type { CloudCheckScanHitStop } from "../../src/main/general-tasks/cloud-check-ledger";
import { CLOUD_CHECK_STOP_MARKER_FILE } from "../../src/main/general-tasks/cloud-check-stop-marker";
import type { CloudCheckLedger, CloudCheckReserveRequest } from "../../src/main/private-agent/cloud-check";
import { canonical, digest } from "../../src/main/private-agent/contracts";
import { readConsultation } from "../../src/main/private-agent/consultation";
import type { GeneralJobOptions } from "../../src/main/private-agent/runner";
import type { SoarConfig } from "../../src/main/config";
import type { GeneralTaskSnapshot } from "../../src/shared/general-task-contracts";

const cleanup: (() => void | Promise<void>)[] = [];
afterEach(async () => { for (const action of cleanup.splice(0).reverse()) await action(); });

function fixture() {
  const root = mkdtempSync(join(tmpdir(), "soar-consultation-controller-"));
  cleanup.push(() => rmSync(root, { recursive: true, force: true }));
  const db = new Database(join(root, "desktop.sqlite")); cleanup.push(() => { db.close(); });
  const env: NodeJS.ProcessEnv = { SOAR_GENERAL_CONSULTANT_ENDPOINT: "https://consultant.example/v1/chat/completions",
    SOAR_GENERAL_CONSULTANT_MODEL: "synthetic-advisor", SOAR_GENERAL_CONSULTANT_ACCOUNT_ID: "synthetic-account",
    SOAR_GENERAL_CONSULTANT_CREDENTIAL_VERSION: "1", SOAR_GENERAL_CONSULTANT_API_KEY: "synthetic-host-session-token",
    SOAR_GENERAL_CONSULTANT_MAX_OUTPUT_TOKENS: "256", SOAR_GENERAL_CONSULTANT_INPUT_MICROUSD_PER_MILLION: "1000000",
    SOAR_GENERAL_CONSULTANT_OUTPUT_MICROUSD_PER_MILLION: "2000000", SOAR_GENERAL_CONSULTANT_TIMEOUT_MS: "5000",
    SOAR_GENERAL_CONSULTANT_MAX_FEE_MICROUSD: "100000" };
  const config: SoarConfig = { providerMode: "local", hybridSimulationEnabled: false, fakeCloudScenario: "success", fakeDelayMs: 0, generalTaskProfile: "standard",
    vllm: { baseUrl: "http://127.0.0.1:9999/v1", apiKey: "synthetic-local-token", model: "unit-coordinator", costPolicy: "local_zero_cost", maxOutputTokens: 4096, timeoutMs: 300000 },
    limits: { inferenceRounds: 24, toolCalls: 24 }, context: { maxInputTokens: 32000, safetyMargin: 0.2 } };
  const executions: GeneralJobOptions[] = [];
  let terminal = false, hold = false;
  let release: (() => void) | undefined;
  const options: GeneralTaskControllerOptions = { database: db, dataRoot: join(root, "tasks"), config: () => config,
    imageId: () => `sha256:${"a".repeat(64)}`, runtimeIdentity: () => digest("controlled runtime"),
    consultantProfile: () => resolveConsultantProfile(env), testing: { readiness: async () => {}, runnerFactory: args => ({
      pause() {}, cancel() {}, async run(signal) {
        executions.push(args);
        const { store, jobId, contextId, checkpoints, consultation } = args, owner = randomUUID();
        store.acquireRun(contextId, owner, "unix:///synthetic-controller.sock");
        try {
          if (!consultation?.view()) {
            const operationId = randomUUID();
            store.append(jobId, { type: "model_started", contextId, operationId });
            store.append(jobId, { type: "model_finished", contextId, operationId });
            store.append(jobId, { type: "tool_started", contextId, operationId, name: "request_consultation" });
            const snapshot = checkpoints.save([{ path: "output/draft.txt", bytes: Buffer.from("Synthetic draft text.") },
              { path: "scratch/omitted.txt", bytes: Buffer.from("Omitted synthetic material.") }]);
            store.atomic(() => {
              store.append(jobId, { type: "checkpoint", contextId, snapshot, sha256: checkpoints.fingerprint(snapshot) });
              consultation?.propose({ question: "Find an issue in this draft.", artifactPaths: ["output/draft.txt"] }, snapshot);
              store.append(jobId, { type: "tool_finished", contextId, operationId, output: "Consultation paused." });
            });
            if (hold) await new Promise<void>(done => { release = done; });
            return { status: "paused" as const, reason: "consultation_pending", snapshot, checks: [], modelCalls: 1 };
          }
          const advice = await consultation.resume(signal ?? new AbortController().signal);
          const snapshot = checkpoints.save([{ path: "output/report.md", bytes: Buffer.from(advice) }]);
          const checks = [{ id: "desktop_artifact_structure", passed: true }];
          store.append(jobId, { type: "checkpoint", contextId, snapshot, sha256: checkpoints.fingerprint(snapshot) });
          if (terminal) store.append(jobId, { type: "completed", contextId, snapshot, verifiedSnapshotSha256: checkpoints.fingerprint(snapshot), checks });
          return { status: terminal ? "completed" as const : "paused" as const, reason: "synthetic_continuation", snapshot, checks, modelCalls: 1 };
        } finally {
          store.releaseRun(contextId, owner, true);
          store.append(jobId, { type: "run_ended", contextId, elapsedMs: 5, cleanupConfirmed: true });
        }
      },
    }) } };
  let controller = new GeneralTaskController(options); cleanup.push(() => controller.close());
  const create = () => controller.create({ goal: "Make an arbitrary small report.", outputName: "report.md", publicOrSynthetic: true, routing: "ask_before_consulting" });
  const start = async () => { const task = create(); controller.start(task.id); await controller.wait(task.id); return controller.get(task.id); };
  const ref = (task: GeneralTaskSnapshot) => ({ id: task.id, proposalId: task.consultation!.proposalId, proposalSha256: task.consultation!.proposalSha256 });
  return { db, env, executions, options, create, start, ref, get controller() { return controller; },
    async reopen() { await controller.close(); controller = new GeneralTaskController(options); },
    hold() { hold = true; }, release() { release?.(); hold = false; }, finish() { terminal = true; } };
}

describe("desktop consultation authority and continuity", () => {
  it("is absent without an explicit session profile and keeps local-only available", async () => {
    const f = fixture(); delete f.env.SOAR_GENERAL_CONSULTANT_API_KEY;
    expect((await f.controller.availability()).consultation).toMatchObject({ available: false });
    expect(() => f.create()).toThrow("general_task_configuration_changed");
    const local = f.controller.create({ goal: "Write locally.", outputName: "report.md", publicOrSynthetic: true });
    expect(local.routing).toBe("local_only"); expect(local.consultation).toBeUndefined(); expect(local.fees).toBeUndefined();
    expect(f.executions).toHaveLength(0);
  });
  it.each(["API_KEY", "MAX_FEE_MICROUSD", "INPUT_MICROUSD_PER_MILLION", "MODEL"])("binds queued tasks to their original %s", field => {
    const f = fixture(), task = f.create();
    f.env[`SOAR_GENERAL_CONSULTANT_${field}`] = field === "API_KEY" ? "changed-session-token" : field === "MODEL" ? "another-model" : "300000";
    expect(() => f.controller.start(task.id)).toThrow("general_task_configuration_changed"); expect(f.executions).toHaveLength(0);
  });
  it("retains pending preview and exact priced grant across restart without sending", async () => {
    const f = fixture(), task = await f.start(), args = f.executions[0]!, ref = f.ref(task);
    expect(task).toMatchObject({ status: "paused", canResume: false, modelCalls: 1, toolCalls: 1, cleanupConfirmed: true, consultation: { state: "pending" } });
    expect(args.store.policy(task.id)).toMatchObject({ mode: "cloud_help", revision: 0, maxRequests: 40, maxFeeMicrousd: 100000 });
    const preview = f.controller.previewConsultation(ref);
    expect(preview).toMatchObject({ state: "pending", selectedPaths: ["output/draft.txt"], omittedPaths: ["scratch/omitted.txt"], maxOutputTokens: 256 });
    expect(digest(preview.packet)).toBe(preview.packetSha256);
    expect(preview.packet).toContain("Synthetic draft text."); expect(preview.packet).not.toContain("Omitted synthetic material.");
    expect(JSON.stringify(preview)).not.toContain(f.env.SOAR_GENERAL_CONSULTANT_API_KEY);
    expect(args.store.dispatches(task.id)).toEqual([]);
    await f.reopen();
    expect(f.controller.previewConsultation(ref)).toEqual(preview);
    expect(() => f.controller.resume(task.id)).toThrow("general_task_resume_denied");
    expect(() => f.controller.decideConsultation({ ...ref, proposalSha256: digest("other packet"), decision: "approve" })).toThrow();
    const approved = f.controller.decideConsultation({ ...ref, decision: "approve" });
    expect(approved).toMatchObject({ status: "paused", canResume: true, modelCalls: 1, consultation: { state: "approved" } });
    const grants = f.db.prepare("SELECT value FROM private_agent_grants WHERE job_id=?").all(task.id) as { value: string }[];
    expect(grants).toHaveLength(1);
    expect(JSON.parse(grants[0]!.value)).toMatchObject({ remainingUses: 1, revoked: false, packetSha256: preview.packetSha256,
      approval: { proposalId: ref.proposalId, proposalSha256: ref.proposalSha256, maxFeeMicrousd: preview.maxFeeMicrousd } });
    expect(() => f.controller.decideConsultation({ ...ref, decision: "approve" })).toThrow();
    expect(args.store.dispatches(task.id)).toEqual([]);
    expect(f.controller.get(task.id).fees).toEqual({ reservedMicrousd: 0, settledMicrousd: 0 });
  });
  it("keeps an approved consultation resumable under the heavy budget after more than eighteen calls", async () => {
    const f = fixture(); f.options.config().generalTaskProfile = "heavy";
    const task = await f.start(), args = f.executions[0]!;
    for (let i = 0; i < 30; i++) {
      args.store.append(task.id, { type: "model_started", operationId: `heavy_${i}`, contextId: args.contextId });
      args.store.append(task.id, { type: "model_finished", operationId: `heavy_${i}`, contextId: args.contextId });
    }
    f.controller.previewConsultation(f.ref(task));
    const approved = f.controller.decideConsultation({ ...f.ref(task), decision: "approve" });
    expect(approved).toMatchObject({ status: "paused", canResume: true, modelCalls: 31, consultation: { state: "approved" } });
    f.finish(); f.controller.resume(task.id); await f.controller.wait(task.id);
    // Resume was admitted and the worker ran a second time with the approved allowance; the
    // fixture's consultant endpoint is unreachable by design, so the outcome of that attempt is not asserted.
    expect(f.executions).toHaveLength(2);
  });
  it.each(["context", "profile", "deadline", "allowance"])("blocks %s drift at approval", async changed => {
    const f = fixture(), task = await f.start(), args = f.executions[0]!;
    f.controller.previewConsultation(f.ref(task));
    if (changed === "context") args.store.addSources(args.contextId, [{ id: "new_source", version: digest("new"), classification: "private", synthetic: true }]);
    if (changed === "profile") f.env.SOAR_GENERAL_CONSULTANT_MAX_FEE_MICROUSD = "200000";
    if (changed === "deadline") {
      const row = JSON.parse((f.db.prepare("SELECT value FROM general_tasks WHERE id=?").get(task.id) as { value: string }).value);
      row.startedAt = Date.now() - 900001; f.db.prepare("UPDATE general_tasks SET value=? WHERE id=?").run(canonical(row), task.id);
    }
    if (changed === "allowance") for (let i = 0; i < 18; i++) {
      args.store.append(task.id, { type: "model_started", operationId: `extra_${i}`, contextId: args.contextId });
      args.store.append(task.id, { type: "model_finished", operationId: `extra_${i}`, contextId: args.contextId });
    }
    expect(() => f.controller.decideConsultation({ ...f.ref(task), decision: "approve" })).toThrow();
    expect(f.db.prepare("SELECT COUNT(*) AS n FROM private_agent_grants").get()).toEqual({ n: 0 });
    expect(args.store.dispatches(task.id)).toEqual([]);
  });
  it.each(["decline", "revoke"] as const)("records %s without a configured profile or new authority", async decision => {
    const f = fixture(), task = await f.start(), ref = f.ref(task);
    if (decision === "revoke") { f.controller.previewConsultation(ref); f.controller.decideConsultation({ ...ref, decision: "approve" }); }
    delete f.env.SOAR_GENERAL_CONSULTANT_API_KEY;
    f.controller.decideConsultation({ ...ref, decision });
    expect(f.controller.previewConsultation(ref).state).toBe(decision === "decline" ? "declined" : "revoked");
    expect(f.executions[0]!.store.dispatches(task.id)).toEqual([]);
    if (decision === "revoke") {
      const row = f.db.prepare("SELECT value FROM private_agent_grants WHERE job_id=?").get(task.id) as { value: string };
      expect(JSON.parse(row.value)).toMatchObject({ revoked: true, remainingUses: 1 });
    }
  });
  it("continues a declined request locally in the same session and retains source context", async () => {
    const f = fixture(), task = await f.start(), args = f.executions[0]!;
    const start = args.store.events(task.id).find(event => event.type === "session_started");
    f.controller.decideConsultation({ ...f.ref(task), decision: "decline" }); f.finish();
    f.controller.resume(task.id); await f.controller.wait(task.id);
    const done = f.controller.get(task.id);
    expect(done).toMatchObject({ status: "submitted", modelCalls: 1, toolCalls: 1, consultation: { state: "declined" }, independentAcceptance: "not_evaluated" });
    expect(args.store.events(task.id).filter(event => event.type === "session_started")).toEqual([start]);
    expect(args.store.dispatches(task.id)).toEqual([]);
    expect(args.store.context(args.contextId).sources.some(source => source.id.startsWith("consult_"))).toBe(true);
  });
  it("records a verdict on a version 3 submitted task without moving its finish time, and receipts a declined consultation as a local arm", async () => {
    const f = fixture(), task = await f.start();
    f.controller.decideConsultation({ ...f.ref(task), decision: "decline" }); f.finish();
    f.controller.resume(task.id); await f.controller.wait(task.id);
    const done = f.controller.get(task.id); expect(done).toMatchObject({ status: "submitted", consultation: { state: "declined" } });
    const after = f.controller.recordVerdict({ id: task.id, decision: "accept", ownerMinutes: 5, interventions: 0, exportedThroughApp: true });
    expect(after).toMatchObject({ status: "submitted", independentAcceptance: "not_evaluated", updatedAt: done.updatedAt, elapsedMs: done.elapsedMs, fees: { settledMicrousd: 0 } });
    const receipt = JSON.parse(f.controller.verdictReceipt(task.id).bytes.toString("utf8"));
    expect(receipt).toMatchObject({ arm: "local-standard", usd: 0, modelCalls: done.modelCalls, toolCalls: done.toolCalls, wallSeconds: Math.round(done.elapsedMs / 100) / 10, runStatus: "submitted" });
    expect(JSON.stringify(receipt)).not.toContain("consultant.example"); expect(JSON.stringify(receipt)).not.toContain("Make an arbitrary");
    await f.reopen();
    expect(f.controller.get(task.id)).toMatchObject({ verdict: after.verdict, updatedAt: done.updatedAt });
  });
  it("blocks approval until the active worker and its claim are released", async () => {
    const f = fixture(); f.hold(); const task = f.create(); f.controller.start(task.id);
    for (let i = 0; i < 30 && !f.controller.get(task.id).consultation; i++) await Promise.resolve();
    const active = f.controller.get(task.id);
    f.controller.previewConsultation(f.ref(active));
    expect(active.consultation?.state).toBe("pending"); expect(active.cleanupConfirmed).toBe(false);
    expect(() => f.controller.decideConsultation({ ...f.ref(active), decision: "approve" })).toThrow("general_task_consultation_busy");
    f.release(); await f.controller.wait(task.id);
    expect(f.controller.decideConsultation({ ...f.ref(active), decision: "approve" }).consultation?.state).toBe("approved");
  });
  it("does not replay a consultation attempt missing its durable response after reopen", async () => {
    const f = fixture(), task = await f.start(), args = f.executions[0]!, ref = f.ref(task);
    f.controller.previewConsultation(ref);
    f.controller.decideConsultation({ ...ref, decision: "approve" });
    args.store.append(task.id, { type: "consultation_attempted", contextId: args.contextId, proposalId: ref.proposalId, proposalSha256: ref.proposalSha256 });
    await f.reopen();
    expect(f.controller.get(task.id)).toMatchObject({ canResume: false, modelCalls: 2, consultation: { state: "uncertain" } });
    expect(readConsultation(args.store, task.id)?.uncertain).toBe(true);
    expect(() => f.controller.resume(task.id)).toThrow("general_task_resume_denied");
    expect(args.store.dispatches(task.id)).toEqual([]);
  });
  it("advances desktop revision when fees are reserved or a dispatch becomes unknown", async () => {
    const f = fixture(), task = await f.start(), args = f.executions[0]!, ref = f.ref(task);
    const preview = f.controller.previewConsultation(ref);
    const approved = f.controller.decideConsultation({ ...ref, decision: "approve" });
    const raw = f.db.prepare("SELECT value FROM private_agent_grants WHERE job_id=?").get(task.id) as { value: string };
    const grant = JSON.parse(raw.value);
    const receipt = args.store.commit({ jobId: task.id, contextId: args.contextId, contextSha256: grant.contextSha256,
      packetSha256: grant.packetSha256, destinationId: grant.destinationId, destinationSha256: grant.destinationSha256,
      purpose: grant.purpose, policyRevision: grant.policyRevision, approval: grant.approval,
      reservedFeeMicrousd: grant.approval.maxFeeMicrousd, scan: { status: "complete", detector: "synthetic_store_test" } }, () => {}, grant.id);
    const committed = f.controller.get(task.id);
    expect(committed.revision).toBeGreaterThan(approved.revision);
    expect(committed.fees).toEqual({ reservedMicrousd: preview.maxFeeMicrousd, settledMicrousd: 0 });
    args.store.unknown(receipt.id);
    const unknown = f.controller.get(task.id);
    expect(unknown.revision).toBeGreaterThan(committed.revision);
    expect(unknown).toMatchObject({ canResume: false, modelCalls: 2, consultation: { state: "uncertain" } });
    expect(unknown.fees).toEqual(committed.fees);
  });
  // Backlog item 6, finding A6 (BL-20261109-0336-desktop-resume-reasons-design).
  it("backlog item 6: keeps the version 3 clock live while a resumable runtime_unavailable stop waits, and resumes once the runtime is back", async () => {
    const f = fixture(), task = await f.start();
    f.controller.decideConsultation({ ...f.ref(task), decision: "decline" });
    f.options.testing!.readiness = async () => { throw new Error("synthetic docker unavailable"); };
    f.controller.resume(task.id); await f.controller.wait(task.id);
    const stopped = f.controller.get(task.id);
    expect(stopped).toMatchObject({ status: "incomplete", canResume: true });
    const later = Date.now() + 60_000, clock = vi.spyOn(Date, "now").mockReturnValue(later);
    try { expect(f.controller.get(task.id).elapsedMs - stopped.elapsedMs).toBeGreaterThanOrEqual(60_000); } finally { clock.mockRestore(); }
    f.options.testing!.readiness = async () => {}; f.finish();
    f.controller.resume(task.id); await f.controller.wait(task.id);
    expect(f.controller.get(task.id)).toMatchObject({ status: "submitted", consultation: { state: "declined" } });
  });
  it("backlog item 6: offers no Resume once the approved consultation's one request failed with a confirmed outcome", async () => {
    const f = fixture(), task = await f.start(), args = f.executions[0]!, ref = f.ref(task);
    f.controller.previewConsultation(ref); f.controller.decideConsultation({ ...ref, decision: "approve" });
    const grant = JSON.parse((f.db.prepare("SELECT value FROM private_agent_grants WHERE job_id=?").get(task.id) as { value: string }).value);
    args.store.append(task.id, { type: "consultation_attempted", contextId: args.contextId, proposalId: ref.proposalId, proposalSha256: ref.proposalSha256 });
    const receipt = args.store.commit({ jobId: task.id, contextId: args.contextId, contextSha256: grant.contextSha256,
      packetSha256: grant.packetSha256, destinationId: grant.destinationId, destinationSha256: grant.destinationSha256,
      purpose: grant.purpose, policyRevision: grant.policyRevision, approval: grant.approval,
      reservedFeeMicrousd: grant.approval.maxFeeMicrousd, scan: { status: "complete", detector: "synthetic_store_test" } }, () => {}, grant.id);
    args.store.resolveFailure(receipt.id, "failed", { phase: "transport", code: "connection_failed", elapsedMs: 1, timeoutMs: 5000 });
    expect(readConsultation(args.store, task.id)).toMatchObject({ status: "failed", uncertain: false });
    const view = f.controller.get(task.id);
    expect(view).toMatchObject({ status: "paused", canResume: false });
    expect(view.reason).toContain("consultation request was attempted and did not succeed"); expect(view.reason).not.toContain("_");
    // The panel labels a failed consultation uncertain, so the text claims no certainty of its own.
    expect(view.consultation?.state).toBe("uncertain"); expect(view.reason).not.toContain("confirmed");
    expect(() => f.controller.resume(task.id)).toThrow("general_task_resume_denied");
    await f.reopen();
    expect(f.controller.get(task.id)).toMatchObject({ canResume: false, reason: view.reason });
    expect(f.executions).toHaveLength(1);
  });
  it("backlog item 6: keys the version 3 clock on the reason's class, live past a withheld Resume and stopped for a terminal reason", async () => {
    // A resumable runtime_unavailable stop whose allowance is spent offers no Resume, and its clock still runs to the budget.
    const f = fixture(), task = await f.start(), args = f.executions[0]!;
    f.controller.decideConsultation({ ...f.ref(task), decision: "decline" });
    f.options.testing!.readiness = async () => { throw new Error("synthetic docker unavailable"); };
    f.controller.resume(task.id); await f.controller.wait(task.id);
    for (let i = 0; i < 20; i++) {
      args.store.append(task.id, { type: "model_started", operationId: `spent_${i}`, contextId: args.contextId });
      args.store.append(task.id, { type: "model_finished", operationId: `spent_${i}`, contextId: args.contextId });
    }
    const spent = f.controller.get(task.id);
    expect(spent).toMatchObject({ status: "incomplete", canResume: false });
    let clock = vi.spyOn(Date, "now").mockReturnValue(Date.now() + 60_000);
    try { expect(f.controller.get(task.id).elapsedMs - spent.elapsedMs).toBeGreaterThanOrEqual(60_000); } finally { clock.mockRestore(); }
    // A terminal stop's clock stays at its last update.
    const g = fixture(), other = await g.start();
    g.controller.decideConsultation({ ...g.ref(other), decision: "decline" });
    const row = JSON.parse((g.db.prepare("SELECT value FROM general_tasks WHERE id=?").get(other.id) as { value: string }).value);
    g.db.prepare("UPDATE general_tasks SET value=? WHERE id=?").run(canonical({ ...row, attestationIdentity: digest("another attestation") }), other.id);
    g.controller.resume(other.id); await g.controller.wait(other.id);
    const ended = g.controller.get(other.id);
    expect(ended).toMatchObject({ status: "incomplete", canResume: false }); expect(ended.reason).toContain("cannot resume");
    clock = vi.spyOn(Date, "now").mockReturnValue(Date.now() + 60_000);
    try { expect(g.controller.get(other.id).elapsedMs).toBe(ended.elapsedMs); } finally { clock.mockRestore(); }
  });
  it("backlog item 6: offers no Resume when the approved consultation's request failed and the run then stopped incomplete", async () => {
    const f = fixture(), task = await f.start(), ref = f.ref(task), first = f.options.testing!.runnerFactory!;
    f.controller.previewConsultation(ref); f.controller.decideConsultation({ ...ref, decision: "approve" });
    // The resumed run attempts the consultation, its request fails with a confirmed outcome, and the run stops with the error.
    f.options.testing!.runnerFactory = args => ({ pause() {}, cancel() {}, async run() {
      f.executions.push(args);
      const { store, jobId, contextId } = args;
      const grant = JSON.parse((f.db.prepare("SELECT value FROM private_agent_grants WHERE job_id=?").get(jobId) as { value: string }).value);
      store.append(jobId, { type: "consultation_attempted", contextId, proposalId: ref.proposalId, proposalSha256: ref.proposalSha256 });
      const receipt = store.commit({ jobId, contextId, contextSha256: grant.contextSha256, packetSha256: grant.packetSha256, destinationId: grant.destinationId,
        destinationSha256: grant.destinationSha256, purpose: grant.purpose, policyRevision: grant.policyRevision, approval: grant.approval,
        reservedFeeMicrousd: grant.approval.maxFeeMicrousd, scan: { status: "complete", detector: "synthetic_store_test" } }, () => {}, grant.id);
      store.resolveFailure(receipt.id, "failed", { phase: "transport", code: "connection_failed", elapsedMs: 1, timeoutMs: 5000 });
      throw new Error("synthetic consultation failure");
    } });
    f.controller.resume(task.id); await f.controller.wait(task.id);
    f.options.testing!.runnerFactory = first;
    const view = f.controller.get(task.id);
    expect(view).toMatchObject({ status: "incomplete", canResume: false });
    expect(view.reason).toContain("consultation request was attempted and did not succeed");
    expect(() => f.controller.resume(task.id)).toThrow("general_task_resume_denied"); expect(f.executions).toHaveLength(2);
  });

  it("backlog item 6 (6.3): a consultation decision never re-opens a task that damaged storage ended", async () => {
    const f = fixture(), original = f.options.testing!.runnerFactory!;
    // After the approval, the next run trips on the draft's lost blob before any dispatch and keeps only the error's class.
    f.options.testing!.runnerFactory = args => args.consultation?.view() ? { pause() {}, cancel() {}, async run() {
      f.executions.push(args);
      const { store, jobId, contextId } = args, owner = randomUUID();
      store.acquireRun(contextId, owner, "unix:///synthetic-controller.sock");
      try {
        rmSync(join(f.options.dataRoot, "checkpoints", jobId, digest("Synthetic draft text.")), { force: true });
        store.append(jobId, { type: "runtime_failure", contextId, code: "Error" });
        return { status: "incomplete" as const, reason: "runtime_failure_progress_preserved", snapshot: [], checks: [], modelCalls: 0 };
      } finally { store.releaseRun(contextId, owner, true); store.append(jobId, { type: "run_ended", contextId, elapsedMs: 5, cleanupConfirmed: true }); }
    } } : original(args);
    const pending = await f.start(), ref = f.ref(pending);
    f.controller.previewConsultation(ref); f.controller.decideConsultation({ ...ref, decision: "approve" });
    f.controller.resume(pending.id); await f.controller.wait(pending.id);
    const stopped = f.controller.get(pending.id);
    expect(stopped).toMatchObject({ status: "incomplete", canResume: false }); expect(stopped.reason).toContain("no longer match what it recorded");
    expect(f.controller.decideConsultation({ ...ref, decision: "revoke" })).toMatchObject({ status: "incomplete", canResume: false, reason: stopped.reason });
    expect(() => f.controller.resume(pending.id)).toThrow("general_task_resume_denied"); expect(f.executions).toHaveLength(2);
  });
  it("backlog item 6 (6.4): a Revoke re-opens a task its approved consultation's budget stop ended, which a resume alone cannot", async () => {
    const f = fixture(), original = f.options.testing!.runnerFactory!;
    // After the approval, the run finds that the approved consultation no longer fits the remaining allowance (runner.ts) and stops before any dispatch.
    f.options.testing!.runnerFactory = args => args.consultation?.view()?.status === "approved" ? { pause() {}, cancel() {}, async run() {
      f.executions.push(args);
      const { store, jobId, contextId } = args, owner = randomUUID();
      store.acquireRun(contextId, owner, "unix:///synthetic-controller.sock");
      try { return { status: "incomplete" as const, reason: "consultation_budget_unavailable", snapshot: [], checks: [], modelCalls: 0 }; }
      finally { store.releaseRun(contextId, owner, true); store.append(jobId, { type: "run_ended", contextId, elapsedMs: 5, cleanupConfirmed: true }); }
    } } : original(args);
    const pending = await f.start(), ref = f.ref(pending);
    f.controller.previewConsultation(ref); f.controller.decideConsultation({ ...ref, decision: "approve" });
    f.controller.resume(pending.id); await f.controller.wait(pending.id);
    const stopped = f.controller.get(pending.id);
    expect(stopped).toMatchObject({ status: "incomplete", canResume: false });
    expect(stopped.reason).toBe("The approved consultation no longer fits the task's remaining allowance, so it was not sent and nothing is uncertain. Revoking it lets a resume continue locally within what remains; a resume alone would stop the same way.");
    expect(() => f.controller.resume(pending.id)).toThrow("general_task_resume_denied");
    // Only a Revoke can follow an approval. A Decline is refused; a second approval is refused for want of a fresh preview (cleared after every
    // decision), and after one because the consultation is no longer pending. The task stays stopped.
    expect(() => f.controller.decideConsultation({ ...ref, decision: "decline" })).toThrow("consultation_decision_closed");
    expect(() => f.controller.decideConsultation({ ...ref, decision: "approve" })).toThrow("general_task_consultation_preview_required");
    f.controller.previewConsultation(ref);
    expect(() => f.controller.decideConsultation({ ...ref, decision: "approve" })).toThrow("consultation_stale_decision");
    expect(f.controller.get(pending.id)).toMatchObject({ status: "incomplete", canResume: false });
    // The Revoke removes the cause: the task re-opens, and the resumed run continues locally to submission with nothing sent.
    expect(f.controller.decideConsultation({ ...ref, decision: "revoke" })).toMatchObject({ status: "paused", canResume: true, consultation: { state: "revoked" } });
    f.finish(); f.controller.resume(pending.id); await f.controller.wait(pending.id);
    expect(f.controller.get(pending.id)).toMatchObject({ status: "submitted", consultation: { state: "revoked" } });
    expect(f.executions).toHaveLength(3); expect(f.executions[0]!.store.dispatches(pending.id)).toEqual([]);
  });
  it("backlog item 6 (6.4): a Revoke clicked while the stopping run is still ending re-opens the task when the run ends", async () => {
    const f = fixture(), original = f.options.testing!.runnerFactory!;
    let revoke: (() => void) | undefined;
    // The runner has read the approval and stops on the allowance; the owner revokes before the run returns, while its record is still active.
    f.options.testing!.runnerFactory = args => args.consultation?.view()?.status === "approved" ? { pause() {}, cancel() {}, async run() {
      f.executions.push(args);
      const { store, jobId, contextId } = args, owner = randomUUID();
      store.acquireRun(contextId, owner, "unix:///synthetic-controller.sock");
      try { revoke?.(); return { status: "incomplete" as const, reason: "consultation_budget_unavailable", snapshot: [], checks: [], modelCalls: 0 }; }
      finally { store.releaseRun(contextId, owner, true); store.append(jobId, { type: "run_ended", contextId, elapsedMs: 5, cleanupConfirmed: true }); }
    } } : original(args);
    const pending = await f.start(), ref = f.ref(pending);
    f.controller.previewConsultation(ref); f.controller.decideConsultation({ ...ref, decision: "approve" });
    let during: GeneralTaskSnapshot | undefined;
    revoke = () => { during = f.controller.decideConsultation({ ...ref, decision: "revoke" }); };
    f.controller.resume(pending.id); await f.controller.wait(pending.id);
    // The Revoke was recorded on the running task, which it could not reset; the run's end cures the stop instead.
    expect(during).toMatchObject({ status: "running", consultation: { state: "revoked" } });
    expect(f.controller.get(pending.id)).toMatchObject({ status: "paused", canResume: true, consultation: { state: "revoked" } });
    f.finish(); f.controller.resume(pending.id); await f.controller.wait(pending.id);
    expect(f.controller.get(pending.id)).toMatchObject({ status: "submitted" }); expect(f.executions[0]!.store.dispatches(pending.id)).toEqual([]);
  });
});

// The cloud check (docs/experiments/cloud-check-card-2026-12-05.md, step 2) beside a consultation: its profile on the loopback fixture,
// where nothing listens, and a ledger whose status the test sets. The consultation reads only the stop a scan hit makes.
const CHECK_ENV = { NODE_ENV: "test", SOAR_CLOUD_CHECK_ENDPOINT: "http://127.0.0.1:9/v1/chat/completions", SOAR_CLOUD_CHECK_LOOPBACK_FIXTURE: "true",
  SOAR_CLOUD_CHECK_MODEL: "unit-checker", SOAR_CLOUD_CHECK_ACCOUNT_ID: "unit-account", SOAR_CLOUD_CHECK_CREDENTIAL_VERSION: "1", SOAR_CLOUD_CHECK_API_KEY: "unit-check-key",
  SOAR_CLOUD_CHECK_INPUT_MICROUSD_PER_MILLION: "1000000", SOAR_CLOUD_CHECK_OUTPUT_MICROUSD_PER_MILLION: "4000000", SOAR_CLOUD_CHECK_TIMEOUT_MS: "5000",
  SOAR_CLOUD_CHECK_PRIVATE_MARKERS: "Unit Owner", SOAR_CLOUD_CHECK_ALLOCATION_MICROUSD: "30000000", SOAR_CLOUD_CHECK_CAMPAIGN_ID: "unit-campaign",
  SOAR_CLOUD_CHECK_LEDGER_DIR: tmpdir() };
function withCheck(f: ReturnType<typeof fixture>) {
  const profile = resolveCloudCheckProfile(CHECK_ENV);
  if (!profile) throw new Error("unit cloud check profile invalid");
  // The ledger first recorded the campaign at `createdAt`, after the markers' stops below (T1, T2), unless a test says otherwise.
  const state: { status: ReturnType<CloudCheckLedger["status"]>; opens: number; throws: boolean; scanHit?: CloudCheckScanHitStop; createdAt?: string } =
    { status: { open: true }, opens: 0, throws: false, createdAt: "2026-12-06T12:00:00.000Z" };
  f.options.cloudCheckProfile = () => profile;
  f.options.cloudCheckLedger = () => {
    state.opens++;
    if (state.throws) throw new Error("unit_ledger_cannot_open");
    return { status: () => state.status, reserve: () => ({ ok: false, reason: "unit_never_reserves" }), settle() {}, release() {}, stop() {},
      scanHitStop: () => state.scanHit, campaignCreatedAt: () => state.createdAt };
  };
  return state;
}
const sentOrAttempted = (args: GeneralJobOptions, id: string) => [args.store.dispatches(id).length, args.store.events(id).filter(event => event.type === "consultation_attempted").length];

describe("desktop consultation beside the cloud check", () => {
  it("caps every cloud call of a checked task at USD 8, a consultation's included, or at the consultant's lower cap", async () => {
    const capOf = (args: GeneralJobOptions) => (args.consultation as unknown as { options: { maxFeeMicrousd: number } }).options.maxFeeMicrousd;
    // The consultant's USD 0.10 is lower, so it holds for the whole task, the check included.
    const low = fixture(); withCheck(low);
    const lowTask = await low.start(), lowArgs = low.executions[0]!;
    expect(lowArgs.store.policy(lowTask.id)).toMatchObject({ mode: "cloud_help", maxFeeMicrousd: 100000 });
    expect([lowArgs.cloudCheck!.options.taskCapMicrousd, capOf(lowArgs)]).toEqual([100000, 100000]);
    // A consultant's USD 20 is capped at the task's USD 8.
    const high = fixture(); high.env.SOAR_GENERAL_CONSULTANT_MAX_FEE_MICROUSD = "20000000"; withCheck(high);
    const highTask = await high.start(), highArgs = high.executions[0]!;
    expect(highArgs.store.policy(highTask.id)).toMatchObject({ maxFeeMicrousd: 8_000_000 });
    expect([highArgs.cloudCheck!.options.taskCapMicrousd, capOf(highArgs)]).toEqual([8_000_000, 8_000_000]);
    // Without the check, a consultation keeps its own cap.
    const plain = fixture(); plain.env.SOAR_GENERAL_CONSULTANT_MAX_FEE_MICROUSD = "20000000";
    const plainTask = await plain.start(), plainArgs = plain.executions[0]!;
    expect(plainArgs.store.policy(plainTask.id)).toMatchObject({ maxFeeMicrousd: 20_000_000 });
    expect([plainArgs.cloudCheck, capOf(plainArgs)]).toEqual([undefined, 20_000_000]);
  });

  it("refuses to approve a consultation while a scan hit stops cloud calls, or while the stop cannot be read, and still takes a decline", async () => {
    // The stop cannot be read when the ledger reads as unavailable, and when it cannot even be opened.
    for (const reason of ["stopped_scan_hit", "ledger_unavailable", "ledger_cannot_open"]) {
      const f = fixture(), check = withCheck(f), task = await f.start(), args = f.executions[0]!, ref = f.ref(task);
      f.controller.previewConsultation(ref);
      if (reason === "ledger_cannot_open") check.throws = true; else check.status = { open: false, reason };
      expect(() => f.controller.decideConsultation({ ...ref, decision: "approve" }), reason).toThrow("general_task_cloud_calls_stopped");
      expect(f.db.prepare("SELECT COUNT(*) AS n FROM private_agent_grants WHERE job_id=?").get(task.id), reason).toEqual({ n: 0 });
      expect(f.controller.decideConsultation({ ...ref, decision: "decline" }), reason).toMatchObject({ consultation: { state: "declined" } });
      expect(sentOrAttempted(args, task.id), reason).toEqual([0, 0]);
    }
  });

  it("refuses the send of a consultation approved before the stop, and lets the check's own closed states pass", async () => {
    const f = fixture(), check = withCheck(f), task = await f.start(), args = f.executions[0]!, ref = f.ref(task);
    f.controller.previewConsultation(ref);
    // An overrun, a spent allocation, a mismatch or a failed write closes the check's campaign alone.
    check.status = { open: false, reason: "campaign_overrun" };
    expect(f.controller.decideConsultation({ ...ref, decision: "approve" })).toMatchObject({ consultation: { state: "approved" } });
    check.status = { open: false, reason: "stopped_scan_hit" };
    f.finish(); f.controller.resume(task.id); await f.controller.wait(task.id);
    expect(f.executions).toHaveLength(2);
    expect(f.controller.get(task.id)).toMatchObject({ status: "incomplete", consultation: { state: "approved" } });
    expect(sentOrAttempted(args, task.id)).toEqual([0, 0]);
    // With the profile unset, the guard reads no ledger.
    const plain = fixture(), plainTask = await plain.start();
    plain.controller.previewConsultation(plain.ref(plainTask));
    expect(plain.controller.decideConsultation({ ...plain.ref(plainTask), decision: "approve" })).toMatchObject({ consultation: { state: "approved" } });
  });

  // The data folder's scan-hit stop markers (the coordinator's decision of 2026-12-06): read with or without the check's profile.
  const T1 = "2026-12-06T10:00:00.000Z", T2 = "2026-12-06T11:00:00.000Z", ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/u;
  const marker = (campaignId: string, cleared?: { campaignId: string; at: string }) => ({ campaignId, rules: ["private_marker"], stoppedAt: T1, ...(cleared ? { cleared } : {}) });
  const markersFile = (f: ReturnType<typeof fixture>) => join(f.options.dataRoot, CLOUD_CHECK_STOP_MARKER_FILE);
  const writeMarkers = (f: ReturnType<typeof fixture>, markers: unknown[]) => writeFileSync(markersFile(f), JSON.stringify({ version: 1, markers }));
  const readMarkers = (f: ReturnType<typeof fixture>) => JSON.parse(readFileSync(markersFile(f), "utf8")).markers as unknown[];
  const approve = (f: ReturnType<typeof fixture>, task: GeneralTaskSnapshot) => { f.controller.previewConsultation(f.ref(task)); return f.controller.decideConsultation({ ...f.ref(task), decision: "approve" }); };

  it("refuses every consultation while the data folder holds a scan-hit stop not cleared, without the check's profile too, and lets a cleared one pass", async () => {
    // A marker not cleared, or markers that cannot be read, refuse the approval and still take a decline.
    for (const state of ["stopped", "unreadable"] as const) {
      const f = fixture(), task = await f.start(), args = f.executions[0]!, ref = f.ref(task);
      if (state === "stopped") writeMarkers(f, [marker("old-campaign")]); else writeFileSync(markersFile(f), "{");
      expect(() => approve(f, task), state).toThrow("general_task_cloud_calls_stopped");
      expect(f.db.prepare("SELECT COUNT(*) AS n FROM private_agent_grants WHERE job_id=?").get(task.id), state).toEqual({ n: 0 });
      expect(f.controller.decideConsultation({ ...ref, decision: "decline" }), state).toMatchObject({ consultation: { state: "declined" } });
      expect(sentOrAttempted(args, task.id), state).toEqual([0, 0]);
    }
    // A cleared marker no longer blocks. A marker written after the approval refuses the send: the resume ends with nothing sent.
    const f = fixture(), task = await f.start();
    writeMarkers(f, [marker("old-campaign", { campaignId: "new-campaign", at: T2 })]);
    expect(approve(f, task)).toMatchObject({ consultation: { state: "approved" } });
    writeMarkers(f, [marker("old-campaign", { campaignId: "new-campaign", at: T2 }), marker("later-campaign")]);
    f.finish(); f.controller.resume(task.id); await f.controller.wait(task.id);
    expect(f.executions).toHaveLength(2);
    expect(f.controller.get(task.id)).toMatchObject({ status: "incomplete", consultation: { state: "approved" } });
    expect(sentOrAttempted(f.executions[0]!, task.id)).toEqual([0, 0]);
  });

  it("clears the data folder's stops once the profile names a new campaign whose ledger shows no stop, at launch or at the guard, and for good", async () => {
    // At the guard: the profile's campaign (unit-campaign) is new here, and its ledger is open, or closed only by its spend.
    for (const status of [{ open: true as const }, { open: false as const, reason: "allocation_spent" }, { open: false as const, reason: "campaign_overrun" }]) {
      const f = fixture(), check = withCheck(f), task = await f.start(), label = JSON.stringify(status);
      writeMarkers(f, [marker("old-campaign")]); check.status = status;
      expect(approve(f, task), label).toMatchObject({ consultation: { state: "approved" } });
      expect(readMarkers(f), label).toEqual([{ ...marker("old-campaign"), cleared: { campaignId: "unit-campaign", at: expect.stringMatching(ISO) } }]);
    }
    // At launch, before any cloud call; and a cleared marker keeps passing once the profile is unset (on a task created before it was set).
    const f = fixture(), task = await f.start(), check = withCheck(f);
    writeMarkers(f, [marker("old-campaign"), marker("older-campaign", { campaignId: "first-campaign", at: T2 })]);
    await f.reopen();
    expect(readMarkers(f)).toEqual([{ ...marker("old-campaign"), cleared: { campaignId: "unit-campaign", at: expect.stringMatching(ISO) } },
      marker("older-campaign", { campaignId: "first-campaign", at: T2 })]);
    expect(check.opens).toBeGreaterThan(0);
    f.options.cloudCheckProfile = () => undefined;
    expect(approve(f, task)).toMatchObject({ consultation: { state: "approved" } });
  });

  it("keeps the data folder's stops when the profile's ledger shows a stop, names another campaign's allocation, or names the stopped campaign itself", async () => {
    for (const [label, markers, status] of [["a failed write's stop", [marker("old-campaign")], { open: false, reason: "stopped_ledger_write_failed" }],
      ["another campaign's allocation under the ID", [marker("old-campaign")], { open: false, reason: "campaign_mismatch" }],
      // The stopped campaign named again is not new here, so it clears neither its own marker nor another campaign's.
      ["the stopped campaign in a new ledger", [marker("unit-campaign"), marker("old-campaign")], { open: true }]] as const) {
      const f = fixture(), check = withCheck(f), task = await f.start();
      writeMarkers(f, [...markers]); check.status = status;
      await f.reopen();
      expect(() => approve(f, task), label).toThrow("general_task_cloud_calls_stopped");
      expect(readMarkers(f), label).toEqual(markers);
    }
    // A ledger that cannot be opened at launch shows nothing, so it clears nothing either.
    const f = fixture(), check = withCheck(f), task = await f.start();
    writeMarkers(f, [marker("old-campaign")]); check.throws = true;
    const opens = check.opens;
    await f.reopen();
    expect(check.opens).toBeGreaterThan(opens);
    expect(readMarkers(f)).toEqual([marker("old-campaign")]);
    expect(() => approve(f, task)).toThrow("general_task_cloud_calls_stopped");
  });

  it("clears only the stops before the ledger first recorded the profile's campaign, so an older campaign named again clears none after it", async () => {
    // An older profile named again: its ledger recorded the campaign before the stop, so nothing is cleared and consultations stay refused.
    const f = fixture(), task = await f.start(), check = withCheck(f);
    writeMarkers(f, [marker("old-campaign")]); check.createdAt = "2026-12-06T09:00:00.000Z";
    await f.reopen();
    expect(() => approve(f, task)).toThrow("general_task_cloud_calls_stopped");
    expect(readMarkers(f)).toEqual([marker("old-campaign")]);
    // Recorded between two stops, the campaign clears the earlier one alone, and the later one still refuses.
    const later = { ...marker("later-campaign"), stoppedAt: "2026-12-06T13:00:00.000Z" };
    writeMarkers(f, [marker("old-campaign"), later]); check.createdAt = T2;
    expect(() => approve(f, task)).toThrow("general_task_cloud_calls_stopped");
    expect(readMarkers(f)).toEqual([{ ...marker("old-campaign"), cleared: { campaignId: "unit-campaign", at: expect.stringMatching(ISO) } }, later]);
    // A ledger with no record of the campaign that it can show clears nothing.
    writeMarkers(f, [marker("old-campaign")]); check.createdAt = undefined;
    expect(() => approve(f, task)).toThrow("general_task_cloud_calls_stopped");
    expect(readMarkers(f)).toEqual([marker("old-campaign")]);
  });

  it("records a scan-hit stop the profile's ledger holds and this folder has not, at the guard or at launch, so a launch without the profile still refuses", async () => {
    const stop: CloudCheckScanHitStop = { rules: ["credential", "private_marker"], at: T1 }, mirrored = { campaignId: "unit-campaign", rules: ["credential", "private_marker"], stoppedAt: T1 };
    // At the guard: the ledger's stop refuses, and the folder records it with the ledger's rules and time.
    const f = fixture(), task = await f.start(), check = withCheck(f);
    check.status = { open: false, reason: "stopped_scan_hit" }; check.scanHit = stop;
    expect(existsSync(markersFile(f))).toBe(false);
    expect(() => approve(f, task)).toThrow("general_task_cloud_calls_stopped");
    expect(readMarkers(f)).toEqual([mirrored]);
    f.options.cloudCheckProfile = () => undefined;
    expect(() => approve(f, task)).toThrow("general_task_cloud_calls_stopped");
    // At launch, before any cloud call.
    const g = fixture(), gTask = await g.start(), gCheck = withCheck(g);
    gCheck.status = { open: false, reason: "stopped_scan_hit" }; gCheck.scanHit = stop;
    await g.reopen();
    expect(readMarkers(g)).toEqual([mirrored]);
    g.options.cloudCheckProfile = () => undefined;
    expect(() => approve(g, gTask)).toThrow("general_task_cloud_calls_stopped");
    // A folder that already records the campaign's stop, cleared or not, records nothing more.
    const h = fixture(), hTask = await h.start(), hCheck = withCheck(h), cleared = marker("unit-campaign", { campaignId: "new-campaign", at: T2 });
    writeMarkers(h, [cleared]); hCheck.status = { open: false, reason: "stopped_scan_hit" }; hCheck.scanHit = stop;
    await h.reopen();
    expect(() => approve(h, hTask)).toThrow("general_task_cloud_calls_stopped");
    expect(readMarkers(h)).toEqual([cleared]);
  });

  it("mirrors the check's scan-hit stop into the data folder, refuses the check while a marker holds or names its campaign, and holds a stop it cannot write", async () => {
    const f = fixture(), stops: unknown[][] = [];
    withCheck(f);
    const opened = f.options.cloudCheckLedger!;
    f.options.cloudCheckLedger = profile => ({ ...opened(profile), stop: (...args: unknown[]) => { stops.push(args); } });
    const task = await f.start(), ledger = f.executions[0]!.cloudCheck!.options.ledger;
    const request: CloudCheckReserveRequest = { taskId: task.id, operationId: randomUUID(), maxMicrousd: 1, bodyBytes: 1, taskCapMicrousd: 8_000_000, otherMicrousd: 0, checkMicrousd: 0, priorOperationIds: [] };
    expect([ledger.status(), ledger.reserve(request)]).toEqual([{ open: true }, { ok: false, reason: "unit_never_reserves" }]);
    // A stop the data folder cannot take holds in this launch: it refuses the check and every consultation, and is written once it can be.
    chmodSync(f.options.dataRoot, 0o500);
    try {
      ledger.stop("scan_hit", ["private_marker", "local_path"]);
      expect(stops).toEqual([["scan_hit", ["private_marker", "local_path"]]]);
      expect(existsSync(markersFile(f))).toBe(false);
      expect([ledger.status(), ledger.reserve(request)]).toEqual([{ open: false, reason: "stopped_scan_hit" }, { ok: false, reason: "stopped_scan_hit" }]);
      expect(() => approve(f, task)).toThrow("general_task_cloud_calls_stopped");
    } finally { chmodSync(f.options.dataRoot, 0o700); }
    expect(() => approve(f, task)).toThrow("general_task_cloud_calls_stopped");
    // The marker holds the campaign, the rules that hit and the time, and nothing of the profile or the packet.
    const written = readFileSync(markersFile(f), "utf8");
    expect(JSON.parse(written)).toEqual({ version: 1, markers: [{ campaignId: "unit-campaign", rules: ["local_path", "private_marker"], stoppedAt: expect.stringMatching(ISO) }] });
    for (const secret of ["Unit Owner", "unit-check-key", "unit-account"]) expect(written).not.toContain(secret);
    // Once a new campaign has cleared it, consultations pass, and the stopped campaign's checks stay refused.
    writeMarkers(f, [{ ...JSON.parse(written).markers[0], cleared: { campaignId: "new-campaign", at: T2 } }]);
    expect([ledger.status(), ledger.reserve(request)]).toEqual([{ open: false, reason: "stopped_scan_hit" }, { ok: false, reason: "stopped_scan_hit" }]);
    expect(approve(f, task)).toMatchObject({ consultation: { state: "approved" } });
    // Another campaign's marker holds the check until the profile's ledger shows no stop; then it is cleared and the ledger answers again.
    const other = fixture(), otherCheck = withCheck(other), otherTask = await other.start(), otherLedger = other.executions[0]!.cloudCheck!.options.ledger;
    writeMarkers(other, [marker("old-campaign")]); otherCheck.status = { open: false, reason: "stopped_ledger_write_failed" };
    expect(otherLedger.status()).toEqual({ open: false, reason: "stopped_scan_hit" });
    expect(readMarkers(other)).toEqual([marker("old-campaign")]);
    otherCheck.status = { open: true };
    expect([otherLedger.status(), otherLedger.reserve({ ...request, taskId: otherTask.id })]).toEqual([{ open: true }, { ok: false, reason: "unit_never_reserves" }]);
    expect(readMarkers(other)).toEqual([{ ...marker("old-campaign"), cleared: { campaignId: "unit-campaign", at: expect.stringMatching(ISO) } }]);
  });
});

