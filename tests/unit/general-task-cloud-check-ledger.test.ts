import { randomUUID } from "node:crypto";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { BUDGET_CACHE_ASSUMPTION, projectWorstCaseCostMicrousd } from "../../src/main/budget-ledger";
import { createSoarDatabase } from "../../src/main/database";
import { resolveCloudCheckProfile, type CloudCheckProfile } from "../../src/main/general-tasks/cloud-check-config";
import { CLOUD_CHECK_LEDGER_FILE, openCloudCheckLedger, type CloudCheckLedgerHandle } from "../../src/main/general-tasks/cloud-check-ledger";
import { CLOUD_CHECK_MAX_OUTPUT_TOKENS, cloudCheckReservation, cloudCheckReserveInputRate } from "../../src/main/private-agent/cloud-check";

const cleanup: (() => void)[] = [];
afterEach(() => { for (const done of cleanup.splice(0).reverse()) done(); });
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
/** One check call's request, as the check builds it: a fresh operation, its body's worst case and the task cap's remainder. */
function call(checked = profile(), changes: Partial<{ taskId: string; operationId: string; maxMicrousd: number; capMicrousd: number; bodyBytes: number }> = {}) {
  const bodyBytes = changes.bodyBytes ?? BODY;
  return { taskId: randomUUID(), operationId: randomUUID(), maxMicrousd: worstCase(bodyBytes, checked), capMicrousd: 8_000_000, bodyBytes, ...changes };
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
  it("opens main's budget ledger on its own file under the data root, never soar.sqlite, with the profile's campaign open", () => {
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
    expect(open(dataRoot(), exact).reserve(call(exact, { capMicrousd: worstCase(BODY) }))).toMatchObject({ ok: true });
  });

  it("reserves each later call of one task, a re-ask or the check of a revision, in its own session", () => {
    const root = dataRoot(), checked = profile(), ledger = open(root, checked), taskId = randomUUID();
    for (let index = 0; index < 3; index++) {
      const request = call(checked, { taskId });
      expect(ledger.reserve(request), `call ${index + 1}`).toEqual({ ok: true, reservationId: `cloud-check-${request.operationId}` });
      ledger.settle(`cloud-check-${request.operationId}`, 1000, "usage");
    }
    expect(ledger.status()).toEqual({ open: true });
    expect(paid(root).filter(row => row.row_type === "reservation")).toHaveLength(3);
  });

  it("refuses a request priced otherwise, or one the task cap cannot hold, before writing any row", () => {
    const root = dataRoot(), checked = profile(), ledger = open(root, checked), request = call(checked);
    for (const maxMicrousd of [request.maxMicrousd - 1, request.maxMicrousd + 1, 0, cloudCheckReservation(BODY + 1, checked.model)]) {
      expect(ledger.reserve({ ...request, maxMicrousd }), String(maxMicrousd)).toEqual({ ok: false, reason: "amount_mismatch" });
    }
    for (const capMicrousd of [request.maxMicrousd - 1, 0, -1, request.maxMicrousd - 0.5, Number.NaN]) {
      expect(ledger.reserve({ ...request, capMicrousd }), String(capMicrousd)).toEqual({ ok: false, reason: "episode_cap" });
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
    ledger.stop("scan_hit");
    expect(ledger.status()).toEqual({ open: false, reason: "stopped_scan_hit" });
    expect(ledger.reserve(call())).toEqual({ ok: false, reason: "stopped_scan_hit" });
    // A later failure never replaces the recorded cause.
    ledger.settle("cloud-check-unknown-reservation", 10, "usage");
    expect(ledger.status()).toEqual({ open: false, reason: "stopped_scan_hit" });
    ledger.close();
    expect(open(root).status()).toEqual({ open: false, reason: "stopped_scan_hit" });
    expect(paid(root)).toEqual([]);
  });

  it("opens the new campaign a profile names in the same file, beside a stopped one, under the same credential", () => {
    const root = dataRoot();
    open(root).stop("scan_hit");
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
    expect(() => { ledger.settle("cloud-check-x", 1, "usage"); ledger.release("cloud-check-x", "not_sent"); ledger.stop("scan_hit"); ledger.close(); }).not.toThrow();
  });

  it("never writes the API key, the account, a marker or the endpoint's path into its file", () => {
    const root = dataRoot(), ledger = open(root);
    // Whatever the reservations' outcome, every row the ledger writes is in the file read below.
    for (const settle of [true, false]) {
      const request = call(), result = ledger.reserve(request);
      if (result.ok && settle) ledger.settle(result.reservationId, 1000, "usage");
      else if (result.ok) ledger.release(result.reservationId, "not_sent");
    }
    ledger.stop("scan_hit");
    ledger.close();
    const files = readdirSync(root).filter(name => name.startsWith(CLOUD_CHECK_LEDGER_FILE));
    const bytes = Buffer.concat(files.map(name => readFileSync(join(root, name))));
    // The campaign's own ID is stored as text, so a value written in the file would be found.
    expect(bytes.includes(Buffer.from(CAMPAIGN))).toBe(true);
    for (const secret of [KEY, ACCOUNT, PATH_TOKEN, MARKER]) expect(bytes.includes(Buffer.from(secret)), secret).toBe(false);
  });
});
