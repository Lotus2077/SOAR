import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import BetterSqlite3 from "better-sqlite3";
import { BudgetLedger, projectWorstCaseCostMicrousd, BUDGET_CACHE_ASSUMPTION, type BudgetLedgerTransaction, type BudgetProjectionInput } from "../budget-ledger";
import { createSoarDatabase, type SoarDatabase } from "../database";
import { EventStore } from "../event-store";
import { canonical, digest } from "../private-agent/contracts";
import { CLOUD_CHECK_MAX_OUTPUT_TOKENS, CLOUD_CHECK_SCAN_RULES, cloudCheckReserveInputRate, type CloudCheckLedger, type CloudCheckReserveRequest,
  type CloudCheckStopRule } from "../private-agent/cloud-check";
import type { CloudCheckProfile } from "./cloud-check-config";

/** The ledger's own file, in the directory the profile names, never soar.sqlite, whose change-review reconciliation would refuse these rows. */
export const CLOUD_CHECK_LEDGER_FILE = "cloud-check-ledger.sqlite";
/** An overrun beyond any figure the ledger can sum is recorded at USD 1,000,000; the check's own event keeps the reported figure. */
const OVERRUN_RECORD_MAX_MICROUSD = 1_000_000_000_000;
const STOPS = "cloud_check_campaign_stops";
/** Why a campaign stopped: a scan hit, a settlement or release the file refused, or a failed integrity check. */
export type CloudCheckStopCause = "scan_hit" | "ledger_write_failed" | "ledger_mismatch";
const STOP_CAUSES: readonly string[] = ["scan_hit", "ledger_write_failed", "ledger_mismatch"] satisfies CloudCheckStopCause[];
const STOP_RULES: readonly string[] = CLOUD_CHECK_SCAN_RULES.filter(rule => rule !== "email");
/** The stops table's columns in order, with each one's place in the key: a table of another shape (an earlier, unreleased build's) fails the integrity check. */
const STOP_COLUMNS = [["campaign_id", 1], ["reason", 2], ["rules", 0], ["created_at", 0]] as const;
/**
 * What keeps the rows as written: main's append-only triggers, its unique indexes (one terminal row per reservation, one reservation per
 * attempt, one campaign per credential), its parent and amount guards on every insert, and the stops' own triggers. By name, beside the stops
 * table's shape (STOP_COLUMNS).
 */
const GUARDS = ["budget_ledger_no_update", "budget_ledger_no_delete", "budget_ledger_terminal_reservation_idx", "budget_ledger_reservation_attempt_idx",
  "budget_ledger_campaign_credential_idx", "budget_ledger_reservation_parent_guard", "budget_ledger_terminal_parent_guard", "budget_ledger_settlement_amount_guard",
  "budget_ledger_overrun_amount_guard", "budget_ledger_reserved_unknown_amount_guard", `${STOPS}_no_update`, `${STOPS}_no_delete`] as const;
const TERMINAL_OF_ENTRY = "SELECT 1 FROM budget_ledger_entries AS terminal WHERE terminal.reservation_id = entry.id AND terminal.row_type IN ('settlement', 'release', 'overrun')";
/** The position main's ledger reports for the integrity check, under a session ID no call uses. */
const INTEGRITY_SESSION = "cloud-check-integrity";

/** A scan-hit stop as the ledger records it: the rules that hit, sorted and each once (never the text), and when. */
export interface CloudCheckScanHitStop { rules: CloudCheckStopRule[]; at: string }
/**
 * What the general tasks read of the check's ledger beside the check's own calls: the campaign's scan-hit stop, which a data folder that has not
 * recorded it mirrors into its markers, and when the file first recorded the campaign, since only a campaign first recorded after a stop is new
 * to it and may clear it.
 */
export interface GeneralCloudCheckLedger extends CloudCheckLedger {
  scanHitStop(): CloudCheckScanHitStop | undefined;
  campaignCreatedAt(): string | undefined;
}
export interface CloudCheckLedgerHandle extends GeneralCloudCheckLedger { close(): void }

/** The campaign a profile names: the provider and credential by digest and version only, so the file never holds an account or key. */
function campaignOf(profile: CloudCheckProfile) {
  return { id: profile.campaignId,
    providerId: `cloud-check-${digest(canonical({ origin: new URL(profile.destination.endpoint).origin, accountId: profile.destination.accountId })).slice(0, 24)}`,
    // The ledger binds one campaign to each credential metadata ID, so the ID names the campaign too: a new campaign may keep the same key.
    credentialMetadataId: `credential-v${profile.destination.credentialVersion}-${profile.campaignId}`,
    openingExposureMicrousd: 0, automaticStopMicrousd: profile.allocationMicrousd, hardCeilingMicrousd: profile.allocationMicrousd, costScope: "actual" as const };
}

/** One campaign's rows, summed here rather than by main's ledger: what is settled, what is reserved and unsettled, and the rows by kind. */
interface CampaignSums { settledMicrousd: number; unsettledCount: number; unsettledMicrousd: number; reservations: number; settlements: number; releases: number; overruns: number }
function campaignSums(database: SoarDatabase, campaignId: string): CampaignSums {
  const row = database.prepare(`SELECT
      COUNT(CASE WHEN entry.row_type = 'reservation' THEN 1 END) AS reservations,
      COUNT(CASE WHEN entry.row_type = 'settlement' THEN 1 END) AS settlements,
      COUNT(CASE WHEN entry.row_type = 'release' THEN 1 END) AS releases,
      COUNT(CASE WHEN entry.row_type = 'overrun' THEN 1 END) AS overruns,
      COALESCE(SUM(CASE WHEN entry.row_type IN ('settlement', 'release', 'overrun') THEN entry.amount_microusd ELSE 0 END), 0) AS settled,
      COUNT(CASE WHEN entry.row_type = 'reservation' AND NOT EXISTS (${TERMINAL_OF_ENTRY}) THEN 1 END) AS unsettled_count,
      COALESCE(SUM(CASE WHEN entry.row_type = 'reservation' AND NOT EXISTS (${TERMINAL_OF_ENTRY}) THEN entry.amount_microusd ELSE 0 END), 0) AS unsettled
    FROM budget_ledger_entries AS entry WHERE entry.campaign_id = ? AND entry.row_type <> 'campaign'`).get(campaignId) as Record<string, number>;
  return { settledMicrousd: row.settled!, unsettledCount: row.unsettled_count!, unsettledMicrousd: row.unsettled!, reservations: row.reservations!,
    settlements: row.settlements!, releases: row.releases!, overruns: row.overruns! };
}
function guardsPresent(database: SoarDatabase): boolean {
  const names = new Set((database.prepare("SELECT name FROM sqlite_master WHERE type IN ('trigger', 'index')").all() as { name: string }[]).map(row => row.name));
  const columns = database.prepare(`PRAGMA table_info(${STOPS})`).all() as { name: string; pk: number; notnull: number }[];
  return GUARDS.every(name => names.has(name)) && columns.length === STOP_COLUMNS.length &&
    STOP_COLUMNS.every(([name, key], index) => columns[index]!.name === name && columns[index]!.pk === key && columns[index]!.notnull === 1);
}
/** A scan-hit row's rules as written: a JSON list of stop rules (only their own strings match), sorted and each once. Anything else is no record. */
function scanHitRules(text: string): CloudCheckStopRule[] | undefined {
  try {
    const rules: unknown = JSON.parse(text);
    return Array.isArray(rules) && rules.length > 0 && rules.every((rule, index) => STOP_RULES.includes(rule) && (index === 0 || rules[index - 1] < rule))
      ? rules as CloudCheckStopRule[] : undefined;
  } catch { return undefined; }
}
/**
 * Opens the file for reading without writing anything beside it. While the app holds it open, or after a crash, SQLite's `-wal` and `-shm`
 * files exist and a read-only connection reads through them. A file closed cleanly holds every row itself, and a read-only connection would
 * leave those two files behind, so an in-memory copy is read instead; its header names the rollback journal an in-memory database needs.
 */
function openForReading(file: string): SoarDatabase {
  if (existsSync(`${file}-wal`) || existsSync(`${file}-shm`)) return createSoarDatabase(file, { readonly: true });
  const copy = readFileSync(file);
  if (copy[18] === 2 && copy[19] === 2) { copy[18] = 1; copy[19] = 1; }
  return new BetterSqlite3(copy, { readonly: true });
}
/** A campaign's stop: its scan hit's when it has one, since only that stops a consultation too, otherwise its first. */
function stopOf(database: SoarDatabase, campaignId: string): { cause: string; at: string } | undefined {
  const row = database.prepare(`SELECT reason, created_at FROM ${STOPS} WHERE campaign_id = ? ORDER BY reason = 'scan_hit' DESC, created_at, rowid LIMIT 1`)
    .get(campaignId) as { reason: string; created_at: string } | undefined;
  return row ? { cause: row.reason, at: row.created_at } : undefined;
}

/**
 * The check's ledger (docs/experiments/cloud-check-card-2026-12-05.md, section 4, as the coordinator decided it on 2026-12-06): main's
 * `BudgetLedger`, unchanged, on its own SQLite file. The campaign is the profile's, with the allocation as both its automatic stop and its hard
 * ceiling. Each check call is one ledger session, because the ledger holds one reservation per session, and reserves exactly the body's worst
 * case or nothing. An overrun disables the campaign; a scan hit on anything but an e-mail address, a settlement or release the file refuses,
 * or a failed integrity check stops it. Either refuses every later call until the profile names a new campaign.
 *
 * It writes through `BudgetLedger.runImmediate`, which main keeps for its attempt unit of work and its tests. This file holds no attempt
 * events for such a unit to join: each call's reservation, settlement or release is one transaction of its own, and the store's row is in
 * another file, so no transaction spans both. A settlement or release that cannot be written stops the campaign instead (`write` below).
 */
export function openCloudCheckLedger(directory: string, profile: CloudCheckProfile, now: () => Date = () => new Date()): CloudCheckLedgerHandle {
  const database: SoarDatabase = createSoarDatabase(join(directory, CLOUD_CHECK_LEDGER_FILE));
  try { return new CampaignLedger(database, profile, now); }
  catch (error) { database.close(); throw error; }
}

class CampaignLedger implements CloudCheckLedgerHandle {
  private readonly ledger: BudgetLedger;
  private readonly events: EventStore;
  private readonly campaignId: string;
  private readonly providerId: string;
  private mismatch = false;
  /**
   * A stop this process made, held here even when its row could not be written: another launch sees it only once the row is. A scan hit's
   * replaces an earlier cause here, as its row is added beside the earlier one in the file.
   */
  private stopped: CloudCheckStopCause | undefined;
  /** This process's first scan hit, its rules and time, for when its row could not be written (scanHitStop). */
  private scanHit: CloudCheckScanHitStop | undefined;
  /** When the file first recorded the campaign; nothing when the ID holds another campaign's allocation. */
  private readonly createdAt: string | undefined;
  constructor(private readonly database: SoarDatabase, private readonly profile: CloudCheckProfile, private readonly now: () => Date) {
    // The stops are append-only, as the ledger's rows are: only a new campaign clears one. A campaign keeps one row per cause, so a scan hit
    // is recorded even after another stop, and a scan hit's row keeps the rules that hit (a JSON list; an empty one for the other causes).
    database.exec(`CREATE TABLE IF NOT EXISTS ${STOPS} (campaign_id TEXT NOT NULL, reason TEXT NOT NULL, rules TEXT NOT NULL, created_at TEXT NOT NULL,
      PRIMARY KEY (campaign_id, reason));
      CREATE TRIGGER IF NOT EXISTS ${STOPS}_no_update BEFORE UPDATE ON ${STOPS} BEGIN SELECT RAISE(ABORT, '${STOPS} is append-only'); END;
      CREATE TRIGGER IF NOT EXISTS ${STOPS}_no_delete BEFORE DELETE ON ${STOPS} BEGIN SELECT RAISE(ABORT, '${STOPS} is append-only'); END;`);
    this.events = new EventStore(database);
    this.ledger = new BudgetLedger(this.events);
    const wanted = campaignOf(profile);
    this.campaignId = wanted.id; this.providerId = wanted.providerId;
    this.createdAt = this.ledger.runImmediate(transaction => {
      const existing = transaction.getCampaign(this.campaignId);
      if (!existing) { const createdAt = this.now().toISOString(); transaction.insertCampaign({ ...wanted, createdAt }); return createdAt; }
      // A campaign ID names one allocation on one account: anything else under the same ID refuses every call.
      this.mismatch = existing.providerId !== wanted.providerId || existing.credentialMetadataId !== wanted.credentialMetadataId ||
        existing.openingExposureMicrousd !== 0 || existing.automaticStopMicrousd !== wanted.automaticStopMicrousd ||
        existing.hardCeilingMicrousd !== wanted.hardCeilingMicrousd || existing.costScope !== "actual";
      return this.mismatch ? undefined : existing.createdAt;
    });
  }

  status(): { open: true } | { open: false; reason: string } {
    try {
      // A scan hit's stop is reported before any other cause, since only it stops a consultation too.
      const stop = stopOf(this.database, this.campaignId);
      if (stop?.cause === "scan_hit" || this.stopped === "scan_hit") return { open: false, reason: "stopped_scan_hit" };
      if (this.mismatch) return { open: false, reason: "campaign_mismatch" };
      if (stop) return { open: false, reason: `stopped_${stop.cause}` };
      if (this.stopped) return { open: false, reason: `stopped_${this.stopped}` };
      const position = this.ledger.runImmediate(transaction => transaction.getPosition(this.campaignId, "cloud-check-status", 0));
      if (position.campaignDisabled) return { open: false, reason: "campaign_overrun" };
      if (position.remainingCampaignMicrousd <= 0) return { open: false, reason: "allocation_spent" };
      return { open: true };
    } catch { return { open: false, reason: "ledger_unavailable" }; }
  }

  reserve(request: CloudCheckReserveRequest): { ok: true; reservationId: string } | { ok: false; reason: string } {
    const status = this.status();
    if (!status.open) return { ok: false, reason: status.reason };
    try {
      const projection: BudgetProjectionInput = { billableInputTokens: request.bodyBytes, billableCacheReadTokens: 0, requestedMaxOutputTokens: CLOUD_CHECK_MAX_OUTPUT_TOKENS,
        inputMicrousdPerMillionTokens: cloudCheckReserveInputRate(this.profile.model), outputMicrousdPerMillionTokens: this.profile.model.outputMicrousdPerMillion,
        providerFeeCeilingMicrousd: 0, cacheAssumption: BUDGET_CACHE_ASSUMPTION };
      // The store and the ledger reserve one figure: a request priced otherwise is refused before any row.
      if (projectWorstCaseCostMicrousd(projection) !== request.maxMicrousd) return { ok: false, reason: "amount_mismatch" };
      if (![request.taskCapMicrousd, request.otherMicrousd, request.checkMicrousd].every(value => Number.isSafeInteger(value) && value >= 0)) return { ok: false, reason: "task_cap" };
      const reservationId = `cloud-check-${request.operationId}`, sessionId = `${request.taskId}:${request.operationId}`, createdAt = this.now().toISOString();
      const outcome = this.ledger.runImmediate(transaction => {
        const integrity = this.integrity(transaction, request.taskId, request.priorOperationIds);
        if (!integrity.ok) return { status: "mismatch" as const };
        // The call's cap: the task cap less the task's other cloud calls and the larger of the store's and this file's figure for the check's own,
        // so a reservation the store never saw (a crash before its dispatch) still counts at its full amount.
        const capMicrousd = request.taskCapMicrousd - request.otherMicrousd - Math.max(request.checkMicrousd, integrity.taskMicrousd);
        if (capMicrousd < request.maxMicrousd) return { status: "task_cap" as const };
        // The ledger's reservation names a session row: each call gets its own, with no task text, in the same transaction.
        if (!this.events.getSession(sessionId)) this.events.createSession({ id: sessionId, title: "cloud check call", objective: "cloud check call", workspaceRoot: "cloud-check", createdAt });
        // The egress admission is unique per reservation, so each call, a re-ask included, is admitted on its own.
        return transaction.reserve({ campaignId: this.campaignId, reservationId, sessionId, attemptId: request.operationId, providerId: this.providerId,
          pricingSnapshotId: digest(canonical({ model: this.profile.model, maxOutputTokens: CLOUD_CHECK_MAX_OUTPUT_TOKENS })), costScope: "actual",
          cloudEgressAdmissionId: `cloud-check-egress-${request.operationId}`, episodeCapMicrousd: capMicrousd, projection, createdAt });
      });
      if (outcome.status === "mismatch") { this.stop("ledger_mismatch"); return { ok: false, reason: "ledger_mismatch" }; }
      if (outcome.status === "task_cap") return { ok: false, reason: "task_cap" };
      return outcome.status === "admitted" ? { ok: true, reservationId } : { ok: false, reason: outcome.reason };
    } catch { return { ok: false, reason: "ledger_unavailable" }; }
  }

  settle(reservationId: string, actualMicrousd: number, basis: "usage" | "no_usage"): void {
    this.write(transaction => {
      const reserved = transaction.requireReservation(reservationId).amountMicrousd;
      const createdAt = this.now().toISOString(), terminalEntryId = `${reservationId}-terminal`;
      // Without usable usage the call settles at its whole reservation, as the card says.
      if (basis === "no_usage") return void transaction.resolve({ terminalEntryId, reservationId, rowType: "settlement", amountMicrousd: reserved,
        costProvenance: "reserved_unknown", requestDisposition: "sent", createdAt });
      if (actualMicrousd <= reserved) return void transaction.resolve({ terminalEntryId, reservationId, rowType: "settlement", amountMicrousd: actualMicrousd,
        costProvenance: "host_pricing_snapshot", requestDisposition: "sent", createdAt });
      // An overrun disables the campaign: the ledger then refuses every later reservation in it.
      transaction.resolve({ terminalEntryId, reservationId, rowType: "overrun", amountMicrousd: Math.min(actualMicrousd, OVERRUN_RECORD_MAX_MICROUSD),
        costProvenance: "host_pricing_snapshot", requestDisposition: "sent", reasonCode: "budget_overrun", createdAt });
    });
  }

  release(reservationId: string, disposition: "not_sent" | "rejected"): void {
    this.write(transaction => {
      const terminalEntryId = `${reservationId}-terminal`, createdAt = this.now().toISOString();
      // A request the provider answered with an error was sent and billed nothing: the zero is the provider's word (its error status), not a
      // host estimate, so its provenance is provider_reported. One that never left is released.
      if (disposition === "rejected") transaction.resolve({ terminalEntryId, reservationId, rowType: "settlement", amountMicrousd: 0,
        costProvenance: "provider_reported", requestDisposition: "sent", createdAt });
      else transaction.resolve({ terminalEntryId, reservationId, rowType: "release", amountMicrousd: 0, requestDisposition: "not_sent",
        reasonCode: "cloud_check_not_sent", createdAt });
    });
  }

  stop(reason: CloudCheckStopCause, rules: readonly CloudCheckStopRule[] = []): void {
    // The first cause stands, in this process as in the file, except that a scan hit's is kept beside it and reported first. So do a scan
    // hit's first rules and time.
    const at = this.now().toISOString(), recorded = reason === "scan_hit" ? [...new Set(rules)].sort() : [];
    this.stopped = reason === "scan_hit" ? reason : this.stopped ?? reason;
    if (reason === "scan_hit") this.scanHit ??= { rules: recorded, at };
    try { this.database.prepare(`INSERT OR IGNORE INTO ${STOPS} (campaign_id, reason, rules, created_at) VALUES (?, ?, ?, ?)`).run(this.campaignId, reason, JSON.stringify(recorded), at); }
    catch { /* The stop still holds in this process. */ }
  }

  scanHitStop(): CloudCheckScanHitStop | undefined {
    try {
      const row = this.database.prepare(`SELECT rules, created_at FROM ${STOPS} WHERE campaign_id = ? AND reason = 'scan_hit'`).get(this.campaignId) as
        { rules: string; created_at: string } | undefined;
      const rules = row ? scanHitRules(row.rules) : undefined;
      if (row && rules) return { rules, at: row.created_at };
    } catch { /* Then only this process's own record is left. */ }
    return this.scanHit?.rules.length ? { rules: [...this.scanHit.rules], at: this.scanHit.at } : undefined;
  }

  campaignCreatedAt(): string | undefined { return this.createdAt; }

  close(): void { if (this.database.open) this.database.close(); }

  /** A settlement or release that cannot be written stops the campaign rather than leave the ledger behind the store. */
  private write(operation: (transaction: BudgetLedgerTransaction) => void): void {
    try { this.ledger.runImmediate(operation); } catch { this.stop("ledger_write_failed"); }
  }

  /**
   * The check's own fail-closed integrity check before each reservation, since no reconciliation runs on this file: the guards that keep the
   * rows as written are in place, the campaign's position as main's ledger computes it equals the sum of its rows, and every earlier call of
   * this task has its reservation under the task's own session. The task's figure counts each unsettled reservation at its full amount.
   */
  private integrity(transaction: BudgetLedgerTransaction, taskId: string, priorOperationIds: readonly string[]): { ok: true; taskMicrousd: number } | { ok: false } {
    if (!guardsPresent(this.database)) return { ok: false };
    const sums = campaignSums(this.database, this.campaignId), opening = transaction.getCampaign(this.campaignId)?.openingExposureMicrousd ?? 0;
    if (transaction.getPosition(this.campaignId, INTEGRITY_SESSION, 0).campaignExposureMicrousd !== opening + sums.settledMicrousd + sums.unsettledMicrousd) return { ok: false };
    const prefix = `${taskId}:`;
    const rows = this.database.prepare(`SELECT entry.id AS id, entry.session_id AS sessionId, entry.amount_microusd AS reserved, terminal.amount_microusd AS resolved
      FROM budget_ledger_entries AS entry LEFT JOIN budget_ledger_entries AS terminal ON terminal.reservation_id = entry.id AND terminal.row_type IN ('settlement', 'release', 'overrun')
      WHERE entry.campaign_id = ? AND entry.row_type = 'reservation' AND substr(entry.session_id, 1, ?) = ?`).all(this.campaignId, prefix.length, prefix) as
      { id: string; sessionId: string; reserved: number; resolved: number | null }[];
    const sessionOf = new Map(rows.map(row => [row.id, row.sessionId]));
    if (!priorOperationIds.every(operationId => sessionOf.get(`cloud-check-${operationId}`) === `${taskId}:${operationId}`)) return { ok: false };
    return { ok: true, taskMicrousd: rows.reduce((sum, row) => sum + (row.resolved ?? row.reserved), 0) };
  }
}

/**
 * The doctor's view of the profile's campaign (the coordinator's decision of 2026-12-06): its identity, ceiling, spend and what remains, so the
 * operator can reconcile it with the program ledger; each unsettled reservation, counted at its full amount; and any stop with its cause.
 * The file is opened read-only and never created. No figure here is the provider's: they are the host's records.
 */
export interface CloudCheckLedgerReport {
  status: "absent" | "open" | "closed" | "unreadable";
  reason: string;
  campaign?: { id: string; providerId: string; credentialMetadataId: string; matchesProfile: boolean; createdAt: string };
  ceilingMicrousd?: number;
  settledMicrousd?: number;
  unsettled?: { count: number; microusd: number };
  remainingMicrousd?: number;
  calls?: { reserved: number; settled: number; released: number; overrun: number };
  overrun?: boolean;
  stop?: { cause: string; at: string };
  integrity?: "ok" | "failed";
}
export function inspectCloudCheckLedger(profile: CloudCheckProfile): CloudCheckLedgerReport {
  const file = join(profile.ledgerDirectory, CLOUD_CHECK_LEDGER_FILE), wanted = campaignOf(profile);
  if (!existsSync(file)) return { status: "absent", reason: "The check's ledger file does not exist yet: the app creates it, with this campaign, when it first opens the ledger." };
  let database: SoarDatabase | undefined;
  try {
    database = openForReading(file);
    const campaign = database.prepare(`SELECT provider_id, credential_metadata_id, opening_exposure_microusd, automatic_stop_microusd, hard_ceiling_microusd, cost_scope,
      created_at FROM budget_ledger_entries WHERE id = ? AND row_type = 'campaign'`).get(wanted.id) as Record<string, string | number> | undefined;
    if (!campaign) return { status: "absent", reason: "The ledger file has no row for this campaign yet: the app adds it when it first opens the ledger with this profile." };
    const matchesProfile = campaign.provider_id === wanted.providerId && campaign.credential_metadata_id === wanted.credentialMetadataId &&
      campaign.opening_exposure_microusd === 0 && campaign.automatic_stop_microusd === wanted.automaticStopMicrousd &&
      campaign.hard_ceiling_microusd === wanted.hardCeilingMicrousd && campaign.cost_scope === "actual";
    const sums = campaignSums(database, wanted.id), ceiling = Number(campaign.hard_ceiling_microusd);
    const stopTable = database.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(STOPS) !== undefined;
    const stop = stopTable ? stopOf(database, wanted.id) : undefined;
    // Read-only, the doctor cannot run main's ledger, which takes a write lock: it checks the guards and that every terminal row names a
    // reservation of this campaign and no reservation has two.
    const orphans = database.prepare(`SELECT COUNT(*) AS n FROM budget_ledger_entries AS terminal WHERE terminal.campaign_id = ? AND terminal.row_type IN ('settlement', 'release', 'overrun')
      AND NOT EXISTS (SELECT 1 FROM budget_ledger_entries AS entry WHERE entry.id = terminal.reservation_id AND entry.row_type = 'reservation' AND entry.campaign_id = terminal.campaign_id)`).get(wanted.id) as { n: number };
    const integrity = stopTable && guardsPresent(database) && orphans.n === 0 && sums.settlements + sums.releases + sums.overruns + sums.unsettledCount === sums.reservations ? "ok" as const : "failed" as const;
    const exposure = Number(campaign.opening_exposure_microusd) + sums.settledMicrousd + sums.unsettledMicrousd;
    const report = { campaign: { id: wanted.id, providerId: String(campaign.provider_id), credentialMetadataId: String(campaign.credential_metadata_id), matchesProfile,
      createdAt: String(campaign.created_at) },
      ceilingMicrousd: ceiling, settledMicrousd: sums.settledMicrousd, unsettled: { count: sums.unsettledCount, microusd: sums.unsettledMicrousd },
      remainingMicrousd: Math.max(0, ceiling - exposure), calls: { reserved: sums.reservations, settled: sums.settlements, released: sums.releases, overrun: sums.overruns },
      overrun: sums.overruns > 0, ...(stop ? { stop: { cause: STOP_CAUSES.includes(stop.cause) ? stop.cause : "unknown", at: stop.at } } : {}), integrity };
    const closed = !matchesProfile ? "Another campaign is recorded under this campaign ID, so the app refuses every check call. Name a new campaign." :
      integrity === "failed" ? "The ledger's rows or guards are not as the app wrote them, so the app refuses every check call. Reconcile the file before naming a new campaign." :
      stop ? `Cloud checks are stopped (${report.stop!.cause}). Only a new campaign in the profile, with its allocation reserved in the program ledger first, clears the stop.` :
      report.overrun ? "A call cost more than its reservation, which disabled the campaign. Reconcile it, then name a new campaign." :
      report.remainingMicrousd <= 0 ? "The allocation is spent: the app refuses every check call until the profile names a new campaign." : undefined;
    return { status: closed ? "closed" : "open", reason: closed ?? `The campaign is open. Unsettled reservations count at their full amount in the remainder until reconciled.`, ...report };
  } catch {
    return { status: "unreadable", reason: "The check's ledger file could not be read. The app refuses check calls it cannot record." };
  } finally { database?.close(); }
}
