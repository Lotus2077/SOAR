import http from "node:http";
import type { AddressInfo } from "node:net";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { resolveCloudCheckProfile, type CloudCheckProfile } from "../../src/main/general-tasks/cloud-check-config";
import type { CloudCheckExtraction } from "../../src/main/private-agent/cloud-check-extract";
import { PROBE_PLANTED_MARKER, guardOutboundRequests, parseProbeArguments, plantMarker, runProbe, scratchProfile, type ProbeDependencies, type ProbeMode }
  from "../../scripts/cloud-check-probe";

const cleanups: (() => void | Promise<void>)[] = [];
afterEach(async () => { for (const done of cleanups.splice(0).reverse()) await done(); });
function folder(): string {
  const path = mkdtempSync(join(tmpdir(), "soar-cloud-check-probe-")); cleanups.push(() => rmSync(path, { recursive: true, force: true }));
  return path;
}
const MODEL = "fixture-check-model", NOW = new Date("2026-12-07T10:00:00.000Z");
/** A loopback provider that counts the requests it receives and answers each with `reply`. */
async function provider() {
  const bodies: string[] = [];
  let reply: () => unknown = () => ({});
  const server = http.createServer((request, response) => {
    const chunks: Buffer[] = [];
    request.on("data", (chunk: Buffer) => { chunks.push(chunk); });
    request.on("end", () => {
      bodies.push(Buffer.concat(chunks).toString("utf8"));
      response.statusCode = 200; response.setHeader("content-type", "application/json"); response.end(JSON.stringify(reply()));
    });
  });
  await new Promise<void>(resolve => { server.listen(0, "127.0.0.1", () => resolve()); });
  cleanups.push(() => new Promise<void>(resolve => { server.closeAllConnections(); server.close(() => resolve()); }));
  return { port: (server.address() as AddressInfo).port, bodies, answer(next: () => unknown) { reply = next; } };
}
/** An OpenAI-style completion: every unit classed `none`, with usage that costs 4,000 micro-dollars at USD 2 and 10 per million. */
const completion = (model = MODEL) => ({ model, choices: [{ index: 0, message: { role: "assistant", content: JSON.stringify({ units: [{ id: "U1", kind: "none" }, { id: "U2", kind: "none" }] }) },
  finish_reason: "stop" }], usage: { prompt_tokens: 1000, completion_tokens: 200, total_tokens: 1200 } });
/** A ready profile on the loopback fixture, as the test runner admits one. Fixture values only: no real endpoint, account, key or person. */
function profile(port: number, ledgerDirectory: string): CloudCheckProfile {
  const fields = { ENDPOINT: `http://127.0.0.1:${port}/v1/chat/completions`, LOOPBACK_FIXTURE: "true", MODEL, ACCOUNT_ID: "acct-fixture-probe", CREDENTIAL_VERSION: "1",
    API_KEY: "fixture-probe-key-8d2e", INPUT_MICROUSD_PER_MILLION: "2000000", OUTPUT_MICROUSD_PER_MILLION: "10000000", TIMEOUT_MS: "5000", PRIVATE_MARKERS: "Quillon Ashgrove",
    ALLOCATION_MICROUSD: "30000000", CAMPAIGN_ID: "probe-fixture", LEDGER_DIR: ledgerDirectory };
  const resolved = resolveCloudCheckProfile({ NODE_ENV: "test", ...Object.fromEntries(Object.entries(fields).map(([name, value]) => [`SOAR_CLOUD_CHECK_${name}`, value])) });
  if (!resolved) throw new Error("the fixture profile is not ready");
  return resolved;
}
/** The PROBE task's shape: a brief, one source and the fixed memo. */
function probeTask(): string {
  const directory = folder();
  writeFileSync(join(directory, "brief.md"), "Write a short memo on the synthetic Ostrava pilot's budget.\n");
  mkdirSync(join(directory, "input")); writeFileSync(join(directory, "input", "notes.txt"), "The pilot budget is USD 40 per seat.\n");
  mkdirSync(join(directory, "output")); writeFileSync(join(directory, "output", "memo.md"), "# Memo\n\nThe pilot budget is USD 40 per seat.\n");
  return directory;
}
/** The container's extraction stood in for by one block a non-empty line, read from the very bytes the check passes. */
function extraction(requested: readonly { path: string; role: "source" | "deliverable" }[], files: ReadonlyMap<string, Buffer>): CloudCheckExtraction {
  return { version: 1, unreadable: [], documents: requested.map(item => {
    const lines = files.get(item.path)!.toString("utf8").split("\n").map(line => line.trim()).filter(Boolean);
    return item.role === "source" ? { path: item.path, role: "source", format: "text", blocks: lines.map(text => ({ type: "line", text })) }
      : { path: item.path, role: "deliverable", format: "markdown", blocks: lines.map(text => ({ type: "paragraph", text })) };
  }) } as CloudCheckExtraction;
}
async function setup() {
  const server = await provider(), ledgerDirectory = folder();
  const extracted: string[][] = [];
  const deps: ProbeDependencies = { profile: profile(server.port, ledgerDirectory), endpointHosts: ["endpoint.fixture.test"], now: () => NOW,
    extract: async ({ requested, files }) => { extracted.push(requested.map(item => item.path)); return extraction(requested, files); } };
  return { server, ledgerDirectory, deps, extracted, task: probeTask(), out: () => join(folder(), "probe-out") };
}

describe("the probe's arguments", () => {
  it("takes --mode, --task and --out once each, after an optional --", () => {
    expect(parseProbeArguments(["--", "--mode", "live", "--task", "t", "--out", "o"])).toMatchObject({ mode: "live" });
    for (const bad of [["--mode", "live", "--task", "t"], ["--mode", "dry", "--task", "t", "--out", "o"], ["--mode", "live", "--mode", "live", "--task", "t", "--out", "o"],
      ["--mode", "live", "--task", "t", "--out", "o", "--extra", "x"]]) expect(() => parseProbeArguments(bad)).toThrow("probe_arguments_invalid");
  });
});

describe("the probe's refusals send nothing", () => {
  const expected: Record<Exclude<ProbeMode, "live">, { hold: string; cause: RegExp }> = {
    "refuse-task-cap": { hold: "check_unavailable", cause: /^task_cap$/u },
    "refuse-allocation": { hold: "check_unavailable", cause: /^ledger_campaign_(automatic_stop|hard_ceiling)$/u },
    "refuse-marker": { hold: "check_refused", cause: /^scan_hit$/u },
  };
  for (const mode of Object.keys(expected) as Exclude<ProbeMode, "live">[]) {
    it(`${mode}: holds as expected with no request, dispatch or reservation, in its own scratch ledger`, async () => {
      const f = await setup(), out = f.out();
      const record = await runProbe({ mode, taskDirectory: f.task, outDirectory: out }, f.deps);
      expect(record).toMatchObject({ pass: true, failures: [], mode, outcome: "held", hold: expected[mode].hold, requestsAttempted: 0, dispatched: 0, scratch: true,
        campaignId: `probe-${mode}-20261207100000` });
      expect(record.cause).toMatch(expected[mode].cause);
      expect(record.calls).toEqual([]);
      // The extraction ran, so the refusal came from the check's own gates, not from a missing deliverable.
      expect(f.extracted).toEqual([["input/01-notes.txt", "output/memo.md"]]);
      expect(f.server.bodies).toEqual([]);
      // The profile's own ledger directory was never written: the refusal used a scratch ledger under the out folder.
      expect(readdirSync(f.ledgerDirectory)).toEqual([]);
      expect(existsSync(join(out, "scratch-ledger"))).toBe(true);
      if (mode === "refuse-marker") expect(record).toMatchObject({ rules: ["private_marker"], ledger: { after: { stop: "scan_hit" } } });
    });
  }
  it("counts and blocks any request a refusal would start", async () => {
    const guard = guardOutboundRequests({ block: true });
    try { expect(() => http.request("http://127.0.0.1:9/")).toThrow("probe_request_blocked"); expect(guard.attempts()).toBe(1); }
    finally { guard.restore(); }
    const server = await provider(); server.answer(() => ({ ok: true }));
    const counting = guardOutboundRequests({ block: false });
    try { expect(await (await fetchOnce(server.port)).statusCode).toBe(200); expect(counting.attempts()).toBe(1); } finally { counting.restore(); }
    expect(server.bodies).toHaveLength(1);
  });
});
function fetchOnce(port: number): Promise<http.IncomingMessage> {
  return new Promise((resolve, reject) => { const request = http.request({ host: "127.0.0.1", port, method: "POST", path: "/" }, response => { response.resume(); response.on("end", () => resolve(response)); });
    request.on("error", reject); request.end("{}"); });
}

describe("the live probe", () => {
  it("makes one call on the profile's campaign and settles it at its usage", async () => {
    const f = await setup(); f.server.answer(() => completion());
    const record = await runProbe({ mode: "live", taskDirectory: f.task, outDirectory: f.out() }, f.deps);
    expect(record).toMatchObject({ pass: true, failures: [], outcome: "passed", hold: null, requestsAttempted: 1, dispatched: 1, scratch: false, campaignId: "probe-fixture",
      calls: [{ result: "settled", reply: "valid", finishReason: "stop", feeMicrousd: 4000, actualMicrousd: 4000, usage: { promptTokens: 1000, completionTokens: 200 } }],
      ledger: { before: { settledMicrousd: 0 }, after: { settledMicrousd: 4000, unsettled: 0, stop: null, integrity: "ok", status: "open" } } });
    expect(f.server.bodies).toHaveLength(1);
    expect(JSON.parse(f.server.bodies[0]!)).toMatchObject({ model: MODEL });
    // Codes and counts only: no text of the brief, the sources or the memo.
    expect(JSON.stringify(record)).not.toMatch(/Ostrava|USD 40|Memo/u);
  });
  it("sends one request only: a first reply that fails the schema is not re-asked, and the record says why", async () => {
    const f = await setup();
    // Room for a re-ask under the task cap: the first call settles at 4,000 µUSD, and the re-ask's reservation fits in what remains of 550,000.
    f.server.answer(() => ({ ...completion(), choices: [{ index: 0, message: { role: "assistant", content: JSON.stringify({ units: [{ id: "U1", kind: "not_a_kind" }] }) },
      finish_reason: "stop" }] }));
    const record = await runProbe({ mode: "live", taskDirectory: f.task, outDirectory: f.out() }, f.deps);
    expect(f.server.bodies).toHaveLength(1);
    expect(record).toMatchObject({ pass: false, requestsAttempted: 1, dispatched: 1, outcome: "held", hold: "check_unavailable", cause: "broker_budget_denied",
      calls: [{ result: "settled", code: null, reply: "reply_schema_invalid", feeMicrousd: 4000, actualMicrousd: 4000 },
        { result: "not_sent", code: "budget_denied", reply: null, feeMicrousd: null, usage: null }],
      ledger: { after: { settledMicrousd: 4000, unsettled: 0, reserved: 2, released: 1, stop: null, integrity: "ok" } } });
    expect(record.failures).toEqual(["reask_not_sent", "reply_invalid"]);
  });
  it("fails when the reply names another model, with the call still settled", async () => {
    const f = await setup(); f.server.answer(() => completion("another-model"));
    const record = await runProbe({ mode: "live", taskDirectory: f.task, outDirectory: f.out() }, f.deps);
    expect(record.pass).toBe(false);
    expect(record.failures).toContain("model_mismatch");
    expect(record).toMatchObject({ outcome: "held", hold: "check_unavailable", cause: "model_mismatch", requestsAttempted: 1 });
  });
  it("refuses an out folder that already exists", async () => {
    const f = await setup();
    await expect(runProbe({ mode: "live", taskDirectory: f.task, outDirectory: folder() }, f.deps)).rejects.toThrow("probe_out_exists");
    expect(f.server.bodies).toEqual([]);
  });
});

describe("the refusals' scratch campaign and planted marker", () => {
  it("keep the real destination, model and markers under a scratch campaign, with the allocation refusal's allocation below any reservation", () => {
    const real = profile(9, folder()), scratch = scratchProfile(real, "refuse-allocation", "/scratch", NOW);
    expect(scratch).toMatchObject({ campaignId: "probe-refuse-allocation-20261207100000", allocationMicrousd: 1, ledgerDirectory: "/scratch", model: real.model,
      destination: real.destination, privateMarkers: real.privateMarkers });
    expect(scratch.identity).not.toBe(real.identity);
    expect(scratchProfile(real, "refuse-marker", "/scratch", NOW).allocationMicrousd).toBe(real.allocationMicrousd);
  });
  it("plants one sentence naming the marker in a text deliverable, and refuses any other", () => {
    const planted = plantMarker([{ path: "output/memo.md", bytes: Buffer.from("# Memo\n") }]);
    expect(planted[0]!.bytes.toString()).toBe(`# Memo\n\n\nThis memo was prepared for ${PROBE_PLANTED_MARKER}.\n`);
    expect(() => plantMarker([{ path: "output/deck.pptx", bytes: Buffer.from("x") }])).toThrow("probe_marker_needs_text_deliverable");
  });
});
