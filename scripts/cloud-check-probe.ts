/**
 * The cloud check's live probe and its three refusals (docs/experiments/cloud-check-card-2026-12-05.md, section 4, steps 3 and 4, and
 * section 9, step 5), from the repository root, in the shell that holds the check's profile:
 *   node --import tsx scripts/cloud-check-probe.ts --mode MODE --task DIR --out NEW_DIR
 * MODE is `live` (one paid call on the profile's own campaign) or a refusal: `refuse-task-cap`, `refuse-allocation` or `refuse-marker`.
 * DIR is the fixed task: brief.md, its sources under input/ and the fixed deliverable under output/. NEW_DIR must not exist yet: the probe
 * writes its store and record there, and a refusal its own scratch ledger under a scratch campaign, so a refusal never touches the
 * profile's campaign. The probe assembles the check's real pieces as the app does, and prints one line of codes and counts.
 */
import Database from "better-sqlite3";
import { randomUUID } from "node:crypto";
import http from "node:http";
import https from "node:https";
import { syncBuiltinESMExports } from "node:module";
import { existsSync, mkdirSync, realpathSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import type { CloudCheckProfile } from "../src/main/general-tasks/cloud-check-config";
import { inspectCloudCheckLedger, openCloudCheckLedger, type CloudCheckLedgerHandle, type CloudCheckLedgerReport } from "../src/main/general-tasks/cloud-check-ledger";
import { PrivateAgentBroker } from "../src/main/private-agent/broker";
import { CLOUD_CHECK_DESTINATION_ID, CLOUD_CHECK_PURPOSE, CLOUD_CHECK_SCAN_RULES, CLOUD_CHECK_TASK_CAP_MICROUSD, GeneralCloudCheck, cloudCheckDeliverableSha256, runCloudCheck,
  type CloudCheckVerdict } from "../src/main/private-agent/cloud-check";
import type { CloudCheckExtraction } from "../src/main/private-agent/cloud-check-extract";
import { canonical, digest } from "../src/main/private-agent/contracts";
import { writeFileAtomically } from "../src/main/private-agent/loop-ledger";
import { RulePacketScanner } from "../src/main/private-agent/scanner";
import { PrivateAgentStore } from "../src/main/private-agent/store";
import { extractInContainer, harnessSettings, readCheckTask, recordCode, recordCount } from "./cloud-check-harness";

export const PROBE_MODES = ["live", "refuse-task-cap", "refuse-allocation", "refuse-marker"] as const;
export type ProbeMode = typeof PROBE_MODES[number];
/** Card section 9, step 5: one paid call, under USD 0.55. The cap bounds that call's reservation; alone it would admit a re-ask that still fits. */
export const PROBE_TASK_CAP_MICROUSD = 550_000;
/**
 * The probe's job admits one request: the store refuses a second commit, a re-ask included, before anything is sent, and the check then
 * releases that call's reservation as not sent.
 */
export const PROBE_MAX_REQUESTS = 1;
/** The refusals' caps: one micro-dollar is below any reservation, which counts at least one input byte and the whole output cap. */
const REFUSAL_CAP_MICROUSD = 1;
/** A synthetic marker the marker refusal adds to the profile's markers and plants in the deliverable. */
export const PROBE_PLANTED_MARKER = "Zalvoreth Quennick probe marker";
/** Longer than the profile's largest timeout, so the check never holds as deadline_before_check. */
const PROBE_ACTIVE_MS = 600_000;

export interface ProbeInput { mode: ProbeMode; taskDirectory: string; outDirectory: string }
/** `--mode MODE --task DIR --out NEW_DIR`, each once, nothing else. */
export function parseProbeArguments(argv: readonly string[]): ProbeInput {
  const values = new Map<string, string>(), args = argv[0] === "--" ? argv.slice(1) : argv;
  for (let index = 0; index < args.length; index += 2) {
    const name = args[index]!, value = args[index + 1];
    if (!["--mode", "--task", "--out"].includes(name) || value === undefined || values.has(name)) throw new Error("probe_arguments_invalid");
    values.set(name, value);
  }
  const mode = values.get("--mode");
  if (!values.has("--task") || !values.has("--out") || !(PROBE_MODES as readonly string[]).includes(mode ?? "")) throw new Error("probe_arguments_invalid");
  return { mode: mode as ProbeMode, taskDirectory: resolve(values.get("--task")!), outDirectory: resolve(values.get("--out")!) };
}

/**
 * Counts every outbound HTTP or HTTPS request this process starts, and with `block` refuses each before it connects. The broker sends
 * through `node:https` (and `node:http` for a loopback fixture), and the container's extraction runs in a child process, so a refusal
 * that sends nothing starts no request here.
 */
export function guardOutboundRequests(options: { block: boolean }): { attempts(): number; restore(): void } {
  let attempts = 0;
  const modules = [http, https] as unknown as Record<"request" | "get", (...args: unknown[]) => unknown>[];
  const originals = modules.map(module => ({ request: module.request, get: module.get }));
  const wrap = (original: (...args: unknown[]) => unknown) => function (this: unknown, ...args: unknown[]) {
    attempts += 1;
    if (options.block) throw new Error("probe_request_blocked");
    return Reflect.apply(original, this, args);
  };
  for (const [index, module] of modules.entries()) { module.request = wrap(originals[index]!.request); module.get = wrap(originals[index]!.get); }
  syncBuiltinESMExports();
  return { attempts: () => attempts,
    restore() { for (const [index, module] of modules.entries()) { module.request = originals[index]!.request; module.get = originals[index]!.get; } syncBuiltinESMExports(); } };
}

/** A refusal's profile: the real destination, model and markers, under a scratch campaign in a scratch ledger folder. */
export function scratchProfile(profile: CloudCheckProfile, mode: Exclude<ProbeMode, "live">, ledgerDirectory: string, now: Date): CloudCheckProfile {
  const campaignId = `probe-${mode}-${now.toISOString().replace(/[^0-9]/gu, "").slice(0, 14)}`;
  const allocationMicrousd = mode === "refuse-allocation" ? REFUSAL_CAP_MICROUSD : profile.allocationMicrousd;
  return Object.freeze({ ...profile, campaignId, allocationMicrousd, ledgerDirectory,
    identity: digest(canonical({ version: 1, probeScratch: mode, profile: profile.identity, campaignId, allocationMicrousd, ledgerDirectory })) });
}
/** The marker refusal's deliverable: the first file, which must be text, with one sentence naming the planted marker. */
export function plantMarker(deliverable: readonly { path: string; bytes: Buffer }[]): { path: string; bytes: Buffer }[] {
  const first = deliverable[0];
  if (!first || !/\.(md|txt|html?)$/iu.test(first.path)) throw new Error("probe_marker_needs_text_deliverable");
  return [{ path: first.path, bytes: Buffer.concat([first.bytes, Buffer.from(`\n\nThis memo was prepared for ${PROBE_PLANTED_MARKER}.\n`)]) }, ...deliverable.slice(1)];
}

export interface ProbeDependencies {
  /** The ready profile, from the process's own environment. */
  profile: CloudCheckProfile;
  /** The local model endpoint's host, which the scan also refuses, as the controller passes it. */
  endpointHosts: readonly string[];
  extract(input: { requested: readonly { path: string; role: "source" | "deliverable" }[]; files: ReadonlyMap<string, Buffer>; jobId: string; contextId: string;
    signal: AbortSignal }): Promise<CloudCheckExtraction | undefined>;
  now(): Date;
}
type LedgerFigures = { status: string; settledMicrousd: number | null; unsettled: number | null; reserved: number | null; released: number | null;
  remainingMicrousd: number | null; stop: string | null; integrity: string | null };
const figures = (report: CloudCheckLedgerReport): LedgerFigures => ({ status: report.status, settledMicrousd: report.settledMicrousd ?? null, unsettled: report.unsettled?.count ?? null,
  reserved: report.calls?.reserved ?? null, released: report.calls?.released ?? null, remainingMicrousd: report.remainingMicrousd ?? null,
  stop: report.stop ? recordCode(report.stop.cause) : null, integrity: report.integrity ?? null });

/**
 * One check of the fixed deliverable, recorded as codes and counts: `pass` and its failed conditions. A live probe passes when one request
 * was sent and the check asked for no other (a re-ask is refused unsent: `reask_not_sent`), the reply parsed and named the configured model,
 * it finished normally with usage, the store's fee equals that usage at the price snapshot, and the ledger settled exactly that. Whether the provider's own record shows the same usage is read on its site, not here. A
 * refusal passes when its hold is the expected one and nothing was requested, dispatched or reserved.
 */
export async function runProbe(input: ProbeInput, deps: ProbeDependencies): Promise<Record<string, unknown>> {
  if (existsSync(input.outDirectory)) throw new Error("probe_out_exists");
  const task = readCheckTask(input.taskDirectory, { deliverable: true });
  mkdirSync(input.outDirectory, { recursive: true, mode: 0o700 });
  const startedAt = deps.now();
  const refusal = input.mode === "live" ? undefined : input.mode;
  let profile = deps.profile;
  if (refusal) {
    const scratch = join(input.outDirectory, "scratch-ledger"); mkdirSync(scratch, { mode: 0o700 });
    profile = scratchProfile(deps.profile, refusal, realpathSync(scratch), startedAt);
  }
  const ledger: CloudCheckLedgerHandle = openCloudCheckLedger(profile.ledgerDirectory, profile);
  const database = new Database(join(input.outDirectory, "state.sqlite"));
  try {
    const before = figures(inspectCloudCheckLedger(profile));
    const store = new PrivateAgentStore(database), jobId = randomUUID(), contextId = randomUUID();
    store.createJob({ version: 1, id: jobId, mode: "cloud_help", revision: 0, cancelled: false, destinations: [CLOUD_CHECK_DESTINATION_ID],
      maxRequests: PROBE_MAX_REQUESTS, maxFeeMicrousd: PROBE_TASK_CAP_MICROUSD });
    store.createContext({ id: contextId, jobId, sources: [{ id: "probe-task", version: task.briefSha256, classification: "private", synthetic: true }] });
    const broker = new PrivateAgentBroker(store, [profile.destination], new RulePacketScanner());
    const deliverable = refusal === "refuse-marker" ? plantMarker(task.deliverable) : task.deliverable;
    const check = new GeneralCloudCheck({ identity: profile.identity, brief: task.brief, inputPaths: task.inputs.map(file => file.path), excludedPaths: [],
      config: profile.model, timeoutMs: profile.destination.timeoutMs,
      taskCapMicrousd: refusal === "refuse-task-cap" ? REFUSAL_CAP_MICROUSD : refusal === "refuse-allocation" ? CLOUD_CHECK_TASK_CAP_MICROUSD : PROBE_TASK_CAP_MICROUSD,
      scan: { markers: refusal === "refuse-marker" ? [...profile.privateMarkers, PROBE_PLANTED_MARKER] : profile.privateMarkers, endpointHosts: deps.endpointHosts },
      ledger, broker, store });
    const files = new Map<string, Buffer>([...task.inputs.map(file => [file.path, file.bytes] as const), ...deliverable.map(file => [file.path, file.bytes] as const)]);
    const events: Record<string, unknown>[] = [], signal = new AbortController().signal;
    const guard = guardOutboundRequests({ block: refusal !== undefined });
    let verdict: CloudCheckVerdict;
    try {
      verdict = await runCloudCheck({ check, trigger: "finish", deliverable, publicSourcePaths: [],
        extract: requested => deps.extract({ requested, files, jobId, contextId, signal }),
        history: [], record: event => { events.push(event); store.append(jobId, { ...event, contextId }); }, jobId, contextId,
        snapshotSha256: cloudCheckDeliverableSha256(deliverable), signal, remainingActiveMs: () => PROBE_ACTIVE_MS });
    } finally { guard.restore(); }
    const after = figures(inspectCloudCheckLedger(profile));
    const started = events.filter(event => event.type === "cloud_check_started"), finished = events.filter(event => event.type === "cloud_check_finished");
    const last = events.filter(event => event.type === "cloud_check_verdict").at(-1) ?? {};
    const calls = finished.map(event => {
      const usage = event.usage as Record<string, unknown> | undefined, opened = started.find(item => item.operationId === event.operationId) ?? {};
      return { result: recordCode(event.result), code: event.code === undefined ? null : recordCode(event.code), reply: event.reply === undefined ? null : recordCode(event.reply),
        finishReason: event.finishReason === undefined ? null : recordCode(event.finishReason),
        bodyBytes: recordCount(opened.bodyBytes), reservedMicrousd: recordCount(opened.reservedMicrousd), feeMicrousd: recordCount(event.feeMicrousd), actualMicrousd: recordCount(event.actualMicrousd),
        usage: usage ? { promptTokens: recordCount(usage.promptTokens), completionTokens: recordCount(usage.completionTokens), cachedInputTokens: recordCount(usage.cachedInputTokens) } : null };
    });
    const counts = last.counts as Record<string, unknown> | undefined;
    const rules = Array.isArray(last.rules) ? CLOUD_CHECK_SCAN_RULES.filter(rule => (last.rules as unknown[]).includes(rule)) : [];
    const dispatched = store.dispatches(jobId).filter(row => row.purpose === CLOUD_CHECK_PURPOSE).length;
    const failures: string[] = [];
    const require = (condition: boolean, code: string) => { if (!condition) failures.push(code); };
    if (!refusal) {
      const call = calls[0];
      require(guard.attempts() === 1 && dispatched === 1, "not_one_request");
      // An invalid first reply makes the check re-ask; the job's one request refuses it before anything is sent.
      require(started.length === 1 && calls.length === 1, "reask_not_sent");
      require(call?.result === "settled", "call_not_settled");
      require(call?.reply !== "model_mismatch", "model_mismatch");
      require(call?.reply === "valid", "reply_invalid");
      require(call?.finishReason === "stop", "reply_not_finished");
      require(call?.usage !== null && call?.usage !== undefined, "usage_missing");
      require(call !== undefined && call.feeMicrousd !== null && call.feeMicrousd === call.actualMicrousd, "fee_not_usage");
      require(before.settledMicrousd !== null || before.status === "absent", "ledger_unreadable_before");
      require(call !== undefined && after.settledMicrousd !== null && call.actualMicrousd !== null && after.settledMicrousd - (before.settledMicrousd ?? 0) === call.actualMicrousd, "ledger_not_settled_at_usage");
      require(after.unsettled === (before.unsettled ?? 0) && after.stop === null && after.integrity === "ok" && after.status === "open", "ledger_not_clean");
    } else {
      const expected = refusal === "refuse-task-cap" ? ["check_unavailable", "task_cap"] : refusal === "refuse-marker" ? ["check_refused", "scan_hit"] : ["check_unavailable", undefined];
      require(verdict.outcome === "held" && verdict.hold === expected[0], "hold_unexpected");
      require(verdict.outcome === "held" && (expected[1] !== undefined ? verdict.cause === expected[1] : ["ledger_campaign_automatic_stop", "ledger_campaign_hard_ceiling"].includes(verdict.cause)), "cause_unexpected");
      if (refusal === "refuse-marker") require(rules.includes("private_marker") && after.stop === "scan_hit", "marker_stop_missing");
      require(guard.attempts() === 0 && started.length === 0 && dispatched === 0 && (after.reserved ?? 0) === 0, "something_sent_or_reserved");
    }
    return { schemaVersion: 1, mode: input.mode, pass: failures.length === 0, failures,
      startedAt: startedAt.toISOString(), finishedAt: deps.now().toISOString(),
      profileIdentity: deps.profile.identity, checkIdentity: check.identity, campaignId: profile.campaignId, scratch: refusal !== undefined,
      task: { briefSha256: task.briefSha256, inputs: task.inputs.length, deliverableSha256: cloudCheckDeliverableSha256(deliverable) },
      outcome: verdict.outcome, hold: verdict.outcome === "held" ? recordCode(verdict.hold) : null, cause: verdict.outcome === "held" ? recordCode(verdict.cause) : null, rules,
      counts: counts ? { units: recordCount(counts.units), consequential: recordCount(counts.consequential), failing: recordCount(counts.failing) } : null,
      requestsAttempted: guard.attempts(), dispatched, calls, ledger: { before, after } };
  } finally { database.close(); ledger.close(); }
}

/** The production dependencies: the profile from the process's own environment, the local settings, and the offline container. */
export function productionProbeDependencies(root: string): ProbeDependencies {
  const { config, profile } = harnessSettings(root);
  if (profile === undefined) throw new Error("probe_profile_missing");
  if (profile === "invalid") throw new Error("probe_profile_invalid");
  const imageId = config.generalTaskImageId;
  if (!imageId) throw new Error("probe_image_missing");
  return { profile, endpointHosts: [new URL(config.vllm.baseUrl).hostname.replace(/^\[|\]$/gu, "")],
    extract: request => extractInContainer({ imageId, ...request }), now: () => new Date() };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  let code = 1;
  try {
    const input = parseProbeArguments(process.argv.slice(2));
    const record = await runProbe(input, productionProbeDependencies(process.cwd()));
    writeFileAtomically(join(input.outDirectory, "record.json"), `${canonical(record)}\n`);
    console.log(canonical(record));
    code = record.pass === true ? 0 : 1;
  } catch (error) {
    // Only a fixed code: never a message, a path or a value from the profile.
    const message = error instanceof Error && /^[a-z][a-z0-9_]{0,63}$/u.test(error.message) ? error.message : "probe_failed";
    console.log(canonical({ schemaVersion: 1, pass: false, failures: [message] }));
  }
  process.exitCode = code;
}
