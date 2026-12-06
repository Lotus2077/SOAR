import { randomUUID } from "node:crypto";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { BUDGET_CACHE_ASSUMPTION, BudgetLedgerTransaction, projectWorstCaseCostMicrousd } from "../../src/main/budget-ledger";
import { createSoarDatabase } from "../../src/main/database";
import { resolveCloudCheckProfile, type CloudCheckProfile } from "../../src/main/general-tasks/cloud-check-config";
import { CLOUD_CHECK_LEDGER_FILE, inspectCloudCheckLedger, openCloudCheckLedger, type CloudCheckLedgerHandle } from "../../src/main/general-tasks/cloud-check-ledger";
import { CLOUD_CHECK_MAX_OUTPUT_TOKENS, cloudCheckReservation, cloudCheckReserveInputRate, type CloudCheckReserveRequest } from "../../src/main/private-agent/cloud-check";

const cleanup: (() => void)[] = [];
afterEach(() => { for (const done of cleanup.splice(0).reverse()) done(); vi.restoreAllMocks(); });
// Fixture values only: no real endpoint, account, key or person.
const KEY = "fixture-ledger-key-7c1d", ACCOUNT = "acct-fixture-ledger-5520", PATH_TOKEN = "ledger-fixture-gateway", MARKER = "Quillon Ashgrove";
const NOW = new Date("2026-12-06T10:00:00.000Z"), clock = () => NOW;
const CAMPAIGN = "cloud-check-fixture", BODY = 1000;
/** A ready profile on the loopback fixture, as the test runner admits one; `changes` names fields without the prefix. */
function profile(changes: Record<string, string> = {}): CloudCheckProfile {
  const fields = { ENDPOINT: `http://127.0.0.1:9/${PATH_TOKEN}/v1/chat/completions`, LOOPBACK_FIXTURE: "true", MODEL: "fixture-check-model", ACCOUNT_ID: ACCOUNT,
    CREDENTIAL_VERSION: "1", API_KEY: KEY, INPUT_MICROUSD_PER_MILLION: "2000000", OUTPUT_MICROUSD_PER_MILLION: "10000000", TIMEOUT_MS: "60000",
    PRIVATE_MARKERS: MARKER, ALLOCATION_MICROUSD: "30000000", CAMPAIGN_ID: CAMPAIGN, LEDGER_DIR: tmpdir(), ...changes };
  const resolved = resolveCloudCheckProfile({ NODE_ENV: "test", ...Object.fromEntries(Object.entries(fields).map(([name, value]) => [`SOAR_CLOUD_CHECK_${name}`, value])) });
  if (!resolved) throw new Error("the fixture profile is not ready");
  return resolved;
}
function dataRoot(): string {
  const root = mkdtempSync(join(tmpdir(), "soar-cloud-check-ledger-")); cleanup.push(() => rmSync(root, { recursive: true, force: true }));
  return root;
}
function open(root: string, checked = profile()): CloudCheckLedgerHandle {
  const ledger = openCloudCheckLedger(root, checked, clock); cleanup.push(() => ledger.close());
  return ledger;
}
/** The worst case the card reserves: one input token per body byte at the dearer input price, and the 32,768-token output cap. */
function worstCase(bodyBytes: number, checked = profile()): number {
  return projectWorstCaseCostMicrousd({ billableInputTokens: bodyBytes, billableCacheReadTokens: 0, requestedMaxOutputTokens: CLOUD_CHECK_MAX_OUTPUT_TOKENS,
    inputMicrousdPerMillionTokens: cloudCheckReserveInputRate(checked.model), outputMicrousdPerMillionTokens: checked.model.outputMicrousdPerMillion,
    providerFeeCeilingMicrousd: 0, cacheAssumption: BUDGET_CACHE_ASSUMPTION });
}
/** One check call's request, as the check builds it: a fresh operation of a fresh task, its body's worst case, and the USD 8 task cap. */
function call(checked = profile(), changes: Partial<CloudCheckReserveRequest> = {}): CloudCheckReserveRequest {
  const bodyBytes = changes.bodyBytes ?? BODY;
  return { taskId: randomUUID(), operationId: randomUUID(), maxMicrousd: worstCase(bodyBytes, checked), bodyBytes, taskCapMicrousd: 8_000_000, otherMicrousd: 0,
    checkMicrousd: 0, priorOperationIds: [], ...changes };
}
/** Every guard the integrity check requires, by name: main's ledger's own and the stops'. */
const GUARD_NAMES = ["budget_ledger_no_update", "budget_ledger_no_delete", "budget_ledger_terminal_reservation_idx", "budget_ledger_reservation_attempt_idx",
  "budget_ledger_campaign_credential_idx", "budget_ledger_reservation_parent_guard", "budget_ledger_terminal_parent_guard", "budget_ledger_settlement_amount_guard",
  "budget_ledger_overrun_amount_guard", "budget_ledger_reserved_unknown_amount_guard", "cloud_check_campaign_stops_no_update", "cloud_check_campaign_stops_no_delete"];
/**
 * A hand edit main's ledger would refuse: a copy of terminal row `template` under another ID, campaign or reservation, written with the parent
 * guard lifted and then put back as it was, so every guard is in place again.
 */
function forgeTerminal(root: string, template: string, changes: { id: string; campaign_id: string; reservation_id: string }): void {
  const database = createSoarDatabase(join(root, CLOUD_CHECK_LEDGER_FILE));
  try {
    const guard = (database.prepare("SELECT sql FROM sqlite_master WHERE name = 'budget_ledger_terminal_parent_guard'").get() as { sql: string }).sql;
    const columns = (database.prepare("PRAGMA table_info(budget_ledger_entries)").all() as { name: string }[]).map(column => column.name);
    database.exec("DROP TRIGGER budget_ledger_terminal_parent_guard");
    database.prepare(`INSERT INTO budget_ledger_entries (${columns.join(", ")}) SELECT ${columns.map(name => name in changes ? `@${name}` : name).join(", ")}
      FROM budget_ledger_entries WHERE id = @template`).run({ ...changes, template });
    database.exec(guard);
  } finally { database.close(); }
}
interface LedgerRow { id: string; row_type: string; campaign_id: string; reservation_id: string | null; session_id: string | null; attempt_id: string | null;
  provider_id: string | null; credential_metadata_id: string | null; amount_microusd: number; opening_exposure_microusd: number | null;
  automatic_stop_microusd: number | null; hard_ceiling_microusd: number | null; billable_estimated_input_tokens: number | null;
  requested_max_output_tokens: number | null; input_rate_microusd_per_million: number | null; output_rate_microusd_per_million: number | null;
  cost_scope: string; cost_provenance: string | null; request_disposition: string | null; reason_code: string | null; created_at: string }
/** The ledger file's rows, read through a second, read-only connection. */
function rows(root: string): LedgerRow[] {
  const database = createSoarDatabase(join(root, CLOUD_CHECK_LEDGER_FILE), { readonly: true });
  try {
    return database.prepare(`SELECT id, row_type, campaign_id, reservation_id, session_id, attempt_id, provider_id, credential_metadata_id, amount_microusd,
      opening_exposure_microusd, automatic_stop_microusd, hard_ceiling_microusd, billable_estimated_input_tokens, requested_max_output_tokens,
      input_rate_microusd_per_million, output_rate_microusd_per_million, cost_scope, cost_provenance, request_disposition, reason_code, created_at
      FROM budget_ledger_entries ORDER BY rowid`).all() as LedgerRow[];
  } finally { database.close(); }
}
const terminal = (root: string, reservationId: string) => rows(root).find(row => row.reservation_id === reservationId && row.row_type !== "reservation");
const paid = (root: string) => rows(root).filter(row => row.row_type !== "campaign");
/** Reserves one call of a fresh task and returns its reservation; each test that needs one states it with this. */
function reserved(ledger: CloudCheckLedgerHandle, checked = profile(), changes: Parameters<typeof call>[1] = {}): { id: string; amount: number } {
  const request = call(checked, changes), result = ledger.reserve(request);
  expect(result).toEqual({ ok: true, reservationId: `cloud-check-${request.operationId}` });
  return { id: (result as { reservationId: string }).reservationId, amount: request.maxMicrousd };
}

describe("cloud check ledger", () => {
  it("opens main's budget ledger on its own file in the directory it is given, never soar.sqlite, with the profile's campaign open", () => {
    const root = join(dataRoot(), "general-tasks"), ledger = open(root);
    expect(CLOUD_CHECK_LEDGER_FILE).toBe("cloud-check-ledger.sqlite");
    expect(existsSync(join(root, CLOUD_CHECK_LEDGER_FILE))).toBe(true);
    expect(readdirSync(root).filter(name => !name.startsWith(CLOUD_CHECK_LEDGER_FILE))).toEqual([]);
    expect(ledger.status()).toEqual({ open: true });
    // The allocation is both the automatic stop and the hard ceiling; the provider is named by digest (the file holds no account or key).
    const [campaign, ...rest] = rows(root);
    expect(rest).toEqual([]);
    expect(campaign).toMatchObject({ id: CAMPAIGN, row_type: "campaign", campaign_id: CAMPAIGN, credential_metadata_id: expect.any(String), amount_microusd: 0,
      opening_exposure_microusd: 0, automatic_stop_microusd: 30_000_000, hard_ceiling_microusd: 30_000_000, cost_scope: "actual", created_at: NOW.toISOString() });
    expect(campaign!.provider_id).toMatch(/^cloud-check-[a-f0-9]{24}$/u);
  });

  it("reserves exactly the body's worst case, the figure the store reserves, as one ledger session per call", () => {
    const root = dataRoot(), checked = profile(), ledger = open(root, checked), request = call(checked);
    // 1,000 input tokens at USD 2 and 32,768 output tokens at USD 10 per million.
    expect(request.maxMicrousd).toBe(329_680); expect(request.maxMicrousd).toBe(cloudCheckReservation(BODY, checked.model));
    expect(ledger.reserve(request)).toEqual({ ok: true, reservationId: `cloud-check-${request.operationId}` });
    expect(paid(root)).toEqual([expect.objectContaining({ id: `cloud-check-${request.operationId}`, row_type: "reservation", campaign_id: CAMPAIGN,
      session_id: `${request.taskId}:${request.operationId}`, attempt_id: request.operationId, amount_microusd: 329_680, billable_estimated_input_tokens: BODY,
      requested_max_output_tokens: CLOUD_CHECK_MAX_OUTPUT_TOKENS, input_rate_microusd_per_million: 2_000_000, output_rate_microusd_per_million: 10_000_000, cost_scope: "actual" })]);
    // Prices that do not divide evenly round each part up, as the store's figure does; the dearer input price is the one reserved.
    const odd = profile({ INPUT_MICROUSD_PER_MILLION: "2000001", OUTPUT_MICROUSD_PER_MILLION: "10000003", CACHED_INPUT_MICROUSD_PER_MILLION: "1000000", CAMPAIGN_ID: "cloud-check-rounding" });
    const oddRequest = call(odd, { bodyBytes: 1001 });
    expect(oddRequest.maxMicrousd).toBe(2003 + 327_681); expect(oddRequest.maxMicrousd).toBe(cloudCheckReservation(1001, odd.model));
    expect(open(dataRoot(), odd).reserve(oddRequest)).toMatchObject({ ok: true });
    // A cap exactly at the worst case, and an allocation exactly at it, admit the call.
    const exact = profile({ ALLOCATION_MICROUSD: String(worstCase(BODY)), CAMPAIGN_ID: "cloud-check-exact" });
    expect(open(dataRoot(), exact).reserve(call(exact, { taskCapMicrousd: worstCase(BODY) }))).toMatchObject({ ok: true });
  });

  it("reserves each later call of one task, a re-ask or the check of a revision, in its own session", () => {
    const root = dataRoot(), checked = profile(), ledger = open(root, checked), taskId = randomUUID(), prior: string[] = [];
    for (let index = 0; index < 3; index++) {
      // As the check does, each request names the task's earlier calls, which the ledger finds under the task's own sessions.
      const request = call(checked, { taskId, priorOperationIds: [...prior] });
      expect(ledger.reserve(request), `call ${index + 1}`).toEqual({ ok: true, reservationId: `cloud-check-${request.operationId}` });
      ledger.settle(`cloud-check-${request.operationId}`, 1000, "usage");
      prior.push(request.operationId);
    }
    expect(ledger.status()).toEqual({ open: true });
    expect(paid(root).filter(row => row.row_type === "reservation")).toHaveLength(3);
  });

  it("refuses a request priced otherwise, or one the task cap cannot hold, before writing any row", () => {
    const root = dataRoot(), checked = profile(), ledger = open(root, checked), request = call(checked);
    for (const maxMicrousd of [request.maxMicrousd - 1, request.maxMicrousd + 1, 0, cloudCheckReservation(BODY + 1, checked.model)]) {
      expect(ledger.reserve({ ...request, maxMicrousd }), String(maxMicrousd)).toEqual({ ok: false, reason: "amount_mismatch" });
    }
    for (const taskCapMicrousd of [request.maxMicrousd - 1, 0, -1, request.maxMicrousd - 0.5, Number.NaN]) {
      expect(ledger.reserve({ ...request, taskCapMicrousd }), String(taskCapMicrousd)).toEqual({ ok: false, reason: "task_cap" });
    }
    // The task's other cloud calls and the store's figure for the check's own take from the cap; a figure that is no count refuses.
    expect(ledger.reserve({ ...request, otherMicrousd: 8_000_000 - request.maxMicrousd + 1 })).toEqual({ ok: false, reason: "task_cap" });
    expect(ledger.reserve({ ...request, checkMicrousd: 8_000_000 - request.maxMicrousd + 1 })).toEqual({ ok: false, reason: "task_cap" });
    for (const figure of [-1, 0.5, Number.NaN]) {
      expect(ledger.reserve({ ...request, otherMicrousd: figure }), `other ${figure}`).toEqual({ ok: false, reason: "task_cap" });
      expect(ledger.reserve({ ...request, checkMicrousd: figure }), `check ${figure}`).toEqual({ ok: false, reason: "task_cap" });
    }
    expect(paid(root)).toEqual([]);
    expect(ledger.status()).toEqual({ open: true });
  });

  it("refuses with the ledger's own denial when the allocation cannot hold the call", () => {
    // The allocation is both the automatic stop and the hard ceiling, so the ledger names the ceiling, which it checks first.
    const root = dataRoot(), small = profile({ ALLOCATION_MICROUSD: String(worstCase(BODY) - 1) }), ledger = open(root, small);
    expect(ledger.status()).toEqual({ open: true });
    expect(ledger.reserve(call(small))).toEqual({ ok: false, reason: "campaign_hard_ceiling" });
    const tiny = profile({ ALLOCATION_MICROUSD: "1", CAMPAIGN_ID: "cloud-check-tiny" });
    expect(open(dataRoot(), tiny).reserve(call(tiny))).toEqual({ ok: false, reason: "campaign_hard_ceiling" });
    expect(paid(root)).toEqual([]);
  });

  it("settles reported usage at or below its reservation, and the whole reservation when the reply had no usage", () => {
    const root = dataRoot(), ledger = open(root);
    const below = reserved(ledger);
    ledger.settle(below.id, 1234, "usage");
    expect(terminal(root, below.id)).toMatchObject({ id: `${below.id}-terminal`, row_type: "settlement", amount_microusd: 1234, cost_provenance: "host_pricing_snapshot",
      request_disposition: "sent", reason_code: null });
    const at = reserved(ledger);
    ledger.settle(at.id, at.amount, "usage");
    expect(terminal(root, at.id)).toMatchObject({ row_type: "settlement", amount_microusd: at.amount, cost_provenance: "host_pricing_snapshot" });
    const unknown = reserved(ledger);
    ledger.settle(unknown.id, 5, "no_usage");
    expect(terminal(root, unknown.id)).toMatchObject({ row_type: "settlement", amount_microusd: unknown.amount, cost_provenance: "reserved_unknown", request_disposition: "sent" });
    expect(ledger.status()).toEqual({ open: true });
    // A second settlement of one reservation cannot be written, and stops the campaign rather than throw.
    expect(() => ledger.settle(below.id, 1, "usage")).not.toThrow();
    expect(ledger.status()).toEqual({ open: false, reason: "stopped_ledger_write_failed" });
  });

  it("records an overrun above the reservation, which disables the campaign for every later call, across reopening", () => {
    const root = dataRoot(), ledger = open(root), over = reserved(ledger);
    ledger.settle(over.id, over.amount + 1, "usage");
    expect(terminal(root, over.id)).toMatchObject({ row_type: "overrun", amount_microusd: over.amount + 1, cost_provenance: "host_pricing_snapshot", request_disposition: "sent",
      reason_code: "budget_overrun" });
    expect(ledger.status()).toEqual({ open: false, reason: "campaign_overrun" });
    expect(ledger.reserve(call())).toEqual({ ok: false, reason: "campaign_overrun" });
    ledger.close();
    expect(open(root).status()).toEqual({ open: false, reason: "campaign_overrun" });
    // A figure beyond any the ledger can sum is recorded at USD 1,000,000.
    const huge = dataRoot(), other = open(huge), big = reserved(other);
    other.settle(big.id, Number.MAX_SAFE_INTEGER, "usage");
    expect(terminal(huge, big.id)).toMatchObject({ row_type: "overrun", amount_microusd: 1_000_000_000_000 });
    expect(other.status()).toEqual({ open: false, reason: "campaign_overrun" });
  });

  it("releases a request that never left, and settles one the provider rejected at zero", () => {
    const root = dataRoot(), ledger = open(root);
    const unsent = reserved(ledger);
    ledger.release(unsent.id, "not_sent");
    expect(terminal(root, unsent.id)).toMatchObject({ row_type: "release", amount_microusd: 0, cost_provenance: null, request_disposition: "not_sent", reason_code: "cloud_check_not_sent" });
    const rejected = reserved(ledger);
    ledger.release(rejected.id, "rejected");
    expect(terminal(root, rejected.id)).toMatchObject({ row_type: "settlement", amount_microusd: 0, cost_provenance: "provider_reported", request_disposition: "sent", reason_code: null });
    expect(ledger.status()).toEqual({ open: true });
  });

  it("reads allocation_spent once the allocation is settled, and refuses every later call", () => {
    const root = dataRoot(), exact = profile({ ALLOCATION_MICROUSD: String(worstCase(BODY)) }), ledger = open(root, exact);
    const whole = reserved(ledger, exact);
    ledger.settle(whole.id, 0, "no_usage");
    expect(ledger.status()).toEqual({ open: false, reason: "allocation_spent" });
    expect(ledger.reserve(call(exact, { bodyBytes: 1 }))).toEqual({ ok: false, reason: "allocation_spent" });
  });

  it("stops on a scan hit for good, across reopening", () => {
    const root = dataRoot(), ledger = open(root);
    ledger.stop("scan_hit", ["private_marker"]);
    expect(ledger.status()).toEqual({ open: false, reason: "stopped_scan_hit" });
    expect(ledger.reserve(call())).toEqual({ ok: false, reason: "stopped_scan_hit" });
    // A later failure never replaces the recorded cause.
    ledger.settle("cloud-check-unknown-reservation", 10, "usage");
    expect(ledger.status()).toEqual({ open: false, reason: "stopped_scan_hit" });
    ledger.close();
    expect(open(root).status()).toEqual({ open: false, reason: "stopped_scan_hit" });
    expect(paid(root)).toEqual([]);
  });

  it("records a scan hit after another stop, or under an ID another campaign holds, and reports it first, across reopening and to the doctor", () => {
    // After a failed write's stop, the scan hit's row is added beside it, and the scan hit is what the guard and the doctor read.
    const root = dataRoot(), ledger = open(root);
    ledger.settle("cloud-check-unknown-reservation", 10, "usage");
    expect(ledger.status()).toEqual({ open: false, reason: "stopped_ledger_write_failed" });
    ledger.stop("scan_hit", ["private_marker"]);
    expect(ledger.status()).toEqual({ open: false, reason: "stopped_scan_hit" });
    ledger.close();
    expect(open(root).status()).toEqual({ open: false, reason: "stopped_scan_hit" });
    expect(inspectCloudCheckLedger(profile({ LEDGER_DIR: root })).stop).toEqual({ cause: "scan_hit", at: NOW.toISOString() });
    // Held in this process alone when no stop row can be written: the scan hit still replaces the earlier cause.
    const unwritable = dataRoot(), held = open(unwritable), other = createSoarDatabase(join(unwritable, CLOUD_CHECK_LEDGER_FILE));
    other.exec("CREATE TRIGGER refuse_stop BEFORE INSERT ON cloud_check_campaign_stops BEGIN SELECT RAISE(ABORT, 'refused'); END"); other.close();
    held.settle("cloud-check-unknown-reservation", 10, "usage");
    expect(held.status()).toEqual({ open: false, reason: "stopped_ledger_write_failed" });
    held.stop("scan_hit", ["local_path"]);
    expect(held.status()).toEqual({ open: false, reason: "stopped_scan_hit" });
    // So is a scan hit whose row cannot be written after another cause's row was: the process reports the scan hit, not the written cause.
    const later = dataRoot(), first = open(later);
    first.settle("cloud-check-unknown-reservation", 10, "usage");
    const refusing = createSoarDatabase(join(later, CLOUD_CHECK_LEDGER_FILE));
    refusing.exec("CREATE TRIGGER refuse_stop BEFORE INSERT ON cloud_check_campaign_stops BEGIN SELECT RAISE(ABORT, 'refused'); END"); refusing.close();
    first.stop("scan_hit", ["credential"]);
    expect(first.status()).toEqual({ open: false, reason: "stopped_scan_hit" });
    expect(inspectCloudCheckLedger(profile({ LEDGER_DIR: later })).stop).toEqual({ cause: "ledger_write_failed", at: NOW.toISOString() });
    // Under an ID that names another allocation, the scan hit is reported before the mismatch.
    const shared = dataRoot(); open(shared).close();
    const mismatched = open(shared, profile({ ALLOCATION_MICROUSD: "30000001" }));
    expect(mismatched.status()).toEqual({ open: false, reason: "campaign_mismatch" });
    mismatched.stop("scan_hit", ["credential"]);
    expect(mismatched.status()).toEqual({ open: false, reason: "stopped_scan_hit" });
  });

  it("keeps a scan hit's first rules and time, here and across reopening, and when the file first recorded the campaign", () => {
    const root = dataRoot(), ledger = open(root);
    expect([ledger.scanHitStop(), ledger.campaignCreatedAt()]).toEqual([undefined, NOW.toISOString()]);
    // Another cause is no scan hit and records no rules.
    ledger.settle("cloud-check-unknown-reservation", 10, "usage");
    expect(ledger.scanHitStop()).toBeUndefined();
    ledger.stop("scan_hit", ["private_marker", "credential", "private_marker"]);
    ledger.stop("scan_hit", ["local_path"]);
    expect(ledger.scanHitStop()).toEqual({ rules: ["credential", "private_marker"], at: NOW.toISOString() });
    ledger.close();
    const later = openCloudCheckLedger(root, profile(), () => new Date("2026-12-07T10:00:00.000Z")); cleanup.push(() => later.close());
    expect([later.scanHitStop(), later.campaignCreatedAt()]).toEqual([{ rules: ["credential", "private_marker"], at: NOW.toISOString() }, NOW.toISOString()]);
    // Another campaign's allocation under the ID gives no record of the profile's campaign.
    expect(open(root, profile({ ALLOCATION_MICROUSD: "30000001" })).campaignCreatedAt()).toBeUndefined();
    // A scan hit whose row cannot be written is kept by this process alone.
    const unwritable = dataRoot(), held = open(unwritable), other = createSoarDatabase(join(unwritable, CLOUD_CHECK_LEDGER_FILE));
    other.exec("CREATE TRIGGER refuse_stop BEFORE INSERT ON cloud_check_campaign_stops BEGIN SELECT RAISE(ABORT, 'refused'); END"); other.close();
    held.stop("scan_hit", ["endpoint_address"]); held.stop("scan_hit", ["credential"]);
    expect(held.scanHitStop()).toEqual({ rules: ["endpoint_address"], at: NOW.toISOString() });
    expect(open(unwritable).scanHitStop()).toBeUndefined();
    // A scan-hit row whose rules are not a sorted list of stop rules, each once, is no record, though it still stops the campaign.
    for (const rules of ["not json", "[]", JSON.stringify("credential"), JSON.stringify(["email"]), JSON.stringify(["private_marker", "credential"]),
      JSON.stringify(["credential", "credential"]), JSON.stringify([7])]) {
      const forged = dataRoot(); open(forged).close();
      const writer = createSoarDatabase(join(forged, CLOUD_CHECK_LEDGER_FILE));
      writer.prepare("INSERT INTO cloud_check_campaign_stops (campaign_id, reason, rules, created_at) VALUES (?, 'scan_hit', ?, ?)").run(CAMPAIGN, rules, NOW.toISOString()); writer.close();
      const reading = open(forged);
      expect(reading.status(), rules).toEqual({ open: false, reason: "stopped_scan_hit" });
      expect(reading.scanHitStop(), rules).toBeUndefined();
    }
  });

  it("fails the integrity check on a stops table of another shape, as an earlier unreleased build made it", () => {
    for (const shape of ["(campaign_id TEXT PRIMARY KEY, reason TEXT NOT NULL, created_at TEXT NOT NULL)",
      "(campaign_id TEXT NOT NULL, reason TEXT NOT NULL, created_at TEXT NOT NULL, PRIMARY KEY (campaign_id, reason))",
      "(campaign_id TEXT NOT NULL, reason TEXT NOT NULL, rules TEXT, created_at TEXT NOT NULL, PRIMARY KEY (campaign_id, reason))",
      "(campaign_id TEXT NOT NULL PRIMARY KEY, reason TEXT NOT NULL, rules TEXT NOT NULL, created_at TEXT NOT NULL)",
      "(campaign_id TEXT NOT NULL, reason TEXT NOT NULL, rules TEXT NOT NULL, created_at TEXT NOT NULL, note TEXT NOT NULL DEFAULT '', PRIMARY KEY (campaign_id, reason))",
      // Only the names differ: the rules and the time are swapped.
      "(campaign_id TEXT NOT NULL, reason TEXT NOT NULL, created_at TEXT NOT NULL, rules TEXT NOT NULL, PRIMARY KEY (campaign_id, reason))"]) {
      const root = dataRoot(), early = createSoarDatabase(join(root, CLOUD_CHECK_LEDGER_FILE));
      early.exec(`CREATE TABLE cloud_check_campaign_stops ${shape}`); early.close();
      expect(open(root).reserve(call()), shape).toEqual({ ok: false, reason: "ledger_mismatch" });
      expect(inspectCloudCheckLedger(profile({ LEDGER_DIR: root })).integrity, shape).toBe("failed");
    }
  });

  it("holds a stop it could not write for the rest of this launch, with its first cause", () => {
    const root = dataRoot(), ledger = open(root);
    // Another connection makes every stop row's insert fail, as a full disk would; reads still work.
    const other = createSoarDatabase(join(root, CLOUD_CHECK_LEDGER_FILE));
    other.exec("CREATE TRIGGER refuse_stop BEFORE INSERT ON cloud_check_campaign_stops BEGIN SELECT RAISE(ABORT, 'refused'); END"); other.close();
    expect(() => ledger.stop("scan_hit", ["private_marker"])).not.toThrow();
    expect(ledger.status()).toEqual({ open: false, reason: "stopped_scan_hit" });
    expect(ledger.reserve(call())).toEqual({ ok: false, reason: "stopped_scan_hit" });
    // A failed settlement's stop cannot be written either, and the first cause stands.
    ledger.settle("cloud-check-unknown-reservation", 10, "usage");
    expect(ledger.status()).toEqual({ open: false, reason: "stopped_scan_hit" });
    // Nothing was written, so another launch reads the campaign open: the stop holds only in the process that made it.
    expect(open(root).status()).toEqual({ open: true });
  });

  it("opens the new campaign a profile names in the same file, beside a stopped one, under the same credential", () => {
    const root = dataRoot();
    open(root).stop("scan_hit", ["private_marker"]);
    const renamed = profile({ CAMPAIGN_ID: "cloud-check-fixture-2" });
    expect(() => open(root, renamed)).not.toThrow();
    expect(open(root, renamed).status()).toEqual({ open: true });
    expect(open(root).status()).toEqual({ open: false, reason: "stopped_scan_hit" });
  });

  it("keeps the campaign when the same profile reopens its file, and refuses every call under an ID that names another allocation or account", () => {
    const root = dataRoot();
    open(root).close();
    expect(open(root).status()).toEqual({ open: true });
    const others: Record<string, string>[] = [{ ALLOCATION_MICROUSD: "30000001" }, { ACCOUNT_ID: "acct-fixture-ledger-5521" }, { CREDENTIAL_VERSION: "2" },
      { ENDPOINT: `http://127.0.0.1:10/${PATH_TOKEN}/v1/chat/completions` }];
    for (const changes of others) {
      const changed = profile(changes), ledger = open(root, changed), label = JSON.stringify(changes);
      expect(ledger.status(), label).toEqual({ open: false, reason: "campaign_mismatch" });
      expect(ledger.reserve(call(changed)), label).toEqual({ ok: false, reason: "campaign_mismatch" });
    }
    // A rotated key under the same account and credential version is the same campaign: the ledger never holds a key.
    expect(open(root, profile({ API_KEY: "fixture-ledger-key-7c1e" })).status()).toEqual({ open: true });
    // The refused opens wrote nothing: the original profile still reads open on its one campaign row.
    expect(open(root).status()).toEqual({ open: true });
    expect(rows(root)).toEqual([expect.objectContaining({ id: CAMPAIGN, row_type: "campaign", hard_ceiling_microusd: 30_000_000 })]);
  });

  it("stops the campaign instead of throwing when a settlement or release cannot be written", () => {
    const settled = dataRoot(), ledger = open(settled);
    expect(() => ledger.settle("cloud-check-unknown-reservation", 10, "usage")).not.toThrow();
    expect(ledger.status()).toEqual({ open: false, reason: "stopped_ledger_write_failed" });
    expect(ledger.reserve(call())).toEqual({ ok: false, reason: "stopped_ledger_write_failed" });
    ledger.close();
    expect(open(settled).status()).toEqual({ open: false, reason: "stopped_ledger_write_failed" });
    for (const write of [(handle: CloudCheckLedgerHandle) => handle.release("cloud-check-unknown-reservation", "not_sent"),
      (handle: CloudCheckLedgerHandle) => handle.release("cloud-check-unknown-reservation", "rejected"),
      (handle: CloudCheckLedgerHandle) => handle.settle("cloud-check-unknown-reservation", 0, "no_usage")]) {
      const other = open(dataRoot());
      expect(() => write(other)).not.toThrow();
      expect(other.status()).toEqual({ open: false, reason: "stopped_ledger_write_failed" });
    }
  });

  it("reads unavailable, refuses and never throws once closed", () => {
    const ledger = open(dataRoot());
    ledger.close();
    expect(ledger.status()).toEqual({ open: false, reason: "ledger_unavailable" });
    expect(ledger.reserve(call())).toEqual({ ok: false, reason: "ledger_unavailable" });
    expect(() => { ledger.settle("cloud-check-x", 1, "usage"); ledger.release("cloud-check-x", "not_sent"); ledger.stop("scan_hit", ["private_marker"]); ledger.close(); }).not.toThrow();
  });

  it("never writes the API key, the account, a marker or the endpoint's path into its file", () => {
    const root = dataRoot(), ledger = open(root);
    // Whatever the reservations' outcome, every row the ledger writes is in the file read below.
    for (const settle of [true, false]) {
      const request = call(), result = ledger.reserve(request);
      if (result.ok && settle) ledger.settle(result.reservationId, 1000, "usage");
      else if (result.ok) ledger.release(result.reservationId, "not_sent");
    }
    ledger.stop("scan_hit", ["private_marker"]);
    ledger.close();
    const files = readdirSync(root).filter(name => name.startsWith(CLOUD_CHECK_LEDGER_FILE));
    const bytes = Buffer.concat(files.map(name => readFileSync(join(root, name))));
    // The campaign's own ID is stored as text, so a value written in the file would be found.
    expect(bytes.includes(Buffer.from(CAMPAIGN))).toBe(true);
    for (const secret of [KEY, ACCOUNT, PATH_TOKEN, MARKER]) expect(bytes.includes(Buffer.from(secret)), secret).toBe(false);
  });

  it("caps each call at the task cap less the task's other calls and the larger of the store's and its own figure for the check's", () => {
    const root = dataRoot(), checked = profile(), ledger = open(root, checked), taskId = randomUUID(), amount = worstCase(BODY);
    // A first call the store never saw, as after a crash before its dispatch: unsettled, it counts at its full amount.
    const first = call(checked, { taskId });
    expect(ledger.reserve(first)).toMatchObject({ ok: true });
    const next = (changes: Partial<CloudCheckReserveRequest>) => ledger.reserve(call(checked, { taskId, priorOperationIds: [first.operationId], ...changes }));
    expect(next({ taskCapMicrousd: 2 * amount - 1 })).toEqual({ ok: false, reason: "task_cap" });
    const admitted = call(checked, { taskId, priorOperationIds: [first.operationId], taskCapMicrousd: 2 * amount });
    expect(ledger.reserve(admitted)).toMatchObject({ ok: true });
    // Settled, each counts at what it cost; the store's larger figure for the check's calls counts instead, and the task's other calls add to it.
    ledger.settle(`cloud-check-${first.operationId}`, 1000, "usage"); ledger.settle(`cloud-check-${admitted.operationId}`, 2000, "usage");
    const prior = [first.operationId, admitted.operationId];
    expect(next({ priorOperationIds: prior, taskCapMicrousd: amount + 2999 })).toEqual({ ok: false, reason: "task_cap" });
    expect(next({ priorOperationIds: prior, taskCapMicrousd: amount + 3000, checkMicrousd: 3001 })).toEqual({ ok: false, reason: "task_cap" });
    expect(next({ priorOperationIds: prior, taskCapMicrousd: amount + 3000 + 500, otherMicrousd: 501 })).toEqual({ ok: false, reason: "task_cap" });
    expect(next({ priorOperationIds: prior, taskCapMicrousd: amount + 3000 + 500, otherMicrousd: 500, checkMicrousd: 3000 })).toMatchObject({ ok: true });
    // Another task's calls are not this task's: a fresh task has the whole cap.
    expect(ledger.reserve(call(checked, { taskCapMicrousd: amount }))).toMatchObject({ ok: true });
    expect(ledger.status()).toEqual({ open: true });
  });

  it("refuses and stops the campaign, for good, when an earlier call of the task has no reservation under the task's own session", () => {
    for (const lost of ["missing", "other_task"] as const) {
      const root = dataRoot(), checked = profile(), ledger = open(root, checked), elsewhere = call(checked);
      expect(ledger.reserve(elsewhere)).toMatchObject({ ok: true });
      // A replaced or rewritten file has lost a call the task's events record; a call of another task is not this task's.
      const prior = lost === "missing" ? randomUUID() : elsewhere.operationId;
      expect(ledger.reserve(call(checked, { priorOperationIds: [prior] })), lost).toEqual({ ok: false, reason: "ledger_mismatch" });
      expect(ledger.status(), lost).toEqual({ open: false, reason: "stopped_ledger_mismatch" });
      ledger.close();
      expect(open(root, checked).status(), lost).toEqual({ open: false, reason: "stopped_ledger_mismatch" });
      expect(paid(root).filter(row => row.row_type === "reservation"), lost).toHaveLength(1);
    }
  });

  it("refuses and stops the campaign when a guard that keeps the rows as written is gone", () => {
    for (const guard of GUARD_NAMES) {
      const root = dataRoot(), ledger = open(root), other = createSoarDatabase(join(root, CLOUD_CHECK_LEDGER_FILE));
      other.exec(guard.endsWith("_idx") ? `DROP INDEX ${guard}` : `DROP TRIGGER ${guard}`); other.close();
      expect(ledger.reserve(call()), guard).toEqual({ ok: false, reason: "ledger_mismatch" });
      expect(ledger.status(), guard).toEqual({ open: false, reason: "stopped_ledger_mismatch" });
      expect(paid(root), guard).toEqual([]);
    }
  });

  it("refuses and stops the campaign when main's position and the sum of the campaign's rows disagree", () => {
    const root = dataRoot(), ledger = open(root), settled = reserved(ledger);
    ledger.settle(settled.id, 1000, "usage");
    const position = BudgetLedgerTransaction.prototype.getPosition;
    vi.spyOn(BudgetLedgerTransaction.prototype, "getPosition").mockImplementation(function (this: BudgetLedgerTransaction, ...args: Parameters<typeof position>) {
      const result = position.apply(this, args);
      return args[1] === "cloud-check-integrity" ? { ...result, campaignExposureMicrousd: result.campaignExposureMicrousd + 1 } : result;
    });
    expect(ledger.reserve(call())).toEqual({ ok: false, reason: "ledger_mismatch" });
    expect(ledger.status()).toEqual({ open: false, reason: "stopped_ledger_mismatch" });
  });

  it("keeps a stop as written: its row can be neither changed nor deleted", () => {
    const root = dataRoot(), ledger = open(root);
    ledger.stop("scan_hit", ["private_marker"]); ledger.close();
    const other = createSoarDatabase(join(root, CLOUD_CHECK_LEDGER_FILE));
    expect(() => other.prepare("DELETE FROM cloud_check_campaign_stops").run()).toThrow(/append-only/u);
    expect(() => other.prepare("UPDATE cloud_check_campaign_stops SET reason = 'scan_hit_cleared'").run()).toThrow(/append-only/u);
    // REPLACE deletes first, which the delete guard refuses too.
    expect(() => other.prepare("INSERT OR REPLACE INTO cloud_check_campaign_stops (campaign_id, reason, rules, created_at) VALUES (?, 'scan_hit', '[]', 'y')").run(CAMPAIGN)).toThrow(/append-only/u);
    other.close();
    expect(open(root).status()).toEqual({ open: false, reason: "stopped_scan_hit" });
  });
});

describe("cloud check ledger report for the doctor", () => {
  const listing = (root: string) => readdirSync(root).sort();
  it("reports an absent file, and a file without this campaign, without creating either", () => {
    const empty = dataRoot();
    expect(inspectCloudCheckLedger(profile({ LEDGER_DIR: empty }))).toMatchObject({ status: "absent" });
    expect(listing(empty)).toEqual([]);
    const root = dataRoot();
    open(root, profile({ LEDGER_DIR: root })).close();
    const before = listing(root);
    expect(inspectCloudCheckLedger(profile({ LEDGER_DIR: root, CAMPAIGN_ID: "cloud-check-unused" }))).toMatchObject({ status: "absent" });
    expect(listing(root)).toEqual(before);
  });

  it("shows the campaign's identity, ceiling, spend, unsettled reservations at their full amount and the remainder, read-only", () => {
    const root = dataRoot(), checked = profile({ LEDGER_DIR: root }), ledger = open(root, checked);
    const settled = reserved(ledger, checked), unsettled = reserved(ledger, checked), released = reserved(ledger, checked);
    ledger.settle(settled.id, 1234, "usage"); ledger.release(released.id, "not_sent");
    // Read while the app holds the file open, and again after it closed it: the same figures, and the file is left as it was.
    const report = inspectCloudCheckLedger(checked);
    ledger.close();
    const bytes = readFileSync(join(root, CLOUD_CHECK_LEDGER_FILE)), files = listing(root);
    expect(inspectCloudCheckLedger(checked)).toEqual(report);
    expect(readFileSync(join(root, CLOUD_CHECK_LEDGER_FILE)).equals(bytes)).toBe(true); expect(listing(root)).toEqual(files);
    const campaign = rows(root).find(row => row.row_type === "campaign")!;
    expect(report).toEqual({ status: "open", reason: expect.stringContaining("Unsettled reservations count at their full amount"),
      campaign: { id: CAMPAIGN, providerId: campaign.provider_id, credentialMetadataId: campaign.credential_metadata_id, matchesProfile: true, createdAt: NOW.toISOString() },
      ceilingMicrousd: 30_000_000, settledMicrousd: 1234, unsettled: { count: 1, microusd: unsettled.amount }, remainingMicrousd: 30_000_000 - 1234 - unsettled.amount,
      calls: { reserved: 3, settled: 1, released: 1, overrun: 0 }, overrun: false, integrity: "ok" });
    // It names nothing private: no key, account, marker or endpoint path.
    for (const secret of [KEY, ACCOUNT, PATH_TOKEN, MARKER]) expect(JSON.stringify(report), secret).not.toContain(secret);
  });

  it("shows a stop with its cause, an overrun, a spent allocation and a campaign recorded otherwise as closed", () => {
    const stopped = dataRoot(), stoppedProfile = profile({ LEDGER_DIR: stopped }), stopping = open(stopped, stoppedProfile);
    stopping.stop("scan_hit", ["private_marker"]);
    expect(inspectCloudCheckLedger(stoppedProfile)).toMatchObject({ status: "closed", reason: expect.stringContaining("(scan_hit)"),
      stop: { cause: "scan_hit", at: NOW.toISOString() }, integrity: "ok" });
    const over = dataRoot(), overProfile = profile({ LEDGER_DIR: over }), overLedger = open(over, overProfile), call1 = reserved(overLedger, overProfile);
    overLedger.settle(call1.id, call1.amount + 1, "usage");
    expect(inspectCloudCheckLedger(overProfile)).toMatchObject({ status: "closed", overrun: true, settledMicrousd: call1.amount + 1, calls: { overrun: 1 } });
    const spent = dataRoot(), spentProfile = profile({ LEDGER_DIR: spent, ALLOCATION_MICROUSD: String(worstCase(BODY)) }), spentLedger = open(spent, spentProfile);
    spentLedger.settle(reserved(spentLedger, spentProfile).id, 0, "no_usage");
    expect(inspectCloudCheckLedger(spentProfile)).toMatchObject({ status: "closed", reason: expect.stringContaining("allocation is spent"), remainingMicrousd: 0 });
    const other = dataRoot();
    open(other, profile({ LEDGER_DIR: other })).close();
    expect(inspectCloudCheckLedger(profile({ LEDGER_DIR: other, ALLOCATION_MICROUSD: "30000001" }))).toMatchObject({ status: "closed",
      campaign: { matchesProfile: false } });
  });

  it("reports failed integrity when a guard is gone, and an unreadable file as unreadable", () => {
    for (const guard of GUARD_NAMES) {
      const root = dataRoot(), checked = profile({ LEDGER_DIR: root });
      open(root, checked).close();
      const other = createSoarDatabase(join(root, CLOUD_CHECK_LEDGER_FILE));
      other.exec(guard.endsWith("_idx") ? `DROP INDEX ${guard}` : `DROP TRIGGER ${guard}`); other.close();
      expect(inspectCloudCheckLedger(checked), guard).toMatchObject({ status: "closed", integrity: "failed" });
    }
    const broken = dataRoot();
    writeFileSync(join(broken, CLOUD_CHECK_LEDGER_FILE), "not a database");
    expect(inspectCloudCheckLedger(profile({ LEDGER_DIR: broken }))).toMatchObject({ status: "unreadable" });
  });

  it("reports failed integrity, with every guard in place, when a reservation is settled under another campaign", () => {
    const root = dataRoot(), checked = profile({ LEDGER_DIR: root }), other = profile({ LEDGER_DIR: root, CAMPAIGN_ID: "cloud-check-other" });
    const ledger = open(root, checked), mine = reserved(ledger, checked);
    const otherLedger = open(root, other), template = reserved(otherLedger, other);
    otherLedger.settle(template.id, 1000, "usage"); ledger.close(); otherLedger.close();
    expect(inspectCloudCheckLedger(checked)).toMatchObject({ status: "open", integrity: "ok" });
    // The other campaign's terminal row resolves this campaign's reservation: this campaign's rows no longer add up.
    forgeTerminal(root, `${template.id}-terminal`, { id: "forged-terminal", campaign_id: "cloud-check-other", reservation_id: mine.id });
    expect(inspectCloudCheckLedger(checked)).toMatchObject({ status: "closed", integrity: "failed", reason: expect.stringContaining("Reconcile the file") });
  });

  it("reports failed integrity when a terminal row names another campaign's reservation, even where the counts add up", () => {
    const root = dataRoot(), checked = profile({ LEDGER_DIR: root }), other = profile({ LEDGER_DIR: root, CAMPAIGN_ID: "cloud-check-other" });
    const ledger = open(root, checked), mine = reserved(ledger, checked);
    const otherLedger = open(root, other), theirs = reserved(otherLedger, other), template = reserved(otherLedger, other);
    otherLedger.settle(template.id, 1000, "usage"); ledger.close(); otherLedger.close();
    // One row in this campaign settles the other's reservation, and one in the other settles this one's: the counts balance, the rows do not.
    forgeTerminal(root, `${template.id}-terminal`, { id: "forged-mine", campaign_id: CAMPAIGN, reservation_id: theirs.id });
    forgeTerminal(root, `${template.id}-terminal`, { id: "forged-theirs", campaign_id: "cloud-check-other", reservation_id: mine.id });
    expect(inspectCloudCheckLedger(checked)).toMatchObject({ status: "closed", integrity: "failed", calls: { reserved: 1, settled: 1 }, unsettled: { count: 0 } });
  });
});
