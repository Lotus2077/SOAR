import Database from "better-sqlite3";
import { randomUUID } from "node:crypto";
import http from "node:http";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { BROKER_MAX_BODY_BYTES, PrivateAgentBroker, BrokerError, RETRY_WAIT_CANCELLED } from "../../src/main/private-agent/broker";
import { PrivateCheckpointStore } from "../../src/main/private-agent/checkpoints";
import { canonical, digest } from "../../src/main/private-agent/contracts";
import { PrivateAgentModel, type GeneralMessage, type PrivateModelConfig } from "../../src/main/private-agent/model";
import { GeneralAgentRunner, LENGTH_RETRY_POLICY, captureNotice, capturePinnedPaths, claimsCheckNotice, lengthCut, lengthFeedback, promptProtocol, type GeneralJobContract, type GeneralJobOptions } from "../../src/main/private-agent/runner";
import { COORDINATOR_PROFILES, GENERAL_TASK_BUDGETS } from "../../src/main/private-agent/profiles";
import { DockerSandbox, PRIVATE_SANDBOX_LIMITS, SandboxError, WORKSPACE_LISTING_MAX_ENTRIES, WORKSPACE_LISTING_MAX_OMITTED_PATHS, type SandboxErrorCode, type WorkspaceListing } from "../../src/main/private-agent/sandbox";
import { PrivateAgentStore, type UnknownRequestDiagnostic } from "../../src/main/private-agent/store";
import { LocalTokenAdmissionError, LOCAL_TOKEN_ADMISSION_STOP } from "../../src/main/private-agent/flash-next-admission";
import { TOOL_ERROR_FEEDBACK } from "../../src/main/private-agent/tool-errors";
import { BROKER_DENIED_STOP, MODEL_REQUEST_DENIED_STOP, MODEL_REQUEST_SIZE_STOP, PACKET_SCAN_UNAVAILABLE_STOP } from "../../src/main/private-agent/model";
import { listedByLister, workspaceListing } from "../helpers/workspace-listing";
import { EXECUTION_OBSERVATION_MAX_BYTES, EXECUTION_OBSERVATION_BUDGET_BYTES, verifyExecutionObservations } from "../../src/main/private-agent/observations";
import { EXECUTION_PROGRESS_STOP, readExecutionProgressStop } from "../../src/main/private-agent/progress";
import { REPEATED_REJECTION_POLICY, REPEATED_REJECTION_STOP, draftSha256, repeatedRejectionNotice, type RepeatedRejection } from "../../src/main/private-agent/repeated-rejection";
import type { WorkspaceSnapshot } from "../../src/main/private-agent/checkpoints";
import { CLAIMS_LEDGER_CHECK_ID, claimsLedgerCheck } from "../../src/main/private-agent/claims";
import { CLAIMS_LEDGER_CODE_TEXT } from "../../src/main/private-agent/claims-feedback";
import { researchTransferPhase, type SessionPhase } from "../../src/main/private-agent/session";
import { researchPresentationIdentity } from "../../src/main/private-agent/research-presentation";
import { researchV4Packet } from "../helpers/research-v4-packet";

const cleanup: (() => void)[] = [];
afterEach(() => { vi.restoreAllMocks(); for (const done of cleanup.splice(0).reverse()) done(); });
/**
 * `length` is a reply cut at its limit with its tool call dropped; `cut` is one cut with no tool call and no text, while still reasoning.
 * `failure` fails the call as the broker fails a zero-risk one: its row resolves `failed` with that diagnostic, and the call reports
 * `request_failed`.
 */
type Action = { name: string; arguments: string; outputTokens?: number; reply?: "text" | "multi" | "length" | "cut"; failure?: UnknownRequestDiagnostic };
const write: Action = { name: "execute", arguments: '{"command":"write result"}' };
const finish: Action = { name: "finish", arguments: '{"summary":"Artifacts are ready for host checks."}' };

function fixture(actions: Action[], limits: Partial<Pick<GeneralJobContract, "maxModelCalls" | "maxToolCalls" | "maxElapsedMs">> & { maxRequests?: number; checkExitCode?: number; toolStdout?: string; toolStderr?: string; claimsLedger?: boolean; phase?: SessionPhase; priced?: boolean;
  claimsReply?: (run: "live" | "verify") => { exitCode: number; stdout: string } | undefined; firstLedgerCheck?: boolean;
  /** The model's configured thinking, output cap and shape; the default is thinking off at 4,096 tokens on the owned vLLM shape. */
  modelConfig?: Partial<Pick<PrivateModelConfig, "thinking" | "maxOutputTokens" | "api" | "sampling">>;
  /** The writer's phase, as the session sets it: a cut may get the thinking-off retry. */
  lengthRetry?: boolean;
  /** The writer's phase, as the session sets it: the same rejection three times on an unchanged draft ends the loop. */
  repeatedRejectionStop?: boolean } = {}) {
  const directory = mkdtempSync(join(tmpdir(), "soar-runner-budget-"));
  cleanup.push(() => rmSync(directory, { recursive: true, force: true }));
  const dbPath = join(directory, "state.sqlite"), db = new Database(dbPath); cleanup.push(() => db.close());
  const store = new PrivateAgentStore(db), jobId = randomUUID(), contextId = randomUUID();
  store.createJob({ version: 1, id: jobId, mode: "private", revision: 0, cancelled: false, destinations: ["model"], maxRequests: limits.maxRequests ?? 10, maxFeeMicrousd: 0 });
  const claimsCheck = limits.claimsLedger ? claimsLedgerCheck({ reportPath: "output.txt", sources: [{ id: "input.txt", path: "input.txt" }] }) : undefined;
  const contract: GeneralJobContract = limits.phase?.contract ?? { version: 1, goal: "Compute a synthetic result from the input and save it.",
    requiredArtifacts: [{ path: "output.txt", description: "Computed output" }], requiredChecks: ["fixture_check", ...(claimsCheck ? [CLAIMS_LEDGER_CHECK_ID] : [])],
    maxModelCalls: limits.maxModelCalls ?? 4, maxToolCalls: limits.maxToolCalls ?? 5, maxElapsedMs: limits.maxElapsedMs ?? 10000 };
  const files = limits.phase?.files ?? [{ path: "input.txt", bytes: Buffer.from("synthetic input") }];
  store.createContext({ id: contextId, jobId, sources: [canonical(contract), canonical(files.map(file => ({ path: file.path, sha256: digest(file.bytes) }))), ...files.map(file => file.bytes)]
    .map((value, index) => ({ id: `fixture_${index}`, version: digest(value), classification: "private" as const, synthetic: true }))
    .concat(limits.phase?.initialEvidence ? [{ id: "initial_evidence", version: researchPresentationIdentity(limits.phase.initialEvidence), classification: "private", synthetic: true }] : []) });
  const broker = new PrivateAgentBroker(store, [{ id: "model", kind: "local_model", endpoint: "http://127.0.0.1:1/v1/chat/completions",
    accountId: "fixture", credentialVersion: 0, privateDataAdmitted: true, loopbackFixture: true, maxResponseBytes: 65536, timeoutMs: 1000 }],
  { scan: async () => { throw new Error("No scanner or transport is allowed in this unit fixture."); } });
  const model = new PrivateAgentModel(broker, { destinationId: "model", model: "synthetic", maxOutputTokens: 4096,
    inputUsdPerMillion: limits.priced ? 2 : 0, outputUsdPerMillion: limits.priced ? 10 : 0, thinking: "disabled", ...limits.modelConfig }, jobId, contextId);
  const options: GeneralJobOptions = { jobId, contextId, store, broker, model, files, contract,
    ...(limits.phase?.initialEvidence ? { initialEvidence: limits.phase.initialEvidence } : {}),
    ...(limits.firstLedgerCheck ? { claimsCheckOnFirstLedger: true } : {}),
    ...(limits.lengthRetry ? { lengthRetry: true } : {}),
    ...(limits.repeatedRejectionStop ? { repeatedRejectionStop: true } : {}),
    imageId: `sha256:${"a".repeat(64)}`, checkpoints: new PrivateCheckpointStore(join(directory, "checkpoints"), jobId),
    checks: limits.phase?.checks ?? [{ id: "fixture_check", python: "# fixed synthetic host check" }, ...(claimsCheck ? [claimsCheck] : [])] };
  let clock = 0;
  vi.spyOn(performance, "now").mockImplementation(() => clock);
  vi.spyOn(DockerSandbox, "currentEndpoint").mockResolvedValue("unix:///tmp/synthetic-docker.sock");
  vi.spyOn(DockerSandbox, "cleanupOwnedContext").mockImplementation(async () => { clock += 5; });
  const commands: string[] = [];
  let currentContents = new Map<string, Buffer>();
  let afterExecute: (command: string) => void = () => {};
  let beforeListFiles: () => void = () => {};
  let beforeClose: () => void = () => {};
  let listingExtra: Partial<WorkspaceListing> = {};
  let lister: ((contents: Map<string, Buffer>, pinned: readonly string[]) => WorkspaceListing) | undefined;
  const listedWith: (readonly string[])[] = [];
  const create = vi.spyOn(DockerSandbox, "create").mockImplementation(async input => {
    clock += 25;
    const contents = new Map(input.files.map(file => [file.path, Buffer.from(file.bytes)]));
    currentContents = contents;
    // As the real operation(): a sandbox failure inside a call destroys the container, so every later call refuses `unusable`; only the two
    // pre-call refusals (invalid_input, busy) leave it intact (BL-20261107-1041, 10).
    let usable = true;
    const guard = () => { if (!usable) throw new SandboxError("unusable"); };
    return { async execute(command: string) {
      guard(); clock += 50; commands.push(command);
      if (command === "write result") contents.set("output.txt", Buffer.from("computed fixture result"));
      if (command === "write ledger") contents.set("output/claims.json", Buffer.from('{"version":1,"claims":[]}'));
      if (command === "write empty ledger") contents.set("output/claims.json", Buffer.alloc(0));
      if (command === "remove ledger") contents.delete("output/claims.json");
      if (command === "rewrite ledger") contents.set("output/claims.json", Buffer.from('{"version":1,"claims":[],"rewritten":true}'));
      if (command === "write empty") contents.set("output.txt", Buffer.alloc(0));
      if (command === "fail with progress") contents.set("diagnostic.txt", Buffer.from(String(commands.length)));
      if (command === "throw failure") throw new Error("PRIVATE-HOST-PATH-AND-DIAGNOSTIC");
      if (command.startsWith("throw sandbox ")) {
        const code = command.slice("throw sandbox ".length) as SandboxErrorCode;
        if (code !== "invalid_input" && code !== "busy") usable = false;
        throw new SandboxError(code);
      }
      afterExecute(command);
      // A claims-ledger check's own reply, when the test gives one: "verify" for the finish and allowance verifier (which asks for source
      // windows), "live" for check_claims and the first-ledger check.
      const claims = command.includes("SOAR_CLAIMS_RETAINED=") ? limits.claimsReply?.(command.includes("SOAR_CLAIMS_CONTEXT='1'") ? "verify" : "live") : undefined;
      if (claims) return { ...claims, stderr: "" };
      return { exitCode: command.startsWith("fail ") ? 1 : command.includes("python3 -I -c") ? limits.checkExitCode ?? 0 : 0, stdout: limits.toolStdout ?? "synthetic evidence", stderr: limits.toolStderr ?? "" };
    }, async listFiles(pinned: readonly string[] = []) { guard(); beforeListFiles(); listedWith.push([...pinned]); return lister ? lister(contents, pinned) : workspaceListing(contents, listingExtra); },
    async readFile(path: string) { guard(); return Buffer.from(contents.get(path)!); },
    async editFile(mode: "write" | "append" | "replace", path: string, payload: Buffer, replacement?: Buffer) {
      guard(); clock += 10; commands.push(`${mode}:${path}`);
      // The real protocol refuses a path outside the workspace before anything runs.
      if (path.split("/").some(part => part === "" || part === "." || part === "..")) throw new SandboxError("invalid_input");
      if (mode === "replace") {
        const current = contents.get(path); if (!current) return { ok: false, reason: "file_missing" };
        const count = current.toString("utf8").split(payload.toString("utf8")).length - 1;
        if (count !== 1) return { ok: false, reason: "occurrences_not_one", occurrences: count };
        const next = Buffer.from(current.toString("utf8").replace(payload.toString("utf8"), replacement!.toString("utf8"))); contents.set(path, Buffer.from(next)); return { ok: true, bytes: next.length };
      }
      const next = Buffer.from(mode === "append" ? Buffer.concat([contents.get(path) ?? Buffer.alloc(0), payload]) : payload); contents.set(path, Buffer.from(next)); return { ok: true, bytes: next.length };
    },
    async close() { usable = false; clock += 5; beforeClose(); } } as unknown as DockerSandbox;
  });
  const requests: GeneralMessage[][] = [], overrides: unknown[] = [];
  let afterResponse: (count: number) => void = () => {};
  const complete = vi.spyOn(model, "complete").mockImplementation(async (messages, _tools, _signal, options) => {
    requests.push(structuredClone(messages)); overrides.push(options); clock += 100;
    const index = requests.length - 1, action = actions[index];
    if (!action) throw new Error("Unexpected model invocation.");
    // Real accounting primitives, isolated fixture database; no HTTP request.
    const { text: _text, ...preview } = broker.preview({ jobId, contextId, destinationId: "model", purpose: "unit fixture", method: "POST", body: canonical(messages), maxFeeMicrousd: 0 });
    const row = store.commit({ ...preview, reservedFeeMicrousd: 0, scan: { status: "not_required_inside_boundary" } }, () => {});
    if (action.failure) { store.resolveFailure(row.id, "failed", action.failure, true); afterResponse(requests.length); throw new BrokerError("request_failed"); }
    store.settle(row.id, 0, digest(canonical(action)));
    afterResponse(requests.length);
    const call = (suffix = "") => ({ id: `tool_${index}${suffix}`, type: "function" as const, function: { name: action.name, arguments: action.arguments } });
    return { content: action.reply === "text" ? "I will write the result now." : "",
      toolCalls: action.reply === "text" || action.reply === "cut" ? [] : action.reply === "multi" ? [call(), call("b")] : [call()],
      finishReason: action.reply === "length" || action.reply === "cut" ? "length" : "tool_calls", costUsd: 0, durationMs: 100,
      ...(action.outputTokens === undefined ? {} : { usage: { inputTokens: 100, outputTokens: action.outputTokens, totalTokens: 100 + action.outputTokens } }) };
  });
  return { options, dbPath, requests, overrides, complete, create, commands, advance: (ms: number) => { clock += ms; },
    mutateWorkspace: (path: string, bytes: Buffer) => { currentContents.set(path, Buffer.from(bytes)); },
    beforeListFiles: (callback: () => void) => { beforeListFiles = callback; },
    /** Runs inside every container close, after the container became unusable; a throw there is the close failing. */
    beforeClose: (callback: () => void) => { beforeClose = callback; },
    /** What the fixture lister reports besides the live contents (omitted entries, counts, an incomplete walk). */
    setListing: (extra: Partial<WorkspaceListing>) => { listingExtra = extra; },
    /** Replaces the fixture lister, e.g. with the container's own script run under python3 (`listedByLister`, E1 scenario S6). */
    setLister: (next: (contents: Map<string, Buffer>, pinned: readonly string[]) => WorkspaceListing) => { lister = next; },
    /** The pinned paths the runner passed to each listing, in call order (E1-L). */
    listedWith,
    afterExecute: (callback: (command: string) => void) => { afterExecute = callback; },
    afterResponse: (callback: (count: number) => void) => { afterResponse = callback; } };
}

/** Layout 2: the budget line closes the trailing user message; the system message stays static. */
function budget(messages: GeneralMessage[]) {
  expect(messages.filter(message => message.role === "system")).toHaveLength(1);
  expect(messages[0]!.content).not.toContain("Current host budget");
  const turn = messages.at(-1)!;
  expect(turn.role).toBe("user");
  expect(turn.content!.match(/Current host budget/gu)).toHaveLength(1);
  return JSON.parse(turn.content!.slice(turn.content!.lastIndexOf("\n") + 1));
}

async function researchWriterPhase(): Promise<SessionPhase> {
  const packet = await researchV4Packet();
  return researchTransferPhase({ files: packet.sources, checks: [{ id: "fixture_check", python: "# fixed synthetic host check" }],
    contract: { version: 1, goal: packet.brief, requiredArtifacts: [{ path: "output.txt", description: "Report" }], requiredChecks: ["fixture_check"], maxModelCalls: 4, maxToolCalls: 4, maxElapsedMs: 10_000 } }, packet.files);
}
function actualWire(f: ReturnType<typeof fixture>, actions: Action[], after?: (count: number) => void, echoedContent?: string) {
  f.complete.mockRestore();
  const bodies: string[] = [];
  vi.spyOn(f.options.broker, "request").mockImplementation(async (input, settle) => {
    if (typeof input.body !== "string") throw new Error("Fixture requires a serialized model body");
    bodies.push(input.body); const action = actions[bodies.length - 1]!;
    if (!action) throw new Error("Unexpected model invocation");
    const bytes = Buffer.from(JSON.stringify({ choices: [{ message: { content: echoedContent ?? "", tool_calls: [{ id: `wire_${bodies.length}`, type: "function", function: { name: action.name, arguments: action.arguments } }] }, finish_reason: "tool_calls" }], usage: { prompt_tokens: 100, completion_tokens: 20 } }));
    const { text: _text, ...preview } = f.options.broker.preview(input);
    const row = f.options.store.commit({ ...preview, reservedFeeMicrousd: 0, scan: { status: "not_required_inside_boundary" } }, () => {});
    const cost = settle!(bytes); f.options.store.settle(row.id, cost, digest(bytes)); after?.(bodies.length);
    return { bytes, receipt: f.options.store.dispatch(row.id) };
  });
  return bodies;
}
describe("research presentation through the real writer serializer", () => {
  it("sends one complete initial packet in all four calls including a reopened resume", async () => {
    const phase = await researchWriterPhase();
    const actions = [write, { name: "append_file", arguments: JSON.stringify({ path: "output.txt", content: " continuation" }) },
      { name: "append_file", arguments: JSON.stringify({ path: "output.txt", content: " conclusion" }) }, finish];
    const f = fixture([], { phase }), first = new GeneralAgentRunner(f.options);
    const bodies = actualWire(f, actions, count => { if (count === 2) first.pause(); });
    expect(await first.run()).toMatchObject({ status: "paused", modelCalls: 2 });
    const reopened = new Database(f.dbPath); cleanup.push(() => reopened.close());
    const result = await new GeneralAgentRunner({ ...f.options, store: new PrivateAgentStore(reopened) }).run();
    expect(result).toMatchObject({ status: "completed", modelCalls: 4 });
    expect(bodies).toHaveLength(4);
    for (const raw of bodies) {
      const body = JSON.parse(raw) as { messages: GeneralMessage[]; tools: unknown[]; max_tokens: number };
      expect(body.messages.filter(m => m.content === phase.initialEvidence!.rendered)).toHaveLength(1);
      expect(body.messages[1]!.content).toBe(phase.contract.goal);
      expect(body.tools.length).toBeGreaterThan(0); expect(body.max_tokens).toBe(4096);
    }
    const starts = f.options.store.events(f.options.jobId).filter(e => e.type === "started");
    expect(starts).toHaveLength(1); expect(starts[0]).toMatchObject({ initialEvidenceSha256: phase.initialEvidence!.renderedSha256 });
    expect(f.options.checkpoints.load(result.snapshot).some(file => file.path === "output.txt")).toBe(true);
  });
  it("stops an echoed full envelope before another request, retaining the first settled call", async () => {
    const phase = await researchWriterPhase(), f = fixture([], { phase });
    const bodies = actualWire(f, [write], undefined, phase.initialEvidence!.rendered);
    expect(await new GeneralAgentRunner(f.options).run()).toMatchObject({ status: "incomplete", reason: "research_presentation_occurrence_invalid", modelCalls: 1 });
    expect(bodies).toHaveLength(1); expect(f.options.store.dispatches(f.options.jobId)).toHaveLength(1);
  });
  it("refuses changed source bytes at construction and complete body excess before dispatch", async () => {
    const phase = await researchWriterPhase(), f = fixture([], { phase });
    expect(() => new GeneralAgentRunner({ ...f.options, files: f.options.files.map(file => file.path.startsWith("input/") ? { ...file, bytes: Buffer.from("Changed actual source.") } : file) })).toThrow();
    f.complete.mockRestore();
    const request = vi.spyOn(f.options.broker, "request");
    const model = new PrivateAgentModel(f.options.broker, { ...f.options.model.config, maxRequestBytes: 4096 }, f.options.jobId, f.options.contextId);
    expect(await new GeneralAgentRunner({ ...f.options, model }).run()).toMatchObject({ status: "incomplete", reason: "request_body_size_exceeded" });
    expect(request).not.toHaveBeenCalled(); expect(f.options.store.dispatches(f.options.jobId)).toHaveLength(0);
  });
});

describe("draft-first artifact validation and repair", () => {
  it("preserves an incremental draft, rejects its failed check, repairs it and finishes within the original allowance", async () => {
    const limits = { maxModelCalls: 4, maxToolCalls: 4, checkExitCode: 1 };
    const f = fixture([
      { name: "write_file", arguments: JSON.stringify({ path: "output.txt", content: "synthetic " }) },
      finish,
      { name: "append_file", arguments: JSON.stringify({ path: "output.txt", content: "input" }) },
      finish,
    ], limits);
    f.afterExecute(command => {
      if (command.includes("python3 -I -c")) {
        const checked = f.create.mock.calls.at(-1)![0].files.find(file => file.path === "output.txt");
        limits.checkExitCode = checked?.bytes.equals(f.options.files[0]!.bytes) ? 0 : 1;
      }
    });
    const result = await new GeneralAgentRunner(f.options).run();
    expect(result).toMatchObject({ status: "completed", modelCalls: 4 });
    expect(f.requests).toHaveLength(4);
    const firstFinish = JSON.parse(f.requests[2]!.filter(message => message.role === "tool").at(-1)!.content!);
    expect(firstFinish).toMatchObject({ complete: false, checks: [{ id: "fixture_check", passed: false }] });
    expect(f.options.checkpoints.load(result.snapshot).find(file => file.path === "output.txt")!.bytes.toString()).toBe("synthetic input");
    expect(f.options.store.dispatches(f.options.jobId)).toHaveLength(4);
    expect(f.options.store.dispatches(f.options.jobId).every(row => row.status === "settled")).toBe(true);
    expect(budget(f.requests[3]!)).toMatchObject({ remainingModelCalls: 1, remainingToolCalls: 1 });
    expect(f.commands.filter(command => command.includes("python3 -I -c"))).toHaveLength(2);
  });
});

describe("general runner host budget and argument recovery", () => {
  const failed: Action = { name: "execute", arguments: '{"command":"fail same"}' };
  it("warns once from two failures across pause/reopen and permits a changed action", async () => {
    const f = fixture([failed, failed, write, finish]);
    const first = new GeneralAgentRunner(f.options);
    f.afterExecute(() => { if (f.commands.length === 2) first.pause(); });
    expect(await first.run()).toMatchObject({ status: "paused", modelCalls: 2 });
    expect(f.requests.every(messages => !messages.some(message => message.content?.includes("Two completed execute actions")))).toBe(true);
    const reopened = new Database(f.dbPath); cleanup.push(() => reopened.close());
    const result = await new GeneralAgentRunner({ ...f.options, store: new PrivateAgentStore(reopened) }).run();
    expect(result).toMatchObject({ status: "completed", modelCalls: 4 });
    expect(f.requests[2]!.at(-1)!.content).toContain("Two completed execute actions");
    expect(f.requests[3]!.at(-1)!.content).not.toContain("Current host execution progress");
    const events = f.options.store.events(f.options.jobId);
    expect(events.filter(event => event.type === "model_action_not_started")).toEqual([]);
    expect(events.filter(event => event.type === "tool_started")).toHaveLength(4);
    expect(f.commands.filter(command => command === "fail same")).toHaveLength(2);
  });

  it("stops the unchanged third failure before invocation and preserves the known stop across reopening", async () => {
    const f = fixture([failed, failed, failed, finish]);
    const result = await new GeneralAgentRunner(f.options).run();
    expect(result).toMatchObject({ status: "incomplete", reason: EXECUTION_PROGRESS_STOP, modelCalls: 3 });
    expect(f.commands).toEqual(["fail same", "fail same"]);
    const { store, checkpoints, jobId, contextId } = f.options;
    const events = store.events(jobId);
    expect(events.filter(event => event.type === "tool_started")).toHaveLength(2);
    expect(events.filter(event => event.type === "host_validation_started")).toEqual([]);
    expect(readExecutionProgressStop({ store, checkpoints, jobId, contextId, snapshot: result.snapshot })).toMatchObject({ reason: EXECUTION_PROGRESS_STOP });
    expect(store.dispatches(jobId)).toMatchObject([{ status: "settled" }, { status: "settled" }, { status: "settled" }]);
    const reopened = new Database(f.dbPath); cleanup.push(() => reopened.close());
    expect(await new GeneralAgentRunner({ ...f.options, store: new PrivateAgentStore(reopened) }).run()).toMatchObject({ reason: EXECUTION_PROGRESS_STOP, modelCalls: 3 });
    expect(f.requests).toHaveLength(3); expect(f.create).toHaveBeenCalledTimes(1);
    const { text: _text, ...preview } = f.options.broker.preview({ jobId, contextId, destinationId: "model", purpose: "unknown precedence", method: "POST", body: "{}", maxFeeMicrousd: 0 });
    const unknown = store.commit({ ...preview, reservedFeeMicrousd: 0, scan: { status: "not_required_inside_boundary" } }, () => {});
    store.unknown(unknown.id);
    expect(await new GeneralAgentRunner(f.options).run()).toMatchObject({ reason: "unresolved_dispatch_no_replay" });
    expect(f.requests).toHaveLength(3); expect(store.dispatch(unknown.id).status).toBe("unknown");
  });

  it("allows the same failing command after actual workspace changes", async () => {
    const changing: Action = { name: "execute", arguments: '{"command":"fail with progress"}' };
    const f = fixture([changing, changing, changing, write, finish], { maxModelCalls: 5 });
    expect(await new GeneralAgentRunner(f.options).run()).toMatchObject({ status: "completed", modelCalls: 5 });
    expect(f.commands.filter(command => command === "fail with progress")).toHaveLength(3);
    expect(f.options.store.events(f.options.jobId).some(event => event.type === "model_action_not_started")).toBe(false);
  });

  it("rechecks live workspace changes before blocking a warned response", async () => {
    const f = fixture([failed, failed, failed, write, finish], { maxModelCalls: 5 });
    f.afterResponse(count => { if (count === 3) f.mutateWorkspace("changed-input.txt", Buffer.from("new input")); });
    expect(await new GeneralAgentRunner(f.options).run()).toMatchObject({ status: "completed", modelCalls: 5 });
    expect(f.commands.filter(command => command === "fail same")).toHaveLength(3);
    expect(f.options.store.events(f.options.jobId).some(event => event.type === "model_action_not_started")).toBe(false);
  });

  it.each(["deadline", "cancel"])("does not invoke a changed-workspace retry if %s occurs during the pre-stop capture", async mode => {
    const f = fixture([failed, failed, failed, finish]);
    f.afterResponse(count => {
      if (count !== 3) return;
      f.mutateWorkspace("changed-input.txt", Buffer.from("new input"));
      f.beforeListFiles(() => {
        if (mode === "deadline") f.advance(10001); else f.options.broker.cancelJob(f.options.jobId);
      });
    });
    const result = await new GeneralAgentRunner(f.options).run();
    expect(result).toMatchObject({ status: "incomplete", reason: "cancelled_or_deadline", modelCalls: 3 });
    expect(result.snapshot.some(row => row.path === "changed-input.txt")).toBe(true);
    expect(f.commands).toEqual(["fail same", "fail same"]);
    const markers = f.options.store.events(f.options.jobId).filter(event => event.type === "model_action_not_started");
    expect(markers).toMatchObject([{ reason: "cancelled_or_deadline" }]);
    expect(await new GeneralAgentRunner(f.options).run()).toMatchObject({ reason: "unresolved_operation_no_replay" });
    expect(f.requests).toHaveLength(3);
  });

  it("runs the warned action against the recreated checkpoint when the pre-stop recheck capture fails, instead of refusing replay (backlog item 3)", async () => {
    // Before item 3 this capture failure ended the run as runtime_failure_progress_preserved and every later run as unresolved_operation_no_replay.
    const f = fixture([failed, failed, failed, write, finish], { maxModelCalls: 5 });
    let failures = 0;
    f.afterResponse(count => { if (count === 3) f.beforeListFiles(() => { if (failures++ === 0) throw new SandboxError("unavailable"); }); });
    expect(await new GeneralAgentRunner(f.options).run()).toMatchObject({ status: "completed", modelCalls: 5 });
    expect(f.commands.filter(command => command === "fail same")).toHaveLength(3);
    const events = f.options.store.events(f.options.jobId);
    expect(events.some(event => event.type === "model_action_not_started" || event.type === "runtime_failure")).toBe(false);
    const third = events.filter(event => event.type === "tool_finished")[2]!;
    expect(third).toMatchObject({ recheckCaptureFailure: { code: "sandbox_unavailable" }, executionCapture: "retained" });
    expect(third.captureFailure).toBeUndefined();
    // The container was recreated from the last checkpoint before the action ran: the initial one, the recreation, the verifier.
    expect(f.create).toHaveBeenCalledTimes(3);
    expect(f.create.mock.calls[1]![0].files.map(file => file.path)).toEqual(["input.txt"]);
    // The model learns it from the host notice that follows the tool result, as a user message.
    const notice = f.requests[3]!.findIndex(message => message.role === "user" && message.content!.includes("workspace_capture_failed"));
    expect(f.requests[3]![notice - 1]).toMatchObject({ role: "tool", tool_call_id: "tool_2" });
    expect(JSON.parse(f.requests[3]![notice]!.content!)).toEqual({ recheck: { error: "workspace_capture_failed", code: "sandbox_unavailable", instruction: expect.stringContaining("recreated from the last checkpoint") } });
  });

  it("records a failed post-action capture on the closed operation, recreates the container from the last checkpoint and continues (backlog item 3)", async () => {
    const f = fixture([write, write, finish], { maxModelCalls: 4, maxToolCalls: 4 });
    let failures = 0;
    f.beforeListFiles(() => { if (failures++ === 0) throw new SandboxError("unusable"); });
    const result = await new GeneralAgentRunner(f.options).run();
    expect(result).toMatchObject({ status: "completed", reason: "critical_checks_passed", modelCalls: 3 });
    const events = f.options.store.events(f.options.jobId), finished = events.filter(event => event.type === "tool_finished");
    expect(events.filter(event => event.type === "tool_started")).toHaveLength(3); expect(finished).toHaveLength(3);
    expect(finished[0]).toMatchObject({ captureFailure: { code: "sandbox_unusable" }, executionCapture: "retained" });
    // The output stays the observation module's own rendering, and the checkpoint before it carries the prior snapshot unchanged.
    expect(JSON.parse(String(finished[0]!.output))).toMatchObject({ exitCode: 0, stdout: "synthetic evidence" });
    expect(events[events.indexOf(finished[0]!) - 1]).toMatchObject({ type: "checkpoint", snapshot: events.find(event => event.type === "checkpoint")!.snapshot });
    expect(finished[1]!.captureFailure).toBeUndefined(); expect(events.some(event => event.type === "runtime_failure")).toBe(false);
    // Recreated from that checkpoint, so the first write's effect is gone, and the model is told right after the tool result.
    expect(f.create).toHaveBeenCalledTimes(3);
    expect(f.create.mock.calls[1]![0].files.map(file => file.path)).toEqual(["input.txt"]);
    const notice = f.requests[1]!.findIndex(message => message.role === "user" && message.content!.includes("workspace_capture_failed"));
    expect(notice).toBe(f.requests[1]!.findIndex(message => message.role === "tool") + 1);
    expect(JSON.parse(f.requests[1]![notice]!.content!)).toMatchObject({ error: "workspace_capture_failed", code: "sandbox_unusable", completed: false, actionInvoked: true });
    expect(JSON.stringify(f.requests[1])).not.toContain("Private sandbox");
    expect(f.options.checkpoints.load(result.snapshot).find(file => file.path === "output.txt")!.bytes.toString()).toBe("computed fixture result");
    expect((await new GeneralAgentRunner(f.options).run()).reason).toBe("job_already_completed");
  });

  it("ends after two consecutive capture failures as before, with every operation closed, and a later run resumes from the last checkpoint", async () => {
    const f = fixture([write, write, finish, write, finish], { maxModelCalls: 5, maxToolCalls: 6 });
    let failures = 0;
    f.beforeListFiles(() => { if (failures++ < 2) throw new SandboxError("unavailable"); });
    expect(await new GeneralAgentRunner(f.options).run()).toMatchObject({ status: "incomplete", reason: "runtime_failure_progress_preserved", modelCalls: 2 });
    const events = f.options.store.events(f.options.jobId);
    expect(events.filter(event => event.type === "tool_started")).toHaveLength(2);
    expect(events.filter(event => event.type === "tool_finished").map(event => event.captureFailure)).toEqual([{ code: "sandbox_unavailable" }, { code: "sandbox_unavailable" }]);
    expect(events.filter(event => event.type === "runtime_failure")).toMatchObject([{ code: "sandbox_unavailable" }]);
    // No operation is open, so the next run goes on from the initial checkpoint (nothing was retained) and completes.
    const reopened = new Database(f.dbPath); cleanup.push(() => reopened.close());
    expect(await new GeneralAgentRunner({ ...f.options, store: new PrivateAgentStore(reopened) }).run()).toMatchObject({ status: "completed", modelCalls: 5 });
    expect(f.requests).toHaveLength(5);
    expect(JSON.parse(f.requests[2]!.filter(message => message.role === "user").at(-2)!.content!)).toMatchObject({ error: "workspace_capture_failed" });
  });

  it("answers a finish whose capture failed without verifying, recreates the container and lets a later finish complete", async () => {
    const f = fixture([write, finish, finish], { maxModelCalls: 4, maxToolCalls: 4 });
    let listings = 0;
    f.beforeListFiles(() => { if (++listings === 2) throw new SandboxError("command_timeout"); });
    expect(await new GeneralAgentRunner(f.options).run()).toMatchObject({ status: "completed", modelCalls: 3 });
    const finished = f.options.store.events(f.options.jobId).filter(event => event.type === "tool_finished");
    expect(JSON.parse(String(finished[1]!.output))).toEqual({ complete: false, error: "workspace_capture_failed", code: "sandbox_command_timeout" });
    expect(finished[1]).toMatchObject({ captureFailure: { code: "sandbox_command_timeout" }, allowanceFinalizationEligible: false });
    expect(JSON.parse(String(finished[2]!.output))).toMatchObject({ complete: true });
    // No verifier ran for the failed finish: the initial container, the recreation, the second finish's verifier.
    expect(f.commands.filter(command => command.includes("python3 -I -c"))).toHaveLength(1);
    expect(f.create).toHaveBeenCalledTimes(3);
  });

  it("closes the allowance validation when its capture fails, so a later run finds a finished validation and never an unresolved one", async () => {
    const f = fixture([write], { maxModelCalls: 1 });
    let listings = 0;
    f.beforeListFiles(() => { if (++listings === 2) throw new SandboxError("unavailable"); });
    expect(await new GeneralAgentRunner(f.options).run()).toMatchObject({ status: "incomplete", reason: "bounded_allowance_exhausted", modelCalls: 1 });
    const events = f.options.store.events(f.options.jobId);
    expect(events.filter(event => event.type === "host_validation_started")).toHaveLength(1);
    expect(events.find(event => event.type === "host_validation_finished")).toMatchObject({ passed: false, checks: [], missingArtifacts: [], captureFailure: { code: "sandbox_unavailable" } });
    expect(events.some(event => event.type === "completed" || event.type === "runtime_failure")).toBe(false);
    expect((await new GeneralAgentRunner(f.options).run()).reason).toBe("host_validation_not_replayed");
    expect(f.requests).toHaveLength(1); expect(f.create).toHaveBeenCalledTimes(1);
  });

  it("tells the model what the checkpoint leaves out when the lister reports omitted entries (backlog item 3)", async () => {
    const f = fixture([write, finish]);
    f.setListing({ omitted: [{ path: "venv/bin/python", reason: "symlink" }, { path: "big.bin", reason: "oversize" }], counts: { symlink: 3, hard_link: 0, special: 1, oversize: 1, name_invalid: 0, cap: 0 } });
    expect(await new GeneralAgentRunner(f.options).run()).toMatchObject({ status: "completed" });
    const first = f.options.store.events(f.options.jobId).find(event => event.type === "tool_finished")!;
    expect(first.captureOmitted).toEqual({ total: 5, reasons: { symlink: 3, special: 1, oversize: 1 }, paths: ["venv/bin/python", "big.bin"], complete: true });
    expect(first.captureFailure).toBeUndefined();
    const notice = f.requests[1]!.find(message => message.role === "user" && message.content!.includes("workspace_capture_incomplete"))!;
    expect(JSON.parse(notice.content!)).toMatchObject({ warning: "workspace_capture_incomplete", omitted: { total: 5, paths: ["venv/bin/python", "big.bin"], complete: true } });
    expect(JSON.parse(notice.content!)).not.toHaveProperty("error");
  });

  it("answers execution_context_unavailable when the container cannot be recreated before the action, and tries again on the next one", async () => {
    const f = fixture([failed, failed, failed, write, finish], { maxModelCalls: 5 });
    let listings = 0;
    f.afterResponse(count => { if (count === 3) f.beforeListFiles(() => { if (listings++ === 0) throw new SandboxError("unavailable"); }); });
    const create = f.create.getMockImplementation()!;
    f.create.mockImplementation(async input => { if (f.create.mock.calls.length === 2) throw new SandboxError("unavailable"); return create(input); });
    expect(await new GeneralAgentRunner(f.options).run()).toMatchObject({ status: "completed", modelCalls: 5 });
    expect(f.commands.filter(command => command === "fail same")).toHaveLength(2);
    const third = f.options.store.events(f.options.jobId).filter(event => event.type === "tool_finished")[2]!;
    expect(third).toMatchObject({ executionCapture: "not_invoked", recheckCaptureFailure: { code: "sandbox_unavailable" }, allowanceFinalizationEligible: false });
    expect(JSON.parse(String(third.output))).toEqual(TOOL_ERROR_FEEDBACK.execution_context_unavailable);
    expect(f.create).toHaveBeenCalledTimes(4);
  });

  it("answers execution_context_unavailable when the recreation fails with a plain checkpoint-store error, which the verifier accepts (BL-20261107-1006, 1)", async () => {
    const f = fixture([failed, failed, failed, write, finish], { maxModelCalls: 5 });
    let listings = 0, failNextLoad = false;
    const load = f.options.checkpoints.load.bind(f.options.checkpoints);
    vi.spyOn(f.options.checkpoints, "load").mockImplementation(snapshot => { if (failNextLoad) { failNextLoad = false; throw new Error("checkpoint_file_invalid"); } return load(snapshot); });
    f.afterResponse(count => { if (count === 3) f.beforeListFiles(() => { if (listings++ === 0) { failNextLoad = true; throw new SandboxError("unavailable"); } }); });
    expect(await new GeneralAgentRunner(f.options).run()).toMatchObject({ status: "completed", modelCalls: 5 });
    const events = f.options.store.events(f.options.jobId);
    const third = events.filter(event => event.type === "tool_finished")[2]!;
    expect(third).toMatchObject({ executionCapture: "not_invoked", recheckCaptureFailure: { code: "sandbox_unavailable" }, allowanceFinalizationEligible: false });
    expect(JSON.parse(String(third.output))).toEqual(TOOL_ERROR_FEEDBACK.execution_context_unavailable);
    expect(events.some(event => event.type === "runtime_failure")).toBe(false);
    const { store, checkpoints, jobId, contextId } = f.options;
    expect(() => verifyExecutionObservations({ store, checkpoints, jobId, contextId })).not.toThrow();
    // The notice after that result says nothing ran (BL-20261107-1041, 11), never that the action ran against a recreated workspace.
    const notice = f.requests[3]!.find(message => message.role === "user" && message.content!.includes("workspace_capture_failed"))!;
    expect(JSON.parse(notice.content!)).toEqual({ recheck: { error: "workspace_capture_failed", code: "sandbox_unavailable", instruction: expect.stringContaining("This action did not run") } });
    expect(notice.content).not.toContain("was started against it");
    // The checkpoint read failed before any create: one container at the start, one after the recorded result, one to verify.
    expect(f.create).toHaveBeenCalledTimes(3);
  });

  it("answers verification_unavailable when the verifier fails after a successful finish capture, keeps that snapshot and completes on the next finish (BL-20261107-1006, 5)", async () => {
    const f = fixture([write, finish, finish], { maxModelCalls: 4, maxToolCalls: 4 });
    const create = f.create.getMockImplementation()!;
    f.create.mockImplementation(async input => { if (f.create.mock.calls.length === 2) throw new SandboxError("unavailable"); return create(input); });
    expect(await new GeneralAgentRunner(f.options).run()).toMatchObject({ status: "completed", reason: "critical_checks_passed", modelCalls: 3 });
    const events = f.options.store.events(f.options.jobId);
    const finished = events.filter(event => event.type === "tool_finished");
    expect(JSON.parse(String(finished[1]!.output))).toEqual(TOOL_ERROR_FEEDBACK.verification_unavailable);
    expect(finished[1]!.captureFailure).toBeUndefined();
    // The checkpoint recorded with that result is the finish capture itself, so the written artifact is retained.
    const checkpoint = events[events.indexOf(finished[1]!) - 1]!;
    expect(checkpoint.type).toBe("checkpoint"); expect((checkpoint.snapshot as { path: string }[]).some(file => file.path === "output.txt")).toBe(true);
    expect(events.some(event => event.type === "runtime_failure")).toBe(false);
    expect(JSON.parse(String(finished[2]!.output))).toMatchObject({ complete: true });
    // Created at the start, failed as the verifier, recreated for the repair, created again as the verifier.
    expect(f.create).toHaveBeenCalledTimes(4);
  });

  it("keeps a current missing-artifact reminder until the required file is nonempty", async () => {
    const empty: Action = { name: "execute", arguments: '{"command":"write empty"}' };
    const f = fixture([empty, empty, write, finish]);
    expect(await new GeneralAgentRunner(f.options).run()).toMatchObject({ status: "completed" });
    const progress = f.options.store.events(f.options.jobId).filter(event => event.type === "model_started").map(event => event.executionProgress);
    expect(progress[0]).toMatchObject({ missingArtifacts: { reminder: false, total: 1 } });
    expect(progress[1]).toMatchObject({ missingArtifacts: { reminder: false, total: 1 } });
    expect(progress[2]).toMatchObject({ missingArtifacts: { reminder: true, paths: ["output.txt"], total: 1 } });
    expect(progress[3]).toMatchObject({ missingArtifacts: { reminder: false, paths: [], total: 0 } });
    expect(f.requests[2]!.at(-1)!.content).toContain("Required output is still absent or empty");
    expect(f.requests[3]!.at(-1)!.content).not.toContain("Required output is still absent or empty");
    // The fourth request is regenerated after a real nonempty write; no old
    // system progress instruction is accumulated in replayed conversation.
    expect(f.requests[3]!.filter(message => message.role === "system")).toHaveLength(1);
    expect(f.requests[3]!.filter(message => message.role === "tool")).toHaveLength(3);
  });

  it.each(["capabilities", "executionProgressPolicyVersion", "executionObservationPolicyVersion", "promptLayoutVersion"])("rejects altered persisted %s before resuming a paused job", async field => {
    const f = fixture([write, finish]);
    const first = new GeneralAgentRunner(f.options); f.afterExecute(() => first.pause());
    expect(await first.run()).toMatchObject({ status: "paused", modelCalls: 1 });
    const db = new Database(f.dbPath); cleanup.push(() => db.close());
    const row = db.prepare("SELECT sequence, value FROM private_agent_events WHERE job_id = ? AND json_extract(value, '$.type') = 'started'").get(f.options.jobId) as { sequence: number; value: string };
    const event = JSON.parse(row.value);
    expect(event.capabilities.descriptor).toMatchObject({ qualification: "unverified", tools: { node: { status: "unverified" } } });
    expect(event).toMatchObject({ promptLayoutVersion: 2, executionObservationPolicyVersion: 2 });
    // A layout 2 task whose projector policy or layout field is rewritten must not resume under either layout.
    event[field] = field === "capabilities" ? { ...event.capabilities, identity: digest("altered") } : field === "executionObservationPolicyVersion" ? 1 : field === "promptLayoutVersion" ? 1 : 0;
    db.prepare("UPDATE private_agent_events SET value = ? WHERE job_id = ? AND sequence = ?").run(canonical(event), f.options.jobId, row.sequence);
    expect(await new GeneralAgentRunner({ ...f.options, store: new PrivateAgentStore(db) }).run()).toMatchObject({ reason: "runtime_contract_drift" });
    expect(f.requests).toHaveLength(1); expect(f.create).toHaveBeenCalledTimes(1);
  });

  it("bounds repeated large execution observations without losing stored evidence or model allowances", async () => {
    const stdout = "ordinary output\n".repeat(12000);
    const f = fixture([...Array.from({ length: 12 }, () => write), finish],
      { toolStdout: stdout, maxModelCalls: 13, maxToolCalls: 13, maxRequests: 13 });
    expect(await new GeneralAgentRunner(f.options).run()).toMatchObject({ status: "completed", modelCalls: 13 });
    expect(f.requests).toHaveLength(13);
    for (const messages of f.requests) {
      const tools = messages.filter(message => message.role === "tool");
      expect(tools.reduce((sum, message) => sum + Buffer.byteLength(message.content!), 0)).toBeLessThanOrEqual(EXECUTION_OBSERVATION_BUDGET_BYTES);
      expect(tools.every(message => Buffer.byteLength(message.content!) <= EXECUTION_OBSERVATION_MAX_BYTES)).toBe(true);
      expect(JSON.stringify(messages)).not.toContain(stdout);
    }
    const events = f.options.store.events(f.options.jobId);
    const retained = events.filter(event => event.type === "tool_finished" && event.executionCapture === "retained");
    expect(retained).toHaveLength(12);
    for (const event of retained) {
      const reference = event.executionObservation as { snapshot: Parameters<PrivateCheckpointStore["load"]>[0] };
      const blob = JSON.parse(f.options.checkpoints.load(reference.snapshot)[0]!.bytes.toString("utf8"));
      expect(blob).toMatchObject({ jobId: f.options.jobId, contextId: f.options.contextId, operationId: event.operationId, toolCallId: event.toolCallId });
      expect(blob.result).toEqual({ exitCode: 0, stdout, stderr: "" });
    }
    expect(events.filter(event => event.type === "model_started").every(event =>
      Number((event.observationProjection as { bytes: number }).bytes) <= EXECUTION_OBSERVATION_BUDGET_BYTES)).toBe(true);
    expect(f.options.store.dispatches(f.options.jobId)).toHaveLength(13);
  });

  it("does not acknowledge or replay an execution when retaining its observation fails", async () => {
    const f = fixture([write, finish]);
    const save = f.options.checkpoints.save.bind(f.options.checkpoints);
    vi.spyOn(f.options.checkpoints, "save").mockImplementation(files => {
      if (files.some(file => file.path.startsWith("execution-observations/"))) throw Error("synthetic retention failure");
      return save(files);
    });
    expect(await new GeneralAgentRunner(f.options).run()).toMatchObject({ status: "incomplete", modelCalls: 1 });
    const events = f.options.store.events(f.options.jobId);
    expect(events.filter(event => event.type === "tool_started")).toHaveLength(1);
    expect(events.filter(event => event.type === "tool_finished")).toHaveLength(0);
    expect(await new GeneralAgentRunner(f.options).run()).toMatchObject({ reason: "unresolved_operation_no_replay" });
    expect(f.requests).toHaveLength(1); expect(f.commands).toEqual(["write result"]);
  });

  it("rolls back checkpoint acknowledgement when a completed execution event cannot be persisted", async () => {
    const f = fixture([write, finish]);
    const append = f.options.store.append.bind(f.options.store);
    vi.spyOn(f.options.store, "append").mockImplementation((jobId, event) => {
      if (event.type === "tool_finished") throw Error("synthetic event failure");
      return append(jobId, event);
    });
    expect(await new GeneralAgentRunner(f.options).run()).toMatchObject({ status: "incomplete", modelCalls: 1 });
    const events = f.options.store.events(f.options.jobId);
    expect(events.filter(event => event.type === "checkpoint")).toHaveLength(1);
    expect(events.filter(event => event.type === "tool_finished")).toHaveLength(0);
    expect(await new GeneralAgentRunner(f.options).run()).toMatchObject({ reason: "unresolved_operation_no_replay" });
    expect(f.requests).toHaveLength(1); expect(f.commands).toEqual(["write result"]);
  });

  it("stops before inference when a retained observation is missing after SQLite reopening", async () => {
    const f = fixture([write, finish]);
    const runner = new GeneralAgentRunner(f.options); f.afterExecute(() => runner.pause());
    expect(await runner.run()).toMatchObject({ status: "paused", modelCalls: 1 });
    const event = f.options.store.events(f.options.jobId).find(row => row.executionCapture === "retained")!;
    const reference = event.executionObservation as { sha256: string };
    rmSync(join(dirname(f.dbPath), "checkpoints", f.options.jobId, reference.sha256));
    const reopened = new Database(f.dbPath); cleanup.push(() => reopened.close());
    expect(await new GeneralAgentRunner({ ...f.options, store: new PrivateAgentStore(reopened) }).run()).toMatchObject({ status: "incomplete" });
    expect(f.requests).toHaveLength(1); expect(f.create).toHaveBeenCalledTimes(1);
    expect(f.commands).toEqual(["write result"]);
  });

  it("retains a canonical-body overflow as an unsent terminal attempt across SQLite reopening", async () => {
    const f = fixture([]);
    f.complete.mockRestore();
    const complete = vi.spyOn(f.options.model, "complete");
    const { store, broker, jobId } = f.options;
    const request = vi.spyOn(broker, "request").mockImplementation(async (input, settle) => {
      const { text: _text, ...preview } = broker.preview(input);
      const receipt = store.commit({ ...preview, reservedFeeMicrousd: 0, scan: { status: "not_required_inside_boundary" } }, () => {});
      const bytes = Buffer.from(JSON.stringify({ choices: [{ message: { content: "x".repeat(BROKER_MAX_BODY_BYTES), tool_calls: [{ id: "only_tool", type: "function", function: write }] }, finish_reason: "tool_calls" }], usage: { prompt_tokens: 1, completion_tokens: 1 } }));
      store.settle(receipt.id, settle!(bytes), digest(bytes));
      return { bytes, receipt: store.dispatch(receipt.id) };
    });
    const result = await new GeneralAgentRunner(f.options).run();
    expect(result).toMatchObject({ status: "incomplete", reason: "request_body_size_exceeded", modelCalls: 2 });
    expect(result.snapshot.some(row => row.path === "output.txt")).toBe(true);
    expect(f.commands).toEqual(["write result"]);
    expect(complete).toHaveBeenCalledTimes(2); expect(request).toHaveBeenCalledTimes(1);
    const events = store.events(jobId), marker = events.find(event => event.type === "model_request_not_dispatched")!;
    expect(marker).toMatchObject({ reason: "request_body_size_exceeded", dispatched: false, limitBytes: BROKER_MAX_BODY_BYTES });
    expect(Number(marker.bodyBytes)).toBeGreaterThan(BROKER_MAX_BODY_BYTES);
    expect(events.filter(event => event.type === "model_started")).toHaveLength(2);
    expect(events.filter(event => event.type === "model_finished")).toHaveLength(1);
    expect(events.filter(event => event.type === "tool_started")).toHaveLength(1);
    expect(events.at(-1)).toMatchObject({ type: "run_ended", cleanupConfirmed: true });
    const reopened = new Database(f.dbPath); cleanup.push(() => reopened.close());
    const resumedStore = new PrivateAgentStore(reopened);
    expect(await new GeneralAgentRunner({ ...f.options, store: resumedStore }).run()).toMatchObject({ status: "incomplete", reason: "request_body_size_exceeded", modelCalls: 2 });
    expect(request).toHaveBeenCalledTimes(1); expect(complete).toHaveBeenCalledTimes(2); expect(f.create).toHaveBeenCalledTimes(1);
    expect(resumedStore.dispatches(jobId)).toMatchObject([{ status: "settled", feeMicrousd: 0 }]);
    const { text: _text, ...preview } = broker.preview({ jobId, contextId: f.options.contextId, destinationId: "model", purpose: "retained unknown fixture", method: "POST", body: "{}", maxFeeMicrousd: 0 });
    const unknown = store.commit({ ...preview, reservedFeeMicrousd: 0, scan: { status: "not_required_inside_boundary" } }, () => {});
    store.unknown(unknown.id);
    expect(await new GeneralAgentRunner({ ...f.options, store: resumedStore }).run()).toMatchObject({ reason: "unresolved_dispatch_no_replay" });
    expect(complete).toHaveBeenCalledTimes(2); expect(store.dispatch(unknown.id).status).toBe("unknown");
  });

  it("keeps an untyped size-looking exception unresolved rather than inferring non-dispatch", async () => {
    const f = fixture([]);
    f.complete.mockRejectedValueOnce(new Error("request_body_size_exceeded"));
    expect(await new GeneralAgentRunner(f.options).run()).toMatchObject({ reason: "runtime_failure_progress_preserved" });
    expect(f.options.store.events(f.options.jobId).some(event => event.type === "model_request_not_dispatched")).toBe(false);
    expect(await new GeneralAgentRunner(f.options).run()).toMatchObject({ reason: "unresolved_operation_no_replay" });
    expect(f.complete).toHaveBeenCalledTimes(1); expect(f.commands).toEqual([]);
  });

  it("records a typed exact-admission refusal as non-dispatch and never replays the model", async () => {
    const f = fixture([]), bodySha256 = digest("actual serialized fixture body"), policySha256 = digest("fixture policy");
    f.complete.mockRejectedValueOnce(new LocalTokenAdmissionError("local_token_context_exceeded", bodySha256, policySha256));
    expect(await new GeneralAgentRunner(f.options).run()).toMatchObject({ status: "incomplete", reason: LOCAL_TOKEN_ADMISSION_STOP, modelCalls: 1 });
    expect(f.options.store.dispatches(f.options.jobId)).toEqual([]);
    expect(f.options.store.events(f.options.jobId).find(event => event.type === "model_request_not_dispatched"))
      .toMatchObject({ reason: LOCAL_TOKEN_ADMISSION_STOP, code: "local_token_context_exceeded", dispatched: false, bodySha256, policySha256 });
    const db = new Database(f.dbPath); cleanup.push(() => db.close());
    expect(await new GeneralAgentRunner({ ...f.options, store: new PrivateAgentStore(db) }).run()).toMatchObject({ reason: LOCAL_TOKEN_ADMISSION_STOP });
    expect(f.complete).toHaveBeenCalledTimes(1); expect(f.commands).toEqual([]);
  });

  it("does not infer non-dispatch from an untyped admission-looking exception", async () => {
    const f = fixture([]); f.complete.mockRejectedValueOnce(new Error("local_token_context_exceeded"));
    expect(await new GeneralAgentRunner(f.options).run()).toMatchObject({ reason: "runtime_failure_progress_preserved" });
    expect(f.options.store.events(f.options.jobId).some(event => event.type === "model_request_not_dispatched")).toBe(false);
    expect(await new GeneralAgentRunner(f.options).run()).toMatchObject({ reason: "unresolved_operation_no_replay" });
    expect(f.complete).toHaveBeenCalledTimes(1);
  });

  it("advertises only the shared time left after earlier research and never increases it on wall-clock changes", async () => {
    const f = fixture([write, finish], { maxElapsedMs: 60_000 });
    f.advance(20_000);  // The shared session began before this writer runner.
    f.options.sessionDeadlineMs = 60_000;
    vi.spyOn(Date, "now").mockReturnValue(0);  // Guidance uses the existing monotonic span.
    expect(await new GeneralAgentRunner(f.options).run()).toMatchObject({ status: "completed", modelCalls: 2 });
    expect(f.requests.map(messages => budget(messages).remainingActiveMs)).toEqual([39_975, 39_825]);
    expect(f.options.store.events(f.options.jobId).filter(event => event.type === "model_started").map(event => event.budget))
      .toEqual(f.requests.map(budget));
  });

  it("keeps the phase allowance when it is shorter than the shared session", async () => {
    const f = fixture([write, finish], { maxElapsedMs: 10_000 });
    f.options.sessionDeadlineMs = 60_000;
    expect(await new GeneralAgentRunner(f.options).run()).toMatchObject({ status: "completed" });
    expect(f.requests.map(messages => budget(messages).remainingActiveMs)).toEqual([9_975, 9_825]);
  });

  it("does not execute a settled response or dispatch again after the shared deadline", async () => {
    const f = fixture([write, finish]);
    f.options.sessionDeadlineMs = 150;
    f.afterResponse(() => f.advance(50));  // Timer callbacks need not have run yet.
    expect(await new GeneralAgentRunner(f.options).run()).toMatchObject({ status: "incomplete", reason: "cancelled_or_deadline", modelCalls: 1 });
    expect(budget(f.requests[0]!)).toMatchObject({ remainingActiveMs: 125 });
    expect(f.commands).toEqual([]); expect(f.requests).toHaveLength(1);
    expect(f.options.store.dispatches(f.options.jobId)).toMatchObject([{ status: "settled" }]);
    expect(f.options.store.events(f.options.jobId).filter(event => event.type === "model_action_not_started"))
      .toMatchObject([{ reason: "cancelled_or_deadline" }]);
    expect(f.options.store.events(f.options.jobId).some(event => event.type === "completed" || event.type === "host_validation_started")).toBe(false);
  });

  it("does not start a model request when setup consumes the shared time remaining", async () => {
    const f = fixture([write]);
    f.options.sessionDeadlineMs = 10;
    expect(await new GeneralAgentRunner(f.options).run()).toMatchObject({ status: "incomplete", reason: "cancelled_or_deadline", modelCalls: 0 });
    expect(f.requests).toEqual([]); expect(f.options.store.dispatches(f.options.jobId)).toEqual([]);
  });

  it("decreases actual call/tool/time budgets across invalid arguments, a pause and SQLite reopening", async () => {
    const f = fixture([{ name: "execute", arguments: "{}" }, write, finish]);
    const first = new GeneralAgentRunner(f.options);
    f.afterResponse(count => { if (count === 2) first.pause(); });
    expect(await first.run()).toMatchObject({ status: "paused", modelCalls: 2 });
    expect(f.commands).toEqual(["write result"]);
    expect(f.requests.map(budget)).toEqual([
      { remainingModelCalls: 4, remainingToolCalls: 5, remainingBrokerRequests: 10, remainingActiveMs: 9975 },
      { remainingModelCalls: 3, remainingToolCalls: 4, remainingBrokerRequests: 9, remainingActiveMs: 9875 },
    ]);
    const reopened = new Database(f.dbPath); cleanup.push(() => reopened.close());
    const store = new PrivateAgentStore(reopened);
    // The same model spy writes through the first connection; the resumed runner
    // must obtain its counters/checkpoint/elapsed time through the second one.
    const resumed = await new GeneralAgentRunner({ ...f.options, store }).run();
    expect(resumed).toMatchObject({ status: "completed", modelCalls: 3, checks: [{ id: "fixture_check", passed: true }] });
    expect(budget(f.requests[2]!)).toEqual({ remainingModelCalls: 2, remainingToolCalls: 3, remainingBrokerRequests: 8, remainingActiveMs: 9690 });
    const events = store.events(f.options.jobId);
    expect(events.filter(event => event.type === "model_started").map(event => event.budget)).toEqual(f.requests.map(budget));
    expect(events.filter(event => event.type === "model_started").every(event => event.promptProtocolSha256 === events.find(row => row.type === "started")!.promptProtocolSha256)).toBe(true);
    expect(f.requests[2]!.filter(message => message.role === "tool")).toHaveLength(2);
    expect(store.dispatches(f.options.jobId)).toHaveLength(3);
    expect(store.dispatches(f.options.jobId).every(row => row.status === "settled" && row.feeMicrousd === 0)).toBe(true);
  });

  it.each(["{}", "{", '{"command":42}', '{"command":"write result","unexpected":"PRIVATE-ARGUMENT"}'])("never invokes invalid execute arguments %s and allows one normal bounded continuation", async raw => {
    const f = fixture([{ name: "execute", arguments: raw }, write], { maxModelCalls: 2, maxToolCalls: 2 });
    expect(await new GeneralAgentRunner(f.options).run()).toMatchObject({ status: "completed", reason: "critical_checks_passed_at_allowance", modelCalls: 2 });
    expect(f.commands[0]).toBe("write result"); expect(f.commands).toHaveLength(2);
    const feedback = JSON.parse(f.requests[1]!.find(message => message.role === "tool")!.content!);
    expect(feedback).toMatchObject({ error: "invalid_tool_arguments", actionInvoked: false, completed: false,
      requiredArguments: { type: "object", properties: { command: { type: "string" } }, required: ["command"], additionalProperties: false } });
    expect(JSON.stringify(feedback)).not.toContain("PRIVATE-ARGUMENT");
    expect(budget(f.requests[1]!)).toMatchObject({ remainingModelCalls: 1, remainingToolCalls: 1 });
    expect(f.options.store.events(f.options.jobId).filter(event => event.type === "tool_started")).toHaveLength(2);
    expect(await new GeneralAgentRunner(f.options).run()).toMatchObject({ reason: "job_already_completed" });
    expect(f.requests).toHaveLength(2);
  });

  it("does not refund an invalid final action or invoke it on a later resume", async () => {
    const f = fixture([{ name: "execute", arguments: "{}" }], { maxModelCalls: 1, maxToolCalls: 1 });
    expect((await new GeneralAgentRunner(f.options).run()).reason).toBe("bounded_allowance_exhausted");
    expect((await new GeneralAgentRunner(f.options).run()).reason).toBe("bounded_allowance_exhausted");
    expect(f.requests).toHaveLength(1); expect(f.commands).toEqual([]);
    expect(f.options.store.events(f.options.jobId).filter(row => row.type === "tool_finished")).toHaveLength(1);
  });

  it("reports the observed output limit without invoking invalid arguments, then executes a valid complete call at that limit", async () => {
    const f = fixture([{ name: "execute", arguments: "{}", outputTokens: 4096 }, { ...write, outputTokens: 4096 }, finish]);
    expect(await new GeneralAgentRunner(f.options).run()).toMatchObject({ status: "completed", modelCalls: 3 });
    const feedback = JSON.parse(f.requests[1]!.find(message => message.role === "tool")!.content!);
    expect(feedback).toMatchObject({ error: "invalid_tool_arguments", actionInvoked: false, completed: false,
      observedOutputTokens: 4096, configuredMaxOutputTokens: 4096 });
    expect(feedback.instruction).toContain("Zero command invocations");
    expect(feedback.instruction).toContain("at most 1500 characters");
    expect(feedback.instruction).toContain("incremental file write and read it back");
    expect(f.commands[0]).toBe("write result");
    expect(f.commands).toHaveLength(2); // The valid write and the independent host check.
    expect(f.options.store.events(f.options.jobId).filter(row => row.type === "tool_finished")
      .map(row => row.invalidExecuteAtOutputLimit)).toEqual([true, false, false]);
  });

  it("stops after two consecutive capped invalid execute outcomes, preserving settled requests and the latest checkpoint across resume", async () => {
    const f = fixture([write, { name: "execute", arguments: "{}", outputTokens: 4096 },
      { name: "execute", arguments: "{", outputTokens: 4096 }, finish]);
    const result = await new GeneralAgentRunner(f.options).run();
    expect(result).toMatchObject({ status: "incomplete", reason: "repeated_incomplete_tool_arguments_at_output_limit", modelCalls: 3 });
    expect(f.commands).toEqual(["write result"]);
    expect(f.options.checkpoints.load(result.snapshot).find(file => file.path === "output.txt")!.bytes.toString()).toBe("computed fixture result");
    const events = f.options.store.events(f.options.jobId);
    const lastToolIndex = events.map(row => row.type).lastIndexOf("tool_finished");
    expect(events[lastToolIndex - 1]).toMatchObject({ type: "checkpoint", snapshot: result.snapshot });
    expect(events[lastToolIndex]).toMatchObject({ invalidExecuteAtOutputLimit: true });
    expect(events.at(-1)).toMatchObject({ type: "run_ended", cleanupConfirmed: true });
    expect(events.some(row => row.type === "completed")).toBe(false);
    expect(f.options.store.dispatches(f.options.jobId)).toHaveLength(3);
    expect(f.options.store.dispatches(f.options.jobId).every(row => row.status === "settled" && row.feeMicrousd === 0)).toBe(true);
    const priorCreates = f.create.mock.calls.length;
    const reopened = new Database(f.dbPath); cleanup.push(() => reopened.close());
    const resumed = await new GeneralAgentRunner({ ...f.options, store: new PrivateAgentStore(reopened) }).run();
    expect(resumed).toMatchObject({ reason: result.reason, modelCalls: 3, snapshot: result.snapshot });
    expect(f.requests).toHaveLength(3); expect(f.create).toHaveBeenCalledTimes(priorCreates);
  });

  it("restores a single capped invalid outcome from durable host records after a pause and SQLite reopening", async () => {
    const f = fixture([{ name: "execute", arguments: "{}", outputTokens: 4096 },
      { name: "execute", arguments: '{"command":42}', outputTokens: 4096 }, write]);
    const first = new GeneralAgentRunner(f.options);
    f.afterResponse(count => { if (count === 1) first.pause(); });
    expect(await first.run()).toMatchObject({ status: "paused", modelCalls: 1 });
    const reopened = new Database(f.dbPath); cleanup.push(() => reopened.close());
    expect(await new GeneralAgentRunner({ ...f.options, store: new PrivateAgentStore(reopened) }).run())
      .toMatchObject({ status: "incomplete", reason: "repeated_incomplete_tool_arguments_at_output_limit", modelCalls: 2 });
    expect(f.requests).toHaveLength(2); expect(f.commands).toEqual([]);
    expect(JSON.parse(f.requests[1]!.find(message => message.role === "tool")!.content!)).toMatchObject({ observedOutputTokens: 4096, actionInvoked: false });
    expect(f.options.store.dispatches(f.options.jobId).every(row => row.status === "settled")).toBe(true);
  });

  it.each([
    { ...write, outputTokens: 4096 },
    { name: "remember_plan", arguments: '{"plan":"Write and verify the remaining output."}', outputTokens: 4096 },
    { name: "execute", arguments: "{}", outputTokens: 4095 },
    { name: "remember_plan", arguments: "{}", outputTokens: 4096 },
  ])("resets the capped-invalid streak after another completed action: %j", async action => {
    const invalid = { name: "execute", arguments: "{}", outputTokens: 4096 };
    const f = fixture([invalid, action, invalid, write, finish], { maxModelCalls: 5, maxToolCalls: 5 });
    expect(await new GeneralAgentRunner(f.options).run()).toMatchObject({ status: "completed", modelCalls: 5 });
    expect(f.options.store.events(f.options.jobId).filter(row => row.type === "tool_finished")
      .map(row => row.invalidExecuteAtOutputLimit)).toEqual([true, false, true, false, false]);
    const secondOutput = JSON.parse(f.requests[2]!.filter(message => message.role === "tool")[1]!.content!);
    expect(secondOutput).not.toHaveProperty("observedOutputTokens");
  });

  it("keeps execution errors generic instead of claiming that an invoked action never ran", async () => {
    const f = fixture([{ name: "execute", arguments: '{"command":"throw failure"}' }, write], { maxModelCalls: 2 });
    await new GeneralAgentRunner(f.options).run();
    const output = f.requests[1]!.find(message => message.role === "tool")!.content!;
    expect(JSON.parse(output)).toEqual({ error: "action_failed_or_not_permitted", completed: false });
    expect(output).not.toContain("PRIVATE-HOST"); expect(f.commands.slice(0, 2)).toEqual(["throw failure", "write result"]);
  });

  it("resumes a paused job when only the model's streaming flag changed, and still refuses any other model change", async () => {
    const f = fixture([write, finish]);
    const first = new GeneralAgentRunner(f.options); f.afterExecute(() => first.pause());
    expect(await first.run()).toMatchObject({ status: "paused", modelCalls: 1 });
    // The mocked complete() lives on the fixture model; a variant inherits it with a different configuration.
    const variant = (change: Partial<PrivateModelConfig>) => Object.create(f.options.model, { config: { value: Object.freeze({ ...f.options.model.config, ...change }) } }) as PrivateAgentModel;
    expect((await new GeneralAgentRunner({ ...f.options, model: variant({ maxOutputTokens: 2048 }) }).run()).reason).toBe("runtime_contract_drift");
    f.afterExecute(() => {});
    expect(await new GeneralAgentRunner({ ...f.options, model: variant({ streaming: true }) }).run()).toMatchObject({ status: "completed" });
  });
  it("stops an old unbound prompt identity before sandbox creation or another model/tool effect", async () => {
    const f = fixture([write]);
    const { contract, imageId, checks, model } = f.options;
    const legacyIdentity = digest(canonical({ contract, imageId, checks, model: model.config, webDestinations: [] }));
    f.options.store.append(f.options.jobId, { type: "started", contextId: f.options.contextId, identity: legacyIdentity });
    expect((await new GeneralAgentRunner(f.options).run()).reason).toBe("runtime_contract_drift");
    expect(f.create).not.toHaveBeenCalled(); expect(f.complete).not.toHaveBeenCalled(); expect(f.commands).toEqual([]);
    expect(f.options.store.dispatches(f.options.jobId)).toEqual([]);
  });

  it("reports the independent shared request cap and stops when it is consumed", async () => {
    const f = fixture([{ name: "execute", arguments: "{}" }], { maxModelCalls: 3, maxToolCalls: 3, maxRequests: 1 });
    expect((await new GeneralAgentRunner(f.options).run()).reason).toBe("bounded_allowance_exhausted");
    expect(budget(f.requests[0]!)).toMatchObject({ remainingModelCalls: 3, remainingToolCalls: 3, remainingBrokerRequests: 1 });
    expect(f.requests).toHaveLength(1); expect(f.commands).toEqual([]);
  });

  it("checks the exact remaining time before a dispatch even before the abort timer fires", async () => {
    const f = fixture([write, finish], { maxElapsedMs: 120 });
    expect((await new GeneralAgentRunner(f.options).run()).reason).toBe("cancelled_or_deadline");
    expect(f.requests).toHaveLength(1);
    expect(f.commands).toEqual([]);
    expect(f.options.store.events(f.options.jobId).filter(event => event.type === "tool_started")).toEqual([]);
    expect(f.options.store.dispatches(f.options.jobId)).toMatchObject([{ status: "settled", feeMicrousd: 0 }]);
    expect(budget(f.requests[0]!)).toMatchObject({ remainingActiveMs: 95 });
    expect(f.options.store.events(f.options.jobId).some(event => event.type === "completed")).toBe(false);
  });

  it("retains a settled response after cancellation without starting or later replaying its tool", async () => {
    const f = fixture([write]), abort = new AbortController();
    f.afterResponse(() => abort.abort());
    expect((await new GeneralAgentRunner(f.options).run(abort.signal)).reason).toBe("cancelled_or_deadline");
    const events = f.options.store.events(f.options.jobId);
    const settled = events.find(event => event.type === "model_finished")!;
    expect(events.find(event => event.type === "model_action_not_started")).toMatchObject({ operationId: settled.operationId, reason: "cancelled_or_deadline" });
    expect(events.filter(event => event.type === "tool_started" || event.type === "tool_finished")).toEqual([]);
    expect(f.options.store.dispatches(f.options.jobId)).toMatchObject([{ status: "settled", feeMicrousd: 0 }]);
    expect(f.commands).toEqual([]);
    expect((await new GeneralAgentRunner(f.options).run()).reason).toBe("unresolved_operation_no_replay");
    expect(f.requests).toHaveLength(1); expect(f.commands).toEqual([]);
  });

  it.each([{ maxModelCalls: 1 }, { maxModelCalls: 3, maxToolCalls: 1 }])("validates the frozen final write at ordinary allowance exhaustion without another model/tool action: %j", async limits => {
    const f = fixture([write], limits);
    const result = await new GeneralAgentRunner(f.options).run();
    expect(result).toMatchObject({ status: "completed", reason: "critical_checks_passed_at_allowance", modelCalls: 1, checks: [{ id: "fixture_check", passed: true }] });
    expect(f.requests).toHaveLength(1); expect(f.create).toHaveBeenCalledTimes(2);
    expect(f.create.mock.calls[1]![0].files.find(file => file.path === "output.txt")!.bytes.toString()).toBe("computed fixture result");
    const events = f.options.store.events(f.options.jobId);
    expect(events.filter(event => event.type === "tool_started")).toMatchObject([{ name: "execute" }]);
    expect(events.filter(event => event.type === "tool_finished")).toHaveLength(1);
    expect(events.filter(event => event.type === "host_validation_started")).toHaveLength(1);
    expect(events.find(event => event.type === "host_validation_finished")).toMatchObject({ passed: true, verifiedSnapshotSha256: f.options.checkpoints.fingerprint(result.snapshot) });
    expect(events.find(event => event.type === "completed")).toMatchObject({ verifiedSnapshotSha256: f.options.checkpoints.fingerprint(result.snapshot) });
    expect(events.find(event => event.type === "run_ended")).toMatchObject({ cleanupConfirmed: true });
    expect(f.options.store.dispatches(f.options.jobId)).toMatchObject([{ status: "settled", feeMicrousd: 0 }]);
    expect((await new GeneralAgentRunner(f.options).run()).reason).toBe("job_already_completed");
    expect(f.create).toHaveBeenCalledTimes(2); expect(f.requests).toHaveLength(1);
  });

  it.each(["missing", "failed_check"])("does not submit %s artifacts or repeat terminal verification after SQLite reopening", async kind => {
    const action = kind === "missing" ? { name: "remember_plan", arguments: '{"plan":"No artifact has been produced."}' } : write;
    const f = fixture([action], { maxModelCalls: 1, checkExitCode: 1 });
    expect(await new GeneralAgentRunner(f.options).run()).toMatchObject({ status: "incomplete", reason: "bounded_allowance_exhausted", modelCalls: 1 });
    const events = f.options.store.events(f.options.jobId);
    expect(events.find(event => event.type === "host_validation_finished")).toMatchObject({ passed: false });
    expect(events.some(event => event.type === "completed")).toBe(false);
    const priorCreates = f.create.mock.calls.length;
    const reopened = new Database(f.dbPath); cleanup.push(() => reopened.close());
    expect((await new GeneralAgentRunner({ ...f.options, store: new PrivateAgentStore(reopened) }).run()).reason).toBe("host_validation_not_replayed");
    expect(f.create).toHaveBeenCalledTimes(priorCreates); expect(f.requests).toHaveLength(1);
  });

  it.each([
    { name: "execute", arguments: "{}" },
    { name: "execute", arguments: "{}", outputTokens: 4096 },
    { name: "unavailable_tool", arguments: "{}" },
  ])("does not promote an existing artifact after an invalid final action: %j", async invalid => {
    const f = fixture([write, invalid], { maxModelCalls: 2 });
    expect(await new GeneralAgentRunner(f.options).run()).toMatchObject({ status: "incomplete", reason: "bounded_allowance_exhausted" });
    expect(f.commands).toEqual(["write result"]);
    expect(f.options.store.events(f.options.jobId).some(event => event.type === "host_validation_started" || event.type === "completed")).toBe(false);
  });

  it.each(["cancel", "deadline"])("does not start terminal verification after %s during the last action", async kind => {
    const f = fixture([write], { maxModelCalls: 1 });
    const abort = new AbortController();
    f.afterExecute(() => { if (kind === "cancel") abort.abort(); else f.advance(10000); });
    expect((await new GeneralAgentRunner(f.options).run(abort.signal)).reason).toBe("cancelled_or_deadline");
    expect(f.commands).toEqual(["write result"]); expect(f.create).toHaveBeenCalledTimes(1);
    expect(f.options.store.events(f.options.jobId).some(event => event.type === "host_validation_started" || event.type === "completed")).toBe(false);
  });

  it("closes the allowance validation when its verifier cannot start, its container cannot be released or the deadline arrives after the checkpoint, so a later run finds it finished (BL-20261107-1041, 12)", async () => {
    const f = fixture([write], { maxModelCalls: 1 });
    const create = f.create.getMockImplementation()!;
    f.create.mockImplementation(async input => { if (f.create.mock.calls.length === 2) throw new SandboxError("unavailable"); return create(input); });
    expect((await new GeneralAgentRunner(f.options).run()).reason).toBe("bounded_allowance_exhausted");
    const events = f.options.store.events(f.options.jobId);
    expect(events.filter(event => event.type === "host_validation_started")).toHaveLength(1);
    expect(events.find(event => event.type === "host_validation_finished")).toMatchObject({ passed: false, checks: [], missingArtifacts: [], verificationFailure: { code: "sandbox_unavailable" } });
    expect(events.some(event => event.type === "runtime_failure" || event.type === "completed")).toBe(false);
    expect((await new GeneralAgentRunner(f.options).run()).reason).toBe("host_validation_not_replayed");
    expect(f.create).toHaveBeenCalledTimes(2); expect(f.requests).toHaveLength(1);
    // The frozen container's release failing is the same finished validation.
    const g = fixture([write], { maxModelCalls: 1 });
    let closes = 0; g.beforeClose(() => { if (closes++ === 0) throw new SandboxError("cleanup_failed"); });
    expect((await new GeneralAgentRunner(g.options).run()).reason).toBe("bounded_allowance_exhausted");
    expect(g.options.store.events(g.options.jobId).find(event => event.type === "host_validation_finished")).toMatchObject({ passed: false, verificationFailure: { code: "sandbox_cleanup_failed" } });
    expect((await new GeneralAgentRunner(g.options).run()).reason).toBe("host_validation_not_replayed");
    // A deadline that arrives between the checkpoint and the verifier ends the run as such, with the validation finished, not uncertain.
    const h = fixture([write], { maxModelCalls: 1 });
    h.beforeClose(() => h.advance(20_000));
    expect((await new GeneralAgentRunner(h.options).run()).reason).toBe("cancelled_or_deadline");
    expect(h.options.store.events(h.options.jobId).find(event => event.type === "host_validation_finished")).toMatchObject({ passed: false, verificationFailure: { code: "cancelled_or_deadline" } });
    expect((await new GeneralAgentRunner(h.options).run()).reason).toBe("cancelled_or_deadline");
  });

  it("does not start terminal verification while a dispatch remains unknown", async () => {
    const f = fixture([write], { maxModelCalls: 1 });
    f.afterExecute(() => {
      const { text: _text, ...preview } = f.options.broker.preview({ jobId: f.options.jobId, contextId: f.options.contextId,
        destinationId: "model", purpose: "synthetic unresolved dispatch", method: "POST", body: "synthetic", maxFeeMicrousd: 0 });
      const row = f.options.store.commit({ ...preview, reservedFeeMicrousd: 0, scan: { status: "not_required_inside_boundary" } }, () => {});
      f.options.store.unknown(row.id);
    });
    expect((await new GeneralAgentRunner(f.options).run()).reason).toBe("unresolved_dispatch_no_replay");
    expect(f.create).toHaveBeenCalledTimes(1); expect(f.requests).toHaveLength(1);
    expect(f.options.store.events(f.options.jobId).some(event => event.type === "host_validation_started" || event.type === "completed")).toBe(false);
  });

  it("goes on to terminal verification past the reading stage's skipped assist row, but not past one in its own context (backlog item 10)", async () => {
    /** An unknown assist row in `contextId`, as the broker leaves a sealed cloud one-shot whose outcome stayed uncertain. */
    const skippedAssist = (f: ReturnType<typeof fixture>, contextId: string) => {
      const { text: _text, ...preview } = f.options.broker.preview({ jobId: f.options.jobId, contextId,
        destinationId: "model", purpose: "agent reasoning and tool selection", method: "POST", body: "synthetic assist", maxFeeMicrousd: 0 });
      const row = f.options.store.commit({ ...preview, purpose: "research plan assist", reservedFeeMicrousd: 0, scan: { status: "not_required_inside_boundary" } }, () => {});
      f.options.store.unknown(row.id, { phase: "transport", code: "request_timeout", elapsedMs: 900000, timeoutMs: 900000 });
    };
    const f = fixture([write], { maxModelCalls: 1 });
    f.options.store.createContext({ id: "reader", jobId: f.options.jobId, sources: [{ id: "corpus", version: digest("synthetic corpus"), classification: "private", synthetic: true }] });
    f.afterExecute(command => { if (command === "write result") skippedAssist(f, "reader"); });
    expect(await new GeneralAgentRunner(f.options).run()).toMatchObject({ status: "completed", reason: "critical_checks_passed_at_allowance" });
    expect(f.options.store.dispatches(f.options.jobId).map(row => [row.contextId, row.purpose, row.status])).toContainEqual(["reader", "research plan assist", "unknown"]);
    expect(f.options.store.events(f.options.jobId).some(event => event.type === "completed")).toBe(true);
    // The same row in the writer's own context is nobody's to bind: it blocks like any other unknown row.
    const own = fixture([write], { maxModelCalls: 1 });
    own.afterExecute(command => { if (command === "write result") skippedAssist(own, own.options.contextId); });
    expect((await new GeneralAgentRunner(own.options).run()).reason).toBe("unresolved_dispatch_no_replay");
  });
  it("does not submit passing terminal checks if a dispatch becomes unknown during verification", async () => {
    const f = fixture([write], { maxModelCalls: 1 });
    f.afterExecute(command => {
      if (!command.startsWith("python3 -I -c")) return;
      const { text: _text, ...preview } = f.options.broker.preview({ jobId: f.options.jobId, contextId: f.options.contextId,
        destinationId: "model", purpose: "synthetic unresolved verification dispatch", method: "POST", body: "synthetic", maxFeeMicrousd: 0 });
      const row = f.options.store.commit({ ...preview, reservedFeeMicrousd: 0, scan: { status: "not_required_inside_boundary" } }, () => {});
      f.options.store.unknown(row.id);
    });
    expect((await new GeneralAgentRunner(f.options).run()).reason).toBe("unresolved_dispatch_no_replay");
    expect(f.requests).toHaveLength(1);
    expect(f.options.store.events(f.options.jobId).some(event => event.type === "completed")).toBe(false);
  });

  it.each(["cancel", "deadline", "shared_deadline"])("does not submit passing terminal checks after %s during verification", async kind => {
    const f = fixture([write], { maxModelCalls: 1 }), abort = new AbortController();
    if (kind === "shared_deadline") f.options.sessionDeadlineMs = 500;
    f.afterExecute(command => { if (command.startsWith("python3 -I -c")) { if (kind === "cancel") abort.abort(); else f.advance(kind === "shared_deadline" ? 500 : 10000); } });
    expect((await new GeneralAgentRunner(f.options).run(abort.signal)).reason).toBe(kind === "cancel" ? "cancelled_before_completion" : "deadline_before_completion");
    const events = f.options.store.events(f.options.jobId);
    expect(events.find(event => event.type === "host_validation_finished")).toMatchObject({ passed: true });
    expect(events.some(event => event.type === "completed")).toBe(false);
    expect(f.requests).toHaveLength(1);
  });

  it("does not promote passing terminal checks if final cleanup fails", async () => {
    const f = fixture([write], { maxModelCalls: 1 });
    vi.mocked(DockerSandbox.cleanupOwnedContext).mockRejectedValueOnce(Error("synthetic cleanup failure"));
    expect((await new GeneralAgentRunner(f.options).run()).reason).toBe("cleanup_required");
    const events = f.options.store.events(f.options.jobId);
    expect(events.find(event => event.type === "host_validation_finished")).toMatchObject({ passed: true });
    expect(events.some(event => event.type === "completed")).toBe(false);
    expect(f.options.store.runClaim(f.options.contextId)?.state).toBe("cleanup_required");
  });

});

describe("general runner tolerant loop", () => {
  const text: Action = { ...write, reply: "text" };
  it("nudges a reply without a tool call up to three times, then stops without executing anything", async () => {
    const f = fixture([text, text, text, text, write, finish], { maxModelCalls: 8, maxToolCalls: 5 });
    const result = await new GeneralAgentRunner(f.options).run();
    expect(result).toMatchObject({ status: "incomplete", reason: "one_complete_tool_action_required", modelCalls: 4 });
    expect(f.commands).toEqual([]);
    const nudges = f.options.store.events(f.options.jobId).filter(event => event.type === "nudge");
    expect(nudges).toHaveLength(3);
    expect(nudges.every(event => event.kind === "no_action")).toBe(true);
    expect(f.requests[3]!.at(-2)).toMatchObject({ role: "user", content: expect.stringContaining("exactly one tool call") });
    expect(f.requests[3]!.at(-1)).toMatchObject({ role: "user", content: expect.stringContaining("Current host budget") });
  });
  it("recovers after a nudge and treats a multi-call reply as nothing executed", async () => {
    const f = fixture([{ ...write, reply: "multi" }, text, write, finish], { maxModelCalls: 6 });
    expect(await new GeneralAgentRunner(f.options).run()).toMatchObject({ status: "completed", reason: "critical_checks_passed", modelCalls: 4 });
    expect(f.commands.filter(command => command === "write result")).toHaveLength(1);
    expect(f.options.store.events(f.options.jobId).filter(event => event.type === "nudge").map(event => event.message)).toEqual([
      expect.stringContaining("More than one tool call"), expect.stringContaining("No tool was called")]);
  });
  it("turns an output-limit reply into durable feedback and continues, stopping only after three in a row", async () => {
    const cut: Action = { ...write, reply: "cut", outputTokens: 4096 };
    const f = fixture([cut, write, finish], { maxModelCalls: 6 });
    expect(await new GeneralAgentRunner(f.options).run()).toMatchObject({ status: "completed", modelCalls: 3 });
    expect(f.options.store.events(f.options.jobId).filter(event => event.type === "nudge")).toEqual([expect.objectContaining({ kind: "length", message: expect.stringContaining("4096-token output limit") })]);
    // A cut reply with no tool call and no text is treated as cut while reasoning; the feedback says so, and how write_file and append_file differ.
    expect(f.requests[1]!.at(-2)).toEqual({ role: "user", content: lengthFeedback(4096, "reasoning") });
    expect(f.requests[1]!.at(-2)!.content).toContain("while still reasoning");
    expect(f.requests[1]!.at(-2)!.content).toContain("write_file replaces the whole file, so write a long file's first piece with write_file and every later piece with append_file.");
    expect(f.requests[1]!.at(-2)!.content).not.toContain("1500");
    expect(f.requests[1]!.at(-1)).toMatchObject({ role: "user", content: expect.stringContaining("Current host budget") });
    const g = fixture([cut, cut, cut, write], { maxModelCalls: 6 });
    expect(await new GeneralAgentRunner(g.options).run()).toMatchObject({ status: "incomplete", reason: "model_output_incomplete", modelCalls: 3 });
    expect(g.commands).toEqual([]);
  });
  it("treats a cut reply with no tool call and under 1 KiB of text as cut while reasoning, and any other as cut in its output", async () => {
    // E2's first batch: 18 of 22 cut-offs had no tool call and no text; 4 carried a tool call of 1 to 7 KB, which the runner dropped.
    const long: Action = { name: "write_file", arguments: JSON.stringify({ path: "output.txt", content: "x".repeat(4096) }), reply: "length", outputTokens: 4096 };
    const f = fixture([long, write, finish], { maxModelCalls: 6 });
    expect(await new GeneralAgentRunner(f.options).run()).toMatchObject({ status: "completed", modelCalls: 3 });
    expect(f.options.store.events(f.options.jobId).filter(event => event.type === "nudge")).toEqual([expect.objectContaining({ kind: "length", message: lengthFeedback(4096, "output") })]);
    expect(lengthFeedback(4096, "output")).toContain("its tool calls were dropped");
    expect(lengthFeedback(4096, "output")).toContain("The limit counts reasoning too");
    expect(lengthFeedback(4096, "output")).toContain("write_file replaces the whole file");
    expect(lengthFeedback(4096, "output")).not.toContain("1500");
    expect(lengthFeedback(4096, "output")).not.toContain("while still reasoning");
    expect(lengthCut({ content: "", toolCalls: [] })).toBe("reasoning");
    expect(lengthCut({ content: null, toolCalls: [] })).toBe("reasoning");
    expect(lengthCut({ content: "y".repeat(1023), toolCalls: [] })).toBe("reasoning");
    expect(lengthCut({ content: "y".repeat(1024), toolCalls: [] })).toBe("output");
    expect(lengthCut({ content: "", toolCalls: [{ function: { name: "execute", arguments: "{}" } }] })).toBe("output");
  });
  it("writes, appends and replaces file content through the sandbox protocol and reports soft refusals", async () => {
    const f = fixture([
      { name: "write_file", arguments: JSON.stringify({ path: "output.txt", content: "abcdef" }) },
      { name: "append_file", arguments: JSON.stringify({ path: "output.txt", content: "ghi" }) },
      { name: "str_replace", arguments: JSON.stringify({ path: "output.txt", old: "zzz", new: "y" }) },
      { name: "str_replace", arguments: JSON.stringify({ path: "output.txt", old: "cde", new: "XY" }) },
      { name: "write_file", arguments: JSON.stringify({ path: "../escape.txt" }) },
      finish], { maxModelCalls: 8, maxToolCalls: 8 });
    const result = await new GeneralAgentRunner(f.options).run();
    expect(result).toMatchObject({ status: "completed", modelCalls: 6 });
    expect(f.commands.slice(0, 4)).toEqual(["write:output.txt", "append:output.txt", "replace:output.txt", "replace:output.txt"]);
    expect(f.commands.slice(4)).toEqual([expect.stringMatching(/^python3 -I -c/u)]);
    const outputs = f.options.store.events(f.options.jobId).filter(event => event.type === "tool_finished").map(event => JSON.parse(String(event.output)));
    expect(outputs[0]).toMatchObject({ ok: true, bytes: 6, path: "output.txt", completed: true });
    expect(outputs[2]).toMatchObject({ ok: false, reason: "occurrences_not_one", occurrences: 0, completed: false });
    expect(outputs[3]).toMatchObject({ ok: true, bytes: 8 });
    expect(outputs[4]).toMatchObject({ error: "invalid_tool_arguments", actionInvoked: false });
    expect(f.options.checkpoints.load(result.snapshot).find(file => file.path === "output.txt")!.bytes.toString("utf8")).toBe("abXYfghi");
  });

  it("resumes after a nudge instead of reporting an unresolved action: multi-call, output-limit and warned text replies", async () => {
    const cases: { name: string; actions: Action[]; pauseAt: number; nudges: number }[] = [
      { name: "multi-call with execute", actions: [{ ...write, reply: "multi" }, write, finish], pauseAt: 1, nudges: 1 },
      { name: "output limit with a partial execute", actions: [{ ...write, reply: "length", outputTokens: 4096 }, write, finish], pauseAt: 1, nudges: 1 },
      { name: "warned text-only reply", actions: [{ name: "execute", arguments: '{"command":"fail same"}' }, { name: "execute", arguments: '{"command":"fail same"}' },
        { ...write, reply: "text" }, write, finish], pauseAt: 3, nudges: 1 },
    ];
    for (const item of cases) {
      const f = fixture(item.actions, { maxModelCalls: 8, maxToolCalls: 8 });
      const first = new GeneralAgentRunner(f.options);
      f.afterResponse(count => { if (count === item.pauseAt) first.pause(); });
      expect(await first.run(), item.name).toMatchObject({ status: "paused" });
      expect(f.options.store.events(f.options.jobId).filter(event => event.type === "nudge"), item.name).toHaveLength(item.nudges);
      const reopened = new Database(f.dbPath); cleanup.push(() => reopened.close());
      const resumed = await new GeneralAgentRunner({ ...f.options, store: new PrivateAgentStore(reopened) }).run();
      expect(resumed, item.name).toMatchObject({ status: "completed", reason: "critical_checks_passed" });
      expect(f.commands.filter(command => command === "write result"), item.name).toHaveLength(1);
    }
  });
  it("restores nudge streaks exactly as the live loop counts them, so a resumed run ends where a continuous run would", async () => {
    const cut: Action = { ...write, reply: "length", outputTokens: 4096 }, text: Action = { ...write, reply: "text" };
    const script: Action[] = [cut, cut, text, cut, write, finish];
    const continuous = fixture(script, { maxModelCalls: 10 });
    expect(await new GeneralAgentRunner(continuous.options).run()).toMatchObject({ status: "completed", modelCalls: 6 });
    const f = fixture(script, { maxModelCalls: 10 });
    const first = new GeneralAgentRunner(f.options);
    f.afterResponse(count => { if (count === 3) first.pause(); });
    expect(await first.run()).toMatchObject({ status: "paused" });
    const reopened = new Database(f.dbPath); cleanup.push(() => reopened.close());
    expect(await new GeneralAgentRunner({ ...f.options, store: new PrivateAgentStore(reopened) }).run()).toMatchObject({ status: "completed", modelCalls: 6 });
    const g = fixture([text, text, text, text], { maxModelCalls: 10 });
    const paused = new GeneralAgentRunner(g.options);
    g.afterResponse(count => { if (count === 3) paused.pause(); });
    expect(await paused.run()).toMatchObject({ status: "paused" });
    const again = new Database(g.dbPath); cleanup.push(() => again.close());
    expect(await new GeneralAgentRunner({ ...g.options, store: new PrivateAgentStore(again) }).run()).toMatchObject({ status: "incomplete", reason: "one_complete_tool_action_required", modelCalls: 4 });
  });
  it("keeps nudged replies out of the replayed conversation while retaining the unexecuted calls for audit", async () => {
    const f = fixture([{ ...write, reply: "multi" }, write, finish], { maxModelCalls: 6 });
    expect(await new GeneralAgentRunner(f.options).run()).toMatchObject({ status: "completed" });
    const events = f.options.store.events(f.options.jobId);
    const nudgedReply = events.find(event => event.type === "model_finished" && event.nudged === "no_action")!;
    expect((nudgedReply.message as { tool_calls?: unknown }).tool_calls).toBeUndefined();
    expect(nudgedReply.unexecutedToolCalls).toHaveLength(2);
    const replayed = f.requests[1]!;
    expect(replayed.filter(message => message.role === "assistant" && message.tool_calls)).toHaveLength(0);
    expect(replayed.at(-2)).toMatchObject({ role: "user", content: expect.stringContaining("More than one tool call") });
    expect(replayed.at(-1)).toMatchObject({ role: "user", content: expect.stringContaining("Current host budget") });
  });
  it("runs a heavy-profile contract end to end through the real loop: 47 calls with nudges, edits and a time jump", async () => {
    const script: Action[] = [];
    for (let i = 0; i < 40; i++) {
      script.push({ name: "append_file", arguments: JSON.stringify({ path: "output.txt", content: `line ${i}\n` }) });
      if (i === 5 || i === 20) script.push({ ...write, reply: "text" });
      if (i === 12) script.push({ ...write, reply: "length", outputTokens: 16_384 });
      if (i === 30) script.push({ ...write, reply: "multi" });
    }
    script.push({ name: "str_replace", arguments: JSON.stringify({ path: "output.txt", old: "line 39\n", new: "last line\n" }) }, { ...write, reply: "length", outputTokens: 16_384 }, finish);
    const f = fixture(script, { maxModelCalls: 80, maxToolCalls: 120, maxElapsedMs: 5_400_000, maxRequests: 200 });
    f.afterResponse(count => { if (count === 25) f.advance(1_000_000); });
    const result = await new GeneralAgentRunner(f.options).run();
    expect(result).toMatchObject({ status: "completed", reason: "critical_checks_passed", modelCalls: 47 });
    expect(f.options.store.policy(f.options.jobId).maxRequests).toBe(200);
    expect(f.options.store.events(f.options.jobId).filter(event => event.type === "nudge").map(event => event.kind)).toEqual(["no_action", "length", "no_action", "no_action", "length"]);
    const text = f.options.checkpoints.load(result.snapshot).find(file => file.path === "output.txt")!.bytes.toString("utf8");
    expect(text.split("\n").filter(Boolean)).toHaveLength(40);
    expect(text.endsWith("last line\n")).toBe(true);
  });

});

/** A run's events of one type, in order. */
function eventsOf(f: ReturnType<typeof fixture>, type: string) {
  return f.options.store.events(f.options.jobId).filter(event => event.type === type);
}
/** The thinking a call's overrides narrowed it to, or undefined for the configured thinking. */
const thinkingOf = (options: unknown) => (options as { thinking?: string } | undefined)?.thinking;

/**
 * Real model and decoder over a mocked broker transport: each step answers one call with the owned server's chat-completions bytes, cut
 * at the output limit while reasoning (no text, no tool call) or carrying its action, with `completion_tokens_details.reasoning_tokens`.
 * Returns the parsed request bodies in call order.
 */
function wireReplies(f: ReturnType<typeof fixture>, steps: { action: Action; cut?: true; completionTokens: number; reasoningTokens: number }[]) {
  f.complete.mockRestore();
  const bodies: Record<string, unknown>[] = [];
  vi.spyOn(f.options.broker, "request").mockImplementation(async (input, settle) => {
    if (typeof input.body !== "string") throw new Error("Fixture requires a serialized model body");
    bodies.push(JSON.parse(input.body) as Record<string, unknown>); const step = steps[bodies.length - 1];
    if (!step) throw new Error("Unexpected model invocation");
    const message = step.cut ? { content: "" } : { content: "", tool_calls: [{ id: `wire_${bodies.length}`, type: "function", function: { name: step.action.name, arguments: step.action.arguments } }] };
    const bytes = Buffer.from(JSON.stringify({ model: "synthetic", choices: [{ message, finish_reason: step.cut ? "length" : "tool_calls" }],
      usage: { prompt_tokens: 100, completion_tokens: step.completionTokens, completion_tokens_details: { reasoning_tokens: step.reasoningTokens } } }));
    const { text: _text, ...preview } = f.options.broker.preview(input);
    const row = f.options.store.commit({ ...preview, reservedFeeMicrousd: 0, scan: { status: "not_required_inside_boundary" } }, () => {});
    const cost = settle!(bytes); f.options.store.settle(row.id, cost, digest(bytes));
    return { bytes, receipt: f.options.store.dispatch(row.id) };
  });
  return bodies;
}

describe("general runner thinking-off retry after a cut (the harness review's B3, first lever)", () => {
  // The Heavy profile the desktop's general tasks run on: thinking on, 16,384 tokens per reply, the vendor's sampling.
  const heavy = { thinking: COORDINATOR_PROFILES.heavy.thinking, maxOutputTokens: COORDINATOR_PROFILES.heavy.maxOutputTokens, sampling: COORDINATOR_PROFILES.heavy.sampling! };
  // The writer's phase, the one the session sets the retry for.
  const writer = { lengthRetry: true, modelConfig: heavy };
  const cut: Action = { ...write, reply: "cut", outputTokens: 16_384 };
  const lines = (count: number): Action[] => Array.from({ length: count }, (_, i) => ({ name: "append_file", arguments: JSON.stringify({ path: "output.txt", content: `line ${i}\n` }) }));
  // The broker's diagnostics for a zero-risk call that failed: a reply the host's reply checks refused, a timeout before any reply, and a
  // fee settlement that failed after a valid reply.
  const refused: UnknownRequestDiagnostic = { phase: "settlement", code: "response_or_usage_invalid", subcode: "flash_next_reply_invalid", elapsedMs: 100, timeoutMs: 1000 };
  const timedOut: UnknownRequestDiagnostic = { phase: "transport", code: "request_timeout", elapsedMs: 1000, timeoutMs: 1000 };
  const unsettled: UnknownRequestDiagnostic = { phase: "settlement", code: "fee_settlement_failed", subcode: "private_agent_settlement_invalid", elapsedMs: 100, timeoutMs: 1000 };

  it("answers a cut reply with exactly one retry with thinking off, which repeats the cut call without the cut reply", async () => {
    const f = fixture([cut, write, finish], { maxModelCalls: 6, ...writer });
    expect(await new GeneralAgentRunner(f.options).run()).toMatchObject({ status: "completed", reason: "critical_checks_passed", modelCalls: 3 });
    // Only the retry narrows thinking; no call narrows the per-reply cap.
    expect(f.overrides).toEqual([{ trailingTurnMessage: true }, { trailingTurnMessage: true, thinking: "disabled" }, { trailingTurnMessage: true }]);
    expect(eventsOf(f, "nudge")).toEqual([]);
    const started = eventsOf(f, "model_started"), finished = eventsOf(f, "model_finished");
    expect(started.map(event => [event.thinking, event.retryOf])).toEqual([[undefined, undefined], ["disabled", finished[0]!.operationId], [undefined, undefined]]);
    expect(finished.map(event => event.lengthRetry)).toEqual(["thinking_off", undefined, undefined]);
    expect(finished[0]).toMatchObject({ finishReason: "length", nudged: "length", unexecutedToolCalls: [] });
    // The retry repeats the cut call's messages; only the trailing turn message (guidance and budget) is recomputed.
    expect(f.requests[1]!.slice(0, -1)).toEqual(f.requests[0]!.slice(0, -1));
    expect([0, 1, 2].map(index => budget(f.requests[index]!).remainingModelCalls)).toEqual([6, 5, 4]);
    // The cut reply never enters the conversation, and the retry's action runs once.
    expect(f.requests.flat().some(message => message.role === "assistant" && message.content === "[reply not executed]")).toBe(false);
    expect(f.commands.filter(command => command === "write result")).toHaveLength(1);
  });

  it("gives every later cut its own single retry once a reply was not cut", async () => {
    const f = fixture([cut, write, cut, ...lines(1), finish], { maxModelCalls: 8, ...writer });
    expect(await new GeneralAgentRunner(f.options).run()).toMatchObject({ status: "completed", modelCalls: 5 });
    expect(f.overrides.map(thinkingOf)).toEqual([undefined, "disabled", undefined, "disabled", undefined]);
    expect(eventsOf(f, "nudge")).toEqual([]);
  });

  it("follows the existing path when the retry is cut too: a length nudge, thinking back on, and the third cut in a row still stops the run", async () => {
    const f = fixture([cut, cut, write, finish], { maxModelCalls: 6, ...writer });
    expect(await new GeneralAgentRunner(f.options).run()).toMatchObject({ status: "completed", modelCalls: 4 });
    expect(f.overrides.map(thinkingOf)).toEqual([undefined, "disabled", undefined, undefined]);
    const finished = eventsOf(f, "model_finished");
    expect(finished.map(event => event.lengthRetry)).toEqual(["thinking_off", undefined, undefined, undefined]);
    expect(eventsOf(f, "nudge")).toEqual([expect.objectContaining({ kind: "length", operationId: finished[1]!.operationId, message: lengthFeedback(16_384, "reasoning") })]);
    // The retry's cut enters the conversation with its feedback, as any nudged cut does; the first cut does not.
    expect(f.requests[2]!.filter(message => message.role === "assistant")).toEqual([{ role: "assistant", content: "[reply not executed]" }]);
    expect(f.requests[2]!.at(-2)).toEqual({ role: "user", content: lengthFeedback(16_384, "reasoning") });
    const g = fixture([cut, cut, cut, write], { maxModelCalls: 6, ...writer });
    expect(await new GeneralAgentRunner(g.options).run()).toMatchObject({ status: "incomplete", reason: "model_output_incomplete", modelCalls: 3 });
    expect(g.overrides.map(thinkingOf)).toEqual([undefined, "disabled", undefined]);
    expect(eventsOf(g, "model_finished").map(event => event.lengthRetry)).toEqual(["thinking_off", undefined, undefined]);
    expect(eventsOf(g, "nudge").map(event => event.kind)).toEqual(["length"]);
    expect(g.commands).toEqual([]);
  });

  it("sends no retry for a reply that is not cut, outside the writer's phase, nor for a model whose thinking is off, that is priced or that has another shape than the owned vLLM one", async () => {
    const f = fixture([{ ...write, reply: "text" }, { ...write, reply: "multi" }, write, finish], { maxModelCalls: 6, ...writer });
    expect(await new GeneralAgentRunner(f.options).run()).toMatchObject({ status: "completed", modelCalls: 4 });
    expect(f.overrides).toEqual(Array.from({ length: 4 }, () => ({ trailingTurnMessage: true })));
    expect(eventsOf(f, "nudge").map(event => event.kind)).toEqual(["no_action", "no_action"]);
    expect(eventsOf(f, "model_finished").some(event => event.lengthRetry !== undefined)).toBe(false);
    // Each nudged reply stays in the conversation with its nudge, as before.
    expect(f.requests[2]!.filter(message => message.role === "assistant").map(message => message.content)).toEqual(["I will write the result now.", "[reply not executed]"]);
    const cases: { name: string; limits: Parameters<typeof fixture>[1] }[] = [
      // Any loop but the writer's, such as the session's public retrieval phase, keeps the length nudge alone.
      { name: "not the writer's phase", limits: { modelConfig: heavy } },
      { name: "thinking off", limits: { lengthRetry: true, modelConfig: { thinking: "disabled", maxOutputTokens: 16_384 } } },
      { name: "priced", limits: { priced: true, ...writer } },
      // Zero-fee in this fixture, so only the shape keeps these out.
      { name: "OpenAI chat shape", limits: { lengthRetry: true, modelConfig: { ...heavy, api: "openai" } } },
      { name: "Responses shape", limits: { lengthRetry: true, modelConfig: { ...heavy, api: "openai_responses" } } },
      { name: "Anthropic shape", limits: { lengthRetry: true, modelConfig: { thinking: "medium", maxOutputTokens: 16_384, api: "anthropic_messages" } } },
    ];
    for (const item of cases) {
      const g = fixture([cut, write, finish], { maxModelCalls: 6, ...item.limits });
      expect(await new GeneralAgentRunner(g.options).run(), item.name).toMatchObject({ status: "completed", modelCalls: 3 });
      expect(g.overrides, item.name).toEqual(Array.from({ length: 3 }, () => ({ trailingTurnMessage: true })));
      expect(eventsOf(g, "nudge"), item.name).toEqual([expect.objectContaining({ kind: "length" })]);
      expect(eventsOf(g, "model_finished").some(event => event.lengthRetry !== undefined), item.name).toBe(false);
    }
  });

  it("hands a retry answered without exactly one tool call to the no-action nudge, after which a cut gets its own retry again", async () => {
    for (const reply of ["text", "multi"] as const) {
      const f = fixture([cut, { ...write, reply }, cut, write, finish], { maxModelCalls: 8, ...writer });
      expect(await new GeneralAgentRunner(f.options).run(), reply).toMatchObject({ status: "completed", modelCalls: 5 });
      expect(f.overrides.map(thinkingOf), reply).toEqual([undefined, "disabled", undefined, "disabled", undefined]);
      const finished = eventsOf(f, "model_finished");
      expect(finished.map(event => event.lengthRetry), reply).toEqual(["thinking_off", undefined, "thinking_off", undefined, undefined]);
      expect(eventsOf(f, "nudge"), reply).toEqual([expect.objectContaining({ kind: "no_action", operationId: finished[1]!.operationId,
        message: reply === "text" ? expect.stringContaining("No tool was called") : expect.stringContaining("More than one tool call") })]);
      // The retry's reply and its nudge enter the conversation; neither cut does.
      expect(f.requests[2]!.filter(message => message.role === "assistant").map(message => message.content), reply)
        .toEqual([reply === "text" ? "I will write the result now." : "[reply not executed]"]);
      expect(f.requests[3]!.slice(0, -1), reply).toEqual(f.requests[2]!.slice(0, -1));
      expect(f.commands.filter(command => command === "write result"), reply).toHaveLength(1);
    }
  });

  it("falls back on resume when the retry's one attempt failed before any reply or at the fee settlement, never sending it again, with the cut counted once", async () => {
    // Neither failure is a refused reply, so the run ends resumable as a failed call does. The resumed run records the failed retry and
    // the cut's nudge before its first call, which is arm A's call after that cut. Counted once, the cut leaves the next cut in the second
    // script its own retry; counted twice, the resumed run would stop at that cut instead.
    for (const failure of [timedOut, unsettled]) for (const next of ["answered", "cut"] as const) {
      const name = `${failure.code}, next call ${next}`;
      const script = next === "answered" ? [cut, { ...write, failure }, write, finish] : [cut, { ...write, failure }, cut, write, finish];
      const armA = fixture([cut, write, finish], { maxModelCalls: 8, modelConfig: heavy });
      expect(await new GeneralAgentRunner(armA.options).run(), name).toMatchObject({ status: "completed", modelCalls: 3 });
      const f = fixture(script, { maxModelCalls: 8, ...writer });
      expect(await new GeneralAgentRunner(f.options).run(), name).toMatchObject({ status: "incomplete", reason: "model_unavailable", modelCalls: 2 });
      const [cutId, retryId] = eventsOf(f, "model_started").map(event => event.operationId);
      expect(eventsOf(f, "model_request_failed"), name).toEqual([expect.objectContaining({ operationId: retryId, reason: "model_unavailable", dispatched: true })]);
      expect(eventsOf(f, "length_retry_failed"), name).toEqual([]);
      expect(eventsOf(f, "nudge"), name).toEqual([]);
      const reopened = new Database(f.dbPath); cleanup.push(() => reopened.close());
      expect(await new GeneralAgentRunner({ ...f.options, store: new PrivateAgentStore(reopened) }).run(), name)
        .toMatchObject({ status: "completed", reason: "critical_checks_passed", modelCalls: script.length });
      // The failed attempt is the cut's only retry, and counts as a call; a later cut has its own.
      const later = next === "cut" ? eventsOf(f, "model_finished")[1]!.operationId : undefined;
      expect(eventsOf(f, "model_started").map(event => event.retryOf), name).toEqual(next === "answered" ? [undefined, cutId, undefined, undefined] : [undefined, cutId, undefined, later, undefined]);
      expect(f.overrides.map(thinkingOf), name).toEqual(next === "answered" ? [undefined, "disabled", undefined, undefined] : [undefined, "disabled", undefined, "disabled", undefined]);
      // Recorded by the resumed run, the failed retry has no sub-code; the cut's nudge is arm A's.
      const failed = eventsOf(f, "length_retry_failed");
      expect(failed, name).toEqual([expect.objectContaining({ operationId: retryId, retryOf: cutId })]);
      expect(failed[0], name).not.toHaveProperty("subcode");
      expect(eventsOf(f, "nudge").map(({ operationId, kind, message }) => ({ operationId, kind, message })), name)
        .toEqual([{ operationId: cutId, kind: "length", message: eventsOf(armA, "nudge")[0]!.message }]);
      expect(f.options.store.events(f.options.jobId).map(event => String(event.type)).filter(type => ["model_request_failed", "run_ended", "length_retry_failed", "nudge"].includes(type)), name)
        .toEqual(["model_request_failed", "run_ended", "length_retry_failed", "nudge", "run_ended"]);
      // The resumed run's first call is arm A's call after the cut, but for the turn's guidance and budget.
      expect(f.requests[2]!.slice(0, -1), name).toEqual(armA.requests[1]!.slice(0, -1));
      expect(f.commands.filter(command => command === "write result"), name).toHaveLength(1);
    }
  });

  it("falls back to the nudge the cut would have had when the host refuses the retry's reply, and the run goes on as arm A's does", async () => {
    // Both forms of a cut: while reasoning (no text, no tool call), and in its output (a dropped tool call). The cut is the second call,
    // so its reply and nudge must enter the conversation after the first call's action and result, where arm A has them.
    const [first] = lines(1);
    for (const form of [cut, { ...write, reply: "length", outputTokens: 16_384 }] as Action[]) {
      const name = String(form.reply);
      // Arm A of the trial: the same writer without the retry.
      const armA = fixture([first!, form, write, finish], { maxModelCalls: 6, modelConfig: heavy });
      expect(await new GeneralAgentRunner(armA.options).run(), name).toMatchObject({ status: "completed", modelCalls: 4 });
      const f = fixture([first!, form, { ...write, failure: refused }, write, finish], { maxModelCalls: 6, ...writer });
      expect(await new GeneralAgentRunner(f.options).run(), name).toMatchObject({ status: "completed", reason: "critical_checks_passed", modelCalls: 5 });
      expect(f.overrides.map(thinkingOf), name).toEqual([undefined, undefined, "disabled", undefined, undefined]);
      const [, cutId, retryId] = eventsOf(f, "model_started").map(event => event.operationId);
      expect(eventsOf(f, "model_request_failed"), name).toEqual([expect.objectContaining({ operationId: retryId, reason: "model_unavailable", dispatched: true })]);
      expect(eventsOf(f, "length_retry_failed"), name).toEqual([expect.objectContaining({ operationId: retryId, retryOf: cutId, subcode: "flash_next_reply_invalid" })]);
      // Arm A's nudge for the cut, under the cut's operation, after the failed retry.
      const nudges = eventsOf(f, "nudge");
      expect(nudges.map(({ kind, message }) => ({ kind, message })), name).toEqual(eventsOf(armA, "nudge").map(({ kind, message }) => ({ kind, message })));
      expect(nudges.map(event => event.operationId), name).toEqual([cutId]);
      expect(nudges[0]!.message, name).toBe(lengthFeedback(16_384, form.reply === "cut" ? "reasoning" : "output"));
      expect(f.options.store.events(f.options.jobId).map(event => event.type).filter(type => ["model_request_failed", "length_retry_failed", "nudge"].includes(String(type))), name)
        .toEqual(["model_request_failed", "length_retry_failed", "nudge"]);
      // The next call sends arm A's call after the cut, but for the turn's guidance and budget, and the run then acts as arm A's.
      expect(f.requests[3]!.slice(0, -1), name).toEqual(armA.requests[2]!.slice(0, -1));
      expect(f.commands, name).toEqual(armA.commands);
      expect(f.options.store.dispatches(f.options.jobId).map(row => row.status), name).toEqual(["settled", "settled", "failed", "settled", "settled"]);
    }
  });

  it("never sends a retry again on resume once it fell back, and a resumed run ends where a continuous run ends", async () => {
    // In the second script the call after the fallback is cut again: that cut gets its own retry, which is cut too, so the run stops at
    // its third cut in a row. The cut whose retry fell back counts once; counted twice on resume, the run would stop a call earlier.
    for (const [script, reason] of [[[cut, { ...write, failure: refused }, write, finish], "critical_checks_passed"], [[cut, { ...write, failure: refused }, cut, cut, write], "model_output_incomplete"]] as const) {
      const continuous = fixture([...script], { maxModelCalls: 8, ...writer });
      const expected = await new GeneralAgentRunner(continuous.options).run();
      expect(expected).toMatchObject({ reason, modelCalls: 4 });
      for (const pauseAt of [2, 3]) {
        const name = `${script.length} steps, paused after call ${pauseAt}`;
        const f = fixture([...script], { maxModelCalls: 8, ...writer });
        const first = new GeneralAgentRunner(f.options);
        f.afterResponse(count => { if (count === pauseAt) first.pause(); });
        expect(await first.run(), name).toMatchObject({ status: "paused", modelCalls: pauseAt });
        const reopened = new Database(f.dbPath); cleanup.push(() => reopened.close());
        const resumed = await new GeneralAgentRunner({ ...f.options, store: new PrivateAgentStore(reopened) }).run();
        expect(resumed, name).toMatchObject({ status: expected.status, reason: expected.reason, modelCalls: expected.modelCalls });
        expect(f.overrides.map(thinkingOf), name).toEqual(continuous.overrides.map(thinkingOf));
        const cutId = eventsOf(f, "model_started")[0]!.operationId;
        expect(eventsOf(f, "model_started").filter(event => event.retryOf === cutId), name).toHaveLength(1);
        // Every call sends the continuous run's call, but for the turn's guidance and budget.
        expect(f.requests.map(request => request.slice(0, -1)), name).toEqual(continuous.requests.map(request => request.slice(0, -1)));
      }
    }
  });

  it("puts the cut reply and its nudge ahead of a steer given before a retry that then falls back, where arm A has them, live and after a resume", async () => {
    const steer = "Write the result with one short command.";
    // Arm A records the cut's nudge at once, so a steer given while paused after the cut follows both.
    const armA = fixture([cut, write, finish], { maxModelCalls: 8, modelConfig: heavy });
    const pausedA = new GeneralAgentRunner(armA.options);
    armA.afterResponse(count => { if (count === 1) pausedA.pause(); });
    expect(await pausedA.run()).toMatchObject({ status: "paused" });
    new GeneralAgentRunner(armA.options).steer(steer);
    expect(await new GeneralAgentRunner(armA.options).run()).toMatchObject({ status: "completed", modelCalls: 3 });
    for (const pauseAfterFallback of [false, true]) {
      const name = pauseAfterFallback ? "resumed" : "live";
      const f = fixture([cut, { ...write, failure: refused }, write, finish], { maxModelCalls: 8, ...writer });
      const first = new GeneralAgentRunner(f.options);
      f.afterResponse(count => { if (count === 1) first.pause(); });
      expect(await first.run(), name).toMatchObject({ status: "paused" });
      new GeneralAgentRunner(f.options).steer(steer);
      const second = new GeneralAgentRunner(f.options);
      f.afterResponse(count => { if (count === 2 && pauseAfterFallback) second.pause(); });
      expect(await second.run(), name).toMatchObject(pauseAfterFallback ? { status: "paused", modelCalls: 2 } : { status: "completed", modelCalls: 4 });
      if (pauseAfterFallback) expect(await new GeneralAgentRunner(f.options).run(), name).toMatchObject({ status: "completed", modelCalls: 4 });
      // The retry's request is the cut call's conversation and the steer; the call after the fallback puts the cut reply and its nudge
      // before the steer, as arm A's call after the steer does.
      const added = (index: number) => f.requests[index]!.slice(f.requests[0]!.length - 1, -1);
      expect(added(1), name).toEqual([{ role: "user", content: steer }]);
      expect(added(2), name).toEqual([{ role: "assistant", content: "[reply not executed]" }, { role: "user", content: lengthFeedback(16_384, "reasoning") },
        { role: "user", content: steer }]);
      expect(f.requests[2]!.slice(0, -1), name).toEqual(armA.requests[1]!.slice(0, -1));
    }
  });

  it("leaves arm A, the writer without the retry, on main's path when a reply after a cut is refused: the run ends resumable and the call is sent again", async () => {
    const f = fixture([cut, { ...write, failure: refused }, write, finish], { maxModelCalls: 8, modelConfig: heavy });
    expect(await new GeneralAgentRunner(f.options).run()).toMatchObject({ status: "incomplete", reason: "model_unavailable", modelCalls: 2 });
    expect(eventsOf(f, "length_retry_failed")).toEqual([]);
    const reopened = new Database(f.dbPath); cleanup.push(() => reopened.close());
    expect(await new GeneralAgentRunner({ ...f.options, store: new PrivateAgentStore(reopened) }).run()).toMatchObject({ status: "completed", modelCalls: 4 });
    expect(f.overrides.some(thinkingOf)).toBe(false);
    expect(eventsOf(f, "model_started").some(event => event.retryOf !== undefined || event.thinking !== undefined)).toBe(false);
    expect(eventsOf(f, "model_finished").some(event => event.lengthRetry !== undefined)).toBe(false);
    expect(eventsOf(f, "nudge")).toEqual([expect.objectContaining({ kind: "length", operationId: eventsOf(f, "model_finished")[0]!.operationId })]);
    expect(eventsOf(f, "length_retry_failed")).toEqual([]);
    // The refused call and the one the resumed run sends hold the same conversation: the cut reply and its nudge.
    expect(f.requests[2]!.slice(0, -1)).toEqual(f.requests[1]!.slice(0, -1));
  });

  it("falls back when the real broker refuses the retry's reply, and on resume when the retry's connection was cut before any reply", async () => {
    const thinkingOff = (bodies: Record<string, unknown>[]) => bodies.map(body => (body.chat_template_kwargs as { enable_thinking?: boolean } | undefined)?.enable_thinking);
    // A reply that is not JSON fails the reply decoder: the row resolves `failed` with sub-code `other`, and the cut takes its nudge.
    const f = await loopbackFixture([cut, write, finish], { maxModelCalls: 6, ...writer });
    f.hooks.onRequest = index => index === 1 ? "invalid" : undefined;
    expect(await new GeneralAgentRunner(f.options).run()).toMatchObject({ status: "completed", reason: "critical_checks_passed", modelCalls: 4 });
    expect(f.rows()).toEqual([["settled", undefined], ["failed", "response_or_usage_invalid"], ["settled", undefined], ["settled", undefined]]);
    expect(eventsOf(f, "length_retry_failed")).toEqual([expect.objectContaining({ subcode: "other" })]);
    expect(eventsOf(f, "nudge")).toEqual([expect.objectContaining({ kind: "length", message: lengthFeedback(16_384, "reasoning") })]);
    expect(thinkingOff(f.bodies)).toEqual([undefined, false, undefined, undefined]);
    // A connection cut after the request arrived fails the retry before any reply: the run ends resumable, as a failed call does, and
    // the resumed run falls back before its first call instead of sending the retry again.
    const g = await loopbackFixture([cut, write, finish], { maxModelCalls: 6, ...writer });
    g.hooks.onRequest = index => index === 1 ? "cut" : undefined;
    expect(await new GeneralAgentRunner(g.options).run()).toMatchObject({ status: "incomplete", reason: "model_unavailable", modelCalls: 2 });
    expect(eventsOf(g, "length_retry_failed")).toEqual([]);
    expect(await new GeneralAgentRunner(g.options).run()).toMatchObject({ status: "completed", reason: "critical_checks_passed", modelCalls: 4 });
    expect(g.rows()).toEqual([["settled", undefined], ["failed", "upstream_closed"], ["settled", undefined], ["settled", undefined]]);
    expect(eventsOf(g, "length_retry_failed")).toHaveLength(1);
    expect(eventsOf(g, "length_retry_failed")[0]).not.toHaveProperty("subcode");
    expect(eventsOf(g, "nudge")).toEqual([expect.objectContaining({ kind: "length", message: lengthFeedback(16_384, "reasoning") })]);
    expect(thinkingOff(g.bodies)).toEqual([undefined, false, undefined, undefined]);
  });

  it("sends a retry the broker stopped before dispatch on resume: a pause that stops it there leaves it pending, with nothing to fall back from", async () => {
    const f = fixture([cut, write, finish], { maxModelCalls: 8, ...writer });
    const runner = new GeneralAgentRunner(f.options);
    f.afterResponse(count => { if (count === 1) f.complete.mockImplementationOnce(async () => { runner.pause(); throw new BrokerError("request_cancelled"); }); });
    expect(await runner.run()).toMatchObject({ status: "paused", reason: "checkpoint_saved", modelCalls: 2 });
    expect(f.options.store.dispatches(f.options.jobId)).toHaveLength(1);
    expect(await new GeneralAgentRunner(f.options).run()).toMatchObject({ status: "completed", reason: "critical_checks_passed", modelCalls: 4 });
    const cutId = eventsOf(f, "model_finished")[0]!.operationId;
    expect(eventsOf(f, "model_started").map(event => event.retryOf)).toEqual([undefined, cutId, cutId, undefined]);
    expect(f.overrides.map(thinkingOf)).toEqual([undefined, "disabled", undefined]);
    expect(eventsOf(f, "length_retry_failed")).toEqual([]);
    expect(eventsOf(f, "nudge")).toEqual([]);
    // The retry that was sent repeats the cut call's conversation.
    expect(f.requests[1]!.slice(0, -1)).toEqual(f.requests[0]!.slice(0, -1));
  });

  it("records a fallback that a store failure interrupted once, on resume, and never sends the retry again", async () => {
    // The run ends with the cut's nudge, or with both of the fallback's events, missing. The resumed run records what is missing before
    // its first call, puts the cut reply and its nudge where the cut stood (after the first call's action and result), and goes on as the
    // continuous run did.
    const script = [...lines(1), cut, { ...write, failure: refused }, write, finish];
    const continuous = fixture(script, { maxModelCalls: 8, ...writer });
    expect(await new GeneralAgentRunner(continuous.options).run()).toMatchObject({ status: "completed", reason: "critical_checks_passed", modelCalls: 5 });
    for (const failing of ["length_retry_failed", "nudge"]) {
      const f = fixture(script, { maxModelCalls: 8, ...writer });
      const store = f.options.store, append = store.append.bind(store);
      let failed = false;
      const spy = vi.spyOn(store, "append").mockImplementation((jobId, event) => {
        if (!failed && event.type === failing) { failed = true; throw new Error("store_unavailable"); }
        return append(jobId, event);
      });
      expect(await new GeneralAgentRunner(f.options).run(), failing).toMatchObject({ status: "incomplete", reason: "runtime_failure_progress_preserved", modelCalls: 3 });
      spy.mockRestore();
      expect(eventsOf(f, "nudge"), failing).toEqual([]);
      expect(await new GeneralAgentRunner(f.options).run(), failing).toMatchObject({ status: "completed", reason: "critical_checks_passed", modelCalls: 5 });
      const [, cutId, retryId] = eventsOf(f, "model_started").map(event => event.operationId);
      expect(eventsOf(f, "model_started").filter(event => event.retryOf !== undefined), failing).toHaveLength(1);
      // The live run's own record keeps its sub-code; one the resumed run records has none.
      expect(eventsOf(f, "length_retry_failed"), failing).toEqual([expect.objectContaining({ operationId: retryId, retryOf: cutId })]);
      expect(eventsOf(f, "length_retry_failed")[0]!.subcode, failing).toBe(failing === "nudge" ? "flash_next_reply_invalid" : undefined);
      expect(eventsOf(f, "nudge"), failing).toEqual([expect.objectContaining({ operationId: cutId, kind: "length" })]);
      expect(f.overrides.map(thinkingOf), failing).toEqual(continuous.overrides.map(thinkingOf));
      expect(f.requests.map(request => request.slice(0, -1)), failing).toEqual(continuous.requests.map(request => request.slice(0, -1)));
    }
  });

  it("falls back on the last call or request the allowance holds, and the run then ends at its allowance", async () => {
    const { modelCalls, toolCalls, elapsedMs, sessionRequests } = GENERAL_TASK_BUDGETS.heavy;
    // Heavy's 80th call is the refused retry: the loop exits to the allowance's own validation, and the nudge is never sent.
    const f = fixture([...lines(78), cut, { ...lines(1)[0]!, failure: refused }], { maxModelCalls: modelCalls, maxToolCalls: toolCalls, maxElapsedMs: elapsedMs, maxRequests: sessionRequests, ...writer });
    expect(await new GeneralAgentRunner(f.options).run()).toMatchObject({ status: "completed", reason: "critical_checks_passed_at_allowance", modelCalls: 80 });
    expect(f.complete).toHaveBeenCalledTimes(80);
    const cutId = eventsOf(f, "model_finished")[78]!.operationId;
    expect(eventsOf(f, "length_retry_failed")).toEqual([expect.objectContaining({ retryOf: cutId })]);
    expect(eventsOf(f, "nudge")).toEqual([expect.objectContaining({ operationId: cutId, kind: "length" })]);
    // The refused retry spent the shared request allowance's last request: the run ends there, with the fallback recorded.
    const g = fixture([cut, { ...write, failure: refused }, write, finish], { maxModelCalls: 6, maxRequests: 2, ...writer });
    expect(await new GeneralAgentRunner(g.options).run()).toMatchObject({ status: "incomplete", reason: "bounded_allowance_exhausted", modelCalls: 2 });
    expect(eventsOf(g, "length_retry_failed")).toHaveLength(1);
    expect(eventsOf(g, "nudge")).toEqual([expect.objectContaining({ kind: "length" })]);
  });

  it("records the fallback when the deadline passes or a cancel comes during a refused retry, then ends the run as cancelled", async () => {
    for (const mode of ["deadline", "cancel"] as const) {
      const f = fixture([cut, { ...write, failure: refused }, write, finish], { maxModelCalls: 6, maxElapsedMs: 600_000, ...writer });
      f.afterResponse(count => { if (count === 2) { if (mode === "deadline") f.advance(600_000); else f.options.broker.cancelJob(f.options.jobId); } });
      expect(await new GeneralAgentRunner(f.options).run(), mode).toMatchObject({ status: "incomplete", reason: "cancelled_or_deadline", modelCalls: 2 });
      expect(f.complete, mode).toHaveBeenCalledTimes(2);
      expect(eventsOf(f, "length_retry_failed"), mode).toHaveLength(1);
      expect(eventsOf(f, "nudge"), mode).toEqual([expect.objectContaining({ kind: "length" })]);
    }
  });

  it("puts a steer given while paused between a cut and its retry into the retry's request, after the cut call's conversation", async () => {
    const f = fixture([cut, write, finish], { maxModelCalls: 8, ...writer });
    const first = new GeneralAgentRunner(f.options);
    f.afterResponse(count => { if (count === 1) first.pause(); });
    expect(await first.run()).toMatchObject({ status: "paused" });
    const steer = "Write the result with one short command.";
    new GeneralAgentRunner(f.options).steer(steer);
    expect(await new GeneralAgentRunner(f.options).run()).toMatchObject({ status: "completed", modelCalls: 3 });
    expect(f.overrides.map(thinkingOf)).toEqual([undefined, "disabled", undefined]);
    expect(eventsOf(f, "model_started")[1]).toMatchObject({ thinking: "disabled", retryOf: eventsOf(f, "model_finished")[0]!.operationId });
    // The retry's request is the cut call's conversation, then the steer, then the turn's guidance and budget; the cut reply stays out.
    expect(f.requests[1]!.slice(0, -2)).toEqual(f.requests[0]!.slice(0, -1));
    expect(f.requests[1]!.at(-2)).toEqual({ role: "user", content: steer });
    expect(f.requests[1]!.some(message => message.role === "assistant")).toBe(false);
  });

  it("spends one call of Heavy's 80-call allowance: a cut at call 79 is retried as call 80, and a cut at call 80 takes the existing path", async () => {
    const { modelCalls, toolCalls, elapsedMs, sessionRequests } = GENERAL_TASK_BUDGETS.heavy;
    const limits = { maxModelCalls: modelCalls, maxToolCalls: toolCalls, maxElapsedMs: elapsedMs, maxRequests: sessionRequests, ...writer };
    expect(modelCalls).toBe(80);
    const f = fixture([...lines(78), cut, ...lines(1)], limits);
    expect(await new GeneralAgentRunner(f.options).run()).toMatchObject({ status: "completed", reason: "critical_checks_passed_at_allowance", modelCalls: 80 });
    expect(f.overrides.map(thinkingOf).filter(Boolean)).toEqual(["disabled"]);
    expect(thinkingOf(f.overrides[79])).toBe("disabled");
    expect([78, 79].map(index => budget(f.requests[index]!).remainingModelCalls)).toEqual([2, 1]);
    const g = fixture([...lines(79), cut], limits);
    expect(await new GeneralAgentRunner(g.options).run()).toMatchObject({ status: "completed", reason: "critical_checks_passed_at_allowance", modelCalls: 80 });
    expect(g.complete).toHaveBeenCalledTimes(80);
    expect(g.overrides.some(thinkingOf)).toBe(false);
    expect(eventsOf(g, "nudge")).toEqual([expect.objectContaining({ kind: "length" })]);
    expect(eventsOf(g, "model_finished").some(event => event.lengthRetry !== undefined)).toBe(false);
  });

  it("takes the existing path when the cut call spent the shared request allowance", async () => {
    const f = fixture([cut, write, finish], { maxModelCalls: 6, maxRequests: 1, ...writer });
    expect(await new GeneralAgentRunner(f.options).run()).toMatchObject({ status: "incomplete", reason: "bounded_allowance_exhausted", modelCalls: 1 });
    expect(eventsOf(f, "nudge")).toEqual([expect.objectContaining({ kind: "length" })]);
    expect(eventsOf(f, "model_finished")[0]).not.toHaveProperty("lengthRetry");
  });

  it("runs the retry on the same 90-minute clock: its budget shows the time the cut call took, and a deadline during the cut leaves no retry", async () => {
    const { elapsedMs } = GENERAL_TASK_BUDGETS.heavy;
    expect(elapsedMs).toBe(5_400_000);
    const f = fixture([cut, write, finish], { maxModelCalls: 6, maxElapsedMs: elapsedMs, ...writer });
    f.afterResponse(count => { if (count === 1) f.advance(600_000); });
    expect(await new GeneralAgentRunner(f.options).run()).toMatchObject({ status: "completed", modelCalls: 3 });
    const [first, retry, third] = [0, 1, 2].map(index => budget(f.requests[index]!).remainingActiveMs as number);
    // The cut call's 100 ms in the fixture, and the ten minutes it took in this test.
    expect(first! - retry!).toBe(600_100);
    expect(third!).toBeLessThan(retry!);
    const g = fixture([cut, write, finish], { maxModelCalls: 6, maxElapsedMs: elapsedMs, ...writer });
    g.afterResponse(count => { if (count === 1) g.advance(elapsedMs); });
    expect(await new GeneralAgentRunner(g.options).run()).toMatchObject({ status: "incomplete", reason: "cancelled_or_deadline", modelCalls: 1 });
    expect(g.complete).toHaveBeenCalledTimes(1);
    expect(eventsOf(g, "model_finished")[0]).not.toHaveProperty("lengthRetry");
    expect(eventsOf(g, "model_action_not_started")).toEqual([expect.objectContaining({ reason: "cancelled_or_deadline" })]);
  });

  it("leaves the retry pending across a pause and SQLite reopening, so a resumed run ends where a continuous run would", async () => {
    for (const script of [[cut, write, finish], [cut, cut, cut, write]]) {
      const continuous = fixture(script, { maxModelCalls: 8, ...writer });
      const expected = await new GeneralAgentRunner(continuous.options).run();
      for (const pauseAt of [1, 2]) {
        const name = `${script.length} steps, paused after call ${pauseAt}`;
        const f = fixture(script, { maxModelCalls: 8, ...writer });
        const first = new GeneralAgentRunner(f.options);
        f.afterResponse(count => { if (count === pauseAt) first.pause(); });
        expect(await first.run(), name).toMatchObject({ status: "paused" });
        const reopened = new Database(f.dbPath); cleanup.push(() => reopened.close());
        const resumed = await new GeneralAgentRunner({ ...f.options, store: new PrivateAgentStore(reopened) }).run();
        expect(resumed, name).toMatchObject({ status: expected.status, reason: expected.reason, modelCalls: expected.modelCalls });
        expect(f.overrides.map(thinkingOf), name).toEqual(continuous.overrides.map(thinkingOf));
        // A resumed retry repeats the cut call's conversation exactly as the continuous run's retry did.
        expect(f.requests[1]!.slice(0, -1), name).toEqual(continuous.requests[1]!.slice(0, -1));
      }
    }
  });

  it("sends the retry as Heavy's thinking-off body at the same per-reply cap, and records every call's reasoning tokens", async () => {
    const f = fixture([], { maxModelCalls: 6, ...writer });
    const bodies = wireReplies(f, [{ action: write, cut: true, completionTokens: 16_384, reasoningTokens: 16_384 },
      { action: write, completionTokens: 40, reasoningTokens: 0 }, { action: finish, completionTokens: 900, reasoningTokens: 850 }]);
    expect(await new GeneralAgentRunner(f.options).run()).toMatchObject({ status: "completed", modelCalls: 3 });
    const [first, retry, third] = bodies;
    expect(first).toMatchObject({ max_tokens: 16_384, reasoning_effort: "medium", temperature: 1, top_p: 0.95, top_k: 20 });
    expect(third).toMatchObject({ max_tokens: 16_384, reasoning_effort: "medium", temperature: 1, top_p: 0.95, top_k: 20 });
    // The owned server's thinking-off body, as the standard profile sends it: no effort and no sampling fields, so the server's defaults.
    expect(retry).toMatchObject({ max_tokens: 16_384, chat_template_kwargs: { enable_thinking: false } });
    for (const key of ["reasoning_effort", "temperature", "top_p", "top_k"]) expect(retry).not.toHaveProperty(key);
    expect(first).not.toHaveProperty("chat_template_kwargs");
    // Everything else is the cut call's body but the trailing turn message (guidance and budget).
    const rest = ({ messages, reasoning_effort: _effort, temperature: _t, top_p: _p, top_k: _k, chat_template_kwargs: _kwargs, ...other }: Record<string, unknown>) =>
      ({ ...other, messages: (messages as unknown[]).slice(0, -1) });
    expect(rest(retry!)).toEqual(rest(first!));
    expect(eventsOf(f, "model_finished").map(event => event.usage)).toEqual([
      { inputTokens: 100, outputTokens: 16_384, totalTokens: 16_484, cacheReadTokens: 0, cacheWriteTokens: 0, thinkingTokens: 16_384 },
      { inputTokens: 100, outputTokens: 40, totalTokens: 140, cacheReadTokens: 0, cacheWriteTokens: 0, thinkingTokens: 0 },
      { inputTokens: 100, outputTokens: 900, totalTokens: 1000, cacheReadTokens: 0, cacheWriteTokens: 0, thinkingTokens: 850 }]);
  });

  // Binding moves the writer's protocol identity, which a recorded run is checked against on resume. Every other loop keeps its identity:
  // the identity golden and prompt layout pins, taken without the option, are main's.
  it("binds the retry policy into the writer's prompt protocol on both layouts, and leaves every other loop's protocol as it was", () => {
    const f = fixture([], { ...writer }), g = fixture([], { modelConfig: heavy });
    expect(LENGTH_RETRY_POLICY).toEqual({ version: 1, retries: 1, thinking: "disabled", models: "vllm_thinking_on_zero_risk", fallback: "length_nudge" });
    expect(Object.isFrozen(LENGTH_RETRY_POLICY)).toBe(true);
    const { lengthRetry: _retry, ...withoutRetry } = f.options;
    for (const layout of [1, 2] as const) {
      type Protocol = Record<string, unknown> & { nudges: Record<string, unknown> };
      const writerProtocol = promptProtocol(f.options, layout), otherProtocol = promptProtocol(withoutRetry, layout);
      const other = otherProtocol.protocol as Protocol;
      expect(other.nudges).not.toHaveProperty("lengthRetry");
      expect((promptProtocol(g.options, layout).protocol as Protocol).nudges).not.toHaveProperty("lengthRetry");
      // The writer's protocol is the same loop's protocol plus the bound policy, and nothing else.
      expect(writerProtocol.protocol).toEqual({ ...other, nudges: { ...other.nudges, lengthRetry: LENGTH_RETRY_POLICY } });
      expect(writerProtocol.prompt).toBe(otherProtocol.prompt);
      expect(writerProtocol.promptProtocolSha256).not.toBe(otherProtocol.promptProtocolSha256);
      expect(writerProtocol.identity).not.toBe(otherProtocol.identity);
    }
  });
});

describe("general runner stop on a repeated rejection (the harness review's B3, second lever)", () => {
  // The writer's phase, the one the session sets the stop for.
  const writer = { repeatedRejectionStop: true, maxModelCalls: 8, maxToolCalls: 8 };
  const replace = (old: string): Action => ({ name: "str_replace", arguments: JSON.stringify({ path: "output.txt", old, new: "replaced" }) });
  const absent = replace("text the draft does not hold");
  const draft = (text: string, path = "output.txt"): Action => ({ name: "write_file", arguments: JSON.stringify({ path, content: text }) });
  const countsOf = (f: ReturnType<typeof fixture>) => eventsOf(f, "tool_finished").map(event => (event.repeatedRejection as { count?: number } | undefined)?.count);
  const noticeIn = (messages: GeneralMessage[]) => messages.filter(message => message.role === "user" && message.content?.includes('"hostNotice":"repeated_rejection"'));

  it("warns once at the second identical rejection on an unchanged draft and stops the loop at the third", async () => {
    const f = fixture([write, finish, finish, finish, write, finish], { ...writer, checkExitCode: 1 });
    expect(await new GeneralAgentRunner(f.options).run()).toMatchObject({ status: "incomplete", reason: REPEATED_REJECTION_STOP, modelCalls: 4 });
    expect(f.requests).toHaveLength(4);
    expect(countsOf(f)).toEqual([undefined, undefined, 2, 3]);
    // Each failed finish closes its container and is checked in a verifier of its own; the stop ends the loop before its body would create
    // the next container.
    expect(f.create).toHaveBeenCalledTimes(6);
    const finished = eventsOf(f, "tool_finished"), checkpoints = eventsOf(f, "checkpoint");
    expect(finished[2]!.repeatedRejection).toEqual({ version: 1, count: 2, tool: "finish", codes: ["fixture_check_failed"], fields: [],
      rejectionSha256: (finished[3]!.repeatedRejection as RepeatedRejection).rejectionSha256, draftSha256: draftSha256(checkpoints.at(-1)!.snapshot as WorkspaceSnapshot),
      toolCallIds: ["tool_1", "tool_2"] });
    expect(finished[3]!.repeatedRejection).toMatchObject({ count: 3, toolCallIds: ["tool_1", "tool_2", "tool_3"] });
    // The notice follows the second rejection's tool result, once: the request before it has none, and the stop sends nothing after it.
    const notice = repeatedRejectionNotice(finished[2]!)!;
    expect(f.requests.map(messages => noticeIn(messages).length)).toEqual([0, 0, 0, 1]);
    expect(f.requests[3]!.findIndex(message => message.content === notice)).toBe(f.requests[3]!.findIndex(message => message.role === "tool" && message.tool_call_id === "tool_2") + 1);
    expect(JSON.parse(notice)).toMatchObject({ hostNotice: "repeated_rejection", tool: "finish", sameAs: ["tool_1"], repeated: { codes: ["fixture_check_failed"], fields: [] } });
    // A failed finish already checked this draft, so the stop checks nothing more, as a spent allowance after a failed finish does not.
    expect(eventsOf(f, "host_validation_started")).toEqual([]);
    // A resumed run calls the model no more and ends the same way.
    const reopened = new Database(f.dbPath); cleanup.push(() => reopened.close());
    expect(await new GeneralAgentRunner({ ...f.options, store: new PrivateAgentStore(reopened) }).run()).toMatchObject({ status: "incomplete", reason: REPEATED_REJECTION_STOP, modelCalls: 4 });
    expect(f.requests).toHaveLength(4);
  });

  it("counts nothing across a changed draft, so a finish that keeps failing the same way while the draft changes runs on (the review's s12 caution)", async () => {
    for (const path of ["output.txt", "notes/scratch.md"]) {
      const f = fixture([write, finish, draft("draft 1", path), finish, draft("draft 2", path), finish, draft("draft 3", path), finish], { ...writer, checkExitCode: 1 });
      expect(await new GeneralAgentRunner(f.options).run(), path).toMatchObject({ status: "incomplete", reason: "bounded_allowance_exhausted", modelCalls: 8 });
      expect(countsOf(f).some(count => count !== undefined), path).toBe(false);
      expect(f.requests.some(messages => noticeIn(messages).length > 0), path).toBe(false);
      // The four rejections are byte-identical, so a stop on the rejection alone would have ended this run at its third.
      expect(new Set(eventsOf(f, "tool_finished").filter((_, index) => index % 2 === 1).map(event => event.output)).size, path).toBe(1);
    }
  });

  it("stops an edit the sandbox refuses three times with the same arguments, then checks the frozen draft once as at a spent allowance", async () => {
    const f = fixture([write, absent, absent, absent, finish], writer);
    expect(await new GeneralAgentRunner(f.options).run()).toMatchObject({ status: "completed", reason: "critical_checks_passed_at_allowance", modelCalls: 4 });
    expect(countsOf(f)).toEqual([undefined, undefined, 2, 3]);
    expect(eventsOf(f, "tool_finished")[3]!.repeatedRejection).toMatchObject({ tool: "str_replace", codes: ["occurrences_not_one"], fields: ["output.txt"] });
    expect(eventsOf(f, "host_validation_started")).toEqual([expect.objectContaining({ trigger: REPEATED_REJECTION_STOP })]);
    expect(eventsOf(f, "host_validation_finished")).toEqual([expect.objectContaining({ passed: true })]);
    // Where that check fails, the run ends with the stop's own reason, and a resumed run does not check again.
    const g = fixture([write, absent, absent, absent, finish], { ...writer, checkExitCode: 1 });
    expect(await new GeneralAgentRunner(g.options).run()).toMatchObject({ status: "incomplete", reason: REPEATED_REJECTION_STOP, modelCalls: 4 });
    expect(eventsOf(g, "host_validation_finished")).toEqual([expect.objectContaining({ passed: false, checks: [{ id: "fixture_check", passed: false }] })]);
    expect(await new GeneralAgentRunner(g.options).run()).toMatchObject({ reason: "host_validation_not_replayed", modelCalls: 4 });
    expect(eventsOf(g, "host_validation_started")).toHaveLength(1); expect(g.requests).toHaveLength(4);
  });

  it("ends with the stop's own reason where the check after the stop cannot capture the frozen draft or start its verifier", async () => {
    const validating = (f: ReturnType<typeof fixture>) => eventsOf(f, "host_validation_started").length > 0;
    const f = fixture([write, absent, absent, absent, finish], writer);
    f.beforeListFiles(() => { if (validating(f)) throw new SandboxError("unavailable"); });
    expect(await new GeneralAgentRunner(f.options).run()).toMatchObject({ status: "incomplete", reason: REPEATED_REJECTION_STOP, modelCalls: 4 });
    expect(eventsOf(f, "host_validation_finished")).toEqual([expect.objectContaining({ passed: false, checks: [], captureFailure: { code: "sandbox_unavailable" } })]);
    const g = fixture([write, absent, absent, absent, finish], writer);
    const create = g.create.getMockImplementation()!;
    g.create.mockImplementation(async input => { if (validating(g)) throw new SandboxError("unavailable"); return create(input); });
    expect(await new GeneralAgentRunner(g.options).run()).toMatchObject({ status: "incomplete", reason: REPEATED_REJECTION_STOP, modelCalls: 4 });
    expect(eventsOf(g, "host_validation_finished")).toEqual([expect.objectContaining({ passed: false, checks: [], verificationFailure: { code: "sandbox_unavailable" } })]);
    expect(f.requests).toHaveLength(4); expect(g.requests).toHaveLength(4);
  });

  it("counts only the same tool, input and output: another text to replace is another rejection, a reworded replacement is not", async () => {
    const f = fixture([write, replace("first absent"), replace("second absent"), replace("third absent"), replace("first absent"), finish], writer);
    expect(await new GeneralAgentRunner(f.options).run()).toMatchObject({ status: "completed", reason: "critical_checks_passed", modelCalls: 6 });
    expect(countsOf(f)).toEqual([undefined, undefined, undefined, undefined, 2, undefined]);
    expect(eventsOf(f, "tool_finished")[4]!.repeatedRejection).toMatchObject({ toolCallIds: ["tool_1", "tool_4"] });
    // The same absent text with another replacement each time, the last in another key order and spacing, is the same rejection.
    const reworded = (replacement: string): Action => ({ name: "str_replace", arguments: JSON.stringify({ path: "output.txt", old: "text the draft does not hold", new: replacement }) });
    const reordered: Action = { name: "str_replace", arguments: ' { "new": "three", "old": "text the draft does not hold", "path": "output.txt" } ' };
    const g = fixture([write, reworded("one"), reworded("two"), reordered, finish], writer);
    expect(await new GeneralAgentRunner(g.options).run()).toMatchObject({ status: "completed", reason: "critical_checks_passed_at_allowance", modelCalls: 4 });
    expect(countsOf(g)).toEqual([undefined, undefined, 2, 3]);
  });

  it("counts each rejection apart while the draft stays unchanged, so two that alternate still stop", async () => {
    const f = fixture([write, finish, absent, finish, absent, finish, write], { ...writer, checkExitCode: 1 });
    expect(await new GeneralAgentRunner(f.options).run()).toMatchObject({ status: "incomplete", reason: REPEATED_REJECTION_STOP, modelCalls: 6 });
    expect(countsOf(f)).toEqual([undefined, undefined, undefined, 2, 2, 3]);
    expect(eventsOf(f, "tool_finished").map(event => (event.repeatedRejection as RepeatedRejection | undefined)?.tool)).toEqual([undefined, undefined, undefined, "finish", "str_replace", "finish"]);
    expect(f.requests.map(messages => noticeIn(messages).length)).toEqual([0, 0, 0, 0, 1, 2]);
  });

  it("does not count a rejection whose workspace capture failed", async () => {
    const f = fixture([write, absent, absent, absent, absent, finish], writer);
    let failed = false;
    f.beforeListFiles(() => { if (!failed && f.commands.filter(command => command === "replace:output.txt").length === 2) { failed = true; throw new SandboxError("unusable"); } });
    expect(await new GeneralAgentRunner(f.options).run()).toMatchObject({ status: "completed", reason: "critical_checks_passed_at_allowance", modelCalls: 5 });
    expect(eventsOf(f, "tool_finished")[2]).toMatchObject({ captureFailure: { code: "sandbox_unusable" } });
    expect(countsOf(f)).toEqual([undefined, undefined, undefined, 2, 3]);
  });

  it("replays the notice in place after a pause and reopening, and the resumed run counts on to the stop", async () => {
    const f = fixture([write, finish, finish, finish, write], { ...writer, checkExitCode: 1 });
    const first = new GeneralAgentRunner(f.options);
    f.afterResponse(count => { if (count === 3) first.pause(); });
    expect(await first.run()).toMatchObject({ status: "paused", modelCalls: 3 });
    const reopened = new Database(f.dbPath); cleanup.push(() => reopened.close());
    expect(await new GeneralAgentRunner({ ...f.options, store: new PrivateAgentStore(reopened) }).run()).toMatchObject({ status: "incomplete", reason: REPEATED_REJECTION_STOP, modelCalls: 4 });
    expect(countsOf(f)).toEqual([undefined, undefined, 2, 3]);
    // The resumed request holds the recorded notice where the live run put it, right after the second rejection's result.
    const live = fixture([write, finish, finish, finish, write], { ...writer, checkExitCode: 1 });
    await new GeneralAgentRunner(live.options).run();
    expect(f.requests[3]!.map(message => message.role)).toEqual(live.requests[3]!.map(message => message.role));
    const at = f.requests[3]!.findIndex(message => noticeIn([message]).length > 0);
    expect(at).toBe(live.requests[3]!.findIndex(message => noticeIn([message]).length > 0));
    expect(f.requests[3]![at]).toEqual(live.requests[3]![at]);
  });

  it("finishes a stop that a pause interrupted with the host's one check, without another model call", async () => {
    const f = fixture([write, absent, absent, absent, finish], writer);
    const first = new GeneralAgentRunner(f.options);
    f.afterResponse(count => { if (count === 4) first.pause(); });
    expect(await first.run()).toMatchObject({ status: "paused", reason: "checkpoint_saved", modelCalls: 4 });
    expect(eventsOf(f, "host_validation_started")).toEqual([]);
    const reopened = new Database(f.dbPath); cleanup.push(() => reopened.close());
    expect(await new GeneralAgentRunner({ ...f.options, store: new PrivateAgentStore(reopened) }).run()).toMatchObject({ status: "completed", reason: "critical_checks_passed_at_allowance", modelCalls: 4 });
    expect(f.requests).toHaveLength(4);
    expect(eventsOf(f, "host_validation_started")).toEqual([expect.objectContaining({ trigger: REPEATED_REJECTION_STOP })]);
  });

  it("stops repeated argument refusals without checking the draft, as after any invalid action, and repeated failing claims checks after checking it", async () => {
    const invalid: Action = { name: "write_file", arguments: '{"path":"output.txt"}' };
    const f = fixture([write, invalid, invalid, invalid, finish], writer);
    expect(await new GeneralAgentRunner(f.options).run()).toMatchObject({ status: "incomplete", reason: REPEATED_REJECTION_STOP, modelCalls: 4 });
    expect(eventsOf(f, "tool_finished")[3]!.repeatedRejection).toMatchObject({ count: 3, tool: "write_file", codes: ["invalid_tool_arguments"], fields: ["write_file"] });
    expect(eventsOf(f, "host_validation_started")).toEqual([]);
    const failing = JSON.stringify({ passed: false, claims: [{ id: "C2", found: false, code: "quote_not_found", sentence: "SENTENCE-TEXT", quote: "QUOTE-TEXT" }],
      report: { citations: { missing: [], unknown: ["C40"] }, sections: { "Conflicting evidence": true, "Unanswered questions": false } } });
    const check: Action = { name: "check_claims", arguments: "{}" };
    const g = fixture([write, check, check, { ...check, arguments: "" }, finish], { ...writer, claimsLedger: true, claimsReply: () => ({ exitCode: 1, stdout: failing }) });
    expect(await new GeneralAgentRunner(g.options).run()).toMatchObject({ status: "incomplete", reason: REPEATED_REJECTION_STOP, modelCalls: 4 });
    // check_claims takes no arguments, so a call that carries none is the same rejection.
    expect(eventsOf(g, "tool_finished")[3]!.repeatedRejection).toMatchObject({ count: 3, tool: "check_claims",
      codes: ["check_claims_failed", "cited_without_claim", "missing_section", "quote_not_found"], fields: ["C2", "C40", "Unanswered questions"] });
    expect(eventsOf(g, "host_validation_finished")).toEqual([expect.objectContaining({ passed: false })]);
    expect(JSON.stringify(eventsOf(g, "tool_finished").map(event => event.repeatedRejection))).not.toMatch(/SENTENCE-TEXT|QUOTE-TEXT/u);
  });

  it("does not count a finish whose verifier could not run a check: the check is reported failed, but no verdict was reached", async () => {
    const f = fixture([write, finish, finish, finish, write, finish], writer);
    let faults = 0;
    f.afterExecute(command => { if (command.includes("python3 -I -c") && faults < 3) { faults++; throw new SandboxError("command_timeout"); } });
    expect(await new GeneralAgentRunner(f.options).run()).toMatchObject({ status: "completed", reason: "critical_checks_passed", modelCalls: 6 });
    const finished = eventsOf(f, "tool_finished");
    for (const index of [1, 2, 3]) {
      expect(JSON.parse(String(finished[index]!.output))).toEqual({ checks: [{ id: "fixture_check", passed: false }], complete: false, missingArtifacts: [] });
      expect(finished[index]!.checkFaults).toEqual(["fixture_check"]);
    }
    expect(countsOf(f).some(count => count !== undefined)).toBe(false);
    expect(finished[5]).not.toHaveProperty("checkFaults");
    // Between two real failures of the same check, the finishes the verifier could not check are skipped, live and in the history: the
    // second real failure is the first one's repeat.
    const g = fixture([write, finish, finish, finish, finish], { ...writer, maxModelCalls: 5, checkExitCode: 1 });
    let checks = 0;
    g.afterExecute(command => { if (command.includes("python3 -I -c") && [2, 3].includes(++checks)) throw new SandboxError("command_timeout"); });
    expect(await new GeneralAgentRunner(g.options).run()).toMatchObject({ status: "incomplete", reason: "bounded_allowance_exhausted", modelCalls: 5 });
    expect(eventsOf(g, "tool_finished").map(event => event.checkFaults)).toEqual([undefined, undefined, ["fixture_check"], ["fixture_check"], undefined]);
    expect(countsOf(g)).toEqual([undefined, undefined, undefined, undefined, 2]);
    expect((eventsOf(g, "tool_finished")[4]!.repeatedRejection as RepeatedRejection).toolCallIds).toEqual(["tool_1", "tool_4"]);
  });

  it("is not set off by host faults or failed commands, which the host or the execution-progress stop answer", async () => {
    const busy: Action = { name: "execute", arguments: '{"command":"throw sandbox busy"}' };
    const f = fixture([write, busy, busy, busy, finish], writer);
    expect(await new GeneralAgentRunner(f.options).run()).toMatchObject({ status: "completed", reason: "critical_checks_passed", modelCalls: 5 });
    expect(countsOf(f).some(count => count !== undefined)).toBe(false);
    const failed: Action = { name: "execute", arguments: '{"command":"fail same"}' };
    const g = fixture([failed, failed, failed, write, finish], writer);
    expect(await new GeneralAgentRunner(g.options).run()).toMatchObject({ status: "incomplete", reason: EXECUTION_PROGRESS_STOP, modelCalls: 3 });
    expect(countsOf(g).some(count => count !== undefined)).toBe(false);
  });

  it("leaves every other loop as it was: without the option the same rejections run on to the allowance, and nothing is recorded or bound", async () => {
    const f = fixture([write, finish, finish, finish, finish], { maxModelCalls: 5, maxToolCalls: 8, checkExitCode: 1 });
    expect(await new GeneralAgentRunner(f.options).run()).toMatchObject({ status: "incomplete", reason: "bounded_allowance_exhausted", modelCalls: 5 });
    expect(countsOf(f).some(count => count !== undefined)).toBe(false);
    expect(f.requests.some(messages => noticeIn(messages).length > 0)).toBe(false);
    // A check the verifier could not run is recorded for the stop only.
    const g = fixture([write, finish], { maxModelCalls: 2, maxToolCalls: 8 });
    g.afterExecute(command => { if (command.includes("python3 -I -c")) throw new SandboxError("command_timeout"); });
    expect(await new GeneralAgentRunner(g.options).run()).toMatchObject({ status: "incomplete", reason: "bounded_allowance_exhausted" });
    expect(eventsOf(g, "tool_finished").some(event => "checkFaults" in event)).toBe(false);
  });

  // Binding moves the writer's protocol identity, which a recorded run is checked against on resume. Every other loop keeps its identity.
  it("binds the stop's policy into the writer's prompt protocol on both layouts, and leaves every other loop's protocol as it was", () => {
    const f = fixture([], writer);
    expect(REPEATED_REJECTION_POLICY).toMatchObject({ version: 1, warnAt: 2, stopAt: 3, draft: "workspace_checkpoint_content", sameRejection: "tool_input_output", stopReason: REPEATED_REJECTION_STOP });
    expect(Object.isFrozen(REPEATED_REJECTION_POLICY)).toBe(true);
    const { repeatedRejectionStop: _stop, ...without } = f.options;
    for (const layout of [1, 2] as const) {
      const writerProtocol = promptProtocol(f.options, layout), otherProtocol = promptProtocol(without, layout);
      expect(otherProtocol.protocol).not.toHaveProperty("repeatedRejection");
      expect(writerProtocol.protocol).toEqual({ ...otherProtocol.protocol, repeatedRejection: REPEATED_REJECTION_POLICY });
      expect(writerProtocol.prompt).toBe(otherProtocol.prompt);
      expect(writerProtocol.identity).not.toBe(otherProtocol.identity);
    }
  });
});

describe("general runner recoverable dispatch (PR-C)", () => {
  it("records a provably undispatched fee-cap stop and never resumes past it", async () => {
    const f = fixture([write, finish], { maxModelCalls: 4, maxToolCalls: 4 });
    f.complete.mockImplementationOnce(async () => { throw new BrokerError("budget_denied"); });
    expect(await new GeneralAgentRunner(f.options).run()).toMatchObject({ status: "incomplete", reason: "fee_cap_reached" });
    expect(f.options.store.events(f.options.jobId).find(row => row.type === "model_request_not_dispatched")).toMatchObject({ reason: "fee_cap_reached", dispatched: false, maxFeeMicrousd: 0, settledFeeMicrousd: 0 });
    expect((await new GeneralAgentRunner(f.options).run()).reason).toBe("fee_cap_reached");
    // Nothing was sent on either run: the stop is recorded before any request and never replayed.
    expect(f.requests).toHaveLength(0); expect(f.options.store.dispatches(f.options.jobId)).toEqual([]);
  });
  it("stops resumably when every attempt at the model request ended in a confirmed abort, then resumes and completes", async () => {
    const f = fixture([write, finish], { maxModelCalls: 4, maxToolCalls: 4 });
    f.complete.mockImplementationOnce(async () => { throw new BrokerError("request_failed"); });
    expect(await new GeneralAgentRunner(f.options).run()).toMatchObject({ status: "incomplete", reason: "model_unavailable" });
    const events = f.options.store.events(f.options.jobId);
    expect(events.filter(row => row.type === "model_started")).toHaveLength(1);
    expect(events.find(row => row.type === "model_request_failed")).toMatchObject({ reason: "model_unavailable", dispatched: true });
    // Nothing is unknown and the operation is closed, so a second run proceeds with the next scripted reply.
    expect(await new GeneralAgentRunner(f.options).run()).toMatchObject({ status: "completed", reason: "critical_checks_passed" });
    expect(f.requests).toHaveLength(2);
    // Any other broker failure still stops without resume, as before.
    const g = fixture([write, finish], { maxModelCalls: 4, maxToolCalls: 4 });
    g.complete.mockImplementationOnce(async () => { throw new BrokerError("transport_or_settlement_unknown"); });
    expect((await new GeneralAgentRunner(g.options).run()).reason).toBe("runtime_failure_progress_preserved");
    expect((await new GeneralAgentRunner(g.options).run()).reason).toBe("unresolved_operation_no_replay");
  });
  it("ends a zero-fee call the host stopped mid-request as cancelled or paused, not as an unavailable model (backlog item 1)", async () => {
    // A cancel: the broker resolves the row `failed` with code `cancelled` and reports request_failed; the job is cancelled.
    const cancelled = fixture([write, finish], { maxModelCalls: 4, maxToolCalls: 4 });
    cancelled.complete.mockImplementationOnce(async () => { cancelled.options.broker.cancelJob(cancelled.options.jobId); throw new BrokerError("request_failed"); });
    expect(await new GeneralAgentRunner(cancelled.options).run()).toMatchObject({ status: "incomplete", reason: "cancelled_or_deadline", modelCalls: 1 });
    expect(cancelled.options.store.events(cancelled.options.jobId).find(row => row.type === "model_request_failed")).toMatchObject({ reason: "model_unavailable", dispatched: true });
    expect(cancelled.options.store.dispatches(cancelled.options.jobId).every(row => row.status !== "unknown" && row.status !== "committed")).toBe(true);
    // The deadline: the shared allowance ran out during the request.
    const deadline = fixture([write, finish], { maxModelCalls: 4, maxToolCalls: 4 });
    deadline.complete.mockImplementationOnce(async () => { deadline.advance(10_001); throw new BrokerError("request_failed"); });
    expect(await new GeneralAgentRunner(deadline.options).run()).toMatchObject({ status: "incomplete", reason: "cancelled_or_deadline", modelCalls: 1 });
    expect(deadline.options.store.events(deadline.options.jobId).some(row => row.type === "model_request_failed")).toBe(true);
    // A pause: the run pauses with the operation closed, and the resumed run completes with the next scripted reply.
    const paused = fixture([write, finish], { maxModelCalls: 4, maxToolCalls: 4 });
    const runner = new GeneralAgentRunner(paused.options);
    paused.complete.mockImplementationOnce(async () => { runner.pause(); throw new BrokerError("request_failed"); });
    expect(await runner.run()).toMatchObject({ status: "paused", reason: "checkpoint_saved", modelCalls: 1 });
    expect(paused.options.store.events(paused.options.jobId).filter(row => row.type === "paused")).toHaveLength(1);
    expect(await new GeneralAgentRunner(paused.options).run()).toMatchObject({ status: "completed", reason: "critical_checks_passed" });
    expect(paused.requests).toHaveLength(2);
    // The Anthropic destination's cancelled retry wait keeps its own code and the same outcome.
    const waited = fixture([write, finish], { maxModelCalls: 4, maxToolCalls: 4 });
    waited.complete.mockImplementationOnce(async () => { throw new BrokerError(RETRY_WAIT_CANCELLED); });
    expect(await new GeneralAgentRunner(waited.options).run()).toMatchObject({ status: "incomplete", reason: "cancelled_or_deadline" });
    expect(waited.options.store.events(waited.options.jobId).some(row => row.type === "model_request_failed")).toBe(true);
  });
  it("does not start a priced request when less time remains than its transport allows, but lets a zero-fee one proceed (finding A8)", async () => {
    // The destination's timeout is 1,000 ms; the shared session deadline leaves about 500 ms.
    const priced = fixture([write, finish], { maxModelCalls: 4, maxToolCalls: 4, priced: true });
    priced.options.sessionDeadlineMs = 500;
    expect(await new GeneralAgentRunner(priced.options).run()).toMatchObject({ status: "incomplete", reason: "deadline_before_request", modelCalls: 0 });
    expect(priced.requests).toEqual([]); expect(priced.options.store.dispatches(priced.options.jobId)).toEqual([]);
    expect(priced.options.store.events(priced.options.jobId).some(row => row.type === "model_started")).toBe(false);
    // With time to spare the same priced model is dispatched.
    const roomy = fixture([write, finish], { maxModelCalls: 4, maxToolCalls: 4, priced: true });
    expect(await new GeneralAgentRunner(roomy.options).run()).toMatchObject({ status: "completed" });
    // A zero-fee request is zero-risk: the deadline would resolve its row `failed`, so it is still started.
    const free = fixture([write, finish], { maxModelCalls: 4, maxToolCalls: 4 });
    free.options.sessionDeadlineMs = 500;
    const result = await new GeneralAgentRunner(free.options).run();
    expect(result.reason).not.toBe("deadline_before_request"); expect(free.requests.length).toBeGreaterThanOrEqual(1);
  });
});

describe("general runner claims ledger tool", () => {
  it("offers check_claims only with a claims check configured and runs the host script as one read-only command", async () => {
    const f = fixture([{ name: "check_claims", arguments: "{}" }, write, finish], { maxModelCalls: 6, maxToolCalls: 6, claimsLedger: true, toolStdout: '{"passed":true,"claims":[]}' });
    const result = await new GeneralAgentRunner(f.options).run();
    expect(result).toMatchObject({ status: "completed" });
    // The host's retained public sources ride along in the environment (none here: base64 of []).
    expect(f.commands[0]).toMatch(/^SOAR_CLAIMS_RETAINED='W10=' python3 -I -c '/u);
    expect(f.commands[0]).toContain("ledgerPath");
    const outputs = f.options.store.events(f.options.jobId).filter(event => event.type === "tool_finished").map(event => JSON.parse(String(event.output)));
    // `passed` follows the exit code (the host script exits 0 iff it passed); stdout is relayed verbatim for the model.
    expect(outputs[0]).toMatchObject({ passed: true, exitCode: 0, result: '{"passed":true,"claims":[]}' });
    // Without the check the tool is neither advertised nor runnable.
    const g = fixture([{ name: "check_claims", arguments: "{}" }, write, finish], { maxModelCalls: 6, maxToolCalls: 6 });
    expect(await new GeneralAgentRunner(g.options).run()).toMatchObject({ status: "completed" });
    expect(g.commands.filter(command => command.includes(CLAIMS_LEDGER_CHECK_ID))).toEqual([]);
    const refused = g.options.store.events(g.options.jobId).filter(event => event.type === "tool_finished").map(event => JSON.parse(String(event.output)));
    expect(refused[0]).toEqual(TOOL_ERROR_FEEDBACK.tool_unknown);
  });
  const judged = JSON.stringify({ passed: true, claims: [
    { id: "C1", found: true, locator: "line 1", sentence: "The input is synthetic.", quote: "synthetic input", context: "synthetic input" },
    { id: "C2", found: true, locator: "line 1", sentence: "The input is real.", quote: "synthetic input", context: "synthetic input" },
    { id: "C3", found: false, code: "quote_not_found" }], report: { citations: { missing: [], unknown: [] }, sections: {} } });
  it("records the verified claims with their source windows at finish, for the session's entailment pass, and judges nothing itself", async () => {
    const f = fixture([{ name: "check_claims", arguments: "{}" }, write, finish], { maxModelCalls: 4, maxToolCalls: 4, claimsLedger: true, toolStdout: judged });
    expect(await new GeneralAgentRunner(f.options).run()).toMatchObject({ status: "completed", reason: "critical_checks_passed", modelCalls: 3 });
    // Only the finish-time verifier run asks for source windows; the model-callable check never does.
    expect(f.commands.filter(command => command.includes("SOAR_CLAIMS_CONTEXT='1'"))).toHaveLength(1);
    expect(f.commands.find(command => command.includes("SOAR_CLAIMS_RETAINED="))).not.toMatch(/^SOAR_CLAIMS_RETAINED='[^']*' SOAR_CLAIMS_CONTEXT=/u);
    const events = f.options.store.events(f.options.jobId);
    expect(events.find(row => row.type === "claims_verified")).toMatchObject({ version: 1, claims: [
      { id: "C1", sentence: "The input is synthetic.", quote: "synthetic input", context: "synthetic input", locator: "line 1" }, { id: "C2", sentence: "The input is real." }] });
    expect(events.some(row => row.type === "claims_entailment")).toBe(false);
    expect(f.options.store.dispatches(f.options.jobId).every(row => row.purpose === "unit fixture")).toBe(true);
    // A failed ledger records nothing; a verifier output that is not the check's JSON records an empty, reasoned list.
    const failed = fixture([write, finish], { maxModelCalls: 2, maxToolCalls: 4, claimsLedger: true, toolStdout: judged, checkExitCode: 1 });
    expect((await new GeneralAgentRunner(failed.options).run()).status).toBe("incomplete");
    expect(failed.options.store.events(failed.options.jobId).some(row => row.type === "claims_verified")).toBe(false);
    const garbled = fixture([write, finish], { maxModelCalls: 2, maxToolCalls: 4, claimsLedger: true, toolStdout: "not json" });
    expect((await new GeneralAgentRunner(garbled.options).run()).status).toBe("completed");
    expect(garbled.options.store.events(garbled.options.jobId).find(row => row.type === "claims_verified")).toMatchObject({ claims: [], reason: "claims_output_invalid" });
    // One hostile window (a NUL) loses only its own claim; the rest are still judged later.
    const hostile = JSON.stringify({ passed: true, claims: [{ id: "C1", found: true, sentence: "ok", quote: "synthetic input", context: "bad\u0000window" }, { id: "C2", found: true, sentence: "fine", quote: "synthetic input", context: "clean" }] });
    const partial = fixture([write, finish], { maxModelCalls: 2, maxToolCalls: 4, claimsLedger: true, toolStdout: hostile });
    expect((await new GeneralAgentRunner(partial.options).run()).status).toBe("completed");
    expect(partial.options.store.events(partial.options.jobId).find(row => row.type === "claims_verified")).toMatchObject({ claims: [{ id: "C2", context: "clean" }], invalidClaimIds: ["C1"] });
  });
  it("an unknown judge dispatch after completion never revokes or blocks the completed job", async () => {
    const f = fixture([write, finish], { maxModelCalls: 4, maxToolCalls: 4, maxRequests: 20, claimsLedger: true, toolStdout: judged });
    const { store, broker, jobId, contextId } = f.options;
    expect(await new GeneralAgentRunner(f.options).run()).toMatchObject({ status: "completed", reason: "critical_checks_passed" });
    // The session's judge ran after `completed` and one of its requests ended unknown.
    const { text: _text, ...preview } = broker.preview({ jobId, contextId, destinationId: "model", purpose: "claims entailment judgement", method: "POST", body: "{}", maxFeeMicrousd: 0 });
    store.unknown(store.commit({ ...preview, reservedFeeMicrousd: 0, scan: { status: "not_required_inside_boundary" } }, () => {}).id);
    expect((await new GeneralAgentRunner(f.options).run()).reason).toBe("job_already_completed");
    expect(store.events(jobId).filter(row => row.type === "completed")).toHaveLength(1);
    // Any other unknown dispatch still stops the loop before it starts, as before.
    const g = fixture([write, finish], { maxModelCalls: 4, maxToolCalls: 4, maxRequests: 20 });
    const { text: _t, ...agentPreview } = g.options.broker.preview({ jobId: g.options.jobId, contextId: g.options.contextId, destinationId: "model", purpose: "agent reasoning and tool selection", method: "POST", body: "{}", maxFeeMicrousd: 0 });
    g.options.store.unknown(g.options.store.commit({ ...agentPreview, reservedFeeMicrousd: 0, scan: { status: "not_required_inside_boundary" } }, () => {}).id);
    expect((await new GeneralAgentRunner(g.options).run()).reason).toBe("unresolved_dispatch_no_replay");
  });
  it("verifies the ledger as a critical check at finish", async () => {
    // Two calls only: the failed finish must not be followed by another scripted reply.
    const f = fixture([write, finish], { maxModelCalls: 2, maxToolCalls: 4, claimsLedger: true, checkExitCode: 1 });
    expect(await new GeneralAgentRunner(f.options).run()).toMatchObject({ status: "incomplete", reason: "bounded_allowance_exhausted" });
    const finished = f.options.store.events(f.options.jobId).filter(event => event.type === "tool_finished").map(event => JSON.parse(String(event.output)));
    expect(finished.at(-1)).toMatchObject({ complete: false, checks: [{ id: "fixture_check", passed: false }, { id: CLAIMS_LEDGER_CHECK_ID, passed: false }] });
  });

  // E2's first batch: the model never sent check_claims an empty object, so all 41 of its calls were refused; finish said only which
  // check failed; and a twelve-call writer wrote its ledger in its last calls, with no check before its allowance ran out.
  const passing = '{"passed":true,"claims":[]}';
  const isLiveCheck = (command: string) => command.includes("ledgerPath") && !command.includes("SOAR_CLAIMS_CONTEXT='1'");
  it("runs check_claims whatever arguments a reply carries, and never refuses it as invalid", async () => {
    const carried = ['{"path":"output.txt","old":"a","new":"b"}', '{"__unparsedToolInput":"<parameter=none>"}', "", "not json", "{}"];
    const f = fixture([...carried.map(text => ({ name: "check_claims", arguments: text })), write, finish], { maxModelCalls: 8, maxToolCalls: 8, claimsLedger: true, toolStdout: passing });
    expect(await new GeneralAgentRunner(f.options).run()).toMatchObject({ status: "completed", modelCalls: 7 });
    const outputs = f.options.store.events(f.options.jobId).filter(event => event.type === "tool_finished").map(event => JSON.parse(String(event.output)));
    expect(outputs.slice(0, carried.length)).toEqual(carried.map(() => ({ passed: true, exitCode: 0, result: passing, stderr: "" })));
    expect(f.commands.filter(isLiveCheck)).toHaveLength(carried.length);
  });

  const failing = JSON.stringify({ passed: false, claims: [
    { id: "C1", found: true, locator: "line 1", sentence: "SENTENCE-TEXT-ONE", quote: "QUOTE-TEXT-ONE", context: "WINDOW-TEXT-ONE" },
    { id: "C2", found: false, code: "quote_not_found", sentence: "SENTENCE-TEXT-TWO", quote: "QUOTE-TEXT-TWO" }],
  report: { citations: { missing: [], unknown: ["C40"] }, sections: { "Conflicting evidence": true, "Unanswered questions": false } } });
  const failingFeedback = { passed: false, failedClaims: [{ id: "C2", code: "quote_not_found" }], citedWithoutClaim: ["C40"], missingSections: ["Unanswered questions"],
    codes: { quote_not_found: CLAIMS_LEDGER_CODE_TEXT.quote_not_found } };
  it("returns a failing ledger's claim codes, citations and sections at finish, and records them at a bounded run's end, never its text", async () => {
    const f = fixture([write, finish], { maxModelCalls: 2, maxToolCalls: 4, claimsLedger: true, claimsReply: () => ({ exitCode: 1, stdout: failing }) });
    expect(await new GeneralAgentRunner(f.options).run()).toMatchObject({ status: "incomplete", reason: "bounded_allowance_exhausted" });
    const finished = String(f.options.store.events(f.options.jobId).filter(event => event.type === "tool_finished").at(-1)!.output);
    expect(JSON.parse(finished)).toEqual({ complete: false, missingArtifacts: [], checks: [{ id: "fixture_check", passed: true }, { id: CLAIMS_LEDGER_CHECK_ID, passed: false }],
      claimsLedger: failingFeedback });
    expect(finished).not.toMatch(/SENTENCE-TEXT|QUOTE-TEXT|WINDOW-TEXT|line 1/u);
    const g = fixture([write], { maxModelCalls: 1, claimsLedger: true, claimsReply: () => ({ exitCode: 1, stdout: failing }) });
    expect(await new GeneralAgentRunner(g.options).run()).toMatchObject({ status: "incomplete", reason: "bounded_allowance_exhausted" });
    const validation = g.options.store.events(g.options.jobId).find(event => event.type === "host_validation_finished")!;
    expect(validation).toMatchObject({ passed: false, claimsLedger: failingFeedback });
    expect(JSON.stringify(validation)).not.toMatch(/SENTENCE-TEXT|QUOTE-TEXT|WINDOW-TEXT/u);
    // A passing ledger adds nothing.
    const h = fixture([write, finish], { maxModelCalls: 2, maxToolCalls: 4, claimsLedger: true, claimsReply: () => ({ exitCode: 0, stdout: passing }) });
    expect(await new GeneralAgentRunner(h.options).run()).toMatchObject({ status: "completed" });
    expect(JSON.parse(String(h.options.store.events(h.options.jobId).filter(event => event.type === "tool_finished").at(-1)!.output))).not.toHaveProperty("claimsLedger");
  });

  const writeLedger: Action = { name: "execute", arguments: '{"command":"write ledger"}' };
  const rewriteLedger: Action = { name: "execute", arguments: '{"command":"rewrite ledger"}' };
  const liveFailing = JSON.stringify({ passed: false, claims: [], code: "claim_sentence", report: {} });
  it("checks a twelve-call writer's ledger once, when it first appears, with no model call or tool action, and tells the model", async () => {
    const f = fixture([write, writeLedger, rewriteLedger, finish], { maxModelCalls: 4, maxToolCalls: 4, claimsLedger: true, firstLedgerCheck: true,
      claimsReply: run => run === "live" ? { exitCode: 1, stdout: liveFailing } : { exitCode: 0, stdout: passing } });
    expect(await new GeneralAgentRunner(f.options).run()).toMatchObject({ status: "completed", modelCalls: 4 });
    const live = f.commands.filter(isLiveCheck);
    expect(live).toHaveLength(1);
    expect(f.commands.indexOf(live[0]!)).toBe(f.commands.indexOf("write ledger") + 1);
    const events = f.options.store.events(f.options.jobId), finished = events.filter(event => event.type === "tool_finished");
    expect(finished.map(event => event.claimsLedgerCheck)).toEqual([undefined,
      { passed: false, stoppedBy: "claim_sentence", stoppedAtEntry: 1, codes: { claim_sentence: CLAIMS_LEDGER_CODE_TEXT.claim_sentence } }, undefined, undefined]);
    expect(events.filter(event => event.type === "tool_started")).toHaveLength(4);
    // The notice follows the tool result of the write that made the ledger, and stays in every later request.
    const notice = claimsCheckNotice(finished[1]!)!;
    expect(JSON.parse(notice)).toMatchObject({ hostCheck: CLAIMS_LEDGER_CHECK_ID, trigger: "claims_ledger_first_written", result: { passed: false, stoppedBy: "claim_sentence" } });
    expect(f.requests[2]!.at(-3)).toMatchObject({ role: "tool", tool_call_id: "tool_1" });
    expect(f.requests[2]!.at(-2)).toEqual({ role: "user", content: notice });
    expect(f.requests[3]!.filter(message => message.content === notice)).toHaveLength(1);
    // Without the twelve-call phase's flag nothing runs on its own.
    const g = fixture([write, writeLedger, finish], { maxModelCalls: 3, maxToolCalls: 3, claimsLedger: true, claimsReply: () => ({ exitCode: 0, stdout: passing }) });
    expect(await new GeneralAgentRunner(g.options).run()).toMatchObject({ status: "completed", modelCalls: 3 });
    expect(g.commands.filter(isLiveCheck)).toEqual([]);
    expect(g.options.store.events(g.options.jobId).some(event => event.claimsLedgerCheck !== undefined)).toBe(false);
  });
  it("replays a first-ledger notice after a pause exactly as it was sent, and does not check again", async () => {
    const f = fixture([writeLedger, write, finish], { maxModelCalls: 4, maxToolCalls: 4, claimsLedger: true, firstLedgerCheck: true, claimsReply: () => ({ exitCode: 0, stdout: passing }) });
    const first = new GeneralAgentRunner(f.options);
    f.afterExecute(command => { if (command === "write ledger") first.pause(); });
    expect(await first.run()).toMatchObject({ status: "paused", modelCalls: 1 });
    const recorded = f.options.store.events(f.options.jobId).find(event => event.type === "tool_finished")!;
    expect(recorded.claimsLedgerCheck).toEqual({ passed: true });
    const reopened = new Database(f.dbPath); cleanup.push(() => reopened.close());
    expect(await new GeneralAgentRunner({ ...f.options, store: new PrivateAgentStore(reopened) }).run()).toMatchObject({ status: "completed", modelCalls: 3 });
    expect(f.requests[1]!.at(-2)).toEqual({ role: "user", content: claimsCheckNotice(recorded) });
    expect(f.commands.filter(isLiveCheck)).toHaveLength(1);
  });
  it("says so when the first-ledger check cannot run, and continues on a recreated container", async () => {
    const f = fixture([writeLedger, write, finish], { maxModelCalls: 4, maxToolCalls: 4, claimsLedger: true, firstLedgerCheck: true,
      claimsReply: run => { if (run === "live") throw new SandboxError("command_timeout"); return { exitCode: 0, stdout: passing }; } });
    expect(await new GeneralAgentRunner(f.options).run()).toMatchObject({ status: "completed", modelCalls: 3 });
    const recorded = f.options.store.events(f.options.jobId).find(event => event.type === "tool_finished")!;
    expect(recorded.claimsLedgerCheck).toEqual({ unavailable: true });
    expect(JSON.parse(claimsCheckNotice(recorded)!)).toMatchObject({ unavailable: true, instruction: expect.stringContaining("Call check_claims") });
    expect(f.create.mock.calls.length).toBeGreaterThanOrEqual(3);
  });
  it("waits for a nonempty ledger: an empty claims.json does not count as written", async () => {
    const emptyLedger: Action = { name: "execute", arguments: '{"command":"write empty ledger"}' };
    const f = fixture([emptyLedger, writeLedger, write, finish], { maxModelCalls: 5, maxToolCalls: 5, claimsLedger: true, firstLedgerCheck: true, claimsReply: () => ({ exitCode: 0, stdout: passing }) });
    expect(await new GeneralAgentRunner(f.options).run()).toMatchObject({ status: "completed", modelCalls: 4 });
    expect(f.options.store.events(f.options.jobId).filter(event => event.type === "tool_finished").map(event => event.claimsLedgerCheck)).toEqual([undefined, { passed: true }, undefined, undefined]);
    expect(f.commands.indexOf(f.commands.filter(isLiveCheck)[0]!)).toBe(f.commands.indexOf("write ledger") + 1);
  });
  it("ends the wait when finish's capture first holds the ledger, and never checks on a closed container", async () => {
    const f = fixture([write, finish, write, write], { maxModelCalls: 4, maxToolCalls: 6, claimsLedger: true, firstLedgerCheck: true,
      claimsReply: run => run === "live" ? { exitCode: 0, stdout: passing } : { exitCode: 1, stdout: failing } });
    // The ledger appears after the first action's capture and before finish's, as a background write the first capture missed would.
    f.afterResponse(count => { if (count === 2) f.mutateWorkspace("output/claims.json", Buffer.from('{"version":1,"claims":[]}')); });
    expect(await new GeneralAgentRunner(f.options).run()).toMatchObject({ status: "incomplete", reason: "bounded_allowance_exhausted", modelCalls: 4 });
    expect(f.commands.filter(isLiveCheck)).toEqual([]);
    expect(f.options.store.events(f.options.jobId).some(event => event.claimsLedgerCheck !== undefined)).toBe(false);
  });
  it.each([{ maxModelCalls: 2, maxToolCalls: 4 }, { maxModelCalls: 4, maxToolCalls: 2 }])("skips the first-ledger check after the last call or action, where the allowance's validation checks the ledger at once: %j", async limits => {
    const f = fixture([write, writeLedger, finish], { ...limits, claimsLedger: true, firstLedgerCheck: true,
      claimsReply: run => run === "live" ? { exitCode: 1, stdout: liveFailing } : { exitCode: 1, stdout: failing } });
    expect(await new GeneralAgentRunner(f.options).run()).toMatchObject({ status: "incomplete", reason: "bounded_allowance_exhausted", modelCalls: 2 });
    expect(f.commands.filter(isLiveCheck)).toEqual([]);
    const events = f.options.store.events(f.options.jobId);
    expect(events.some(event => event.claimsLedgerCheck !== undefined)).toBe(false);
    expect(events.find(event => event.type === "host_validation_finished")).toMatchObject({ passed: false, claimsLedger: failingFeedback });
  });
  it("checks once per run: a resumed run whose ledger was removed since does not check its rewrite", async () => {
    const removeLedger: Action = { name: "execute", arguments: '{"command":"remove ledger"}' };
    const f = fixture([writeLedger, removeLedger, writeLedger, write, finish], { maxModelCalls: 6, maxToolCalls: 6, claimsLedger: true, firstLedgerCheck: true,
      claimsReply: () => ({ exitCode: 0, stdout: passing }) });
    const first = new GeneralAgentRunner(f.options);
    f.afterExecute(command => { if (command === "remove ledger") first.pause(); });
    expect(await first.run()).toMatchObject({ status: "paused", modelCalls: 2 });
    const reopened = new Database(f.dbPath); cleanup.push(() => reopened.close());
    expect(await new GeneralAgentRunner({ ...f.options, store: new PrivateAgentStore(reopened) }).run()).toMatchObject({ status: "completed", modelCalls: 5 });
    expect(f.commands.filter(isLiveCheck)).toHaveLength(1);
    expect(f.options.store.events(f.options.jobId).filter(event => event.claimsLedgerCheck !== undefined)).toHaveLength(1);
  });
  it("sends the capture notice before the ledger notice, live and on replay", async () => {
    const omission = { omitted: [{ path: "big.bin", reason: "oversize" }], counts: { symlink: 0, hard_link: 0, special: 0, oversize: 1, name_invalid: 0, cap: 0 } } as Parameters<ReturnType<typeof fixture>["setListing"]>[0];
    const limits = { maxModelCalls: 4, maxToolCalls: 4, claimsLedger: true, firstLedgerCheck: true, claimsReply: () => ({ exitCode: 0, stdout: passing }) };
    const live = fixture([writeLedger, write, finish], limits);
    live.setListing(omission);
    expect(await new GeneralAgentRunner(live.options).run()).toMatchObject({ status: "completed" });
    const sent = live.options.store.events(live.options.jobId).find(event => event.type === "tool_finished")!;
    expect(live.requests[1]!.slice(-3, -1).map(message => message.content)).toEqual([captureNotice(sent), claimsCheckNotice(sent)]);
    const g = fixture([writeLedger, write, finish], limits);
    g.setListing(omission);
    const first = new GeneralAgentRunner(g.options);
    g.afterExecute(command => { if (command === "write ledger") first.pause(); });
    expect(await first.run()).toMatchObject({ status: "paused", modelCalls: 1 });
    const recorded = g.options.store.events(g.options.jobId).find(event => event.type === "tool_finished")!;
    const reopened = new Database(g.dbPath); cleanup.push(() => reopened.close());
    expect(await new GeneralAgentRunner({ ...g.options, store: new PrivateAgentStore(reopened) }).run()).toMatchObject({ status: "completed" });
    expect(g.requests[1]!.slice(-3, -1).map(message => message.content)).toEqual([captureNotice(recorded), claimsCheckNotice(recorded)]);
  });
});

describe("general runner pre-dispatch broker denials (backlog item 3, finding A5)", () => {
  const denied = (f: ReturnType<typeof fixture>, code: string, details?: { bodyBytes: number; limitBytes: number }) =>
    f.complete.mockImplementationOnce(async () => { throw new BrokerError(code, details); });
  const markers = (f: ReturnType<typeof fixture>) => f.options.store.events(f.options.jobId).filter(row => row.type === "model_request_not_dispatched");
  it("records a cancelled request as not dispatched and ends cancelled, or paused when a pause was pending, then resumes", async () => {
    const f = fixture([write, finish], { maxModelCalls: 4, maxToolCalls: 4 });
    denied(f, "request_cancelled");
    expect(await new GeneralAgentRunner(f.options).run()).toMatchObject({ status: "incomplete", reason: "cancelled_or_deadline", modelCalls: 1 });
    expect(markers(f)).toMatchObject([{ reason: BROKER_DENIED_STOP, code: "request_cancelled", dispatched: false }]);
    expect(f.options.store.dispatches(f.options.jobId)).toEqual([]); expect(f.requests).toHaveLength(0);
    expect(await new GeneralAgentRunner(f.options).run()).toMatchObject({ status: "completed", reason: "critical_checks_passed", modelCalls: 3 });
    expect(f.requests).toHaveLength(2);
    const paused = fixture([write, finish], { maxModelCalls: 4, maxToolCalls: 4 });
    const runner = new GeneralAgentRunner(paused.options);
    paused.complete.mockImplementationOnce(async () => { runner.pause(); throw new BrokerError("request_cancelled"); });
    expect(await runner.run()).toMatchObject({ status: "paused", reason: "checkpoint_saved", modelCalls: 1 });
    expect(await new GeneralAgentRunner(paused.options).run()).toMatchObject({ status: "completed" });
  });
  it("ends resumably when the packet scanner was unavailable and completes on the next run after reopening", async () => {
    const f = fixture([write, finish], { maxModelCalls: 4, maxToolCalls: 4 });
    denied(f, "packet_scan_failed");
    expect(await new GeneralAgentRunner(f.options).run()).toMatchObject({ status: "incomplete", reason: PACKET_SCAN_UNAVAILABLE_STOP, modelCalls: 1 });
    expect(markers(f)).toMatchObject([{ reason: BROKER_DENIED_STOP, code: "packet_scan_failed", dispatched: false }]);
    expect(f.options.store.dispatches(f.options.jobId)).toEqual([]);
    const reopened = new Database(f.dbPath); cleanup.push(() => reopened.close());
    expect(await new GeneralAgentRunner({ ...f.options, store: new PrivateAgentStore(reopened) }).run()).toMatchObject({ status: "completed", modelCalls: 3 });
    expect(f.requests).toHaveLength(2);
  });
  it.each(["packet_scan_incomplete_or_blocked", "destination_missing", "packet_size_exceeded", "cloud_after_assist_unknown"])("records %s as a refusal that recurs, ending this run and every later one without a request", async code => {
    const f = fixture([write, finish], { maxModelCalls: 4, maxToolCalls: 4 });
    denied(f, code);
    expect(await new GeneralAgentRunner(f.options).run()).toMatchObject({ status: "incomplete", reason: MODEL_REQUEST_DENIED_STOP, modelCalls: 1 });
    expect(markers(f)).toMatchObject([{ reason: BROKER_DENIED_STOP, code, dispatched: false }]);
    expect(await new GeneralAgentRunner(f.options).run()).toMatchObject({ reason: MODEL_REQUEST_DENIED_STOP, modelCalls: 1 });
    expect(f.requests).toHaveLength(0); expect(f.options.store.dispatches(f.options.jobId)).toEqual([]); expect(f.commands).toEqual([]);
  });
  it("ends model_request_denied with nothing open when the deadline guard finds the destination missing, the production path for that code (BL-20261107-1006, 4)", async () => {
    const f = fixture([write, finish], { maxModelCalls: 4, maxToolCalls: 4 });
    // The real chain: the guard asks the fixture's broker for the timeout of a destination it does not have, and the broker refuses.
    const options = { ...f.options, model: new PrivateAgentModel(f.options.broker, { ...f.options.model.config, destinationId: "absent_destination" }, f.options.jobId, f.options.contextId) };
    expect(await new GeneralAgentRunner(options).run()).toMatchObject({ status: "incomplete", reason: MODEL_REQUEST_DENIED_STOP, modelCalls: 0 });
    const events = f.options.store.events(f.options.jobId);
    expect(events.some(event => event.type === "model_started" || event.type === "model_request_not_dispatched" || event.type === "runtime_failure")).toBe(false);
    expect(f.requests).toHaveLength(0); expect(f.commands).toEqual([]);
    expect(await new GeneralAgentRunner(options).run()).toMatchObject({ reason: MODEL_REQUEST_DENIED_STOP, modelCalls: 0 });
    // Any other refusal from the guard (injected here; the fixture's destination cannot raise one) keeps the runtime-failure outcome, with the
    // broker's code recorded beside the class (finding B2).
    const g = fixture([write, finish], { maxModelCalls: 4, maxToolCalls: 4 });
    vi.spyOn(g.options.model, "deadlineRefuses").mockImplementation(() => { throw new BrokerError("cloud_mode_denied"); });
    expect((await new GeneralAgentRunner(g.options).run()).reason).toBe("runtime_failure_progress_preserved");
    expect(g.options.store.events(g.options.jobId).find(event => event.type === "runtime_failure")).toMatchObject({ code: "BrokerError", brokerCode: "cloud_mode_denied" });
  });
  it("records a body over the destination's cap as the size stop when the broker reports its numbers", async () => {
    const f = fixture([write, finish], { maxModelCalls: 4, maxToolCalls: 4 });
    denied(f, "packet_size_exceeded", { bodyBytes: 200_001, limitBytes: 200_000 });
    expect(await new GeneralAgentRunner(f.options).run()).toMatchObject({ status: "incomplete", reason: MODEL_REQUEST_SIZE_STOP, modelCalls: 1 });
    expect(markers(f)).toMatchObject([{ reason: MODEL_REQUEST_SIZE_STOP, dispatched: false, bodyBytes: 200_001, limitBytes: 200_000 }]);
    expect(await new GeneralAgentRunner(f.options).run()).toMatchObject({ reason: MODEL_REQUEST_SIZE_STOP });
    // Numbers that do not prove a size excess fall back to the generic marker.
    const g = fixture([write, finish], { maxModelCalls: 4, maxToolCalls: 4 });
    denied(g, "packet_size_exceeded", { bodyBytes: 10, limitBytes: 10 });
    expect(await new GeneralAgentRunner(g.options).run()).toMatchObject({ reason: MODEL_REQUEST_DENIED_STOP });
    expect(markers(g)).toMatchObject([{ reason: BROKER_DENIED_STOP, code: "packet_size_exceeded" }]);
  });
  it("ends unresolved_dispatch_no_replay when the ledger refused the row, with the refusal recorded and nothing sent", async () => {
    const f = fixture([write, finish], { maxModelCalls: 4, maxToolCalls: 4 });
    denied(f, "unresolved_dispatch");
    expect(await new GeneralAgentRunner(f.options).run()).toMatchObject({ status: "incomplete", reason: "unresolved_dispatch_no_replay", modelCalls: 1 });
    expect(markers(f)).toMatchObject([{ reason: BROKER_DENIED_STOP, code: "unresolved_dispatch", dispatched: false }]);
    // The marker closes the operation; whether a later run proceeds is the ledger's own decision (here it holds no unresolved row).
    expect(await new GeneralAgentRunner(f.options).run()).toMatchObject({ status: "completed" });
  });
  it("reaches the runner typed through the real broker when the ledger refuses the row for an unknown judge row the runner itself exempts", async () => {
    const f = fixture([write, finish], { maxModelCalls: 4, maxToolCalls: 4, maxRequests: 20 });
    f.complete.mockRestore();
    const { store, broker, jobId, contextId } = f.options;
    const { text: _text, ...preview } = broker.preview({ jobId, contextId, destinationId: "model", purpose: "claims entailment judgement", method: "POST", body: "{}", maxFeeMicrousd: 0 });
    store.unknown(store.commit({ ...preview, reservedFeeMicrousd: 0, scan: { status: "not_required_inside_boundary" } }, () => {}).id);
    expect(await new GeneralAgentRunner(f.options).run()).toMatchObject({ status: "incomplete", reason: "unresolved_dispatch_no_replay", modelCalls: 1 });
    expect(markers(f)).toMatchObject([{ reason: BROKER_DENIED_STOP, code: "unresolved_dispatch", dispatched: false }]);
    expect(store.dispatches(jobId)).toHaveLength(1); expect(f.commands).toEqual([]);
  });
  it("still ends an uncertain broker outcome without resume, now with the broker's code recorded beside the class (finding B2)", async () => {
    const f = fixture([write, finish], { maxModelCalls: 4, maxToolCalls: 4 });
    denied(f, "transport_or_settlement_unknown");
    expect((await new GeneralAgentRunner(f.options).run()).reason).toBe("runtime_failure_progress_preserved");
    expect(f.options.store.events(f.options.jobId).filter(row => row.type === "runtime_failure")).toEqual([expect.objectContaining({ code: "BrokerError", brokerCode: "transport_or_settlement_unknown" })]);
    expect(f.options.store.events(f.options.jobId).some(row => row.type === "model_request_not_dispatched")).toBe(false);
    expect((await new GeneralAgentRunner(f.options).run()).reason).toBe("unresolved_operation_no_replay");
  });
});

describe("general runner specific tool errors (backlog item 3, finding B5)", () => {
  const outputs = (f: ReturnType<typeof fixture>) => f.options.store.events(f.options.jobId).filter(event => event.type === "tool_finished").map(event => JSON.parse(String(event.output)));
  it("returns each sandbox code as its own fixed object for an execute the sandbox refused or lost, and the run goes on", async () => {
    for (const code of ["invalid_input", "busy", "unusable", "unavailable", "command_timeout", "cancelled", "unsafe_file"] as const) {
      const f = fixture([{ name: "execute", arguments: JSON.stringify({ command: `throw sandbox ${code}` }) }, write, finish], { maxModelCalls: 4, maxToolCalls: 4 });
      const creates = f.create.mock.calls.length; // The spy on the static create is shared by every fixture of this loop.
      expect(await new GeneralAgentRunner(f.options).run(), code).toMatchObject({ status: "completed" });
      expect(outputs(f)[0], code).toEqual(TOOL_ERROR_FEEDBACK[`sandbox_${code}`]);
      expect(JSON.stringify(outputs(f)[0]), code).not.toContain("Private sandbox");
      const event = f.options.store.events(f.options.jobId).find(row => row.type === "tool_finished")!;
      expect(event, code).toMatchObject({ executionCapture: "unavailable", allowanceFinalizationEligible: false, invalidExecuteAtOutputLimit: false });
      // A container the failure destroyed is not captured (BL-20261107-1041, 10): no capture failure, no notice; an intact one is captured as usual.
      expect(event.captureFailure, code).toBeUndefined();
      expect(f.requests[1]!.some(message => message.role === "user" && message.content!.includes("workspace_capture_failed")), code).toBe(false);
      // An intact container (the two pre-call refusals) is kept and verified from, a destroyed one is recreated once before the next action.
      expect(f.create.mock.calls.length - creates, code).toBe(code === "invalid_input" || code === "busy" ? 2 : 3);
      // Completion ran the observation verifier over the recorded failure object.
      expect(() => verifyExecutionObservations({ store: f.options.store, checkpoints: f.options.checkpoints, jobId: f.options.jobId, contextId: f.options.contextId }), code).not.toThrow();
    }
  });
  it("does not count an action the sandbox lost as a capture failure: two in a row continue, each recreating the container (BL-20261107-1041, 10)", async () => {
    const lost = (code: string): Action => ({ name: "execute", arguments: JSON.stringify({ command: `throw sandbox ${code}` }) });
    const f = fixture([lost("unsafe_file"), lost("unavailable"), write, finish], { maxModelCalls: 5, maxToolCalls: 5 });
    expect(await new GeneralAgentRunner(f.options).run()).toMatchObject({ status: "completed", modelCalls: 4 });
    const events = f.options.store.events(f.options.jobId);
    expect(events.filter(event => event.type === "tool_finished").slice(0, 2).map(event => event.captureFailure)).toEqual([undefined, undefined]);
    expect(events.some(event => event.type === "runtime_failure")).toBe(false);
    for (const request of f.requests.slice(1, 3)) expect(request.some(message => message.role === "user" && message.content!.includes("workspace_capture_failed"))).toBe(false);
    // The initial container, one recreation after each lost action, the verifier.
    expect(f.create).toHaveBeenCalledTimes(4);
  });
  it("returns tool_unknown, consultation_unavailable, path_invalid and a read refusal as fixed objects, none invoking anything", async () => {
    const f = fixture([
      { name: "unavailable_tool", arguments: "{}" },
      { name: "check_claims", arguments: "{}" },
      { name: "request_consultation", arguments: JSON.stringify({ question: "Is this right?", artifactPaths: ["input.txt"] }) },
      { name: "write_file", arguments: JSON.stringify({ path: "../escape.txt", content: "x" }) },
      { name: "read_observation", arguments: JSON.stringify({ observationId: randomUUID(), sha256: digest("none"), stream: "stdout", offset: 0, maxBytes: 64 }) },
      write, finish], { maxModelCalls: 8, maxToolCalls: 8 });
    expect(await new GeneralAgentRunner(f.options).run()).toMatchObject({ status: "completed", modelCalls: 7 });
    const [unknown, claims, consultation, path, read] = outputs(f);
    expect(unknown).toEqual(TOOL_ERROR_FEEDBACK.tool_unknown); expect(claims).toEqual(TOOL_ERROR_FEEDBACK.tool_unknown);
    expect(consultation).toEqual(TOOL_ERROR_FEEDBACK.consultation_unavailable);
    expect(path).toEqual(TOOL_ERROR_FEEDBACK.path_invalid);
    expect(read).toEqual(TOOL_ERROR_FEEDBACK.observation_not_authorized);
    expect(f.options.store.events(f.options.jobId).filter(event => event.type === "tool_finished")[4]).toMatchObject({ observationCapture: "not_invoked" });
    expect(f.commands).toEqual(["write:../escape.txt", "write result", expect.stringMatching(/^python3 -I -c/u)]);
    // None of these refusals destroyed the container: the initial one and the verifier only.
    expect(f.create).toHaveBeenCalledTimes(2);
  });
});

/**
 * E1: the runner fixture with the real model and broker against a loopback server, so a cancel, the deadline, a pause, a D4 retry and a
 * bad body go through the real transport, ledger and reply decoder. The sandbox stays mocked; every clock and timer is real. `onRequest`
 * decides each request in arrival order: "hold" keeps it open until `release()`, "cut" destroys the socket after the request arrived,
 * "invalid" answers 200 with a body that is not JSON; otherwise the next scripted action is answered as one native tool call, or, for a
 * `cut` action, as a reply cut while reasoning. The model takes the limits' `modelConfig`; `bodies` holds each request's parsed body.
 */
async function loopbackFixture(actions: Action[], limits: Parameters<typeof fixture>[1] = {}, transport: { recoverable?: boolean } = {}) {
  const f = fixture([], limits);
  vi.mocked(performance.now).mockRestore();
  const hooks: { onRequest?: (index: number) => "hold" | "cut" | "invalid" | void } = {};
  const bodies: Record<string, unknown>[] = [];
  let arrivals = 0, answered = 0;
  const held: (() => void)[] = [];
  const answer = (response: http.ServerResponse) => {
    const action = actions[answered++];
    response.setHeader("content-type", "application/json");
    if (!action) { response.statusCode = 400; response.end("{}"); return; }
    const message = action.reply === "cut" ? { content: "" } : { content: null, tool_calls: [{ id: `call_${answered}`, type: "function",
      function: { name: action.name, arguments: action.arguments } }] };
    response.end(JSON.stringify({ model: "synthetic", choices: [{ message, finish_reason: action.reply === "cut" ? "length" : "tool_calls" }],
      usage: { prompt_tokens: 1, completion_tokens: 1 } }));
  };
  const server = http.createServer((request, response) => {
    const chunks: Buffer[] = [];
    request.on("data", (chunk: Buffer) => chunks.push(chunk));
    request.on("end", () => {
      bodies.push(JSON.parse(Buffer.concat(chunks).toString("utf8")) as Record<string, unknown>);
      const decision = hooks.onRequest?.(arrivals++);
      if (decision === "cut") { request.socket.destroy(); return; }
      if (decision === "invalid") { response.setHeader("content-type", "application/json"); response.end("{\"choices\": [ not json"); return; }
      if (decision === "hold") { held.push(() => answer(response)); return; }
      answer(response);
    });
  });
  await new Promise<void>((resolve, reject) => { server.once("error", reject); server.listen(0, "127.0.0.1", resolve); });
  cleanup.push(() => { server.closeAllConnections(); server.close(); });
  const broker = new PrivateAgentBroker(f.options.store, [{ id: "model", kind: "local_model", endpoint: `http://127.0.0.1:${(server.address() as { port: number }).port}/v1/chat/completions`,
    accountId: "fixture", credentialVersion: 0, privateDataAdmitted: true, loopbackFixture: true, maxResponseBytes: 65536, timeoutMs: 5000, ...(transport.recoverable ? { recoverable: true } : {}) }],
  { scan: async () => { throw new Error("A destination inside the boundary is never scanned."); } });
  const model = new PrivateAgentModel(broker, { destinationId: "model", model: "synthetic", maxOutputTokens: 4096, inputUsdPerMillion: 0, outputUsdPerMillion: 0, thinking: "disabled",
    ...limits.modelConfig }, f.options.jobId, f.options.contextId);
  const rows = () => f.options.store.dispatches(f.options.jobId).map(row => [row.status, row.failure?.code]);
  return { ...f, options: { ...f.options, broker, model }, hooks, rows, bodies, arrivals: () => arrivals, release: () => { for (const go of held.splice(0)) go(); } };
}

describe("E1 recoverability: the writer's model call through the real broker (S1, S2, S3)", () => {
  const events = (f: { options: GeneralJobOptions }) => f.options.store.events(f.options.jobId);
  it("ends a call cancelled mid-request as cancelled_or_deadline with one failed `cancelled` row and nothing unknown, and a rerun stays cancelled", async () => {
    const f = await loopbackFixture([write, finish]);
    const runner = new GeneralAgentRunner(f.options);
    f.hooks.onRequest = () => { runner.cancel(); return "hold"; };
    expect(await runner.run()).toMatchObject({ status: "incomplete", reason: "cancelled_or_deadline", modelCalls: 1 });
    expect(f.rows()).toEqual([["failed", "cancelled"]]);
    expect(events(f).find(event => event.type === "model_request_failed")).toMatchObject({ reason: "model_unavailable", dispatched: true });
    expect(await new GeneralAgentRunner(f.options).run()).toMatchObject({ status: "incomplete", reason: "cancelled_or_deadline" });
    expect(f.arrivals()).toBe(1); expect(f.rows()).toEqual([["failed", "cancelled"]]);
  });
  it("ends a call the run's own deadline cut mid-request as cancelled_or_deadline with one failed `cancelled` row, before the transport timeout", async () => {
    const f = await loopbackFixture([write, finish], { maxElapsedMs: 1500 });
    f.hooks.onRequest = () => "hold";
    const started = performance.now();
    expect(await new GeneralAgentRunner(f.options).run()).toMatchObject({ status: "incomplete", reason: "cancelled_or_deadline", modelCalls: 1 });
    expect(performance.now() - started).toBeLessThan(4500);
    expect(f.rows()).toEqual([["failed", "cancelled"]]);
    expect(events(f).find(event => event.type === "model_request_failed")).toMatchObject({ dispatched: true });
    // The allowance is spent: a rerun ends at its deadline before sending anything.
    expect(await new GeneralAgentRunner(f.options).run()).toMatchObject({ status: "incomplete", reason: "cancelled_or_deadline" });
    expect(f.arrivals()).toBe(1); expect(f.rows()).toEqual([["failed", "cancelled"]]);
  }, 15_000);
  it("ends a call the caller's own signal aborted mid-request as cancelled_or_deadline, and, the job not being cancelled, a rerun completes", async () => {
    const f = await loopbackFixture([write, finish]);
    const external = new AbortController();
    f.hooks.onRequest = index => { if (index === 0) { external.abort(); return "hold"; } };
    expect(await new GeneralAgentRunner(f.options).run(external.signal)).toMatchObject({ status: "incomplete", reason: "cancelled_or_deadline", modelCalls: 1 });
    expect(f.rows()).toEqual([["failed", "cancelled"]]); expect(f.options.store.policy(f.options.jobId).cancelled).toBe(false);
    expect(await new GeneralAgentRunner(f.options).run()).toMatchObject({ status: "completed", reason: "critical_checks_passed" });
    expect(f.rows()).toEqual([["failed", "cancelled"], ["settled", undefined], ["settled", undefined]]);
  });
  it("lets a call paused mid-request settle and its action run, then pauses with nothing open, and the resumed run completes", async () => {
    const f = await loopbackFixture([write, finish]);
    const runner = new GeneralAgentRunner(f.options);
    f.hooks.onRequest = index => { if (index === 0) { runner.pause(); setTimeout(() => f.release(), 50); return "hold"; } };
    expect(await runner.run()).toMatchObject({ status: "paused", reason: "checkpoint_saved", modelCalls: 1 });
    expect(f.commands).toEqual(["write result"]); expect(f.rows()).toEqual([["settled", undefined]]);
    expect(await new GeneralAgentRunner(f.options).run()).toMatchObject({ status: "completed", reason: "critical_checks_passed" });
    expect(f.rows()).toEqual([["settled", undefined], ["settled", undefined]]);
  });
  it("completes a call the broker retried after a cut socket (D4), keeping the superseded attempt, and a run paused after it resumes and completes", async () => {
    const f = await loopbackFixture([write, finish], {}, { recoverable: true });
    const runner = new GeneralAgentRunner(f.options);
    f.hooks.onRequest = index => { if (index === 0) return "cut"; if (index === 1) runner.pause(); };
    expect(await runner.run()).toMatchObject({ status: "paused", reason: "checkpoint_saved", modelCalls: 1 });
    expect(f.rows()).toEqual([["superseded", "upstream_closed"], ["settled", undefined]]);
    expect(await new GeneralAgentRunner(f.options).run()).toMatchObject({ status: "completed", reason: "critical_checks_passed" });
    expect(f.rows()).toEqual([["superseded", "upstream_closed"], ["settled", undefined], ["settled", undefined]]); expect(f.arrivals()).toBe(3);
  }, 15_000);
  it("ends two runs model_unavailable on two bodies that are not JSON, each a failed settlement row with sub-code `other`, and the third run completes", async () => {
    const f = await loopbackFixture([write, finish], { maxModelCalls: 6 });
    f.hooks.onRequest = index => index < 2 ? "invalid" : undefined;
    for (let run = 0; run < 2; run++) expect(await new GeneralAgentRunner(f.options).run()).toMatchObject({ status: "incomplete", reason: "model_unavailable", modelCalls: run + 1 });
    expect(f.options.store.dispatches(f.options.jobId).map(row => row.failure)).toEqual([0, 1].map(() => expect.objectContaining({ phase: "settlement", code: "response_or_usage_invalid", subcode: "other" })));
    expect(f.rows()).toEqual([["failed", "response_or_usage_invalid"], ["failed", "response_or_usage_invalid"]]);
    expect(await new GeneralAgentRunner(f.options).run()).toMatchObject({ status: "completed", reason: "critical_checks_passed" });
    expect(f.arrivals()).toBe(4);
  });
});

describe("E1 recoverability: known limitations of the writer, pinned until their fix", () => {
  it("pins E1 bug (e), which waits for E0's adapter verdict: a cancel during flash_next_v1 token admission ends with the admission stop, not as cancelled", async () => {
    // The broker's own refusal is tested in tests/unit/private-agent-flash-next-admission.test.ts; here the runner maps it. Nothing was sent.
    const f = fixture([write, finish]), runner = new GeneralAgentRunner(f.options), bodySha256 = digest("fixture body"), policySha256 = digest("fixture policy");
    f.complete.mockImplementationOnce(async () => { runner.cancel(); throw new LocalTokenAdmissionError("local_token_admission_cancelled", bodySha256, policySha256); });
    expect(await runner.run()).toMatchObject({ status: "incomplete", reason: LOCAL_TOKEN_ADMISSION_STOP, modelCalls: 1 });
    expect(f.options.store.events(f.options.jobId).find(event => event.type === "model_request_not_dispatched"))
      .toMatchObject({ reason: LOCAL_TOKEN_ADMISSION_STOP, code: "local_token_admission_cancelled", dispatched: false });
    expect(f.options.store.dispatches(f.options.jobId)).toEqual([]);
  });
});

describe("E1 recoverability: the writer's output and workspace bounds (S5, S6)", () => {
  it("keeps the whole observation of an execute whose output reached the 256 KiB cap, shows the model a bounded excerpt marked truncated, and completes", async () => {
    // What DockerSandbox.execute returns on overflow: the first 262,144 bytes of stdout and stderr together (here all stdout) and the host's
    // fixed note appended to stderr. The note is copied from sandbox.ts's execute(); a change there does not fail this test.
    const limit = PRIVATE_SANDBOX_LIMITS.outputBytes, stdout = "0123456789abcdef".repeat(limit / 16);
    const overflow = `\n[host] The command's output exceeded ${limit} bytes; only the first ${limit} bytes of stdout and stderr together, in arrival order, were retained and the rest was discarded. The workspace remains usable: write large output to a file under /workspace and inspect it in parts.`;
    const f = fixture([write, finish], { toolStdout: stdout, toolStderr: overflow });
    expect(await new GeneralAgentRunner(f.options).run()).toMatchObject({ status: "completed", reason: "critical_checks_passed" });
    const finished = f.options.store.events(f.options.jobId).find(event => event.type === "tool_finished" && event.executionCapture === "retained")!;
    expect(finished.captureFailure).toBeUndefined();
    const reference = finished.executionObservation as { snapshot: Parameters<PrivateCheckpointStore["load"]>[0]; stdoutBytes: number; stderrBytes: number };
    expect(reference).toMatchObject({ stdoutBytes: limit, stderrBytes: Buffer.byteLength(overflow) });
    expect(JSON.parse(f.options.checkpoints.load(reference.snapshot)[0]!.bytes.toString("utf8")).result).toEqual({ exitCode: 0, stdout, stderr: overflow });
    const shown = f.requests[1]!.find(message => message.role === "tool")!.content!;
    expect(Buffer.byteLength(shown)).toBeLessThanOrEqual(EXECUTION_OBSERVATION_MAX_BYTES); expect(shown).not.toContain(stdout);
    const excerpt = JSON.parse(shown);
    expect(excerpt).toMatchObject({ kind: "execution_observation", truncated: true, exitCode: 0, stdout: { bytes: limit }, stderr: { bytes: Buffer.byteLength(overflow) } });
    expect(`${excerpt.stderr.head.text}${excerpt.stderr.tail.text}`).toContain(`[host] The command's output exceeded ${limit} bytes`);
  });
  it("tells the model what the checkpoint leaves out when the container's own lister reaches its file cap and its walk limit, and completes with the files that sort first", async () => {
    const f = fixture([write, finish]);
    f.setLister(listedByLister);
    // A bulky directory sorting after input.txt and output.txt holds more entries than the walk's limit.
    const bulk = WORKSPACE_LISTING_MAX_ENTRIES + 4;
    f.afterExecute(command => { if (command === "write result") for (let i = 0; i < bulk; i++) f.mutateWorkspace(`zz/f${String(i).padStart(4, "0")}.txt`, Buffer.from("x")); });
    expect(await new GeneralAgentRunner(f.options).run()).toMatchObject({ status: "completed", reason: "critical_checks_passed" });
    const recorded = f.options.store.events(f.options.jobId), at = recorded.findIndex(event => event.type === "tool_finished"), finished = recorded[at]!;
    expect(finished.captureFailure).toBeUndefined();
    // The walk sees input.txt, output.txt and zz, then stops inside zz at 4,096 entries: 1,022 of zz's files fit the 1,024-file cap, the rest are capped.
    const kept = PRIVATE_SANDBOX_LIMITS.files - 2, capped = WORKSPACE_LISTING_MAX_ENTRIES - 3 - kept;
    expect(finished.captureOmitted).toEqual({ total: capped, reasons: { cap: capped }, complete: false,
      paths: Array.from({ length: WORKSPACE_LISTING_MAX_OMITTED_PATHS }, (_, i) => `zz/f${String(kept + i).padStart(4, "0")}.txt`) });
    const notice = f.requests[1]!.find(message => message.role === "user" && message.content!.includes("workspace_capture_incomplete"))!;
    expect(JSON.parse(notice.content!)).toMatchObject({ warning: "workspace_capture_incomplete", omitted: { total: capped, complete: false } });
    // The checkpoint recorded with that result holds exactly what the capture kept: the depth-first, name-ordered first 1,024 files.
    // The pinned input and deliverable sort before zz/, so pinning them first keeps these same files (E1-L).
    expect(recorded[at - 1]!.type).toBe("checkpoint");
    const files = f.options.checkpoints.load(recorded[at - 1]!.snapshot as Parameters<PrivateCheckpointStore["load"]>[0]).map(file => file.path).sort();
    expect(files).toEqual(["input.txt", "output.txt", ...Array.from({ length: kept }, (_, i) => `zz/f${String(i).padStart(4, "0")}.txt`)]);
  }, 30_000);
});

describe("E1 recoverability: the capture keeps the inputs, the research packet and the deliverables under the file cap (S6, E1-L)", () => {
  /** A bulky directory that sorts before every other path (".") and alone holds more regular files than the 1,024-file cap. */
  const bulky = (f: ReturnType<typeof fixture>) => f.afterExecute(command => {
    if (command === "write result") for (let i = 0; i < PRIVATE_SANDBOX_LIMITS.files + 76; i++) f.mutateWorkspace(`.venv/lib/f${String(i).padStart(4, "0")}.py`, Buffer.from("x"));
  });
  const checkpointAfterAction = (f: ReturnType<typeof fixture>) => {
    const recorded = f.options.store.events(f.options.jobId), at = recorded.findIndex(event => event.type === "tool_finished");
    expect(recorded[at - 1]!.type).toBe("checkpoint");
    return { finished: recorded[at]!, files: f.options.checkpoints.load(recorded[at - 1]!.snapshot as Parameters<PrivateCheckpointStore["load"]>[0]).map(file => file.path) };
  };
  const venv = (count: number) => Array.from({ length: count }, (_, i) => `.venv/lib/f${String(i).padStart(4, "0")}.py`);
  it("keeps the task's input and its required artifact when a bulky directory that sorts first fills the cap, and the run completes", async () => {
    const f = fixture([write, finish]);
    f.setLister(listedByLister); bulky(f);
    expect(await new GeneralAgentRunner(f.options).run()).toMatchObject({ status: "completed", reason: "critical_checks_passed" });
    const { finished, files } = checkpointAfterAction(f);
    // Exactly the two pinned files and the first 1,022 of the directory, in the lister's order.
    expect(files).toEqual([...venv(PRIVATE_SANDBOX_LIMITS.files - 2), "input.txt", "output.txt"]);
    expect(finished.captureOmitted).toEqual({ total: 78, reasons: { cap: 78 }, complete: true,
      paths: Array.from({ length: WORKSPACE_LISTING_MAX_OMITTED_PATHS }, (_, i) => `.venv/lib/f${String(PRIVATE_SANDBOX_LIMITS.files - 2 + i).padStart(4, "0")}.py`) });
    // The runner pinned the deliverable first, then the file it placed.
    expect(f.listedWith.every(pinned => JSON.stringify(pinned) === JSON.stringify(["output.txt", "input.txt"]))).toBe(true);
  }, 30_000);
  it("keeps the research packet and its sources beside the deliverable when a bulky directory that sorts first fills the cap", async () => {
    const phase = await researchWriterPhase(), f = fixture([write, finish], { phase });
    f.setLister(listedByLister); bulky(f);
    expect(await new GeneralAgentRunner(f.options).run()).toMatchObject({ status: "completed", reason: "critical_checks_passed" });
    const { files } = checkpointAfterAction(f);
    expect(files).toEqual(expect.arrayContaining([...phase.files.map(file => file.path), "output.txt"])); expect(files).toHaveLength(PRIVATE_SANDBOX_LIMITS.files);
    expect(f.listedWith[0]).toEqual(["output.txt", ...phase.files.map(file => file.path)]);
  }, 30_000);
  it("reads the pinned files first, so the 128 MiB total reaches them last and names the files it omitted", async () => {
    // Two 64 MiB files sorting first fill the total on their own; read in the lister's order they would push out the input and the deliverable.
    const f = fixture([write, finish]), big = Buffer.alloc(PRIVATE_SANDBOX_LIMITS.fileBytes);
    f.afterExecute(command => { if (command === "write result") { f.mutateWorkspace("a1.bin", big); f.mutateWorkspace("a2.bin", big); } });
    expect(await new GeneralAgentRunner(f.options).run()).toMatchObject({ status: "completed", reason: "critical_checks_passed" });
    const { finished, files } = checkpointAfterAction(f);
    expect(files).toEqual(["a1.bin", "input.txt", "output.txt"]);
    expect(finished.captureOmitted).toEqual({ total: 1, reasons: { total_cap: 1 }, paths: ["a2.bin"], complete: true });
  }, 30_000);
  it("orders the pinned paths deliverables, claims ledger, retained sources, host files, each once, and leaves the sources out when reading them fails", () => {
    const contract = { requiredArtifacts: [{ path: "output/report.md", description: "report" }, { path: "output/claims.json", description: "ledger" }] };
    const checks = [{ id: "structure" }, { id: CLAIMS_LEDGER_CHECK_ID }], files = [{ path: "input/a.md" }, { path: "context/research/evidence.json" }, { path: "input/a.md" }];
    expect(capturePinnedPaths({ contract, checks, files, retainedSources: () => ["sources/0123456789abcdef.bin"] }))
      .toEqual(["output/report.md", "output/claims.json", "sources/0123456789abcdef.bin", "input/a.md", "context/research/evidence.json"]);
    expect(capturePinnedPaths({ contract, checks: [{ id: "structure" }], files, retainedSources: () => { throw new Error("public_source_identity_invalid"); } }))
      .toEqual(["output/report.md", "output/claims.json", "input/a.md", "context/research/evidence.json"]);
  });
  it("pins the claims ledger after the deliverables when the claims check is configured", async () => {
    const f = fixture([write, finish], { claimsLedger: true });
    await new GeneralAgentRunner(f.options).run();
    expect(f.listedWith.length).toBeGreaterThan(0);
    expect(f.listedWith.every(pinned => JSON.stringify(pinned) === JSON.stringify(["output.txt", "output/claims.json", "input.txt"]))).toBe(true);
  });
  it("checkpoints a workspace under both caps exactly as before, in the lister's order, though a pinned path sorts last", async () => {
    // The required artifact `zz-output.txt` sorts after every other file; the capture reads it first but lists it where the lister does.
    const contract: GeneralJobContract = { version: 1, goal: "Compute a synthetic result from the input and save it.", requiredArtifacts: [{ path: "zz-output.txt", description: "Computed output" }],
      requiredChecks: ["fixture_check"], maxModelCalls: 4, maxToolCalls: 5, maxElapsedMs: 10_000 };
    const files = [{ path: "input.txt", bytes: Buffer.from("synthetic input") }];
    const f = fixture([write, finish], { phase: { contract, files, checks: [{ id: "fixture_check", python: "# fixed synthetic host check" }] } });
    f.setLister(listedByLister);
    f.afterExecute(command => { if (command === "write result") { f.mutateWorkspace("zz-output.txt", Buffer.from("result")); f.mutateWorkspace("b-notes.md", Buffer.from("notes")); } });
    await new GeneralAgentRunner(f.options).run();
    const { finished, files: kept } = checkpointAfterAction(f);
    expect(f.listedWith[0]).toEqual(["zz-output.txt", "input.txt"]);
    expect(kept).toEqual(["b-notes.md", "input.txt", "output.txt", "zz-output.txt"]); expect(finished.captureOmitted).toBeUndefined();
    // The same contents listed with nothing pinned give the same listing, so the same snapshot and fingerprint.
    const contents = new Map(kept.map(path => [path, Buffer.from("x")]));
    expect(listedByLister(contents, ["zz-output.txt", "input.txt"])).toEqual(listedByLister(contents));
  }, 30_000);
});
