// Isolated experiment executable. Both arms use the production controller, broker,
// Docker runner, evidence store and artifact reader. Never shipped with the app.
import { app, powerSaveBlocker } from "electron";
import { createHash } from "node:crypto";
import { existsSync, lstatSync, mkdirSync, readFileSync, realpathSync, renameSync, writeFileSync } from "node:fs";
import { basename, dirname, isAbsolute, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import { loadConfig } from "../src/main/config";
import { createSoarDatabase, type SoarDatabase } from "../src/main/database";
import { generalTaskRuntimeIdentity } from "../src/main/general-task-runtime";
import { GeneralTaskController } from "../src/main/general-tasks/controller";
import { scanVendorMaterial } from "../src/main/general-tasks/vendor-privacy";
import { COORDINATOR_PROFILES, GENERAL_TASK_BUDGETS } from "../src/main/private-agent/profiles";
import { PrivateAgentStore } from "../src/main/private-agent/store";
import { decideUserDataFolder, researchBetaFolderIssue } from "../src/main/user-data-folder";
import type { GeneralTaskSnapshot } from "../src/shared/general-task-contracts";

process.umask(0o077);
const now = () => new Date().toISOString();
const sha = (data: Uint8Array | string) => createHash("sha256").update(data).digest("hex");
function need(condition: unknown, reason: string): asserts condition { if (!condition) throw new Error(reason); }
function record(root: string, name: string, value: unknown) {
  writeFileSync(join(root, name), JSON.stringify(value, null, 2) + "\n", { mode: 0o400, flag: "wx" });
}
const digest = z.string().regex(/^[0-9a-f]{64}$/);
const slotSchema = z.object({ id: z.string().regex(/^s\d\d$/), family: z.enum(["client","staffing","purchasing","research"]),
  arm: z.enum(["current","minimal"]), packaging: z.enum(["split","bundled"]), repeat: z.union([z.literal(1),z.literal(2)]),
  goalPath: z.string(), goalSha256: digest,
  inputs: z.array(z.object({ path: z.string(), name: z.string().regex(/^[a-z\d][a-z\d._-]*\.txt$/i), sha256: digest })).min(1).max(16),
  outputName: z.enum(["reply.html","staffing.html","vendor-memo.txt","report.md"]) });
type Slot = z.infer<typeof slotSchema>;
const outputFor = { client:"reply.html", staffing:"staffing.html", purchasing:"vendor-memo.txt", research:"report.md" } as const;
const MAX_GENERATIONS = 80;
const dbRel = "desktop Research Beta/desktop.sqlite";

function sourceBytes(path: string, expected: string) {
  need(isAbsolute(path) && realpathSync(path) === path && lstatSync(path).isFile(), "study_source_path");
  const bytes = readFileSync(path);
  need(sha(bytes) === expected, "study_input_changed");
  return bytes;
}

function limitGenerations(db: SoarDatabase, onHit: () => void) {
  // The broker sends only after committing a row. This trigger runs inside that
  // transaction before an insert from any model role, including concurrent readers.
  db.function("study_model_ceiling_hit", () => { onHit(); return 1; });
  db.exec(`CREATE TEMP TRIGGER study_local_destinations BEFORE INSERT ON private_agent_dispatches
    WHEN json_extract(NEW.value,'$.destinationKind') IS NOT 'local_model'
    BEGIN SELECT RAISE(ABORT,'study_nonlocal_dispatch'); END;
    CREATE TEMP TRIGGER study_generation_limit BEFORE INSERT ON private_agent_dispatches
    WHEN (SELECT count(*) FROM private_agent_dispatches WHERE job_id=NEW.job_id) >= ${MAX_GENERATIONS}
    BEGIN SELECT study_model_ceiling_hit(); SELECT RAISE(ABORT,'study_model_ceiling'); END;`);
}

function safeError(error: unknown) {
  const message = error instanceof Error ? error.message : "";
  return /^(?:study|general_task|research|serving_card|vendor_material)_[a-z0-9_]{1,90}$/.test(message) ? message : "study_worker_unavailable";
}

function readNative(db: SoarDatabase, id: string) {
  const row = db.prepare("SELECT value FROM general_tasks WHERE id=?").get(id) as { value: string };
  return JSON.parse(row.value) as { version: number; reason: string; phaseIdentity: string; configurationIdentity: string;
    vendorBuildSha256?: string; vendorDelivery?: {sha256:string}; research?: {cardSha256:string} };
}

function grant(family: Slot["family"], arm: Slot["arm"]) {
  if (arm === "current" && family === "purchasing") return { vendorMemo: "local" as const };
  if (arm === "current" && family === "research") return { research: "local_beta" as const };
  return {};
}

function sourceBound(start: GeneralTaskSnapshot, slot: Slot) {
  need(start.inputs.length === slot.inputs.length && start.inputs.every((file, i) =>
    file.name === slot.inputs[i].name && file.sha256 === slot.inputs[i].sha256), "study_native_input_changed");
  need(start.profile === "heavy" && start.routing === "local_only" && !start.consultation && !start.network && !start.verdict &&
    !start.fees?.reservedMicrousd && !start.fees?.settledMicrousd, "study_native_policy_changed");
}

async function run(args: string[]) {
  const [file, pin, id, out] = args;
  const manifestBytes = readFileSync(file);
  need(sha(manifestBytes) === pin && process.env.SOAR_CROSS_WORKFLOW_GATE_SHA256 === pin, "study_gate_required");
  const manifest = JSON.parse(manifestBytes.toString("utf8"));
  const project = realpathSync(process.cwd());
  const workerSha256 = sha(readFileSync(fileURLToPath(import.meta.url)));
  need(manifest.projectRoot === project && manifest.version === 1 && manifest.workerSha256 === workerSha256 &&
    generalTaskRuntimeIdentity(project) === manifest.runtimeIdentity, "study_identity_changed");
  const executionIdentity = sha(JSON.stringify({ source: manifest.sourceCommit, product: manifest.runtimeIdentity,
    worker: workerSha256, electron: process.versions.electron }));
  const slots = z.array(slotSchema).parse(manifest.slots);
  const hits = slots.filter(slot => slot.id === id);
  need(hits.length === 1 && realpathSync(out) === join(dirname(realpathSync(file)), "runs", id), "study_slot_changed");
  const slot = hits[0];
  need(slot.outputName === outputFor[slot.family] && !existsSync(join(out,"start.json")) && !existsSync(join(out,"terminal.json")), "study_slot_already_started");
  const goal = new TextDecoder("utf-8", {fatal:true}).decode(sourceBytes(slot.goalPath, slot.goalSha256));
  for (const input of slot.inputs) { need(basename(input.path) === input.name, "study_input_name"); sourceBytes(input.path,input.sha256); }
  need(process.env.SOAR_E5_SCAN_POLICY_FILE && process.env.SOAR_PROVIDER_MODE === "local", "study_host_settings_missing");
  need(app.getAppPath() === dirname(fileURLToPath(import.meta.url)), "study_packaged_worker_path");
  const folder = decideUserDataFolder("true", join(out, "desktop"));
  need(folder.kind === "beta", "study_beta_folder_refused");
  const expected = join(out,dbRel);
  if (existsSync(folder.path)) {
    // Recover only an unstarted attempt. Refuse all ambiguous databases.
    if (existsSync(expected)) {
      const old = createSoarDatabase(expected, { readonly: true });
      try { need((old.prepare("SELECT count(*) AS n FROM general_tasks").get() as {n:number}).n === 0, "study_unrecorded_native_task"); }
      finally { old.close(); }
    }
    renameSync(folder.path, join(out,"prestart-workspace-"+Date.now()));
  }
  mkdirSync(folder.path,{mode:0o700});
  const cfg = () => loadConfig({ cwd: project, appPath: project, userDataPath: folder.path,
    environment: { ...process.env, SOAR_DB_PATH: expected }});
  const config = cfg();
  need(config.providerMode === "local" && config.vllm.costPolicy === "local_zero_cost" && config.generalTaskProfile === "heavy" &&
    !researchBetaFolderIssue({folder, localResearchBeta: config.localResearchBeta === true, userDataPath: folder.path, databasePath: expected}),
    "study_profile_refused");
  need(config.promptCacheSalt === true && config.streamingEnabled === true, "study_writer_settings_differ");
  const writerSettings = { profile: COORDINATOR_PROFILES.heavy, model: config.vllm.model, image: config.generalTaskImageId,
    endpointSha256:sha(config.vllm.baseUrl), streaming:config.streamingEnabled, cacheSalt:config.promptCacheSalt,
    replyContract:config.vllm.localReplyContract ?? null, contextTokens:config.vllm.localContextTokens ?? null,
    tokenAdmissionSha256:config.vllm.localTokenAdmission?.sha256 ?? null, recoverableDispatch:config.recoverableDispatch ?? false };
  const writerSettingsSha256 = sha(JSON.stringify(writerSettings));
  const db = createSoarDatabase(expected);
  const store = new PrivateAgentStore(db);
  let hit = 0, interrupted = false, taskId: string | undefined;
  const ceiling = () => {
    if (++hit === 1) record(out, "generation-ceiling.json", {atUtc:now(), slot:id, limit:MAX_GENERATIONS});
  };
  limitGenerations(db, ceiling);
  const controller = new GeneralTaskController({ database: db, dataRoot: join(folder.path,"general-tasks"), config: cfg,
    imageId: () => cfg().generalTaskImageId, runtimeIdentity: () => executionIdentity,
    ...(slot.arm === "minimal" ? { testing: { plainHeavyHtml: true as const }} : {}) });
  const stop = () => { interrupted = true; if (taskId && controller.busy()) controller.cancel(taskId); };
  process.on("SIGINT",stop); process.on("SIGTERM",stop);
  const activeLock = powerSaveBlocker.start("prevent-app-suspension");
  try {
    const ready = await controller.availability();
    need(!interrupted && ready.available && ready.executionMode === "local" && ready.profile === "heavy" && !ready.consultation?.available,
      "study_controller_unavailable");
    // This surface includes the fingerprint only after the desktop reader has accepted the card.
    const cardSha256 = ready.research?.available ? ready.research.card?.sha256 ?? null : null;
    if (slot.family === "research") need(cardSha256, "study_research_unavailable");
    const inputs = controller.selectInputs(slot.inputs.map(input=>input.path));
    const task = controller.create({goal, outputName: slot.outputName, profile:"heavy", publicOrSynthetic:true,
      inputSelectionId: inputs.id, ...grant(slot.family,slot.arm)});
    taskId = task.id;
    const native = readNative(db, taskId);
    const expectedVersion = slot.arm === "minimal" ? 2 : {client:7, staffing:7, purchasing:12, research:4}[slot.family];
    const meta = {slot:id, arm:slot.arm, family:slot.family, packaging:slot.packaging, repeat:slot.repeat, taskId, nativeVersion:native.version,
      manifestSha256:pin, sourceCommit:manifest.sourceCommit, runtimeIdentity:manifest.runtimeIdentity, executionIdentity, workerSha256,
      nativeDb:dbRel, goalSha256:slot.goalSha256, inputs:task.inputs, model:config.vllm.model, image:config.generalTaskImageId,
      writerSettingsSha256, coordinatorProfile:COORDINATOR_PROFILES.heavy, configurationIdentity:native.configurationIdentity, phaseIdentity:native.phaseIdentity,
      limits:{...GENERAL_TASK_BUDGETS.heavy, allRoleModelGenerations:MAX_GENERATIONS}, cardSha256};
    record(out,"start.json",{...meta,atUtc:now()});
    need(native.version === expectedVersion, "study_native_route_changed");
    sourceBound(task,slot); need(!interrupted,"study_interrupted");
    const started = Date.now();
    controller.start(taskId); await controller.wait(taskId);
    const wallMs = Date.now()-started;
    const finished = controller.get(taskId), end = readNative(db,taskId);
    sourceBound(finished,slot);
    const dispatches = store.dispatches(taskId);
    need(dispatches.length <= MAX_GENERATIONS && dispatches.every(d=>d.destinationKind === "local_model" &&
      d.reservedFeeMicrousd === 0 && !d.feeMicrousd && !d.disclosedBytes), "study_dispatch_admission_changed");
    need(generalTaskRuntimeIdentity(project) === manifest.runtimeIdentity && native.version === end.version, "study_identity_changed");
    let artifact: null | {path:string;sha256:string;bytes:number} = null;
    if (finished.status === "submitted" && finished.cleanupConfirmed) {
      const ref = finished.artifacts.find(item=>item.path === "output/"+slot.outputName);
      need(ref, "study_native_output_missing");
      const selected = {id:taskId,path:ref.path,sha256:ref.sha256};
      const bytes = controller.artifact(selected).bytes;
      need(bytes.length === ref.bytes && sha(bytes) === ref.sha256, "study_native_export_changed");
      const dest = join(out,"export",slot.outputName);
      mkdirSync(dirname(dest),{mode:0o700});
      writeFileSync(dest,bytes,{flag:"wx",mode:0o400});
      const saved = readFileSync(dest); need(sha(saved) === ref.sha256,"study_saved_export_changed");
      controller.recordArtifactExport(selected,saved);
      artifact={path:relative(out,dest),sha256:ref.sha256,bytes:bytes.length};
    }
    const observations = store.events(taskId);
    const eventCounts: Record<string, number> = {};
    for (const e of observations) { const type = String(e.type); eventCounts[type] = (eventCounts[type] ?? 0) + 1; }
    const research = finished.research;
    record(out,"terminal.json",{...meta, atUtc:now(), status:finished.status, reason:end.reason, cleanup:finished.cleanupConfirmed,
      studyStop:hit ? "study_model_ceiling" : interrupted ? "study_interrupted" : null, deniedGenerations:hit,
      modelCalls:finished.modelCalls, toolCalls:finished.toolCalls, brokerCalls:dispatches.length, elapsedMs:finished.elapsedMs, wallMs,
      paidProviderUsd:0, exportScanPending:artifact!==null, fees:finished.fees ?? null, artifact, checks:finished.checks, eventCounts,
      researchStage:research?.stage ?? null, weeklyStarts:0});
  } catch (error) {
    if (taskId && !existsSync(join(out,"terminal.json"))) {
      if (controller.busy()) { controller.cancel(taskId); await controller.wait(taskId); }
      const state = controller.get(taskId);
      record(out,"terminal.json",{slot:id,arm:slot.arm,family:slot.family,taskId,nativeDb:dbRel,status:state.status,
        reason:readNative(db,taskId).reason,studyStop:safeError(error),cleanup:state.cleanupConfirmed, modelCalls:state.modelCalls,
        toolCalls:state.toolCalls,brokerCalls:store.dispatches(taskId).length,elapsedMs:state.elapsedMs,artifact:null,
        paidProviderUsd:0,weeklyStarts:0});
    }
    throw error;
  } finally {
    process.off("SIGINT",stop); process.off("SIGTERM",stop);
    await controller.close(); db.close(); powerSaveBlocker.stop(activeLock);
  }
}

async function smoke(dir: string) {
  need(!existsSync(join(dir,"offline-smoke.json")), "study_smoke_exists");
  const db = createSoarDatabase();
  let hits = 0;
  db.exec("CREATE TABLE private_agent_dispatches(id TEXT PRIMARY KEY,job_id TEXT,value TEXT)");
  limitGenerations(db,()=>{hits++;});
  const insert = db.prepare("INSERT INTO private_agent_dispatches VALUES (?, 'job', ?)");
  for (let i=1;i<=MAX_GENERATIONS;i++) insert.run(String(i),JSON.stringify({destinationKind:"local_model"}));
  let denied = false, nonlocal = false;
  try { insert.run("over",JSON.stringify({destinationKind:"local_model"})); } catch (e) { denied = String(e).includes("study_model_ceiling"); }
  try { db.prepare("INSERT INTO private_agent_dispatches VALUES ('outside','other',?)").run(JSON.stringify({destinationKind:"cloud_model"})); }
  catch (e) { nonlocal = String(e).includes("study_nonlocal_dispatch"); }
  need(hits===1 && denied && nonlocal && (db.prepare("SELECT count(*) AS n FROM private_agent_dispatches").get() as {n:number}).n===80, "study_guards_failed");
  db.close();
  need(app.getAppPath() === dirname(fileURLToPath(import.meta.url)), "study_packaged_worker_path");
  if (process.env.SOAR_E5_SCAN_POLICY_FILE) scanVendorMaterial(["A synthetic briefing note."]);
  record(dir,"offline-smoke.json",{workerSha256:sha(readFileSync(fileURLToPath(import.meta.url))), nativeDatabase:true,
    generationsAdmitted:80, generation81Refused:true, nonlocalRefused:true, networkRequests:0});
}

app.on("window-all-closed",()=>{});
const args = process.argv.includes("--offline-smoke") ? process.argv.slice(-2) : process.argv.slice(-4);
app.whenReady().then(async()=>{
  if (args[0]==="--offline-smoke") await smoke(args[1]); else await run(args);
}).then(()=>app.exit(0)).catch((error:unknown)=>{
  const code = safeError(error);
  if (args.length===4 && /^s\d\d$/.test(args[2]) && !existsSync(join(args[3],"start.json")) && !existsSync(join(args[3],"terminal.json"))) {
    try { record(args[3],"prestart-"+Date.now()+".json",{atUtc:now(),slot:args[2],code}); } catch { /* fail closed */ }
  }
  console.error(code); app.exit(2);
});
