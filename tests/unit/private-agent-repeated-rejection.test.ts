import { describe, expect, it } from "vitest";
import { canonical, digest } from "../../src/main/private-agent/contracts";
import type { WorkspaceSnapshot } from "../../src/main/private-agent/checkpoints";
import { REPEATED_REJECTION_POLICY, REPEATED_REJECTION_STOP, draftSha256, isRepeatedRejectionStop, rejectionOf, repeatedRejection, repeatedRejectionNotice,
  type ActionResult } from "../../src/main/private-agent/repeated-rejection";
import { GENERIC_TOOL_FAILURE, TOOL_ERROR_FEEDBACK } from "../../src/main/private-agent/tool-errors";

const sha = (letter: string) => letter.repeat(64);
const draftA: WorkspaceSnapshot = [{ path: "output/report.md", sha256: sha("a"), bytes: 10 }, { path: "input/brief.md", sha256: sha("b"), bytes: 20 }];
const draftB: WorkspaceSnapshot = [{ path: "output/report.md", sha256: sha("c"), bytes: 12 }, { path: "input/brief.md", sha256: sha("b"), bytes: 20 }];
const failedFinish = canonical({ complete: false, missingArtifacts: [], checks: [{ id: "structure", passed: true }, { id: "claims_ledger", passed: false }],
  claimsLedger: { passed: false, failedClaims: [{ id: "C3", code: "quote_not_found" }], claimsNotCited: ["C9"], codes: { quote_not_found: "rule" } } });
const refusedEdit = canonical({ ok: false, reason: "occurrences_not_one", occurrences: 0, path: "output/report.md", completed: false });
const replaceArgs = (old: string, replacement = "x") => JSON.stringify({ path: "output/report.md", old, new: replacement });
const refused = (reason: string, path = "output/report.md") => canonical({ ok: false, reason, path, completed: false });

describe("what the repeated-rejection stop counts as a rejection", () => {
  it("names a failed finish's codes and fields, and leaves its summary out of the identity", () => {
    const one = rejectionOf("finish", '{"summary":"first"}', failedFinish), two = rejectionOf("finish", '{"summary":"second, reworded"}', failedFinish);
    expect(one).toEqual({ sha256: expect.stringMatching(/^[a-f0-9]{64}$/u), codes: ["claim_not_cited", "claims_ledger_failed", "quote_not_found"], fields: ["C3", "C9"] });
    expect(two).toEqual(one);
    const missing = rejectionOf("finish", "{}", canonical({ complete: false, missingArtifacts: ["output/report.md"], checks: [] }));
    expect(missing).toMatchObject({ codes: ["required_artifact_missing"], fields: ["output/report.md"] });
    // Another output is another rejection.
    expect(rejectionOf("finish", "{}", canonical({ complete: false, missingArtifacts: [], checks: [{ id: "structure", passed: false }] }))!.sha256).not.toBe(one!.sha256);
  });

  it("does not count a passing finish, a capture or verifier fault at finish, or a result it cannot read", () => {
    expect(rejectionOf("finish", "{}", canonical({ complete: true, missingArtifacts: [], checks: [{ id: "structure", passed: true }] }))).toBeUndefined();
    expect(rejectionOf("finish", "{}", canonical({ complete: false, error: "workspace_capture_failed", code: "sandbox_unusable" }))).toBeUndefined();
    expect(rejectionOf("finish", "{}", canonical(TOOL_ERROR_FEEDBACK.verification_unavailable))).toBeUndefined();
    expect(rejectionOf("finish", "{}", canonical({ complete: false }))).toBeUndefined();
    for (const output of ["", "not json", "[]", "null", '"text"']) expect(rejectionOf("finish", "{}", output), output).toBeUndefined();
  });

  it("names a failing check_claims by the check's own codes, whatever arguments the call carried", () => {
    const result = JSON.stringify({ passed: false, claims: [{ id: "C2", found: false, code: "quote_not_found", sentence: "SENTENCE", quote: "QUOTE" }],
      report: { citations: { missing: [], unknown: ["C40"] }, sections: { "Conflicting evidence": false, "Unanswered questions": true } } });
    const output = canonical({ passed: false, exitCode: 1, result, stderr: "" });
    const one = rejectionOf("check_claims", "{}", output);
    expect(one).toMatchObject({ codes: ["check_claims_failed", "cited_without_claim", "missing_section", "quote_not_found"], fields: ["C2", "C40", "Conflicting evidence"] });
    expect(rejectionOf("check_claims", "not json", output)).toEqual(one);
    expect(rejectionOf("check_claims", "{}", canonical({ passed: false, exitCode: 1, result: "not the check's object", stderr: "" })))
      .toMatchObject({ codes: ["check_claims_failed", "result_unreadable"], fields: [] });
    expect(rejectionOf("check_claims", "{}", canonical({ passed: true, exitCode: 0, result: '{"passed":true}', stderr: "" }))).toBeUndefined();
    // A check that stopped at a ledger entry names the code it stopped by and the entry.
    const stopped = JSON.stringify({ passed: false, code: "claim_quote", claims: [{ id: "C1", found: true }, { id: "C2", found: true }] });
    expect(rejectionOf("check_claims", "{}", canonical({ passed: false, exitCode: 1, result: stopped, stderr: "" })))
      .toMatchObject({ codes: ["check_claims_failed", "claim_quote"], fields: ["entry 3"] });
  });

  it("names a refused edit by its reason and path, and keeps in its identity only the input its verdict reads", () => {
    const one = rejectionOf("str_replace", replaceArgs("absent"), refusedEdit);
    expect(one).toMatchObject({ codes: ["occurrences_not_one"], fields: ["output/report.md"] });
    expect(rejectionOf("str_replace", replaceArgs("absent"), refusedEdit)).toEqual(one);
    expect(rejectionOf("str_replace", replaceArgs("other"), refusedEdit)!.sha256).not.toBe(one!.sha256);
    // A text that is not there is not there whatever replaces it, and whatever order or spacing the arguments come in.
    expect(rejectionOf("str_replace", replaceArgs("absent", "reworded"), refusedEdit)).toEqual(one);
    expect(rejectionOf("str_replace", ' { "new": "y", "old": "absent", "path": "output/report.md" } ', refusedEdit)).toEqual(one);
    // A path the sandbox refuses is refused whatever the call would write: the output names the path, so another path is another rejection.
    for (const tool of ["write_file", "append_file"]) {
      const write = (content: string, path = "a/b") => rejectionOf(tool, JSON.stringify({ path, content }), refused("path_not_writable", path));
      expect(write("first"), tool).toMatchObject({ codes: ["path_not_writable"], fields: ["a/b"] });
      expect(write("second"), tool).toEqual(write("first"));
      expect(write("first", "a/c")!.sha256, tool).not.toBe(write("first")!.sha256);
      expect(rejectionOf(tool, JSON.stringify({ path: "a/b", content: "x" }), refused("path_not_regular_file", "a/b"))!.sha256)
        .toBe(rejectionOf(tool, JSON.stringify({ path: "a/b", content: "y" }), refused("path_not_regular_file", "a/b"))!.sha256);
    }
    expect(rejectionOf("str_replace", replaceArgs("a"), refused("file_missing"))).toEqual(rejectionOf("str_replace", replaceArgs("b", "c"), refused("file_missing")));
    // The same refusal of the same path from another tool is another rejection: the tool is part of the identity.
    const unwritable = (tool: string) => rejectionOf(tool, JSON.stringify({ path: "a/b", content: "x" }), refused("path_not_writable", "a/b"))!.sha256;
    expect(unwritable("append_file")).not.toBe(unwritable("write_file"));
    // A size limit reads every argument.
    const large = (content: string) => rejectionOf("append_file", JSON.stringify({ path: "output/report.md", content }), refused("file_too_large"));
    expect(large("one")).toMatchObject({ codes: ["file_too_large"] });
    expect(large("two")!.sha256).not.toBe(large("one")!.sha256);
    expect(rejectionOf("str_replace", replaceArgs("present"), canonical({ ok: true, bytes: 5, path: "output/report.md", completed: true }))).toBeUndefined();
    // A write that failed is the host's fault, and a reason the sandbox does not give is no rejection.
    for (const reason of ["write_failed", "toString", "something_else"]) expect(rejectionOf("write_file", JSON.stringify({ path: "a/b", content: "x" }), refused(reason, "a/b")), reason).toBeUndefined();
    // Only the edit tools' results are edit refusals.
    expect(rejectionOf("execute", "{}", refusedEdit)).toBeUndefined();
  });

  it("counts the host's fixed refusals with their arguments, and never a fault of the host or its container", () => {
    const refusals = ["consultation_unavailable", "destination_denied", "observation_not_authorized", "observation_range_invalid", "path_invalid",
      "public_fetch_limit_reached", "sandbox_invalid_input", "tool_unknown"] as const;
    for (const code of refusals) {
      const output = canonical(TOOL_ERROR_FEEDBACK[code]);
      expect(rejectionOf("read_observation", '{"a":1}', output), code).toMatchObject({ codes: [code], fields: ["read_observation"] });
      expect(rejectionOf("read_observation", '{"a":2}', output)!.sha256, code).not.toBe(rejectionOf("read_observation", '{"a":1}', output)!.sha256);
      expect(rejectionOf("read_observation", ' { "a" : 1 } ', output), code).toEqual(rejectionOf("read_observation", '{"a":1}', output));
    }
    // Arguments that do not parse, or parse to a value the canonical encoding refuses, are compared as their exact text.
    const invalidArguments = canonical(TOOL_ERROR_FEEDBACK.path_invalid);
    for (const text of ['{"a":', '{"a":1e999}', '{"a":"\\u0000"}']) {
      expect(rejectionOf("write_file", text, invalidArguments), text).toMatchObject({ codes: ["path_invalid"] });
      expect(rejectionOf("write_file", ` ${text}`, invalidArguments)!.sha256, text).not.toBe(rejectionOf("write_file", text, invalidArguments)!.sha256);
    }
    const invalid = canonical({ error: "invalid_tool_arguments", completed: false, actionInvoked: false, requiredArguments: {}, instruction: "x" });
    expect(rejectionOf("finish", '{"summary":""}', invalid)).toMatchObject({ codes: ["invalid_tool_arguments"], fields: ["finish"] });
    // An invalid finish keeps its arguments: only a verdict on the workspace leaves them out.
    expect(rejectionOf("finish", '{"summary":1}', invalid)!.sha256).not.toBe(rejectionOf("finish", '{"summary":""}', invalid)!.sha256);
    expect([...REPEATED_REJECTION_POLICY.refusalCodes].sort()).toEqual([...refusals, "invalid_tool_arguments"].sort());
    const faults = ["execution_context_unavailable", "verification_unavailable", "sandbox_busy", "sandbox_unusable", "sandbox_unavailable", "sandbox_command_timeout",
      "sandbox_cancelled", "sandbox_output_limit", "sandbox_unsafe_file", "sandbox_cleanup_failed"] as const;
    for (const code of faults) expect(rejectionOf("execute", '{"command":"x"}', canonical(TOOL_ERROR_FEEDBACK[code])), code).toBeUndefined();
    expect(rejectionOf("execute", '{"command":"x"}', canonical(GENERIC_TOOL_FAILURE))).toBeUndefined();
    expect(rejectionOf("fetch_public", "{}", canonical({ error: "public_fetch_failed", completed: false, actionInvoked: true }))).toBeUndefined();
    expect(rejectionOf("request_consultation", "{}", canonical({ error: "consultation_budget_unavailable", completed: false, actionInvoked: false }))).toBeUndefined();
    // A failed command's result is the execution-progress stop's, never this one's.
    expect(rejectionOf("execute", '{"command":"x"}', canonical({ exitCode: 1, stdout: "", stderr: "failed" }))).toBeUndefined();
  });

  it("lists codes and fields sorted and once each, at most eight with a count of the rest", () => {
    const failedClaims = Array.from({ length: 12 }, (_, index) => ({ id: `C${index + 1}`, code: index % 2 ? "quote_not_found" : "quote_too_short" }));
    const output = canonical({ complete: false, missingArtifacts: [], checks: [{ id: "claims_ledger", passed: false }], claimsLedger: { passed: false, failedClaims } });
    expect(rejectionOf("finish", "{}", output)).toMatchObject({ codes: ["claims_ledger_failed", "quote_not_found", "quote_too_short"],
      fields: ["C1", "C10", "C11", "C12", "C2", "C3", "C4", "C5", "4 more"] });
    // Exactly eight are all named, with no count of the rest.
    const eight = canonical({ complete: false, missingArtifacts: [], checks: [{ id: "claims_ledger", passed: false }], claimsLedger: { passed: false, failedClaims: failedClaims.slice(0, 8) } });
    expect(rejectionOf("finish", "{}", eight)!.fields).toEqual(["C1", "C2", "C3", "C4", "C5", "C6", "C7", "C8"]);
  });
});

describe("the draft and the count of repeated rejections", () => {
  const finishCall = (id: string) => ({ type: "model_finished", message: { role: "assistant", content: null, tool_calls: [{ id, type: "function", function: { name: "finish", arguments: '{"summary":"s"}' } }] } });
  const replaceCall = (id: string, old: string) => ({ type: "model_finished", message: { role: "assistant", content: null, tool_calls: [{ id, type: "function", function: { name: "str_replace", arguments: replaceArgs(old) } }] } });
  const action = (id: string, name: string, output: string, extra: Record<string, unknown> = {}) => [
    { type: "tool_started", operationId: `op_${id}`, toolCallId: id, name }, { type: "tool_finished", operationId: `op_${id}`, toolCallId: id, output, ...extra }];
  const checkpoint = (snapshot: WorkspaceSnapshot) => ({ type: "checkpoint", snapshot, sha256: sha("f") });
  const current = (toolCallId: string, snapshot = draftA, extra: Partial<ActionResult> = {}): ActionResult =>
    ({ tool: "finish", argumentsText: '{"summary":"again"}', output: failedFinish, toolCallId, snapshot, hostFault: false, ...extra });

  it("identifies a draft by its content, whatever order the capture listed it in", () => {
    expect(draftSha256([...draftA].reverse())).toBe(draftSha256(draftA));
    expect(draftSha256(draftB)).not.toBe(draftSha256(draftA));
    expect(draftSha256(draftA)).toBe(digest(canonical([draftA[1], draftA[0]])));
  });

  it("returns nothing for a first rejection, the notice's record for a second and the stop's for a third, on one unchanged draft", () => {
    const events = [checkpoint(draftA), finishCall("t1"), checkpoint(draftA), ...action("t1", "finish", failedFinish)];
    expect(repeatedRejection([checkpoint(draftA), finishCall("t1")], current("t1"))).toBeUndefined();
    const second = repeatedRejection(events, current("t2"));
    expect(second).toEqual({ version: 1, count: 2, tool: "finish", codes: ["claim_not_cited", "claims_ledger_failed", "quote_not_found"], fields: ["C3", "C9"],
      rejectionSha256: rejectionOf("finish", "{}", failedFinish)!.sha256, draftSha256: draftSha256(draftA), toolCallIds: ["t1", "t2"] });
    const third = repeatedRejection([...events, finishCall("t2"), checkpoint(draftA), ...action("t2", "finish", failedFinish)], current("t3"));
    expect(third).toMatchObject({ count: 3, toolCallIds: ["t1", "t2", "t3"] });
    expect(isRepeatedRejectionStop({ type: "tool_finished", repeatedRejection: second })).toBe(false);
    expect(isRepeatedRejectionStop({ type: "tool_finished", repeatedRejection: third })).toBe(true);
    expect(isRepeatedRejectionStop({ type: "checkpoint", repeatedRejection: third })).toBe(false);
    expect(isRepeatedRejectionStop({ type: "tool_finished", repeatedRejection: { count: "3" } })).toBe(false);
  });

  it("starts every count again when the draft changes, even if it changes back", () => {
    const events = [checkpoint(draftA), finishCall("t1"), checkpoint(draftA), ...action("t1", "finish", failedFinish)];
    expect(repeatedRejection(events, current("t2", draftB))).toBeUndefined();
    expect(repeatedRejection([...events, checkpoint(draftB)], current("t2"))).toBeUndefined();
    // A checkpoint between the rejections that holds the same content changes nothing.
    expect(repeatedRejection([...events, checkpoint([...draftA].reverse())], current("t2"))).toMatchObject({ count: 2 });
  });

  it("counts each rejection apart, reads each call's own arguments, and skips a rejection with a host fault", () => {
    const events = [checkpoint(draftA), replaceCall("t1", "absent"), checkpoint(draftA), ...action("t1", "str_replace", refusedEdit),
      finishCall("t2"), checkpoint(draftA), ...action("t2", "finish", failedFinish),
      replaceCall("t3", "other"), checkpoint(draftA), ...action("t3", "str_replace", refusedEdit)];
    const edit = (id: string, old: string, extra: Partial<ActionResult> = {}) => current(id, draftA, { tool: "str_replace", argumentsText: replaceArgs(old), output: refusedEdit, ...extra });
    expect(repeatedRejection(events, edit("t4", "absent"))).toMatchObject({ count: 2, toolCallIds: ["t1", "t4"] });
    expect(repeatedRejection(events, edit("t4", "third"))).toBeUndefined();
    expect(repeatedRejection(events, current("t4"))).toMatchObject({ count: 2, toolCallIds: ["t2", "t4"] });
    expect(repeatedRejection(events, edit("t4", "absent", { hostFault: true }))).toBeUndefined();
    for (const failure of [{ captureFailure: { code: "sandbox_unusable" } }, { recheckCaptureFailure: { code: "sandbox_unusable" } }, { checkFaults: ["structure"] }]) {
      const skipped = [checkpoint(draftA), replaceCall("t1", "absent"), checkpoint(draftA), ...action("t1", "str_replace", refusedEdit, failure)];
      expect(repeatedRejection(skipped, edit("t2", "absent"))).toBeUndefined();
    }
  });
});

describe("the repeated-rejection notice and policy", () => {
  it("sends one notice at the second rejection, naming the tool, the earlier calls and the repeated codes and fields", () => {
    const record = { version: 1, count: 2, tool: "str_replace", codes: ["occurrences_not_one"], fields: ["output/report.md"], rejectionSha256: sha("1"), draftSha256: sha("2"), toolCallIds: ["call_a", "call_b"] };
    const notice = repeatedRejectionNotice({ type: "tool_finished", repeatedRejection: record })!;
    expect(notice).toBe('{"hostNotice":"repeated_rejection","instruction":"The host has now returned this same rejection twice, and nothing in the workspace changed in between, so sending the action again, however reworded, cannot change the result. Fix what the repeated codes and fields name, or take a different action. If this same rejection comes back once more while the workspace is still unchanged, the host ends the run.","repeated":{"codes":["occurrences_not_one"],"fields":["output/report.md"]},"sameAs":["call_a"],"tool":"str_replace"}');
    expect(digest(notice.slice(notice.indexOf('"instruction":"') + 15, notice.indexOf('","repeated"')))).toBe(REPEATED_REJECTION_POLICY.warningSha256);
    expect(repeatedRejectionNotice({ type: "tool_finished", repeatedRejection: { ...record, count: 3 } })).toBeUndefined();
    expect(repeatedRejectionNotice({ type: "tool_finished" })).toBeUndefined();
  });

  it("pins the policy the writer's prompt protocol binds", () => {
    expect(REPEATED_REJECTION_STOP).toBe("repeated_identical_rejection");
    expect(digest(canonical(REPEATED_REJECTION_POLICY))).toBe("fe74351e203599cdc1f179a10cead2b5828d199e493ac2e1c581134d2bceea8b");
  });
});
