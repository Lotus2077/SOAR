import { canonical, digest } from "./contracts";
import type { WorkspaceSnapshot } from "./checkpoints";
import { claimsLedgerFeedback } from "./claims-feedback";

/**
 * The writer loop's stop on a repeated rejection (the harness review's B3, second lever): the loop "stops or escalates when the same
 * code, field and value repeat on an unchanged draft". A plain repeated-rejection stop would have ended a memo that needed 14 finish
 * attempts and was then accepted, so a repeat counts only while nothing in the workspace changes.
 *
 * - A rejection is a tool result in which the host turned the action down, and which the same input on the same workspace gets again: a
 *   finish whose required artifacts or checks failed, a failing check_claims, an edit the sandbox refused in EDIT_REFUSALS, and the host's
 *   fixed refusals in REFUSAL_CODES. A host fault is not one (a capture or verifier failure, a check whose command the verifier could not
 *   run, a busy, lost or timed-out container, a write that failed, a fetch that failed, the generic failure), and neither is a failed
 *   execute, which the execution-progress stop already counts.
 * - Two rejections are the same when the tool and the host's output are byte-identical, so every code, field and value in them is, and so
 *   is the input the verdict read. A verdict on the workspace (finish's checks, check_claims) reads none of the call's arguments: finish's
 *   summary cannot change it, and check_claims takes none. A refused edit reads what EDIT_REFUSALS names beyond the path its output
 *   already holds, and a fixed refusal reads every argument. Arguments are compared in their canonical form where they parse, so a
 *   reordered or respaced copy is the same input, and as exact text where they do not.
 * - The draft is unchanged while the workspace's checkpoints hold byte-identical content: a change to any file, even a scratch file, starts
 *   every count again. A rejection whose workspace capture failed, before or after the action, or whose verifier could not run a check, is
 *   not counted.
 * - The second identical rejection on an unchanged draft gets one host notice after its tool result, naming the repeated codes and
 *   fields. The third ends the loop with REPEATED_REJECTION_STOP, as a spent allowance ends it: the runner then checks the frozen draft once
 *   where the allowance's end would, and a run that stopped resumes the same way, without another model call.
 * Each is recorded on its rejection's `tool_finished` as `repeatedRejection`, and the notice is a pure function of that record, so the live
 * turn and every replay send the same message. Bound into the prompt protocol in a phase with `repeatedRejectionStop` only.
 */
export const REPEATED_REJECTION_STOP = "repeated_identical_rejection";
const EDIT_TOOLS: readonly string[] = ["append_file", "str_replace", "write_file"];
/**
 * The sandbox's edit refusals (sandbox.ts) that the same input meets again on the same draft, with what each verdict reads beyond the path
 * its output names: nothing more, the text to replace, or every argument (a size limit). `write_failed` is the host's fault and is left out.
 */
const EDIT_REFUSALS: Readonly<Record<string, "path" | "path_old" | "arguments">> = Object.freeze({ file_missing: "path", file_too_large: "arguments",
  occurrences_not_one: "path_old", path_not_regular_file: "path", path_not_writable: "path" });
/** The host's refusals that the same arguments meet again (tool-errors.ts, runner.ts); environmental codes are left out. */
const REFUSAL_CODES: readonly string[] = ["consultation_unavailable", "destination_denied", "invalid_tool_arguments", "observation_not_authorized",
  "observation_range_invalid", "path_invalid", "public_fetch_limit_reached", "sandbox_invalid_input", "tool_unknown"];
/** Each list of codes or fields a record and its notice name, after sorting; the rest are counted. */
const LISTED = 8;
const WARNING = "The host has now returned this same rejection twice, and nothing in the workspace changed in between, so sending the action again, however reworded, cannot change the result. Fix what the repeated codes and fields name, or take a different action. If this same rejection comes back once more while the workspace is still unchanged, the host ends the run.";
export const REPEATED_REJECTION_POLICY = Object.freeze({ version: 1, warnAt: 2, stopAt: 3, draft: "workspace_checkpoint_content",
  sameRejection: "tool_input_output", arguments: "canonical_json_else_text", editTools: EDIT_TOOLS, editRefusals: EDIT_REFUSALS,
  refusalCodes: REFUSAL_CODES, hostFaults: ["capture_failure", "recheck_capture_failure", "check_fault"], listed: LISTED, stopReason: REPEATED_REJECTION_STOP,
  warningSha256: digest(WARNING) });

/** What a recorded tool result is to the stop: its identity, and the codes and fields its notice names. */
export interface Rejection { sha256: string; codes: string[]; fields: string[] }
/** The `repeatedRejection` a tool_finished records: the second (a notice) or third (the stop) identical rejection on one unchanged draft. */
export interface RepeatedRejection { version: 1; count: number; tool: string; codes: string[]; fields: string[]; rejectionSha256: string; draftSha256: string; toolCallIds: string[] }
/**
 * The action whose tool_finished is about to be recorded, with the snapshot its checkpoint records. `hostFault` is set when its capture
 * failed, before or after the action, or the verifier could not run one of finish's checks.
 */
export interface ActionResult { tool: string; argumentsText: string; output: string; toolCallId: string; snapshot: WorkspaceSnapshot; hostFault: boolean }
type Json = Record<string, unknown>;

const object = (value: unknown): Json | undefined => typeof value === "object" && value !== null && !Array.isArray(value) ? value as Json : undefined;
const strings = (value: unknown): string[] => Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];
function listed(values: readonly string[]): string[] {
  const unique = [...new Set(values)].sort();
  return unique.length > LISTED ? [...unique.slice(0, LISTED), `${unique.length - LISTED} more`] : unique;
}
/** A failing claims-ledger result's codes and the claims, entries and sections they name (claims-feedback.ts). */
function ledgerTerms(feedback: Json | undefined, codes: string[], fields: string[]): void {
  if (!feedback) return;
  if (feedback.resultUnreadable === true) codes.push("result_unreadable");
  if (typeof feedback.stoppedBy === "string") codes.push(feedback.stoppedBy);
  if (typeof feedback.stoppedAtEntry === "number") fields.push(`entry ${feedback.stoppedAtEntry}`);
  for (const claim of Array.isArray(feedback.failedClaims) ? feedback.failedClaims.map(object) : []) {
    if (typeof claim?.code === "string") codes.push(claim.code);
    if (typeof claim?.id === "string") fields.push(claim.id);
  }
  const named: [string, unknown][] = [["cited_without_claim", feedback.citedWithoutClaim], ["claim_not_cited", feedback.claimsNotCited], ["missing_section", feedback.missingSections]];
  for (const [code, values] of named) if (strings(values).length) { codes.push(code); fields.push(...strings(values)); }
}

/**
 * The input a verdict read, as the identity holds it: the canonical form of the parsed arguments (or of the named ones), else the exact
 * text, which is also kept where the parsed form is one the canonical encoding refuses.
 */
function inputOf(argumentsText: string, keys?: readonly string[]): string {
  try {
    const parsed: unknown = JSON.parse(argumentsText), named = object(parsed);
    return canonical({ json: keys ? Object.fromEntries(keys.map(key => [key, named?.[key] ?? null])) : parsed });
  } catch { return canonical({ text: argumentsText }); }
}

/** The rejection a tool result is, or undefined when it is none. `argumentsText` is the tool call's exact argument string. */
export function rejectionOf(tool: string, argumentsText: string, output: string): Rejection | undefined {
  let result: Json | undefined;
  try { result = object(JSON.parse(output)); } catch { return; }
  if (!result) return;
  const codes: string[] = [], fields: string[] = [];
  let input: string | null = null;
  if (typeof result.error === "string") {
    if (!REFUSAL_CODES.includes(result.error)) return;
    input = inputOf(argumentsText);
    codes.push(result.error); fields.push(tool);
  } else if (tool === "finish") {
    if (result.complete !== false || !Array.isArray(result.checks)) return;
    const missing = strings(result.missingArtifacts);
    if (missing.length) { codes.push("required_artifact_missing"); fields.push(...missing); }
    for (const check of result.checks.map(object)) if (check?.passed === false && typeof check.id === "string") codes.push(`${check.id}_failed`);
    ledgerTerms(object(result.claimsLedger), codes, fields);
  } else if (tool === "check_claims") {
    if (result.passed !== false) return;
    codes.push("check_claims_failed");
    ledgerTerms(object(claimsLedgerFeedback(typeof result.result === "string" ? result.result : "", false)), codes, fields);
  } else if (EDIT_TOOLS.includes(tool) && result.ok === false && typeof result.reason === "string" && Object.hasOwn(EDIT_REFUSALS, result.reason)) {
    const reads = EDIT_REFUSALS[result.reason];
    input = reads === "arguments" ? inputOf(argumentsText) : reads === "path_old" ? inputOf(argumentsText, ["old"]) : null;
    codes.push(result.reason);
    if (typeof result.path === "string") fields.push(result.path);
  } else return;
  return { sha256: digest(canonical({ tool, input, output })), codes: listed(codes), fields: listed(fields) };
}

/** The draft's identity: the checkpoint's content, whatever order the capture listed it in. */
export function draftSha256(snapshot: WorkspaceSnapshot): string {
  return digest(canonical([...snapshot].sort((a, b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0)));
}

function toolCalls(event: Json): { id: string; arguments: string }[] {
  const calls = object(event.message)?.tool_calls;
  return Array.isArray(calls) ? calls.map(object).flatMap(call => {
    const fn = object(call?.function);
    return typeof call?.id === "string" && typeof fn?.arguments === "string" ? [{ id: call.id, arguments: fn.arguments }] : [];
  }) : [];
}

/**
 * The record for an action's result, read from the context's events before its checkpoint: undefined unless the result is the second or a
 * later identical rejection since the draft last changed. A resumed run reads the same events, so it counts as the live loop counted.
 */
export function repeatedRejection(events: readonly Json[], current: ActionResult): RepeatedRejection | undefined {
  const tools = new Map<string, string>(), argumentsOf = new Map<string, string>();
  for (const event of events) {
    if (event.type === "tool_started") tools.set(String(event.operationId), String(event.name));
    else if (event.type === "model_finished") for (const call of toolCalls(event)) argumentsOf.set(call.id, call.arguments);
  }
  let draft: string | undefined;
  const seen = new Map<string, string[]>();
  const at = (snapshot: WorkspaceSnapshot) => { const sha = draftSha256(snapshot); if (sha !== draft) { draft = sha; seen.clear(); } };
  const add = (rejection: Rejection, toolCallId: string) => { const ids = [...(seen.get(rejection.sha256) ?? []), toolCallId]; seen.set(rejection.sha256, ids); return ids; };
  for (const event of events) {
    if (event.type === "checkpoint" && Array.isArray(event.snapshot)) at(event.snapshot as WorkspaceSnapshot);
    else if (event.type === "tool_finished" && event.captureFailure === undefined && event.recheckCaptureFailure === undefined && event.checkFaults === undefined) {
      const toolCallId = String(event.toolCallId);
      const rejection = rejectionOf(tools.get(String(event.operationId)) ?? "", argumentsOf.get(toolCallId) ?? "", String(event.output));
      if (rejection) add(rejection, toolCallId);
    }
  }
  at(current.snapshot);
  if (current.hostFault) return;
  const rejection = rejectionOf(current.tool, current.argumentsText, current.output);
  if (!rejection) return;
  const ids = add(rejection, current.toolCallId);
  if (ids.length < REPEATED_REJECTION_POLICY.warnAt) return;
  return { version: 1, count: ids.length, tool: current.tool, codes: rejection.codes, fields: rejection.fields, rejectionSha256: rejection.sha256,
    draftSha256: draft!, toolCallIds: ids };
}

/** Whether a recorded event is the stop: a tool_finished whose rejection repeated a third time on one unchanged draft. */
export function isRepeatedRejectionStop(event: Json): boolean {
  const count = object(event.repeatedRejection)?.count;
  return event.type === "tool_finished" && typeof count === "number" && count >= REPEATED_REJECTION_POLICY.stopAt;
}

/**
 * The host notice that follows the second identical rejection's tool result: a pure function of the recorded `tool_finished`, so the live
 * turn and every replay send the same user message. It names the tool, the earlier identical calls and the repeated codes and fields.
 */
export function repeatedRejectionNotice(event: Json): string | undefined {
  const record = object(event.repeatedRejection);
  if (!record || record.count !== REPEATED_REJECTION_POLICY.warnAt) return;
  return canonical({ hostNotice: "repeated_rejection", tool: record.tool, sameAs: strings(record.toolCallIds).slice(0, -1),
    repeated: { codes: strings(record.codes), fields: strings(record.fields) }, instruction: WARNING });
}
