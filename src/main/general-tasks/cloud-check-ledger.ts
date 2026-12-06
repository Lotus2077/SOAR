import { join } from "node:path";
import { BudgetLedger, projectWorstCaseCostMicrousd, BUDGET_CACHE_ASSUMPTION, type BudgetLedgerTransaction, type BudgetProjectionInput } from "../budget-ledger";
import { createSoarDatabase, type SoarDatabase } from "../database";
import { EventStore } from "../event-store";
import { canonical, digest } from "../private-agent/contracts";
import { CLOUD_CHECK_MAX_OUTPUT_TOKENS, cloudCheckReserveInputRate, type CloudCheckLedger } from "../private-agent/cloud-check";
import type { CloudCheckProfile } from "./cloud-check-config";

/** The ledger's own file, in the directory the profile names, never soar.sqlite, whose change-review reconciliation would refuse these rows. */
export const CLOUD_CHECK_LEDGER_FILE = "cloud-check-ledger.sqlite";
/** An overrun beyond any figure the ledger can sum is recorded at USD 1,000,000; the check's own event keeps the reported figure. */
const OVERRUN_RECORD_MAX_MICROUSD = 1_000_000_000_000;
const STOPS = "cloud_check_campaign_stops";

export interface CloudCheckLedgerHandle extends CloudCheckLedger { close(): void }

/**
 * The check's ledger (docs/experiments/cloud-check-card-2026-12-05.md, section 4): main's `BudgetLedger`, unchanged, on its own SQLite file.
 * The campaign is the profile's, with the allocation as both its automatic stop and its hard ceiling. Each check call is one ledger session,
 * capped at what the task's USD 8 leaves, and reserves exactly the body's worst case or nothing. An overrun disables the campaign; a scan
 * hit on anything but an e-mail address stops it. Either refuses every later call until the profile names a new campaign.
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
  constructor(private readonly database: SoarDatabase, private readonly profile: CloudCheckProfile, private readonly now: () => Date) {
    database.exec(`CREATE TABLE IF NOT EXISTS ${STOPS} (campaign_id TEXT PRIMARY KEY, reason TEXT NOT NULL, created_at TEXT NOT NULL)`);
    this.events = new EventStore(database);
    this.ledger = new BudgetLedger(this.events);
    this.campaignId = profile.campaignId;
    // The provider and credential are named by digest and version only: the ledger file never holds an account or key. The ledger binds
    // one campaign to each credential metadata ID, so the ID names the campaign too: a new campaign may keep the same key.
    this.providerId = `cloud-check-${digest(canonical({ origin: new URL(profile.destination.endpoint).origin, accountId: profile.destination.accountId })).slice(0, 24)}`;
    const wanted = { id: this.campaignId, providerId: this.providerId, credentialMetadataId: `credential-v${profile.destination.credentialVersion}-${this.campaignId}`,
      openingExposureMicrousd: 0, automaticStopMicrousd: profile.allocationMicrousd, hardCeilingMicrousd: profile.allocationMicrousd, costScope: "actual" as const };
    this.ledger.runImmediate(transaction => {
      const existing = transaction.getCampaign(this.campaignId);
      if (!existing) { transaction.insertCampaign({ ...wanted, createdAt: this.now().toISOString() }); return; }
      // A campaign ID names one allocation on one account: anything else under the same ID refuses every call.
      this.mismatch = existing.providerId !== wanted.providerId || existing.credentialMetadataId !== wanted.credentialMetadataId ||
        existing.openingExposureMicrousd !== 0 || existing.automaticStopMicrousd !== wanted.automaticStopMicrousd ||
        existing.hardCeilingMicrousd !== wanted.hardCeilingMicrousd || existing.costScope !== "actual";
    });
  }

  status(): { open: true } | { open: false; reason: string } {
    try {
      if (this.mismatch) return { open: false, reason: "campaign_mismatch" };
      const stop = this.database.prepare(`SELECT reason FROM ${STOPS} WHERE campaign_id = ?`).get(this.campaignId) as { reason: string } | undefined;
      if (stop) return { open: false, reason: `stopped_${stop.reason}` };
      const position = this.ledger.runImmediate(transaction => transaction.getPosition(this.campaignId, "cloud-check-status", 0));
      if (position.campaignDisabled) return { open: false, reason: "campaign_overrun" };
      if (position.remainingCampaignMicrousd <= 0) return { open: false, reason: "allocation_spent" };
      return { open: true };
    } catch { return { open: false, reason: "ledger_unavailable" }; }
  }

  reserve(request: { taskId: string; operationId: string; maxMicrousd: number; capMicrousd: number; bodyBytes: number }): { ok: true; reservationId: string } | { ok: false; reason: string } {
    const status = this.status();
    if (!status.open) return { ok: false, reason: status.reason };
    try {
      const projection: BudgetProjectionInput = { billableInputTokens: request.bodyBytes, billableCacheReadTokens: 0, requestedMaxOutputTokens: CLOUD_CHECK_MAX_OUTPUT_TOKENS,
        inputMicrousdPerMillionTokens: cloudCheckReserveInputRate(this.profile.model), outputMicrousdPerMillionTokens: this.profile.model.outputMicrousdPerMillion,
        providerFeeCeilingMicrousd: 0, cacheAssumption: BUDGET_CACHE_ASSUMPTION };
      // The store and the ledger reserve one figure: a request priced otherwise is refused before any row.
      if (projectWorstCaseCostMicrousd(projection) !== request.maxMicrousd) return { ok: false, reason: "amount_mismatch" };
      if (!Number.isSafeInteger(request.capMicrousd) || request.capMicrousd < request.maxMicrousd) return { ok: false, reason: "episode_cap" };
      const reservationId = `cloud-check-${request.operationId}`, sessionId = `${request.taskId}:${request.operationId}`, createdAt = this.now().toISOString();
      const resolution = this.ledger.runImmediate(transaction => {
        // The ledger's reservation names a session row: each call gets its own, with no task text, in the same transaction.
        if (!this.events.getSession(sessionId)) this.events.createSession({ id: sessionId, title: "cloud check call", objective: "cloud check call", workspaceRoot: "cloud-check", createdAt });
        // The egress admission is unique per reservation, so each call, a re-ask included, is admitted on its own.
        return transaction.reserve({ campaignId: this.campaignId, reservationId, sessionId, attemptId: request.operationId, providerId: this.providerId,
          pricingSnapshotId: digest(canonical({ model: this.profile.model, maxOutputTokens: CLOUD_CHECK_MAX_OUTPUT_TOKENS })), costScope: "actual",
          cloudEgressAdmissionId: `cloud-check-egress-${request.operationId}`, episodeCapMicrousd: request.capMicrousd, projection, createdAt });
      });
      return resolution.status === "admitted" ? { ok: true, reservationId } : { ok: false, reason: resolution.reason };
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
      // A request the provider answered with an error was sent and billed nothing; one that never left is released.
      if (disposition === "rejected") transaction.resolve({ terminalEntryId, reservationId, rowType: "settlement", amountMicrousd: 0,
        costProvenance: "provider_reported", requestDisposition: "sent", createdAt });
      else transaction.resolve({ terminalEntryId, reservationId, rowType: "release", amountMicrousd: 0, requestDisposition: "not_sent",
        reasonCode: "cloud_check_not_sent", createdAt });
    });
  }

  stop(reason: "scan_hit" | "ledger_write_failed"): void {
    try { this.database.prepare(`INSERT OR IGNORE INTO ${STOPS} (campaign_id, reason, created_at) VALUES (?, ?, ?)`).run(this.campaignId, reason, this.now().toISOString()); }
    catch { /* A ledger that cannot record the stop reads as unavailable at the next status. */ }
  }

  close(): void { if (this.database.open) this.database.close(); }

  /** A settlement or release that cannot be written stops the campaign rather than leave the ledger behind the store. */
  private write(operation: (transaction: BudgetLedgerTransaction) => void): void {
    try { this.ledger.runImmediate(operation); } catch { this.stop("ledger_write_failed"); }
  }
}
