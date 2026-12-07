import { realpathSync, statSync } from "node:fs";
import { isIP } from "node:net";
import { isAbsolute, resolve } from "node:path";
import type { BrokerDestination } from "../private-agent/broker";
import { canonical, digest } from "../private-agent/contracts";
import { CLOUD_CHECK_DESTINATION_ID, CLOUD_CHECK_MAX_OUTPUT_TOKENS, CLOUD_CHECK_MAX_REQUEST_BYTES, CLOUD_CHECK_MAX_RESPONSE_BYTES, CLOUD_CHECK_TASK_CAP_MICROUSD,
  cloudCheckPriceProfileSha256, type CloudCheckModelConfig } from "../private-agent/cloud-check";

/**
 * The cloud check's profile (docs/experiments/cloud-check-card-2026-12-05.md, section 3): set in the shell that launches SOAR, never in a
 * file. Absent, the check is off and every task runs as before. Host-only: never serialize this object into a task, IPC or log.
 */
export interface CloudCheckProfile {
  destination: BrokerDestination;
  model: CloudCheckModelConfig;
  /** The owner's name and any other private markers the scan refuses, besides its fixed rules. */
  privateMarkers: readonly string[];
  /** The program allocation reserved for the check, the app campaign's hard ceiling, and the campaign it is recorded under. */
  allocationMicrousd: number;
  campaignId: string;
  /**
   * The existing directory that holds the check's ledger file. It is named in the profile, not derived from a data folder, so every launch
   * with this profile (another data folder, the research beta, a packaged or development build) shares one ledger and one allocation.
   */
  ledgerDirectory: string;
  identity: string;
}
export const CLOUD_CHECK_PROFILE_PREFIX = "SOAR_CLOUD_CHECK_";
const prefix = CLOUD_CHECK_PROFILE_PREFIX;
/** A model name as providers write it, to 128 characters and never URL-shaped: the receipt and its registry row keep it, so both refuse the same. */
export const CLOUD_CHECK_MODEL_NAME = /^(?!.*\/\/)[A-Za-z0-9][A-Za-z0-9._:/-]{0,127}$/u;
/** A campaign's ID: lower-case letters, digits and hyphens, 3 to 64 characters. The ledger and the data folder's stop markers record it. */
export const CLOUD_CHECK_CAMPAIGN_ID = /^[a-z0-9][a-z0-9-]{2,63}$/u;
const required = ["ENDPOINT", "MODEL", "ACCOUNT_ID", "CREDENTIAL_VERSION", "API_KEY", "INPUT_MICROUSD_PER_MILLION", "OUTPUT_MICROUSD_PER_MILLION",
  "TIMEOUT_MS", "PRIVATE_MARKERS", "ALLOCATION_MICROUSD", "CAMPAIGN_ID", "LEDGER_DIR"] as const;
const optional = ["CACHED_INPUT_MICROUSD_PER_MILLION", "LOOPBACK_FIXTURE", "SERVICE_TIER", "PROXY_FAKE_IP"] as const;
type ProfileField = typeof required[number] | typeof optional[number];
export interface CloudCheckProfileInspection {
  status: "missing" | "ready" | "invalid";
  reason: string;
  missingFields: string[];
  invalidFields: string[];
  /** Ready only: what the check would use. No credential, marker or other private value. */
  identity?: string;
  summary?: { model: string; origin: string; inputMicrousdPerMillion: number; outputMicrousdPerMillion: number; cachedInputMicrousdPerMillion?: number;
    serviceTier?: "default"; maxOutputTokens: number; maxRequestBytes: number; timeoutMs: number; taskCapMicrousd: number; allocationMicrousd: number;
    campaignId: string; privateMarkers: number; loopbackFixture: boolean; proxyFakeIp?: true };
}
class InvalidProfileField extends Error {
  constructor(readonly field: ProfileField) { super("invalid_cloud_check_profile_field"); }
}
function invalid(field: ProfileField): never { throw new InvalidProfileField(field); }

/** Session configuration only: no dotenv, credential store or network. Undefined when the profile is absent or invalid. */
export function resolveCloudCheckProfile(env: NodeJS.ProcessEnv = process.env): CloudCheckProfile | undefined {
  return parseProfile(env).profile;
}
/** The controller's view: the profile when ready, "invalid" when partly set or wrong (a new task is then refused, never run unchecked). */
export function cloudCheckProfileState(env: NodeJS.ProcessEnv = process.env): CloudCheckProfile | "invalid" | undefined {
  const parsed = parseProfile(env);
  return parsed.profile ?? (parsed.inspection.status === "invalid" ? "invalid" : undefined);
}
/** The doctor's view: whether the profile is set and with which identity, sending nothing. Field names only, never values. */
export function inspectCloudCheckProfile(env: NodeJS.ProcessEnv = process.env): CloudCheckProfileInspection {
  return parseProfile(env).inspection;
}

function parseProfile(env: NodeJS.ProcessEnv): { profile?: CloudCheckProfile; inspection: CloudCheckProfileInspection } {
  const set = (name: string) => env[prefix + name] !== undefined && env[prefix + name] !== "";
  const missingFields = required.filter(name => !set(name)).map(name => prefix + name);
  // Off by default: with no field set the check is simply absent.
  if (missingFields.length === required.length && !optional.some(set)) {
    return { inspection: { status: "missing", reason: "The cloud check is off: no SOAR_CLOUD_CHECK_* field is set in the shell that launched SOAR.", missingFields, invalidFields: [] } };
  }
  if (missingFields.length) return { inspection: { status: "invalid", reason: "The cloud check's profile is incomplete, so the check is off. Set every required field in the same shell that launches SOAR. Values are never shown by this check.", missingFields, invalidFields: [] } };
  try {
    const text = (name: ProfileField, maximum = 256): string => {
      const value = env[prefix + name]!;
      if (!value || value.length > maximum || value !== value.trim() || /[\x00-\x1f\x7f\uD800-\uDFFF]/u.test(value)) invalid(name);
      return value;
    };
    const integer = (name: ProfileField, minimum = 0, maximum = Number.MAX_SAFE_INTEGER): number => {
      const raw = text(name, 16), value = Number(raw);
      if (!/^(0|[1-9][0-9]*)$/u.test(raw) || !Number.isSafeInteger(value) || value < minimum || value > maximum) invalid(name);
      return value;
    };
    const rawEndpoint = text("ENDPOINT", 2048);
    let endpoint: URL;
    try { endpoint = new URL(rawEndpoint); } catch { invalid("ENDPOINT"); }
    if (endpoint.username || endpoint.password || endpoint.search || endpoint.hash || /[\\\x00-\x20]/u.test(rawEndpoint)) invalid("ENDPOINT");
    // A plain-HTTP loopback fixture only under the test runner; anything else needs HTTPS.
    const loopback = ["127.0.0.1", "[::1]"].includes(endpoint.hostname);
    const fixtureRequested = env[prefix + "LOOPBACK_FIXTURE"] === "true";
    const fixture = fixtureRequested && env.NODE_ENV === "test" && loopback;
    if (env[prefix + "LOOPBACK_FIXTURE"] !== undefined && !fixture) invalid("LOOPBACK_FIXTURE");
    if (endpoint.protocol !== "https:" && !(endpoint.protocol === "http:" && fixture)) invalid("ENDPOINT");
    // For a shell whose system resolver sits behind a fake-IP proxy, which answers with a placeholder in 198.18.0.0/15: this destination's
    // own opt-in, never the app-wide one that public sources use, and only where the broker admits it, over HTTPS to a hostname whose
    // certificate it verifies. Absent, the destination carries no field, so an existing profile keeps its identity.
    const rawProxyFakeIp = env[prefix + "PROXY_FAKE_IP"];
    if (rawProxyFakeIp !== undefined && (rawProxyFakeIp !== "true" || fixture || isIP(endpoint.hostname.replace(/^\[|\]$/gu, "")) !== 0)) invalid("PROXY_FAKE_IP");
    const proxyFakeIp = rawProxyFakeIp === "true";
    const apiKey = text("API_KEY", 8192);
    if (!/^[\x21-\x7e]+$/u.test(apiKey)) invalid("API_KEY");
    const serviceTier = env[prefix + "SERVICE_TIER"] === undefined ? undefined : text("SERVICE_TIER");
    if (serviceTier !== undefined && serviceTier !== "default") invalid("SERVICE_TIER");
    const modelName = text("MODEL", 128);
    if (!CLOUD_CHECK_MODEL_NAME.test(modelName)) invalid("MODEL");
    const model: CloudCheckModelConfig = { destinationId: CLOUD_CHECK_DESTINATION_ID, model: modelName,
      inputMicrousdPerMillion: integer("INPUT_MICROUSD_PER_MILLION"), outputMicrousdPerMillion: integer("OUTPUT_MICROUSD_PER_MILLION"),
      ...(env[prefix + "CACHED_INPUT_MICROUSD_PER_MILLION"] === undefined ? {} : { cachedInputMicrousdPerMillion: integer("CACHED_INPUT_MICROUSD_PER_MILLION") }),
      ...(serviceTier === undefined ? {} : { serviceTier: "default" as const }) };
    if (model.cachedInputMicrousdPerMillion !== undefined && model.cachedInputMicrousdPerMillion > model.inputMicrousdPerMillion) invalid("CACHED_INPUT_MICROUSD_PER_MILLION");
    // A free model would make every reservation zero, which the ledger cannot tell from an unpriced one.
    if (model.inputMicrousdPerMillion < 1 || model.outputMicrousdPerMillion < 1) invalid(model.inputMicrousdPerMillion < 1 ? "INPUT_MICROUSD_PER_MILLION" : "OUTPUT_MICROUSD_PER_MILLION");
    const markers = text("PRIVATE_MARKERS", 8192).split("|").map(marker => marker.trim());
    if (!markers.length || markers.length > 50 || markers.some(marker => marker.length < 2 || marker.length > 200)) invalid("PRIVATE_MARKERS");
    const campaignId = text("CAMPAIGN_ID", 64);
    if (!CLOUD_CHECK_CAMPAIGN_ID.test(campaignId)) invalid("CAMPAIGN_ID");
    // The allocation is the campaign's hard ceiling; it must hold at least one worst-case call and stays within the program's USD 300.
    const allocationMicrousd = integer("ALLOCATION_MICROUSD", 1, 300_000_000);
    // One ledger for the allocation, wherever the app keeps its data: an absolute path to an existing directory. Its real path is bound into
    // the identity, so two spellings of one directory are one profile, and a link retargeted later is another.
    const rawLedgerDirectory = text("LEDGER_DIR", 1024);
    if (!isAbsolute(rawLedgerDirectory)) invalid("LEDGER_DIR");
    let ledgerDirectory = "";
    try { ledgerDirectory = realpathSync(resolve(rawLedgerDirectory)); if (!statSync(ledgerDirectory).isDirectory()) invalid("LEDGER_DIR"); } catch { invalid("LEDGER_DIR"); }
    const destination: BrokerDestination = {
      id: CLOUD_CHECK_DESTINATION_ID, kind: "cloud_model", endpoint: endpoint.href, accountId: text("ACCOUNT_ID"),
      credentialVersion: integer("CREDENTIAL_VERSION"), apiKey, syntheticOnly: true, privateDataAdmitted: false, grantFreeSynthetic: true,
      maxResponseBytes: CLOUD_CHECK_MAX_RESPONSE_BYTES, timeoutMs: integer("TIMEOUT_MS", 1000, 300000),
      ...(fixture ? { loopbackFixture: true } : {}),
      ...(proxyFakeIp ? { proxyFakeIp: true as const } : {}),
    };
    const { apiKey: secret, ...publicDestination } = destination;
    // Binds key rotation and the markers without exposing a standalone digest of either.
    const identity = digest(canonical({ version: 1, destinationSha256: digest(canonical(publicDestination)), model,
      priceProfileSha256: cloudCheckPriceProfileSha256(model), taskCapMicrousd: CLOUD_CHECK_TASK_CAP_MICROUSD, allocationMicrousd, campaignId,
      credentialBinding: digest(secret!), markersBinding: digest(canonical(markers)), ledgerBinding: digest(ledgerDirectory) }));
    return { profile: Object.freeze({ destination: Object.freeze(destination), model: Object.freeze(model), privateMarkers: Object.freeze(markers),
      allocationMicrousd, campaignId, ledgerDirectory, identity }),
      inspection: { status: "ready", reason: "The cloud check is on for new public or synthetic tasks. Local syntax and limits pass; the credential, the provider, current prices, the prepaid balance and the program ledger have not been verified. Its ledger file is in the directory SOAR_CLOUD_CHECK_LEDGER_DIR names, which every launch with this identity shares. This check sends nothing.",
        missingFields: [], invalidFields: [], identity, summary: { model: model.model, origin: endpoint.origin, inputMicrousdPerMillion: model.inputMicrousdPerMillion,
          outputMicrousdPerMillion: model.outputMicrousdPerMillion, ...(model.cachedInputMicrousdPerMillion !== undefined ? { cachedInputMicrousdPerMillion: model.cachedInputMicrousdPerMillion } : {}),
          ...(model.serviceTier ? { serviceTier: model.serviceTier } : {}), maxOutputTokens: CLOUD_CHECK_MAX_OUTPUT_TOKENS, maxRequestBytes: CLOUD_CHECK_MAX_REQUEST_BYTES,
          timeoutMs: destination.timeoutMs, taskCapMicrousd: CLOUD_CHECK_TASK_CAP_MICROUSD, allocationMicrousd, campaignId, privateMarkers: markers.length, loopbackFixture: fixture,
          ...(proxyFakeIp ? { proxyFakeIp: true as const } : {}) } } };
  } catch (error) {
    return { inspection: { status: "invalid", reason: "Correct the indicated cloud check field; the check is off until then. No values or exception details are shown.", missingFields: [],
      invalidFields: error instanceof InvalidProfileField ? [prefix + error.field] : [] } };
  }
}
