/**
 * The cloud check's trial runner for the dry run and the panel (docs/experiments/cloud-check-card-2026-12-05.md, sections 5 and 9, steps
 * 6 and 7). Run it from the repository root of a clean checkout on main, built once with `pnpm build`, in the shell that holds the profile:
 *   node --import tsx scripts/cloud-check-trial.ts --plan PLAN.json --state STATE_DIR --until 2026-12-07T02:00:00Z
 * It builds the general-task controller as the app's bootstrap does, headless, on STATE_DIR's own data folder, and runs the plan's runs one
 * at a time. Before each run it reads, in order: a signal or the STOP file, the batch's stop rules, --until (a run already started is never
 * cut), the batch cap, the ledger, any stop marker, the endpoint's idle state, the tree and the build, and the controller's readiness. A
 * signal or the STOP file that comes while the endpoint's counter is then read still stops the window before the task exists. Each run's
 * record holds codes and counts only. Both arms are written beside it, each with the check's own units of its files.
 *
 * The plan (JSON), registered by its sha256 in STATE_DIR by the first window that can run; a later window refuses any other plan:
 *   { "version": 1, "name": "dry-run-1", "stopRules": "dry_run" | "panel", "flaggedReruns": true, "batchCapUsd": 9.5, "projectedMinutes": 20,
 *     "runs": [{ "id": "D01-1", "task": "dev/D01", "family": "deck", "outputName": "deck.pptx", "run": 1 }, ...] }
 * `task` is the task's folder, relative to the plan's: brief.md, its sources under input/, and task.json when it has one.
 */
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { appendFileSync, existsSync, lstatSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { pathToFileURL } from "node:url";
import { z } from "zod";
import type { SoarConfig } from "../src/main/config";
import { createSoarDatabase } from "../src/main/database";
import { generalTaskRuntimeIdentity } from "../src/main/general-task-runtime";
import type { CloudCheckProfile } from "../src/main/general-tasks/cloud-check-config";
import { inspectCloudCheckLedger, openCloudCheckLedger, type CloudCheckLedgerHandle, type CloudCheckLedgerReport } from "../src/main/general-tasks/cloud-check-ledger";
import { readCloudCheckStopMarkers, type CloudCheckStopMarkers } from "../src/main/general-tasks/cloud-check-stop-marker";
import { GeneralTaskController } from "../src/main/general-tasks/controller";
import { PrivateCheckpointStore, type WorkspaceSnapshot } from "../src/main/private-agent/checkpoints";
import { CLOUD_CHECK_INFRASTRUCTURE_HOLDS, CLOUD_CHECK_MAX_CALLS, CLOUD_CHECK_MAX_REQUEST_BYTES, CLOUD_CHECK_PURPOSE, CLOUD_CHECK_SCAN_RULES, cloudCheckDeliverableSha256,
  cloudCheckReservation, prepareCloudCheck, readCloudCheckView, type CloudCheckHold, type CloudCheckModelConfig, type CloudCheckUnit } from "../src/main/private-agent/cloud-check";
import { CLOUD_CHECK_MAX_FILES, cloudCheckExtractionCovers, type CloudCheckExtraction } from "../src/main/private-agent/cloud-check-extract";
import { canonical, digest } from "../src/main/private-agent/contracts";
import { acquireLoopLock, writeFileAtomically } from "../src/main/private-agent/loop-ledger";
import { INFRA_HOST_REASONS } from "../src/main/private-agent/run-classification";
import { PrivateAgentStore, isResolvedDispatch, type DispatchStatus } from "../src/main/private-agent/store";
import { CHECK_TASK_FAMILIES, extractInContainer, harnessSettings, readCheckTask, recordCode, recordCount, type CheckTask, type CheckTaskFamily } from "./cloud-check-harness";
import { IDLE_OBSERVATIONS, IDLE_RETRY_MS, IDLE_SPACING_MS, SIGNAL_REPEAT_MS, parseMetrics } from "./experiment-launcher";
import { localScreenGitRunner, localScreenGitState, localScreenSourceFreeze } from "./private-agent-local-screen";

export const TRIAL_STOP_RULES = ["dry_run", "panel"] as const;
export type TrialStopRules = typeof TRIAL_STOP_RULES[number];
/** A flagged rerun's ID: the held run's own, with this suffix. A plan's own IDs never end with it. */
export const RERUN_SUFFIX = "-rerun";
/** The card's stop rule for the panel: more than 6 infrastructure holds in the 60 runs stop the trial for repair. */
const PANEL_MAX_INFRASTRUCTURE_HOLDS = 6;
const RUN_ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,47}$/u;
const OUTPUT_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}\.(?:pptx|html|docx|md)$/u;
const UNTIL = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:\d{2})$/u;
/** The endpoint's finished-request counter, read before and after each run: a larger rise than the run's own calls means another client used it. */
const REQUESTS_METRIC = "vllm:request_success_total";
/** The controller's local model destination (`desktop_local`). */
const LOCAL_DESTINATION_ID = "desktop_local";
/** Ends a trial that ran to the plan's end, or that stopped as asked: anything else exits non-zero. */
const ORDERLY_STOPS: ReadonlySet<string> = new Set(["plan_complete", "until_reached", "stop_file", "signal"]);
/**
 * A run that ends on one of these, neither submitted nor cancelled by the owner, was lost to the local runtime, workspace or model, not to its
 * task, whatever its verdicts: the controller's own runtime check, an unreachable local model, and the host-side ends the run classification
 * lists. It is an infrastructure hold for every purpose, with its one flagged rerun under `flaggedReruns`.
 */
const RUNTIME_LOST_REASONS: ReadonlySet<string> = new Set(["runtime_unavailable", "model_unavailable", ...INFRA_HOST_REASONS]);
/** The check's own holds of files it would not read (card section 2): counted outcomes of a run (section 8), never a stop of the panel. */
const SIZE_OR_FORMAT_HOLDS: ReadonlySet<string> = new Set(["check_too_large", "check_unreadable"]);

/** A failure the harness closes on: its message is a code. */
function fail(code: string): never { throw new Error(code); }
const codeOf = (error: unknown, fallback: string): string => error instanceof Error && /^[a-z][a-z0-9_]{0,63}$/u.test(error.message) ? error.message : fallback;
const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

export interface TrialInput { planPath: string; stateDirectory: string; until: number }
/** `--plan PLAN.json --state STATE_DIR --until ISO_TIME`, each once, nothing else. The time carries its zone and lies ahead, within two days. */
export function parseTrialArguments(argv: readonly string[], now: number): TrialInput {
  const values = new Map<string, string>(), args = argv[0] === "--" ? argv.slice(1) : argv;
  for (let index = 0; index < args.length; index += 2) {
    const name = args[index]!, value = args[index + 1];
    if (!["--plan", "--state", "--until"].includes(name) || value === undefined || values.has(name)) fail("trial_arguments_invalid");
    values.set(name, value);
  }
  const until = values.get("--until") ?? "";
  const at = UNTIL.test(until) ? Date.parse(until) : Number.NaN;
  if (!values.has("--plan") || !values.has("--state") || !Number.isFinite(at)) fail("trial_arguments_invalid");
  if (at <= now || at - now > 48 * 3_600_000) fail("trial_until_invalid");
  return { planPath: resolve(values.get("--plan")!), stateDirectory: resolve(values.get("--state")!), until: at };
}

const PlanSchema = z.strictObject({
  version: z.literal(1),
  name: z.string().regex(/^[a-z0-9][a-z0-9-]{2,63}$/u),
  stopRules: z.enum(TRIAL_STOP_RULES),
  /** Card section 5: a run that ends on an infrastructure hold is replaced by one flagged rerun, run next. */
  flaggedReruns: z.boolean(),
  /** The batch's own cap: its settled and unresolved check spend plus the next run's worst case must fit. The ledger holds the allocation. */
  batchCapUsd: z.number().positive().max(30),
  /** A run starts only if this many minutes remain before --until. */
  projectedMinutes: z.number().int().min(1).max(240),
  runs: z.array(z.strictObject({ id: z.string().regex(RUN_ID).refine(id => !id.endsWith(RERUN_SUFFIX)), task: z.string().min(1).max(512),
    family: z.enum(CHECK_TASK_FAMILIES), outputName: z.string().regex(OUTPUT_NAME), run: z.number().int().min(1).max(9) })).min(1).max(200),
}).superRefine((plan, context) => {
  // Run IDs name folders, and a Mac's file system ignores case.
  if (new Set(plan.runs.map(run => run.id.toLowerCase())).size !== plan.runs.length) context.addIssue({ code: "custom", path: ["runs"], message: "run IDs repeat" });
});
export interface TrialPlanRun { id: string; directory: string; family: CheckTaskFamily; outputName: string; run: number }
export interface TrialPlan { name: string; stopRules: TrialStopRules; flaggedReruns: boolean; batchCapMicrousd: number; projectedMs: number; runs: TrialPlanRun[]; sha256: string }
export function parsePlan(bytes: Buffer, planPath: string): TrialPlan {
  let raw: z.infer<typeof PlanSchema>;
  try { raw = PlanSchema.parse(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes))); } catch { fail("plan_invalid"); }
  const base = dirname(resolve(planPath));
  return { name: raw.name, stopRules: raw.stopRules, flaggedReruns: raw.flaggedReruns, batchCapMicrousd: Math.round(raw.batchCapUsd * 1_000_000),
    projectedMs: raw.projectedMinutes * 60_000, sha256: digest(bytes),
    runs: raw.runs.map(run => {
      const directory = resolve(base, run.task), inside = relative(base, directory);
      if (!inside || inside === ".." || inside.startsWith(`..${sep}`) || isAbsolute(inside)) fail("plan_invalid");
      return { id: run.id, directory, family: run.family, outputName: run.outputName, run: run.run };
    }) };
}
/** Each run's task folder, read once at the start: the brief and the inputs every window must find unchanged. */
export function readPlanTasks(plan: TrialPlan): Map<string, CheckTask> {
  const tasks = new Map<string, CheckTask>();
  for (const run of plan.runs) {
    let task: CheckTask;
    try {
      const info = lstatSync(run.directory);
      if (!info.isDirectory() || info.isSymbolicLink()) fail("task_invalid");
      task = readCheckTask(run.directory, { deliverable: false });
    } catch { fail("task_invalid"); }
    if (task.record && task.record.family !== run.family) fail("task_family_mismatch");
    // The controller imports only files with one link (selectInputs): a linked input would refuse its run after the batch started.
    if (task.inputs.some(input => lstatSync(input.file).nlink !== 1)) fail("task_input_linked");
    tasks.set(run.id, task);
  }
  return tasks;
}

/** What every window of one batch must share: the plan, the build, the profile, the image and each task's brief and inputs. */
export interface TrialRegistration {
  schemaVersion: 1; planSha256: string; planName: string; commit: string; runtimeIdentity: string; profileIdentity: string; imageId: string;
  tasks: Record<string, { briefSha256: string; inputs: { path: string; sha256: string }[] }>;
}
export function trialRegistration(input: { plan: TrialPlan; tasks: ReadonlyMap<string, CheckTask>; commit: string; runtimeIdentity: string; profileIdentity: string;
  imageId: string }): TrialRegistration {
  return { schemaVersion: 1, planSha256: input.plan.sha256, planName: input.plan.name, commit: input.commit, runtimeIdentity: input.runtimeIdentity,
    profileIdentity: input.profileIdentity, imageId: input.imageId,
    tasks: Object.fromEntries(input.plan.runs.map(run => { const task = input.tasks.get(run.id)!;
      return [run.id, { briefSha256: task.briefSha256, inputs: task.inputs.map(file => ({ path: file.path, sha256: digest(file.bytes) })) }]; })) };
}
/** A window against the batch's registration: `absent` before any window registered it, `ok` when it matches field by field, or what changed. */
export function checkRegistration(stateDirectory: string, current: TrialRegistration): "absent" | "ok" | string {
  const path = join(stateDirectory, "registration.json");
  if (!existsSync(path)) return "absent";
  let prior: Record<string, unknown>;
  try { const parsed: unknown = JSON.parse(readFileSync(path, "utf8")); if (!isRecord(parsed) || parsed.schemaVersion !== 1) return "registration_unreadable"; prior = parsed; }
  catch { return "registration_unreadable"; }
  const fields = [["planSha256", "plan_changed"], ["profileIdentity", "profile_changed"], ["commit", "commit_changed"], ["runtimeIdentity", "runtime_changed"],
    ["imageId", "image_changed"]] as const;
  for (const [field, code] of fields) if (prior[field] !== current[field]) return code;
  return canonical(prior.tasks) === canonical(current.tasks) ? "ok" : "task_changed";
}
/** Records the batch on its first window that can run; a later window must match it field by field. */
export function registerTrial(stateDirectory: string, current: TrialRegistration): "ok" | string {
  const checked = checkRegistration(stateDirectory, current);
  if (checked !== "absent") return checked;
  writeFileAtomically(join(stateDirectory, "registration.json"), `${canonical(current)}\n`);
  return "ok";
}

/** Whether the batch counts a run as an infrastructure hold: the check's own, or a run lost to the local runtime. Never the owner's cancel. */
export const infrastructureHeld = (record: RunRecord): boolean =>
  record.cancelledByOwner !== true && (record.check.infrastructureHold || record.lost === "runtime_lost");
/** Whether a plan run's record earns its one flagged rerun under `flaggedReruns`: an infrastructure hold that is no model mismatch, or the owner's cancel. */
export const earnsRerun = (record: RunRecord): boolean =>
  record.flaggedRerunOf === null && !record.check.modelMismatch && (record.cancelledByOwner === true || infrastructureHeld(record));

/** The trial's runs in order: each plan run, then its flagged rerun once its record earns one. */
export interface TrialRun { id: string; planRun: TrialPlanRun; flaggedRerunOf?: string }
export function* trialOrder(plan: TrialPlan, recordOf: (id: string) => RunRecord | undefined): Generator<TrialRun> {
  for (const run of plan.runs) {
    yield { id: run.id, planRun: run };
    const record = recordOf(run.id);
    if (plan.flaggedReruns && record && earnsRerun(record)) yield { id: `${run.id}${RERUN_SUFFIX}`, planRun: run, flaggedRerunOf: run.id };
  }
}

/** The batch's stop rules, read before every run from the records so far. Null while none applies. */
export function batchStop(records: readonly RunRecord[], rules: TrialStopRules, flaggedReruns: boolean): string | null {
  // Both rule sets: a served model that differs, a call not settled at its usage, a scan hit on anything but an e-mail address, and any
  // record the harness closed on stop at once (card sections 4 and 5; the dry-run rule, conditions 1, 4, 6 and 7).
  if (records.some(record => record.check.modelMismatch)) return "model_mismatch";
  // The owner's cancel is never a hold and never counted: its one flagged rerun runs next, so a cancelled rerun, or a cancel with no
  // rerun to come, stops the batch.
  if (records.some(record => record.cancelledByOwner === true && (!flaggedReruns || record.flaggedRerunOf !== null))) return "run_cancelled";
  if (records.some(record => record.failures.length > 0)) return "run_failed_closed";
  if (records.some(record => record.check.callsNotAtUsage > 0)) return "call_not_at_usage";
  if (records.some(record => record.check.scanRules.some(rule => rule !== "email"))) return "scan_hit";
  const holds = records.filter(infrastructureHeld).length;
  if (rules === "panel") return holds > PANEL_MAX_INFRASTRUCTURE_HOLDS ? "infrastructure_holds" : null;
  // The dry run's pass rule (the harness PR's entry): if a condition already fails, nothing more runs.
  if (holds > 1) return "infrastructure_holds";
  if (records.some(record => record.flaggedRerunOf !== null && infrastructureHeld(record))) return "rerun_held";
  if (records.some(record => record.check.sizeOrFormatHold)) return "size_or_format_hold";
  if (records.some(record => record.check.cutOffs > 0)) return "reply_cut_off";
  if (records.reduce((sum, record) => sum + record.check.reasks, 0) > 1 || records.reduce((sum, record) => sum + record.check.invalidReplies, 0) > 1) return "replies";
  // Condition 2 counts each plan run once, by its standing attempt: a run that earned a flagged rerun is replaced by it.
  if (records.filter(record => record.armA === null && !(flaggedReruns && earnsRerun(record))).length > 1) return "drafts";
  return null;
}

type DispatchRow = { id: string; purpose: string; status: DispatchStatus; destinationId: string; feeMicrousd?: number; reservedFeeMicrousd: number };
/** The worst case of one check call at the profile's prices: a full 96 KiB body counted as one token a byte, and the output cap. */
export const worstCallMicrousd = (model: CloudCheckModelConfig): number => cloudCheckReservation(CLOUD_CHECK_MAX_REQUEST_BYTES, model);
/** A batch's check spend: each settled call at its fee, and each unresolved one at its reservation. */
export function checkExposureMicrousd(rows: readonly DispatchRow[]): number {
  return rows.filter(row => row.purpose === CLOUD_CHECK_PURPOSE)
    .reduce((sum, row) => sum + (row.status === "settled" ? row.feeMicrousd ?? 0 : isResolvedDispatch(row) ? 0 : row.reservedFeeMicrousd), 0);
}
/** Why the ledger refuses the next run, or null: it must be open on this campaign, intact, settled, unstopped, and hold the run's worst case. */
export function ledgerIssue(report: CloudCheckLedgerReport, neededMicrousd: number): string | null {
  if (report.status !== "open") return `ledger_${report.status}`;
  if (report.campaign?.matchesProfile !== true) return "ledger_campaign_mismatch";
  if (report.integrity !== "ok") return "ledger_integrity";
  if (report.overrun === true || (report.calls?.overrun ?? 0) > 0) return "ledger_overrun";
  if (report.stop) return "ledger_stopped";
  if ((report.unsettled?.count ?? 0) > 0) return "ledger_unsettled";
  return (report.remainingMicrousd ?? 0) < neededMicrousd ? "allocation_low" : null;
}
/** A counter's total across its label sets, as the launcher's parser reads a gauge; null when absent or unreadable. */
export function metricTotal(text: string | null, name: string): number | null {
  if (text === null) return null;
  let sum: number | null = null;
  for (const line of text.split("\n")) {
    if (line.startsWith("#")) continue;
    let rest: string;
    if (line.startsWith(`${name}{`)) { const close = line.lastIndexOf("}"); if (close === -1) return null; rest = line.slice(close + 1); }
    else if (line.startsWith(`${name} `)) rest = line.slice(name.length);
    else continue;
    const value = Number(rest.trim().split(/\s+/u)[0]);
    if (!Number.isFinite(value) || value < 0) return null;
    sum = (sum ?? 0) + value;
  }
  return sum;
}

/** One arm: the deliverable a verdict judged, rebuilt from the checkpoint its snapshot names. */
export interface RebuiltArm { verdict: Record<string, unknown>; snapshotSha256: string; sha256: string; files: { path: string; bytes: Buffer }[] }
export interface ArmCheckpoints { load(snapshot: WorkspaceSnapshot): { path: string; bytes: Buffer }[]; fingerprint(snapshot: WorkspaceSnapshot): string }
/**
 * Arm A is the deliverable the first verdict judged, at the run's first passing verification: what the stock loop would export. Arm B is
 * the last verdict's. Each is rebuilt from the checkpoint event with the verdict's snapshot fingerprint and the content-addressed store, and
 * its digest must equal the verdict's deliverable digest: anything else closes the run's record (`arm_*`). Also the final snapshot's digest.
 */
export function rebuildArms(own: readonly Record<string, unknown>[], checkpoints: ArmCheckpoints): { a: RebuiltArm | null; b: RebuiltArm | null; finalSha256: string | null } {
  const verdicts = own.filter(event => event.type === "cloud_check_verdict"), marks = own.filter(event => event.type === "checkpoint");
  const deliverableOf = (snapshot: unknown) => {
    if (!Array.isArray(snapshot)) fail("arm_snapshot_invalid");
    return checkpoints.load((snapshot as WorkspaceSnapshot).filter(item => item.path.startsWith("output/")));
  };
  const arm = (verdict: Record<string, unknown>): RebuiltArm => {
    const snapshotSha256 = verdict.snapshotSha256, mark = marks.find(event => event.sha256 === snapshotSha256);
    if (typeof snapshotSha256 !== "string" || !mark) fail("arm_snapshot_missing");
    let fingerprint: string;
    try { fingerprint = checkpoints.fingerprint(mark.snapshot as WorkspaceSnapshot); } catch { fail("arm_snapshot_invalid"); }
    if (fingerprint !== snapshotSha256) fail("arm_snapshot_invalid");
    let files: { path: string; bytes: Buffer }[];
    try { files = deliverableOf(mark.snapshot); } catch { fail("arm_checkpoint_invalid"); }
    const sha256 = cloudCheckDeliverableSha256(files);
    if (sha256 !== verdict.deliverableSha256) fail("arm_digest_mismatch");
    return { verdict, snapshotSha256, sha256, files };
  };
  const a = verdicts.length ? arm(verdicts[0]!) : null, b = verdicts.length ? arm(verdicts.at(-1)!) : null;
  let finalSha256: string | null = null;
  const last = marks.at(-1);
  if (last) { try { finalSha256 = cloudCheckDeliverableSha256(deliverableOf(last.snapshot)); } catch { fail("final_checkpoint_invalid"); } }
  return { a, b, finalSha256 };
}

/**
 * The check's own units of one arm's files, as `prepareCloudCheck` numbers them: the same request (the task's inputs as sources, then the
 * deliverable's files in path order) through the same extraction. When the check sent this deliverable, the request body built here must
 * equal the one it sent, unit count included, so each unit ID is the check's own (`matched`); `unsent` when it never sent it. A failed or
 * different extraction writes no units: `units_unavailable`, `units_unreadable` (as the check would hold it) or `units_mismatch`.
 */
export type UnitsCode = "matched" | "unsent" | "units_unavailable" | "units_unreadable" | "units_mismatch";
export async function armUnits(input: { arm: RebuiltArm; sources: readonly { path: string; bytes: Buffer }[]; brief: string; config: CloudCheckModelConfig;
  sends: readonly Record<string, unknown>[];
  extract(requested: { path: string; role: "source" | "deliverable" }[], files: ReadonlyMap<string, Buffer>): Promise<CloudCheckExtraction | undefined> }):
  Promise<{ code: UnitsCode; units?: CloudCheckUnit[] }> {
  // The harness's tasks have no public sources and no research stage, so the check excludes no deliverable path (no claims ledger).
  const included = input.arm.files.map(file => file.path).sort();
  if (!included.length) return input.sends.length ? { code: "units_mismatch" } : { code: "unsent", units: [] };
  const requested = [...input.sources.map(source => ({ path: source.path, role: "source" as const })), ...included.map(path => ({ path, role: "deliverable" as const }))];
  const unreadable = (): { code: UnitsCode } => ({ code: input.sends.length ? "units_mismatch" : "units_unreadable" });
  if (requested.length > CLOUD_CHECK_MAX_FILES) return unreadable();
  const files = new Map<string, Buffer>([...input.sources.map(source => [source.path, source.bytes] as const), ...input.arm.files.map(file => [file.path, file.bytes] as const)]);
  let extraction: CloudCheckExtraction | undefined;
  try { extraction = await input.extract(requested, files); } catch { extraction = undefined; }
  if (!extraction) return { code: "units_unavailable" };
  if (!("documents" in extraction)) return unreadable();
  if (!cloudCheckExtractionCovers(requested, extraction)) return { code: "units_unavailable" };
  if (extraction.unreadable.length) return unreadable();
  let prepared: ReturnType<typeof prepareCloudCheck>;
  try { prepared = prepareCloudCheck({ config: input.config, brief: input.brief, extraction, publicSourcePaths: new Set() }); } catch { return { code: "units_unavailable" }; }
  if (input.sends.some(send => send.bodySha256 !== prepared.bodySha256 || send.units !== prepared.units.length)) return { code: "units_mismatch" };
  return { code: input.sends.length ? "matched" : "unsent", units: prepared.units };
}

export interface ArmRecord {
  sha256: string; snapshotSha256: string; trigger: string; outcome: string; hold: string | null; cause: string | null; files: number; bytes: number;
  units: { code: UnitsCode; count: number | null };
}
export interface RunRecord {
  schemaVersion: 1; run: string; planRun: string; flaggedRerunOf: string | null; family: CheckTaskFamily; taskId: string | null; briefSha256: string; inputs: number;
  planSha256: string; commit: string; jobId: string | null; startedAt: string; endedAt: string; wallMs: number; endpointMinutes: number;
  status: string; reason: string;
  /**
   * The owner's second signal cancelled this run, and the task's stored status says the cancel took effect: a cancel the controller refused,
   * or one after the session had submitted, leaves the run as it ended. Never an infrastructure hold and never counted, and units its arms
   * could not get (Docker down, say) are no failure. Under `flaggedReruns` its one flagged rerun runs first in the next window; a cancelled
   * rerun, or a cancel without reruns, stops the batch.
   */
  cancelledByOwner: boolean;
  /** `runtime_lost` when the run ended on the local runtime, workspace or model, neither submitted nor cancelled: an infrastructure hold. */
  lost: "runtime_lost" | null;
  check: {
    state: string; calls: number; reasks: number; revisions: number; rechecks: number; settledMicrousd: number; reservedMicrousd: number;
    hold: string | null; cause: string | null; scanRules: string[]; scanHits: number; infrastructureHold: boolean; modelMismatch: boolean; sizeOrFormatHold: boolean;
    cutOffs: number; invalidReplies: number; callsNotAtUsage: number;
    verdicts: { trigger: string; outcome: string; hold: string | null; cause: string | null; revise: boolean; reused: boolean; judged: boolean; calls: number | null;
      counts: { units: number | null; consequential: number | null; failing: number | null } | null; rules: string[] }[];
    replies: { result: string; reply: string | null; finishReason: string | null; reask: boolean; feeMicrousd: number | null; actualMicrousd: number | null;
      usage: { promptTokens: number | null; completionTokens: number | null; cachedInputTokens: number | null } | null }[];
  };
  local: { modelCalls: number; endpointRequests: number | null };
  armA: ArmRecord | null; armB: (ArmRecord & { delivered: boolean; sameAsA: boolean }) | null; finalSameAsB: boolean | null;
  /** Codes of what the harness closed on for this run. Any one stops the batch. */
  failures: string[];
}
const rulesOf = (value: unknown): string[] => Array.isArray(value) ? CLOUD_CHECK_SCAN_RULES.filter(rule => value.includes(rule)) : [];
/** The check's figures for one run's events in the writer's context: codes and counts, never a unit's text, a reason or a quote. */
export function checkFigures(own: readonly Record<string, unknown>[], dispatches: readonly DispatchRow[]): RunRecord["check"] {
  const started = own.filter(event => event.type === "cloud_check_started"), finished = own.filter(event => event.type === "cloud_check_finished");
  const verdicts = own.filter(event => event.type === "cloud_check_verdict"), view = readCloudCheckView(own, dispatches), last = verdicts.at(-1);
  const replies = finished.map(event => {
    const usage = isRecord(event.usage) ? event.usage : undefined, opened = started.find(item => item.operationId === event.operationId);
    return { result: recordCode(event.result), reply: event.reply === undefined ? null : recordCode(event.reply),
      finishReason: event.finishReason === undefined ? null : recordCode(event.finishReason), reask: opened?.reask === true,
      feeMicrousd: recordCount(event.feeMicrousd), actualMicrousd: recordCount(event.actualMicrousd),
      usage: usage ? { promptTokens: recordCount(usage.promptTokens), completionTokens: recordCount(usage.completionTokens), cachedInputTokens: recordCount(usage.cachedInputTokens) } : null };
  });
  const hold = last?.outcome === "held" ? recordCode(last.hold) : null;
  const counts = (value: unknown) => isRecord(value) ? { units: recordCount(value.units), consequential: recordCount(value.consequential), failing: recordCount(value.failing) } : null;
  return { state: recordCode(view.state), calls: started.length, reasks: started.filter(event => event.reask === true).length,
    revisions: verdicts.filter(event => event.revise === true).length,
    // A revision checked again: a verdict that returned failing units, followed by one on different files.
    rechecks: verdicts.filter((event, index) => event.revise === true && verdicts[index + 1] !== undefined && verdicts[index + 1]!.deliverableSha256 !== event.deliverableSha256).length,
    settledMicrousd: view.settledMicrousd, reservedMicrousd: view.reservedMicrousd,
    hold, cause: last?.outcome === "held" ? recordCode(last.cause) : null, scanRules: [...new Set(verdicts.flatMap(event => rulesOf(event.rules)))].sort(),
    // Every request the scan refused, counted: each such verdict names the rules it hit, never the text.
    scanHits: verdicts.filter(event => rulesOf(event.rules).length > 0).length,
    infrastructureHold: hold !== null && CLOUD_CHECK_INFRASTRUCTURE_HOLDS.has(hold as CloudCheckHold), modelMismatch: replies.some(reply => reply.reply === "model_mismatch"),
    sizeOrFormatHold: hold !== null && SIZE_OR_FORMAT_HOLDS.has(hold),
    cutOffs: replies.filter(reply => reply.reply === "reply_cut_off").length,
    invalidReplies: replies.filter(reply => reply.reply !== null && reply.reply !== "valid" && reply.reply !== "model_mismatch").length,
    // Card section 4: each call settles at its reported usage at the price snapshot; one with no usage settles at its reservation.
    callsNotAtUsage: replies.filter(reply => reply.result === "settled" && (reply.usage === null || reply.feeMicrousd === null || reply.feeMicrousd !== reply.actualMicrousd)).length,
    verdicts: verdicts.map(event => ({ trigger: recordCode(event.trigger), outcome: recordCode(event.outcome), hold: event.outcome === "held" ? recordCode(event.hold) : null,
      cause: event.outcome === "held" ? recordCode(event.cause) : null, revise: event.revise === true, reused: event.reused === true, judged: event.judged === true,
      calls: recordCount(event.calls), counts: counts(event.counts), rules: rulesOf(event.rules) })),
    replies };
}

/** Writes one arm's files under its folder, never outside it, each readable by the owner only. */
function writeArm(directory: string, files: readonly { path: string; bytes: Buffer }[]): void {
  mkdirSync(directory, { mode: 0o700 });
  for (const file of files) {
    const target = resolve(directory, file.path);
    if (!target.startsWith(`${directory}${sep}`)) fail("arm_path_invalid");
    mkdirSync(dirname(target), { recursive: true, mode: 0o700 });
    writeFileSync(target, file.bytes, { mode: 0o600, flag: "wx" });
  }
}

/** What the trial needs of the general-task controller and its stores: the production host wraps the real ones; tests pass fakes. */
export interface TrialHost {
  availability(): Promise<{ execution: boolean; local: boolean; checkModel: string | null }>;
  /** Imports the inputs and creates the task: the brief as its goal, the public-or-synthetic declaration, Heavy, the plan's output name. */
  create(input: { goal: string; inputPaths: string[]; outputName: string }): { id: string; inputs: { path: string; sha256: string }[]; checkModel: string | null };
  start(id: string): void;
  wait(id: string): Promise<void>;
  cancel(id: string): void;
  /** The task's stored status and reason codes and its stored goal, which the check read as its brief. */
  task(id: string): { status: string; reason: string; goal: string } | undefined;
  taskIds(): string[];
  events(id: string): Record<string, unknown>[];
  dispatches(id: string): DispatchRow[];
  checkpoints(id: string): ArmCheckpoints;
  ledger(): CloudCheckLedgerReport;
  stopMarkers(): CloudCheckStopMarkers;
  extract(requested: { path: string; role: "source" | "deliverable" }[], files: ReadonlyMap<string, Buffer>): Promise<CloudCheckExtraction | undefined>;
  close(): Promise<void>;
}
export interface TrialDependencies {
  now(): number;
  /** Resolves after `ms`, or as soon as `cancel` aborts. */
  sleep(ms: number, cancel: AbortSignal): Promise<void>;
  /** The launcher's: `localScreenGitState()`, null when git cannot say. */
  gitState(): { commit: string; dirty: boolean } | null;
  headOnMain(commit: string): boolean | null;
  lock(directory: string): { release(): void };
  startInhibitor(): Promise<{ kind: string; stop(): void } | null>;
  /** The endpoint's /metrics text, as the launcher reads it; null when it cannot be read. */
  readMetrics(): Promise<string | null>;
  /** The built app's identity (`generalTaskRuntimeIdentity`); throws when the build is missing. */
  runtimeIdentity(): string;
  profile(): CloudCheckProfile | "invalid" | undefined;
  imageId(): string | undefined;
  openHost(input: { dataDirectory: string; profile: CloudCheckProfile; imageId: string; runtimeIdentity: () => string }): Promise<TrialHost>;
}
export type TrialSignal = "SIGINT" | "SIGTERM" | "SIGHUP";
export interface TrialSignals { subscribe(listener: (signal: TrialSignal) => void): () => void }
export interface TrialOutcome { state: "done" | "stopped" | "refused"; code: string; ran: number; recorded: number; spentMicrousd: number | null; meanSettledMicrousd: number | null }

/** A run's record, or undefined when it has none; a record that cannot be read stops the batch. */
function readRecord(stateDirectory: string, id: string): RunRecord | undefined {
  const path = join(stateDirectory, "runs", id, "record.json");
  if (!existsSync(path)) return undefined;
  try {
    const record: unknown = JSON.parse(readFileSync(path, "utf8"));
    if (!isRecord(record) || record.schemaVersion !== 1 || record.run !== id || !isRecord(record.check) || !Array.isArray(record.failures)) fail("record_unreadable");
    return record as unknown as RunRecord;
  } catch { fail("record_unreadable"); }
}

export async function runTrial(input: TrialInput, deps: TrialDependencies, signals: TrialSignals): Promise<TrialOutcome> {
  const refusal = (code: string): TrialOutcome => ({ state: "refused", code, ran: 0, recorded: 0, spentMicrousd: null, meanSettledMicrousd: null });
  // The check's profile from the process's own environment, the local settings, a clean tree on main, the plan, its tasks and the build.
  const profile = deps.profile();
  if (profile === undefined) return refusal("profile_missing");
  if (profile === "invalid") return refusal("profile_invalid");
  const imageId = deps.imageId();
  if (!imageId) return refusal("image_missing");
  const git = deps.gitState();
  if (!git) return refusal("commit_unknown");
  if (git.dirty) return refusal("tree_dirty");
  const onMain = deps.headOnMain(git.commit);
  if (onMain === null) return refusal("main_unknown");
  if (!onMain) return refusal("head_not_on_main");
  let plan: TrialPlan, tasks: Map<string, CheckTask>;
  try { plan = parsePlan(readFileSync(input.planPath), input.planPath); tasks = readPlanTasks(plan); } catch (error) { return refusal(codeOf(error, "plan_invalid")); }
  let runtime: string;
  try { runtime = deps.runtimeIdentity(); } catch { return refusal("runtime_unavailable"); }
  const worst = worstCallMicrousd(profile.model), runWorst = CLOUD_CHECK_MAX_CALLS * worst;
  if (runWorst > plan.batchCapMicrousd) return refusal("batch_cap_below_one_run");
  mkdirSync(join(input.stateDirectory, "runs"), { recursive: true, mode: 0o700 });
  let lock: { release(): void };
  try { lock = deps.lock(input.stateDirectory); } catch { return refusal("trial_locked"); }
  const logPath = join(input.stateDirectory, "trial.jsonl"), stopPath = join(input.stateDirectory, "STOP");
  const log = (event: Record<string, unknown>) => {
    const line = canonical({ ...event, at: new Date(deps.now()).toISOString() });
    appendFileSync(logPath, `${line}\n`, { mode: 0o600 });
    console.log(line);
  };
  /** A write from the signal handler never throws out of it. */
  const note = (event: Record<string, unknown>) => { try { log(event); } catch { /* the run's record still says how it ended */ } };
  let host: TrialHost | undefined, inhibitor: { kind: string; stop(): void } | null = null, unsubscribe = () => {};
  let ran = 0, recorded = 0, spent: number | null = null, settled: number[] = [], ownBatch = false;
  /** The batch's own check spend across the state's tasks: each settled call at its fee, each unresolved one at its reservation. */
  const batchSpent = (): number => host!.taskIds().reduce((sum, id) => sum + checkExposureMicrousd(host!.dispatches(id)), 0);
  /** The records so far in the trial's order, and the next run. A run folder without a record is a run that started and never recorded its end. */
  const readBatch = (): { records: RunRecord[]; next: TrialRun | undefined; orphan: boolean } => {
    const records: RunRecord[] = [], known = new Map<string, RunRecord>();
    for (const run of trialOrder(plan, id => known.get(id))) {
      const record = readRecord(input.stateDirectory, run.id);
      if (record) { known.set(run.id, record); records.push(record); continue; }
      const orphan = existsSync(join(input.stateDirectory, "runs", run.id));
      return { records, next: orphan ? undefined : run, orphan };
    }
    return { records, next: undefined, orphan: false };
  };
  const outcome = (state: TrialOutcome["state"], code: string): TrialOutcome => {
    // Every figure as the window ends, the last run's included: the batch's records, read again once the state folder's batch is this
    // plan's, and its spend.
    if (ownBatch) {
      try { const { records } = readBatch(); recorded = records.length; settled = records.map(record => record.check.settledMicrousd); }
      catch { /* the last figures read stand */ }
    }
    if (host) { try { spent = batchSpent(); } catch { /* the last figure read stands */ } }
    const mean = settled.length ? Math.round(settled.reduce((sum, value) => sum + value, 0) / settled.length) : null;
    note({ event: state === "refused" ? "trial_refused" : "trial_stopped", code, ran, recorded, spentMicrousd: spent, meanSettledMicrousd: mean });
    return { state, code, ran, recorded, spentMicrousd: spent, meanSettledMicrousd: mean };
  };
  try {
    // A later window must match the batch's registration before anything starts. A first window registers the batch only once it could run,
    // so one refused for its inhibitor, its host or the controller's readiness pins nothing.
    const registration = trialRegistration({ plan, tasks, commit: git.commit, runtimeIdentity: runtime, profileIdentity: profile.identity, imageId });
    const prior = checkRegistration(input.stateDirectory, registration);
    if (prior !== "ok" && prior !== "absent") return outcome("refused", prior);
    ownBatch = true;
    inhibitor = await deps.startInhibitor();
    if (!inhibitor) return outcome("refused", "inhibitor_failed");
    try { host = await deps.openHost({ dataDirectory: join(input.stateDirectory, "app"), profile, imageId, runtimeIdentity: () => runtime }); }
    catch (error) { return outcome("refused", codeOf(error, "host_unavailable")); }
    const opened = host;
    /** The controller's readiness: local execution, and the check on the profile's model. Null when ready, else the code that ends the window. */
    const readiness = async (): Promise<string | null> => {
      let available: Awaited<ReturnType<TrialHost["availability"]>>;
      try { available = await opened.availability(); } catch { return "execution_unavailable"; }
      if (!available.execution || !available.local) return "execution_unavailable";
      return available.checkModel === profile.model.model ? null : "check_unavailable";
    };
    const unready = await readiness();
    if (unready) return outcome("refused", unready);
    if (prior === "absent") {
      const registered = registerTrial(input.stateDirectory, registration);
      if (registered !== "ok") return outcome("refused", registered);
    }
    log({ event: "trial_started", planSha256: plan.sha256, planName: plan.name, stopRules: plan.stopRules, flaggedReruns: plan.flaggedReruns, commit: git.commit,
      batchCapMicrousd: plan.batchCapMicrousd, worstCallMicrousd: worst, runs: plan.runs.length, inhibitor: inhibitor.kind });

    const stop = new AbortController();
    let stopSignal: TrialSignal | null = null, firstSignalAt = 0, current: { run: string; id: string } | null = null, cancelled = false;
    // As the launcher (#98): the first signal stops new starts and lets a running run end. A later SIGINT or SIGTERM, SIGNAL_REPEAT_MS or more
    // after the first, cancels the running run; a nearer one is the same signal delivered twice, and a hangup never cancels.
    unsubscribe = signals.subscribe(signal => {
      const at = deps.now();
      if (stopSignal === null) { stopSignal = signal; firstSignalAt = at; stop.abort(); note({ event: "stop_requested", signal, ...(current ? { run: current.run } : {}) }); return; }
      if (signal === "SIGHUP" || at - firstSignalAt < SIGNAL_REPEAT_MS || !current || cancelled) { note({ event: "signal_repeated", signal }); return; }
      cancelled = true; note({ event: "run_cancel_requested", run: current.run });
      // The controller refuses to cancel a task that already ended (`general_task_terminal`): the run's record then says how it ended.
      try { host!.cancel(current.id); } catch (error) { note({ event: "run_cancel_refused", run: current.run, code: codeOf(error, "cancel_failed") }); }
    });
    const idleCheck = async (): Promise<"idle" | "busy" | "unavailable"> => {
      for (let index = 0; index < IDLE_OBSERVATIONS; index++) {
        if (index > 0) await deps.sleep(IDLE_SPACING_MS, stop.signal);
        if (stopSignal) return "busy";
        const text = await deps.readMetrics(), metrics = text === null ? null : parseMetrics(text);
        if (!metrics) return "unavailable";
        if (metrics.running !== 0 || metrics.waiting !== 0) return "busy";
      }
      return "idle";
    };
    let lastIdle: string | null = null;
    for (;;) {
      if (stopSignal) return outcome("stopped", "signal");
      if (existsSync(stopPath)) return outcome("stopped", "stop_file");
      let batch: ReturnType<typeof readBatch>;
      try { batch = readBatch(); } catch (error) { return outcome("stopped", codeOf(error, "record_unreadable")); }
      const { records, next, orphan } = batch;
      recorded = records.length; settled = records.map(record => record.check.settledMicrousd);
      if (orphan) return outcome("stopped", "run_folder_without_record");
      const rule = batchStop(records, plan.stopRules, plan.flaggedReruns);
      if (rule) return outcome("stopped", rule);
      if (!next) return outcome("done", "plan_complete");
      if (deps.now() + plan.projectedMs > input.until) return outcome("stopped", "until_reached");
      try { spent = batchSpent(); } catch { return outcome("stopped", "batch_cap_unreadable"); }
      if (spent + runWorst > plan.batchCapMicrousd) { log({ event: "batch_cap_reached", spentMicrousd: spent, runWorstMicrousd: runWorst }); return outcome("stopped", "batch_cap_reached"); }
      let ledger: string | null;
      try { ledger = ledgerIssue(host.ledger(), runWorst); } catch { ledger = "ledger_unreadable"; }
      if (ledger) return outcome("stopped", ledger);
      const markers = host.stopMarkers();
      if (markers.status === "unreadable") return outcome("stopped", "stop_marker_unreadable");
      if (markers.status === "read" && markers.markers.some(marker => marker.cleared === undefined)) return outcome("stopped", "stop_marker");
      const idle = await idleCheck();
      if (stopSignal) continue;
      if (idle !== lastIdle) { lastIdle = idle; log({ event: "idle_check", result: idle }); }
      if (idle !== "idle") { await deps.sleep(IDLE_RETRY_MS, stop.signal); continue; }
      // The idle check took IDLE_SPACING_MS twice: the signals, the STOP file and --until are read again, then the tree and the build.
      if (stopSignal || existsSync(stopPath) || deps.now() + plan.projectedMs > input.until) continue;
      const tree = deps.gitState();
      if (!tree) return outcome("stopped", "commit_unknown");
      if (tree.dirty) return outcome("stopped", "tree_dirty");
      if (tree.commit !== git.commit) return outcome("stopped", "commit_changed");
      const stillOnMain = deps.headOnMain(tree.commit);
      if (stillOnMain !== true) return outcome("stopped", stillOnMain === null ? "main_unknown" : "head_not_on_main");
      try { if (deps.runtimeIdentity() !== runtime) return outcome("stopped", "runtime_changed"); } catch { return outcome("stopped", "runtime_unavailable"); }
      // The runtime can go away between runs (Docker quits, say), so the controller is asked again before each run. A window it cannot run
      // ends here with no run consumed, and the next window resumes at the same run.
      const lost = await readiness();
      if (lost) return outcome("stopped", lost);
      log({ event: "run_admitted", run: next.id, ...(next.flaggedRerunOf ? { flaggedRerunOf: next.flaggedRerunOf } : {}), spentMicrousd: spent });
      // The endpoint's counter is read before the task exists. A signal, the STOP file or --until that came during that read is seen before
      // anything is created.
      const requestsBefore = metricTotal(await deps.readMetrics(), REQUESTS_METRIC);
      if (stopSignal || existsSync(stopPath) || deps.now() + plan.projectedMs > input.until) continue;

      // The run: import the inputs, create the task, confirm it took the check and these very inputs, then start it and wait for its end.
      const task = tasks.get(next.planRun.id)!;
      let created: ReturnType<TrialHost["create"]>;
      try { created = host.create({ goal: task.brief, inputPaths: task.inputs.map(file => file.file), outputName: next.planRun.outputName }); }
      catch (error) { log({ event: "run_not_created", run: next.id, code: codeOf(error, "create_failed") }); return outcome("stopped", "create_failed"); }
      const expected = canonical(task.inputs.map(file => ({ path: file.path, sha256: digest(file.bytes) })));
      const refusedStart = created.checkModel !== profile.model.model ? "check_not_bound" : canonical(created.inputs) !== expected ? "inputs_mismatch" : null;
      if (refusedStart) {
        try { host.cancel(created.id); } catch { /* a queued task never ran */ }
        log({ event: "run_not_started", run: next.id, code: refusedStart });
        return outcome("stopped", refusedStart);
      }
      const runDirectory = join(input.stateDirectory, "runs", next.id), startedAt = deps.now();
      try {
        mkdirSync(runDirectory, { mode: 0o700 });
        writeFileAtomically(join(runDirectory, "started.json"), `${canonical({ schemaVersion: 1, run: next.id, jobId: created.id, startedAt: new Date(startedAt).toISOString() })}\n`);
      } catch { try { host.cancel(created.id); } catch { /* a queued task never ran */ } return outcome("stopped", "run_folder_failed"); }
      current = { run: next.id, id: created.id }; cancelled = false;
      let startFailure: string | null = null;
      try { host.start(created.id); await host.wait(created.id); } catch (error) { startFailure = codeOf(error, "start_failed"); }
      current = null;
      const cancelRequested = cancelled, endedAt = deps.now(), requestsAfter = metricTotal(await deps.readMetrics(), REQUESTS_METRIC);
      ran += 1;
      // A restarted endpoint starts its counter again, so a fall says nothing about the run's own requests.
      const endpointRequests = requestsBefore !== null && requestsAfter !== null && requestsAfter >= requestsBefore ? requestsAfter - requestsBefore : null;
      let record: RunRecord;
      // A record that cannot be built leaves the run's folder without one, which stops every later window too.
      try { record = await recordRun({ host, run: next, task, jobId: created.id, plan, commit: git.commit, profile, startedAt, endedAt, runDirectory,
        endpointRequests, startFailure, cancelRequested }); }
      catch (error) { log({ event: "run_not_recorded", run: next.id, code: codeOf(error, "record_failed") }); return outcome("stopped", "record_failed"); }
      try { writeFileAtomically(join(runDirectory, "record.json"), `${canonical(record)}\n`); }
      catch { return outcome("stopped", "record_write_failed"); }
      log({ event: "run_recorded", run: record.run, status: record.status, reason: record.reason, cancelledByOwner: record.cancelledByOwner, lost: record.lost,
        checkState: record.check.state, calls: record.check.calls, settledMicrousd: record.check.settledMicrousd,
        armA: record.armA ? record.armA.units.code : null, armB: record.armB ? record.armB.units.code : null, endpointMinutes: record.endpointMinutes, failures: record.failures });
    }
  } finally {
    unsubscribe();
    try { await host?.close(); } finally { inhibitor?.stop(); lock.release(); }
  }
}

/**
 * One run's record and arms, from the controller's stores after the run ended. The arms and their units go beside the record; the record
 * itself holds codes, counts, digests and times only.
 */
export async function recordRun(input: { host: TrialHost; run: TrialRun; task: CheckTask; jobId: string; plan: TrialPlan; commit: string; profile: CloudCheckProfile;
  startedAt: number; endedAt: number; runDirectory: string; endpointRequests: number | null; startFailure: string | null; cancelRequested: boolean }): Promise<RunRecord> {
  const { host, jobId } = input, failures: string[] = input.startFailure ? [input.startFailure] : [];
  const stored = host.task(jobId);
  if (!stored) failures.push("task_record_missing");
  // The owner's cancel counts only where it took effect. The controller refuses it on a task that already ended, and a session that had
  // already submitted still ends submitted: either way the run stands as it ended.
  const cancelledByOwner = input.cancelRequested && stored?.status === "cancelled";
  const events = host.events(jobId), dispatches = host.dispatches(jobId);
  const start = events.find(event => event.type === "session_started");
  const contextId = typeof start?.privateContextId === "string" ? start.privateContextId : undefined;
  const own = contextId ? events.filter(event => event.contextId === contextId) : [];
  // The owner's cancel during a check ends it as a check_unavailable hold: such a run counts as cancelled, never as an infrastructure hold.
  const figures = checkFigures(own, dispatches), check = cancelledByOwner ? { ...figures, infrastructureHold: false } : figures;
  // A run that ended on the local runtime, workspace or model, neither submitted nor cancelled, was lost to them, not to its task, whatever
  // its verdicts: an infrastructure hold, whose arm B is not the task's last word.
  const lost = stored && stored.status !== "submitted" && !cancelledByOwner && RUNTIME_LOST_REASONS.has(stored.reason) ? "runtime_lost" : null;
  // Such a run, or one the check held for its infrastructure, counts as a hold whatever its units, and under `flaggedReruns` a plan run's
  // one flagged rerun replaces it: units its extraction could not rebuild, with Docker still down say, stay on its arms.
  const infrastructureHold = check.infrastructureHold || lost !== null;
  let armA: RunRecord["armA"] = null, armB: RunRecord["armB"] = null, finalSameAsB: boolean | null = null;
  try {
    const arms = rebuildArms(own, host.checkpoints(jobId));
    if (arms.a && arms.b) {
      const sources = input.task.inputs.map(file => ({ path: file.path, bytes: file.bytes }));
      const started = own.filter(event => event.type === "cloud_check_started");
      const unitsOf = (arm: RebuiltArm) => armUnits({ arm, sources, brief: stored?.goal ?? input.task.brief, config: input.profile.model,
        sends: started.filter(event => event.deliverableSha256 === arm.sha256), extract: (requested, files) => host.extract(requested, files) });
      const describe = (arm: RebuiltArm, units: { code: UnitsCode; units?: CloudCheckUnit[] }): ArmRecord => ({ sha256: arm.sha256, snapshotSha256: arm.snapshotSha256,
        trigger: recordCode(arm.verdict.trigger), outcome: recordCode(arm.verdict.outcome), hold: arm.verdict.outcome === "held" ? recordCode(arm.verdict.hold) : null,
        cause: arm.verdict.outcome === "held" ? recordCode(arm.verdict.cause) : null, files: arm.files.length,
        bytes: arm.files.reduce((sum, file) => sum + file.bytes.length, 0), units: { code: units.code, count: units.units ? units.units.length : null } });
      const write = (name: string, arm: RebuiltArm, units: { code: UnitsCode; units?: CloudCheckUnit[] }) => {
        const directory = join(input.runDirectory, name);
        writeArm(directory, arm.files);
        if (units.units) writeFileAtomically(join(directory, "units.json"), `${canonical({ schemaVersion: 1, deliverableSha256: arm.sha256, units: units.units })}\n`);
        // Units are written only when they are the check's own or the check never sent these files. Files the check itself held unread
        // read as unreadable here too, and that hold is a counted outcome. A run held for its infrastructure, or cancelled by the owner,
        // may lack units: it already counts as a hold or a cancel. A plan run's flagged rerun replaces it; otherwise a cancel stops the
        // batch, and a held run stands without units. Any other code stops the batch, conservatively: the harness and the check disagree,
        // the harness reads as unreadable files the check never held unread, or a run neither held nor cancelled has no units.
        const heldUnread = arm.verdict.outcome === "held" && typeof arm.verdict.hold === "string" && SIZE_OR_FORMAT_HOLDS.has(arm.verdict.hold);
        const kept = units.code === "matched" || units.code === "unsent" || (units.code === "units_unreadable" && heldUnread)
          || (units.code === "units_unavailable" && (infrastructureHold || cancelledByOwner));
        if (!kept) failures.push(units.code);
      };
      const unitsA = await unitsOf(arms.a), sameAsA = arms.b.sha256 === arms.a.sha256;
      // The same files with the same inputs make the same request: B unchanged shares A's units.
      const unitsB = sameAsA ? unitsA : await unitsOf(arms.b);
      write("arm-a", arms.a, unitsA); write("arm-b", arms.b, unitsB);
      const submitted = stored?.status === "submitted";
      armA = describe(arms.a, unitsA);
      armB = { ...describe(arms.b, unitsB), delivered: submitted, sameAsA };
      finalSameAsB = arms.finalSha256 === arms.b.sha256;
      // The export gate: a submitted run's final files are the files the last verdict passed.
      if (submitted && (arms.b.verdict.outcome !== "passed" || !finalSameAsB)) failures.push("submitted_not_passed");
    } else if (stored?.status === "submitted") failures.push("submitted_not_checked");
  } catch (error) { failures.push(codeOf(error, "arms_failed")); }
  // Check events the run's session cannot claim: with no session context the harness cannot tell whose they are.
  if (!contextId && events.some(event => typeof event.type === "string" && event.type.startsWith("cloud_check_"))) failures.push("context_unknown");
  const wallMs = Math.max(0, input.endedAt - input.startedAt);
  return { schemaVersion: 1, run: input.run.id, planRun: input.run.planRun.id, flaggedRerunOf: input.run.flaggedRerunOf ?? null, family: input.run.planRun.family,
    taskId: input.task.record?.id ?? null, briefSha256: input.task.briefSha256, inputs: input.task.inputs.length, planSha256: input.plan.sha256, commit: input.commit, jobId,
    startedAt: new Date(input.startedAt).toISOString(), endedAt: new Date(input.endedAt).toISOString(), wallMs, endpointMinutes: Math.round(wallMs / 6_000) / 10,
    status: stored ? recordCode(stored.status) : "missing", reason: stored ? recordCode(stored.reason) : "missing", cancelledByOwner, lost, check,
    local: { modelCalls: dispatches.filter(row => row.destinationId === LOCAL_DESTINATION_ID).length, endpointRequests: input.endpointRequests },
    armA, armB, finalSameAsB, failures: [...new Set(failures)] };
}

/** The production host: the general-task controller as the app's bootstrap builds it, on the trial's own data folder, with no window. */
export async function openControllerHost(input: { dataDirectory: string; profile: CloudCheckProfile; config: SoarConfig; imageId: string; runtimeIdentity: () => string }): Promise<TrialHost> {
  mkdirSync(input.dataDirectory, { recursive: true, mode: 0o700 });
  // Never the settings' databasePath: the trial's state is its own.
  const database = createSoarDatabase(join(input.dataDirectory, "soar.sqlite")), dataRoot = join(input.dataDirectory, "general-tasks");
  let ledger: CloudCheckLedgerHandle, controller: GeneralTaskController;
  // As bootstrap: the ledger in the directory the profile names, shared by every launch with this profile.
  try { ledger = openCloudCheckLedger(input.profile.ledgerDirectory, input.profile); } catch (error) { database.close(); throw error; }
  try {
    const handle = ledger;
    controller = new GeneralTaskController({ database, dataRoot, config: () => input.config, imageId: () => input.imageId, runtimeIdentity: input.runtimeIdentity,
      cloudCheckProfile: () => input.profile,
      cloudCheckLedger: profile => { if (profile.identity !== input.profile.identity) fail("trial_profile_changed"); return handle; } });
  } catch (error) { try { ledger.close(); } finally { database.close(); } throw error; }
  const store = new PrivateAgentStore(database), root = realpathSync(dataRoot), handle = ledger;
  return {
    availability: async () => {
      const available = await controller.availability();
      return { execution: available.available, local: available.executionMode === "local", checkModel: available.cloudCheck?.available === true ? available.cloudCheck.model ?? null : null };
    },
    create: ({ goal, inputPaths, outputName }) => {
      const selection = controller.selectInputs(inputPaths);
      const snapshot = controller.create({ goal, inputSelectionId: selection.id, outputName, publicOrSynthetic: true, profile: "heavy" });
      return { id: snapshot.id, inputs: selection.files.map(file => ({ path: file.path, sha256: file.sha256 })), checkModel: snapshot.cloudCheck?.model ?? null };
    },
    start: id => { controller.start(id); },
    wait: id => controller.wait(id),
    cancel: id => { controller.cancel(id); },
    task: id => {
      const row = database.prepare("SELECT value FROM general_tasks WHERE id = ?").get(id) as { value?: unknown } | undefined;
      if (typeof row?.value !== "string") return undefined;
      const value: unknown = JSON.parse(row.value);
      if (!isRecord(value)) return undefined;
      return { status: typeof value.status === "string" ? value.status : "", reason: typeof value.reason === "string" ? value.reason : "", goal: typeof value.goal === "string" ? value.goal : "" };
    },
    taskIds: () => (database.prepare("SELECT id FROM general_tasks ORDER BY id").all() as { id: string }[]).map(row => row.id),
    events: id => store.events(id),
    dispatches: id => store.dispatches(id),
    checkpoints: id => new PrivateCheckpointStore(join(root, "checkpoints"), id),
    ledger: () => inspectCloudCheckLedger(input.profile),
    stopMarkers: () => readCloudCheckStopMarkers(root),
    // The runner's extraction, in a fresh offline container under its own IDs, for the arms' units after the run.
    extract: (requested, files) => extractInContainer({ imageId: input.imageId, jobId: randomUUID(), contextId: randomUUID(), signal: AbortSignal.timeout(300_000), requested, files }),
    close: async () => { try { await controller.close(); } finally { try { handle.close(); } finally { database.close(); } } },
  };
}

/** The production dependencies: the launcher's git, lock, inhibitor and /metrics reads, and the local settings, read once. */
export function productionTrialDependencies(root: string): TrialDependencies {
  let settings: ReturnType<typeof harnessSettings>;
  try { settings = harnessSettings(root); } catch { fail("config_invalid"); }
  let origin: string;
  try { origin = new URL(settings.config.vllm.baseUrl).origin; } catch { fail("config_invalid"); }
  const headers: Record<string, string> = settings.config.vllm.sensitiveApiKey ? { Authorization: `Bearer ${settings.config.vllm.sensitiveApiKey}` } : {};
  const git = localScreenGitRunner(root), { config, profile } = settings;
  return {
    now: () => Date.now(),
    sleep: (ms, cancel) => new Promise<void>(done => {
      if (cancel.aborted) { done(); return; }
      const timer = setTimeout(() => { cancel.removeEventListener("abort", onAbort); done(); }, ms);
      const onAbort = () => { clearTimeout(timer); done(); };
      cancel.addEventListener("abort", onAbort, { once: true });
    }),
    gitState: () => realpathSync(process.cwd()) === realpathSync(root) ? localScreenGitState(localScreenSourceFreeze().files) : null,
    headOnMain: commit => {
      try { git(["merge-base", "--is-ancestor", commit, "refs/remotes/origin/main"]); return true; }
      catch (error) { return (error as { status?: unknown }).status === 1 ? false : null; }
    },
    lock: directory => acquireLoopLock(directory),
    startInhibitor: () => process.platform !== "darwin" ? Promise.resolve({ kind: "none", stop() { /* no inhibitor off macOS */ } })
      : new Promise(done => {
        const inhibitor = spawn("/usr/bin/caffeinate", ["-i", "-w", String(process.pid)], { stdio: "ignore", detached: true });
        inhibitor.once("spawn", () => done({ kind: "caffeinate", stop() { try { inhibitor.kill("SIGTERM"); } catch { /* it exits with the trial */ } } }));
        inhibitor.once("error", () => done(null));
      }),
    readMetrics: async () => {
      try {
        const response = await fetch(`${origin}/metrics`, { headers, signal: AbortSignal.timeout(10_000), redirect: "error" });
        return response.status === 200 ? await response.text() : null;
      } catch { return null; }
    },
    runtimeIdentity: () => generalTaskRuntimeIdentity(root),
    profile: () => profile,
    imageId: () => config.generalTaskImageId,
    openHost: hostInput => openControllerHost({ ...hostInput, config }),
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  // A closed terminal fails the next write: the run goes on, and its log and record go to the state folder.
  process.stdout.on("error", () => { /* ignored */ });
  const listeners = new Set<(signal: TrialSignal) => void>();
  const signals: TrialSignals = { subscribe: listener => { listeners.add(listener); return () => { listeners.delete(listener); }; } };
  const handlers = (["SIGINT", "SIGTERM", "SIGHUP"] as const).map(name => {
    const handler = () => { for (const listener of listeners) listener(name); };
    process.on(name, handler);
    return [name, handler] as const;
  });
  let result: TrialOutcome;
  try {
    const input = parseTrialArguments(process.argv.slice(2), Date.now());
    result = await runTrial(input, productionTrialDependencies(process.cwd()), signals);
  } catch (error) {
    // Only a fixed code: never a message, a path or a value from the profile.
    result = { state: "refused", code: codeOf(error, "trial_failed"), ran: 0, recorded: 0, spentMicrousd: null, meanSettledMicrousd: null };
  }
  // Once the trial has ended, a signal ends the process as usual.
  for (const [name, handler] of handlers) process.off(name, handler);
  process.exitCode = result.state === "done" || ORDERLY_STOPS.has(result.code) ? 0 : 1;
  try { console.log(canonical({ event: "trial_outcome", ...result })); } catch { /* the exit code stands */ }
}
