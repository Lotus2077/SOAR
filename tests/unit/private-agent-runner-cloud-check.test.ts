import Database from "better-sqlite3";
import http from "node:http";
import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PrivateAgentStore } from "../../src/main/private-agent/store";
import { PrivateAgentBroker } from "../../src/main/private-agent/broker";
import { PrivateCheckpointStore } from "../../src/main/private-agent/checkpoints";
import { canonical, digest } from "../../src/main/private-agent/contracts";
import { PrivateAgentModel, type GeneralMessage } from "../../src/main/private-agent/model";
import { GeneralAgentRunner, type GeneralJobOptions } from "../../src/main/private-agent/runner";
import { DockerSandbox } from "../../src/main/private-agent/sandbox";
import { CLOUD_CHECK_DESTINATION_ID, CLOUD_CHECK_PURPOSE, CLOUD_CHECK_REVISION_INSTRUCTION, GeneralCloudCheck, cloudCheckDeliverableSha256,
  type CloudCheckLedger } from "../../src/main/private-agent/cloud-check";
import { CLOUD_CHECK_FILES_ENV, cloudCheckFormatOf } from "../../src/main/private-agent/cloud-check-extract";
import { retainPublicSource } from "../../src/main/private-agent/public-sources";
import { workspaceListing } from "../helpers/workspace-listing";
import { resolveCloudCheckProfile, type CloudCheckProfile } from "../../src/main/general-tasks/cloud-check-config";
import { CLOUD_CHECK_LEDGER_FILE, openCloudCheckLedger } from "../../src/main/general-tasks/cloud-check-ledger";

/**
 * The cloud check inside the runner's two completion paths (docs/experiments/cloud-check-card-2026-12-05.md, section 2): the real broker
 * sends each check to a loopback fake checker; the sandbox and the local model are fakes. Nothing leaves 127.0.0.1.
 */
const cleanups: (() => void | Promise<void>)[] = [];
afterEach(async () => { vi.restoreAllMocks(); for (const cleanup of cleanups.splice(0).reverse()) await cleanup(); });
const write = (text: string) => ({ name: "execute", arguments: canonical({ command: `write ${text}` }) });
const finish = { name: "finish", arguments: canonical({ summary: "Report written" }) };
const SOURCE = "The approved budget is 30 dollars.";
const MODEL = "fixture-checker";
const PUBLIC_URL = "http://127.0.0.1:2/facts";

interface Checker { requests: Record<string, unknown>[]; mode: "judge" | "invalid" | "status500"; usage: boolean }
/** A fake checker: a unit naming "30" is bound to the source's passage; any other consequential unit is unsupported, with a rewrite. */
async function checker(): Promise<{ endpoint: string; state: Checker }> {
  const state: Checker = { requests: [], mode: "judge", usage: true };
  const server = http.createServer((request, response) => {
    let body = ""; request.on("data", chunk => { body += chunk; }); request.on("end", () => {
      const parsed = JSON.parse(body) as { messages: { content: string }[] }; state.requests.push(parsed);
      if (state.mode === "status500") { response.statusCode = 500; response.end("{}"); return; }
      const packet = JSON.parse(parsed.messages[1]!.content) as { sources: { passages: { id: string; text: string }[] }[]; deliverable: { units: { id: string; text: string }[] }[] };
      const passage = packet.sources.flatMap(source => source.passages).find(item => item.text.includes("30 dollars"))!;
      const units = packet.deliverable.flatMap(file => file.units).map(unit => unit.text.includes("30") ?
        { id: unit.id, kind: "number", status: "bound", quotes: [{ passage: passage.id, text: "30 dollars" }] } :
        { id: unit.id, kind: "number", status: "unsupported", reason: "The source gives 30 dollars.", rewrite: "The approved budget is 30 dollars." });
      const content = state.mode === "invalid" ? "not json" : canonical({ units });
      response.setHeader("content-type", "application/json");
      response.end(canonical({ model: MODEL, choices: [{ finish_reason: "stop", message: { role: "assistant", content } }],
        ...(state.usage ? { usage: { prompt_tokens: 1000, completion_tokens: 200, total_tokens: 1200 } } : {}) }));
    });
  });
  await new Promise<void>((yes, no) => { server.once("error", no); server.listen(0, "127.0.0.1", yes); });
  cleanups.push(() => new Promise<void>(yes => { server.closeAllConnections(); server.close(() => yes()); }));
  return { endpoint: `http://127.0.0.1:${(server.address() as { port: number }).port}/v1/chat/completions`, state };
}
function ledger(): CloudCheckLedger & { calls: string[] } {
  const calls: string[] = [];
  return { calls, status: () => ({ open: true }), reserve: request => { calls.push(`reserve:${request.maxMicrousd}`); return { ok: true, reservationId: request.operationId }; },
    settle: (_id, actual, basis) => { calls.push(`settle:${actual}:${basis}`); }, release: (_id, disposition) => { calls.push(`release:${disposition}`); },
    stop: reason => { calls.push(`stop:${reason}`); } };
}

/** A ready profile on the loopback checker, priced as the fixture's check config, for the check's real ledger file. */
function ledgerProfile(endpoint: string, directory: string): CloudCheckProfile {
  const fields = { ENDPOINT: endpoint, LOOPBACK_FIXTURE: "true", LEDGER_DIR: directory, MODEL, ACCOUNT_ID: "fixture", CREDENTIAL_VERSION: "1", API_KEY: "fixture-key", INPUT_MICROUSD_PER_MILLION: "2000000",
    OUTPUT_MICROUSD_PER_MILLION: "10000000", TIMEOUT_MS: "5000", PRIVATE_MARKERS: "Quillon Ashgrove", ALLOCATION_MICROUSD: "30000000", CAMPAIGN_ID: "runner-fixture" };
  const profile = resolveCloudCheckProfile({ NODE_ENV: "test", ...Object.fromEntries(Object.entries(fields).map(([name, value]) => [`SOAR_CLOUD_CHECK_${name}`, value])) });
  if (!profile) throw new Error("the fixture profile is not ready");
  return profile;
}

async function fixture(actions: { name: string; arguments: string }[], { maxModelCalls = 6, checked = true, checkLedger = ledger(), publicSource = undefined as Buffer | undefined,
  realLedger = false } = {}) {
  const { endpoint, state } = await checker();
  const directory = mkdtempSync(join(tmpdir(), "soar-runner-cloud-check-")); cleanups.push(() => rmSync(directory, { recursive: true, force: true }));
  // The check's own ledger file, as the app opens it beside the general tasks' data.
  const realCheckLedger = realLedger ? openCloudCheckLedger(directory, ledgerProfile(endpoint, directory)) : undefined;
  if (realCheckLedger) cleanups.push(() => { realCheckLedger.close(); });
  const db = new Database(join(directory, "db.sqlite")); cleanups.push(() => { db.close(); }); const store = new PrivateAgentStore(db);
  const jobId = randomUUID(), contextId = randomUUID(), checkpoints = new PrivateCheckpointStore(directory, jobId);
  store.createJob({ version: 1, id: jobId, mode: "cloud_help", revision: 0, cancelled: false, destinations: ["local", "public", CLOUD_CHECK_DESTINATION_ID], maxRequests: 20, maxFeeMicrousd: 8_000_000 });
  const files = [{ path: "input/01-brief.txt", bytes: Buffer.from(SOURCE) }];
  const contract = { version: 1 as const, goal: "Write the budget report", requiredArtifacts: [{ path: "output/report.md", description: "report" }], requiredChecks: ["check"], maxModelCalls, maxToolCalls: 10, maxElapsedMs: 60_000 };
  store.createContext({ id: contextId, jobId, sources: [canonical(contract), canonical(files.map(file => ({ path: file.path, sha256: digest(file.bytes) }))), ...files.map(file => file.bytes)]
    .map((value, i) => ({ id: `s${i}`, version: digest(value), classification: "private", synthetic: true })) });
  const config = { destinationId: CLOUD_CHECK_DESTINATION_ID, model: MODEL, inputMicrousdPerMillion: 2_000_000, outputMicrousdPerMillion: 10_000_000 };
  const broker = new PrivateAgentBroker(store, [
    { id: "local", kind: "local_model", endpoint: "http://127.0.0.1:1/local", accountId: "fixture", credentialVersion: 0, privateDataAdmitted: false, syntheticOnly: true, loopbackFixture: true, maxResponseBytes: 8192, timeoutMs: 1000 },
    { id: "public", kind: "public_web", endpoint: "http://127.0.0.1:2/", accountId: "fixture", credentialVersion: 0, privateDataAdmitted: false, loopbackFixture: true, maxResponseBytes: 8192, timeoutMs: 1000 },
    { id: CLOUD_CHECK_DESTINATION_ID, kind: "cloud_model", endpoint, accountId: "fixture", credentialVersion: 1, apiKey: "fixture-key", syntheticOnly: true, privateDataAdmitted: false,
      grantFreeSynthetic: true, loopbackFixture: true, maxResponseBytes: 1024 * 1024, timeoutMs: 5000 }],
  { scan: async () => ({ complete: true, blocked: false, detector: "fixture" }) });
  const model = new PrivateAgentModel(broker, { destinationId: "local", model: "fixture-local", maxOutputTokens: 128, inputUsdPerMillion: 0, outputUsdPerMillion: 0, thinking: "disabled" }, jobId, contextId);
  const cloudCheck = checked ? new GeneralCloudCheck({ identity: digest("profile"), brief: "Write the budget report.", inputPaths: files.map(file => file.path), excludedPaths: [],
    config, timeoutMs: 5000, taskCapMicrousd: 8_000_000, scan: { markers: ["Quillon Ashgrove"], endpointHosts: ["192.0.2.7"] }, ledger: realCheckLedger ?? checkLedger, broker, store }) : undefined;
  const options: GeneralJobOptions = { jobId, contextId, store, broker, checkpoints, model, files, contract, imageId: `sha256:${"a".repeat(64)}`,
    checks: [{ id: "check", python: "# trusted fixture" }], ...(cloudCheck ? { cloudCheck } : {}) };
  if (publicSource) {
    // A public source retained in the job's own public context, as a web task's retrieval keeps one: under sources/<hex>.bin.
    const publicContext = randomUUID();
    store.createContext({ id: publicContext, jobId, sources: [{ id: "p0", version: digest("public brief"), classification: "public", synthetic: false }] });
    const { text: _text, ...preview } = broker.preview({ jobId, contextId: publicContext, destinationId: "public", purpose: "public source retrieval", method: "GET", url: PUBLIC_URL, maxFeeMicrousd: 0 });
    const row = store.commit({ ...preview, reservedFeeMicrousd: 0, scan: { status: "not_required_for_synthetic_local_test" } }, () => {});
    store.settle(row.id, 0, digest(publicSource));
    retainPublicSource(store, checkpoints, { jobId, contextId: publicContext, url: PUBLIC_URL, bytes: publicSource, receipt: store.dispatch(row.id) });
  }
  const requests: GeneralMessage[][] = [], extracts: string[][] = [];
  vi.spyOn(DockerSandbox, "currentEndpoint").mockResolvedValue("unix:///tmp/fixture.sock"); vi.spyOn(DockerSandbox, "cleanupOwnedContext").mockResolvedValue();
  vi.spyOn(DockerSandbox, "create").mockImplementation(async input => {
    const content = new Map(input.files.map(file => [file.path, Buffer.from(file.bytes)]));
    return { async execute(command: string) {
      // The extractor's container holds exactly the requested files, under their aliases: each is one block, in the format its name gives.
      if (command.startsWith(`${CLOUD_CHECK_FILES_ENV}=`)) {
        const requested = JSON.parse(Buffer.from(/^SOAR_CLOUD_CHECK_FILES='([^']+)'/u.exec(command)![1]!, "base64").toString("utf8")) as { path: string; role: string }[];
        expect([...content.keys()].sort()).toEqual(requested.map(item => item.path).sort());
        extracts.push(requested.map(item => `${item.role}:${item.path}`));
        const documents = requested.map(({ path, role }) => ({ path, role, format: cloudCheckFormatOf(path),
          blocks: [{ type: role === "deliverable" || cloudCheckFormatOf(path) !== "text" ? "paragraph" : "line", text: content.get(path)!.toString("utf8") }] }));
        return { exitCode: 0, stdout: canonical({ version: 1, documents, unreadable: [] }), stderr: "" };
      }
      const written = /^write(?:@(\S+))? (.+)$/u.exec(command);
      if (written) content.set(written[1] ?? "output/report.md", Buffer.from(written[2]!));
      return { exitCode: 0, stdout: "fixture evidence", stderr: "" };
    }, async listFiles() { return workspaceListing(content); }, async readFile(path: string) { return Buffer.from(content.get(path)!); }, async close() {} } as unknown as DockerSandbox;
  });
  vi.spyOn(model, "complete").mockImplementation(async messages => {
    requests.push(structuredClone(messages)); const n = requests.length, action = actions[n - 1];
    if (!action) throw new Error("unexpected local request");
    const { text: _text, ...preview } = broker.preview({ jobId, contextId, destinationId: "local", purpose: "agent reasoning and tool selection", method: "POST", body: canonical(messages), maxFeeMicrousd: 0 });
    const row = store.commit({ ...preview, reservedFeeMicrousd: 0, scan: { status: "not_required_inside_boundary" } }, () => {}); store.settle(row.id, 0, digest(canonical(action)));
    return { content: "", toolCalls: [{ id: `tool_${n}`, type: "function", function: action }], finishReason: "tool_calls", costUsd: 0, durationMs: 1 };
  });
  const events = () => store.events(jobId).filter(event => event.contextId === contextId);
  const finishOutputs = () => events().filter(event => event.type === "tool_finished" && typeof event.output === "string" && (event.output as string).includes('"checks"'))
    .map(event => JSON.parse(event.output as string) as Record<string, unknown>);
  return { options, store, jobId, contextId, state, requests, extracts, events, finishOutputs, checkLedger, directory, realCheckLedger };
}

describe("the cloud check in the runner", () => {
  it("returns failing units at finish, then completes once the revised deliverable binds", async () => {
    const f = await fixture([write("The budget is 40 dollars."), finish, write("The budget is 30 dollars."), finish]);
    expect(await new GeneralAgentRunner(f.options).run()).toMatchObject({ status: "completed", reason: "critical_checks_passed" });
    expect(f.state.requests).toHaveLength(2);
    const [first, second] = f.finishOutputs();
    expect(first).toMatchObject({ complete: false, cloudCheck: { passed: false, revisionsLeft: 1, instruction: CLOUD_CHECK_REVISION_INSTRUCTION,
      failingUnits: [{ unit: "U1", file: "output/report.md", status: "unsupported", reason: "The source gives 30 dollars.", rewrite: "The approved budget is 30 dollars." }] } });
    expect(second).toMatchObject({ complete: true }); expect(second).not.toHaveProperty("cloudCheck");
    const verdicts = f.events().filter(event => event.type === "cloud_check_verdict");
    expect(verdicts.map(event => [event.outcome, event.revise])).toEqual([["failed", true], ["passed", false]]);
    expect(verdicts[1]!.deliverableSha256).toBe(cloudCheckDeliverableSha256([{ path: "output/report.md", bytes: Buffer.from("The budget is 30 dollars.") }]));
    // Each check sent the input and the deliverable, and only them; both calls settled at the reported usage.
    expect(f.extracts).toEqual([["source:files/01.txt", "deliverable:files/02.md"], ["source:files/01.txt", "deliverable:files/02.md"]]);
    const rows = f.store.dispatches(f.jobId).filter(row => row.purpose === CLOUD_CHECK_PURPOSE);
    expect(rows.map(row => [row.status, row.feeMicrousd])).toEqual([["settled", 4000], ["settled", 4000]]);
    expect(f.checkLedger.calls.filter(call => call.startsWith("settle"))).toEqual(["settle:4000:usage", "settle:4000:usage"]);
    // The packet carries no file path and no tool log; the writer's own requests never mention the check before a finish result does.
    for (const request of f.state.requests) expect(JSON.stringify(request)).not.toMatch(/output\/report\.md|input\/01-brief\.txt|execute/u);
    expect(JSON.stringify(f.requests[0])).not.toMatch(/cloud check|checker/iu);
  });

  it("reserves and settles each call, a revision's included, in the check's own ledger file", async () => {
    const f = await fixture([write("The budget is 40 dollars."), finish, write("The budget is 30 dollars."), finish], { realLedger: true });
    expect(await new GeneralAgentRunner(f.options).run()).toMatchObject({ status: "completed", reason: "critical_checks_passed" });
    const file = new Database(join(f.directory, CLOUD_CHECK_LEDGER_FILE), { readonly: true }); cleanups.push(() => { file.close(); });
    const rows = file.prepare("SELECT row_type, amount_microusd, session_id, cloud_egress_admission_id FROM budget_ledger_entries WHERE row_type != 'campaign'").all() as
      { row_type: string; amount_microusd: number; session_id: string | null; cloud_egress_admission_id: string | null }[];
    // The ledger reserves the store's own figure for each call and settles the reported usage, as the store does.
    const dispatched = f.store.dispatches(f.jobId).filter(row => row.purpose === CLOUD_CHECK_PURPOSE);
    const reservations = rows.filter(row => row.row_type === "reservation");
    expect(reservations.map(row => row.amount_microusd).sort()).toEqual(dispatched.map(row => row.reservedFeeMicrousd).sort());
    expect(rows.filter(row => row.row_type === "settlement").map(row => row.amount_microusd)).toEqual([4000, 4000]);
    expect(rows.filter(row => !["reservation", "settlement"].includes(row.row_type))).toEqual([]);
    // Each call is its own ledger session and egress admission, named by the task, and the ledger stays open.
    expect(new Set(reservations.map(row => row.session_id)).size).toBe(2);
    expect(new Set(reservations.map(row => row.cloud_egress_admission_id)).size).toBe(2);
    for (const row of reservations) expect(row.session_id!.startsWith(`${f.jobId}:`)).toBe(true);
    expect(f.realCheckLedger!.status()).toEqual({ open: true });
  });

  it("reads a retained public source by the type its bytes show and a deliverable under any name the export allows, and maps both back", async () => {
    const page = Buffer.from("\uFEFF  <!doctype html><p>The approved budget is 30 dollars.</p>");
    const f = await fixture([write("The budget is 30 dollars."), { name: "execute", arguments: canonical({ command: "write@output/Q&A(draft).md The plan costs 40 dollars." }) }, finish,
      { name: "execute", arguments: canonical({ command: "write@output/Q&A(draft).md The plan costs 30 dollars." }) }, finish], { publicSource: page });
    expect(await new GeneralAgentRunner(f.options).run()).toMatchObject({ status: "completed" });
    // The source kept as sources/<hex>.bin is read as HTML; the odd deliverable name travels as an alias.
    expect(f.extracts[0]).toEqual(["source:files/01.txt", "source:files/02.html", "deliverable:files/03.md", "deliverable:files/04.md"]);
    const packet = JSON.parse((f.state.requests[0]!.messages as { content: string }[])[1]!.content) as { sources: { kind: string; format: string }[] };
    expect(packet.sources.map(source => [source.kind, source.format])).toEqual([["input", "text"], ["public_source", "html"]]);
    // The failing unit names the workspace path, never the alias.
    expect(f.finishOutputs()[0]).toMatchObject({ complete: false, cloudCheck: { failingUnits: [{ file: "output/Q&A(draft).md", text: "The plan costs 40 dollars." }] } });
    for (const request of f.state.requests) expect(JSON.stringify(request)).not.toMatch(/Q&A|sources\/|files\/|127\.0\.0\.1/u);
  });

  it("keeps the writer's prompt identical to an unchecked run's", async () => {
    const checked = await fixture([write("The budget is 30 dollars."), finish]);
    await new GeneralAgentRunner(checked.options).run();
    const plain = await fixture([write("The budget is 30 dollars."), finish], { checked: false });
    await new GeneralAgentRunner(plain.options).run();
    const system = (messages: GeneralMessage[]) => messages.filter(message => message.role === "system").map(message => message.content);
    expect(system(checked.requests[0]!)).toEqual(system(plain.requests[0]!));
    expect(checked.state.requests).toHaveLength(1); expect(plain.state.requests).toHaveLength(0);
    // The check binds the run's identity, though, so a checked run never resumes as an unchecked one.
    const started = (f: typeof checked) => f.events().find(event => event.type === "started")!;
    expect(started(checked).identity).not.toBe(started(plain).identity);
  });

  it("never sends an unchanged deliverable twice and holds it once the revisions are spent", async () => {
    const f = await fixture([write("The budget is 40 dollars."), finish, finish, finish]);
    expect(await new GeneralAgentRunner(f.options).run()).toMatchObject({ status: "incomplete", reason: "held_unsupported" });
    expect(f.state.requests).toHaveLength(1);
    const verdicts = f.events().filter(event => event.type === "cloud_check_verdict");
    expect(verdicts.map(event => [event.outcome, event.reused ?? false])).toEqual([["failed", false], ["failed", true], ["held", true]]);
    expect(verdicts[2]).toMatchObject({ hold: "held_unsupported", cause: "unchanged_deliverable", judged: true });
    expect(f.finishOutputs().at(-1)).toMatchObject({ complete: false, cloudCheck: { passed: false, held: "held_unsupported" } });
  });

  it("holds a deliverable that fails at the allowance's end, which cannot revise", async () => {
    const f = await fixture([write("The budget is 40 dollars.")], { maxModelCalls: 1 });
    expect(await new GeneralAgentRunner(f.options).run()).toMatchObject({ status: "incomplete", reason: "held_unsupported" });
    expect(f.events().find(event => event.type === "cloud_check_verdict")).toMatchObject({ trigger: "allowance", outcome: "held", cause: "failed_at_allowance" });
    expect(f.events().find(event => event.type === "host_validation_finished")).toMatchObject({ passed: false, cloudCheck: { held: "held_unsupported" } });
  });

  it("completes at the allowance's end when the deliverable binds", async () => {
    const f = await fixture([write("The budget is 30 dollars.")], { maxModelCalls: 1 });
    expect(await new GeneralAgentRunner(f.options).run()).toMatchObject({ status: "completed", reason: "critical_checks_passed_at_allowance" });
    expect(f.events().find(event => event.type === "host_validation_finished")).toMatchObject({ passed: true });
  });

  it("holds as check_unavailable on a transport failure, which is never retried", async () => {
    const f = await fixture([write("The budget is 30 dollars."), finish]);
    f.state.mode = "status500";
    expect(await new GeneralAgentRunner(f.options).run()).toMatchObject({ status: "incomplete", reason: "check_unavailable" });
    expect(f.state.requests).toHaveLength(1);
    expect(f.checkLedger.calls).toEqual([expect.stringMatching(/^reserve:/u), "release:rejected"]);
  });

  it("re-asks once on an invalid reply, counting it, then holds", async () => {
    const f = await fixture([write("The budget is 30 dollars."), finish]);
    f.state.mode = "invalid";
    expect(await new GeneralAgentRunner(f.options).run()).toMatchObject({ status: "incomplete", reason: "check_unavailable" });
    expect(f.state.requests).toHaveLength(2);
    expect(f.events().filter(event => event.type === "cloud_check_started").map(event => event.reask)).toEqual([false, true]);
    expect(f.events().find(event => event.type === "cloud_check_verdict")).toMatchObject({ hold: "check_unavailable", cause: "reply_invalid", calls: 2 });
  });

  it("closes an open check operation and holds when the check fails unexpectedly", async () => {
    const broken = ledger(); broken.settle = () => { throw new Error("ledger exploded"); };
    const f = await fixture([write("The budget is 30 dollars."), finish], { checkLedger: broken });
    expect(await new GeneralAgentRunner(f.options).run()).toMatchObject({ status: "incomplete", reason: "check_unavailable" });
    const started = f.events().filter(event => event.type === "cloud_check_started"), finished = f.events().filter(event => event.type === "cloud_check_finished");
    expect(started).toHaveLength(1); expect(finished).toEqual([expect.objectContaining({ operationId: started[0]!.operationId, result: "error" })]);
    expect(f.events().find(event => event.type === "cloud_check_verdict")).toMatchObject({ hold: "check_unavailable", cause: "check_error" });
  });

  it("refuses to replay an unresolved check operation", async () => {
    const f = await fixture([write("The budget is 30 dollars."), finish]);
    f.store.append(f.jobId, { type: "cloud_check_started", operationId: randomUUID(), contextId: f.contextId });
    expect(await new GeneralAgentRunner(f.options).run()).toMatchObject({ status: "incomplete", reason: "unresolved_operation_no_replay" });
    expect(f.state.requests).toHaveLength(0);
  });

  /** The runner's private steps, so a test can make the check's own read of the retained sources, or its record of a hold, fail. */
  const runnerSteps = GeneralAgentRunner.prototype as unknown as { retainedSources: () => unknown[]; record: (event: Record<string, unknown>) => void };
  /** Every read of the retained sources after the container checks' first one fails, as a broken retained source would. */
  function failRetainedReadsAfterFirst() {
    const original = runnerSteps.retainedSources; let reads = 0;
    vi.spyOn(runnerSteps, "retainedSources").mockImplementation(function (this: unknown) { if (++reads > 1) throw new Error("public_source_identity_invalid"); return original.call(this); });
  }

  it("holds a deliverable that would pass when the check's own setup throws, at a finish and at the allowance's end", async () => {
    const atFinish = await fixture([write("The budget is 30 dollars."), finish]);
    failRetainedReadsAfterFirst();
    expect(await new GeneralAgentRunner(atFinish.options).run()).toMatchObject({ status: "incomplete", reason: "check_unavailable" });
    expect(atFinish.state.requests).toHaveLength(0);
    expect(atFinish.events().find(event => event.type === "cloud_check_verdict")).toMatchObject({ trigger: "finish", outcome: "held", cause: "check_error", calls: 0 });
    vi.restoreAllMocks();
    const atAllowance = await fixture([write("The budget is 30 dollars.")], { maxModelCalls: 1 });
    failRetainedReadsAfterFirst();
    expect(await new GeneralAgentRunner(atAllowance.options).run()).toMatchObject({ status: "incomplete", reason: "check_unavailable" });
    expect(atAllowance.state.requests).toHaveLength(0);
    expect(atAllowance.events().find(event => event.type === "host_validation_finished")).toMatchObject({ passed: false, cloudCheck: { held: "check_unavailable" } });
  });

  it("holds a deliverable that shows no visible text, at a finish and at the allowance's end, sending nothing", async () => {
    const atFinish = await fixture([write(" "), finish]);
    expect(await new GeneralAgentRunner(atFinish.options).run()).toMatchObject({ status: "incomplete", reason: "check_unreadable" });
    expect(atFinish.events().find(event => event.type === "cloud_check_verdict")).toMatchObject({ trigger: "finish", outcome: "held", cause: "no_visible_text", calls: 0 });
    expect(atFinish.finishOutputs()).toMatchObject([{ complete: false, cloudCheck: { passed: false, held: "check_unreadable" } }]);
    const atAllowance = await fixture([write(" ")], { maxModelCalls: 1 });
    expect(await new GeneralAgentRunner(atAllowance.options).run()).toMatchObject({ status: "incomplete", reason: "check_unreadable" });
    expect(atAllowance.events().find(event => event.type === "host_validation_finished")).toMatchObject({ passed: false, cloudCheck: { held: "check_unreadable" } });
    for (const f of [atFinish, atAllowance]) { expect(f.state.requests).toHaveLength(0); expect(f.checkLedger.calls).toEqual([]); expect(f.extracts).toHaveLength(1); }
  });

  it("never completes a run when recording the check's hold itself fails", async () => {
    const f = await fixture([write("The budget is 30 dollars."), finish], { maxModelCalls: 2 });
    failRetainedReadsAfterFirst();
    const original = runnerSteps.record;
    vi.spyOn(runnerSteps, "record").mockImplementation(function (this: unknown, event: Record<string, unknown>) {
      if (event.type === "cloud_check_verdict") throw new Error("store unavailable"); return original.call(this, event);
    });
    const result = await new GeneralAgentRunner(f.options).run();
    expect(result.status).toBe("incomplete"); expect(result.reason).not.toMatch(/^critical_checks_passed/u);
    expect(f.state.requests).toHaveLength(0);
    expect(f.events().filter(event => event.type === "cloud_check_verdict")).toEqual([]);
    expect(f.finishOutputs()).toEqual([]);
  });
});
