import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, appendFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { dirname } from "node:path";
import { QUALIFIED_IMAGE } from "../src/main/private-agent/capabilities";
import { DockerSandbox } from "../src/main/private-agent/sandbox";
import { loadConfig, loadEnvironmentFiles, vllmEndpointPolicyIssue, type SoarConfig } from "../src/main/config";
import { COORDINATOR_PROFILES, DEFAULT_COORDINATOR_PROFILE, isCoordinatorProfileName } from "../src/main/private-agent/profiles";
import { loadServingCard, looksLikePath, servingCardExpectation, servingCardRefusal, type LoadedServingCard } from "../src/main/private-agent/serving-card";
import { decideUserDataFolder, researchBetaFolderIssue } from "../src/main/user-data-folder";
import { inspectCloudCheckProfile, resolveCloudCheckProfile, type CloudCheckProfileInspection } from "../src/main/general-tasks/cloud-check-config";
import { inspectCloudCheckLedger, type CloudCheckLedgerReport } from "../src/main/general-tasks/cloud-check-ledger";
import { inspectCloudCheckStopMarkers, type CloudCheckStopMarkerReport } from "../src/main/general-tasks/cloud-check-stop-marker";

/**
 * `pnpm setup:general`: a read-only doctor for the general task runtime, plus `--write` to record the
 * qualified image id and the profile in the app's user-data `.env.local` without touching present keys.
 * The report never prints the endpoint or a key; the endpoint appears only as a digest. It reports the endpoint's
 * identity (served alias, model root basename, engine version, context window) as probe P1 derives it, checks the
 * window against what the profile's request guard can send and, under flash_next_v1, the configured context, and, when
 * the serving-card pair is set, compares the identity with the adopted card through the pinned reader; never the card's
 * path. The card is checked as the headless driver reads it, its only consumer: the pair and the expectation come from the driver's
 * sources through its own loadConfig() (the process environment, SOAR_ENV_FILE, then the working directory's .env.local and .env;
 * never the user-data file), #128.
 */
export const GENERAL_SETUP_KEYS = ["SOAR_VLLM_BASE_URL", "SOAR_VLLM_MODEL", "SOAR_VLLM_API_KEY", "SOAR_VLLM_COST_POLICY", "SOAR_ALLOW_INSECURE_VLLM_HTTP", "SOAR_GENERAL_TASK_IMAGE_ID", "SOAR_GENERAL_TASK_PROFILE",
  "SOAR_VLLM_REPLY_CONTRACT", "SOAR_VLLM_CONTEXT_TOKENS", "SOAR_STREAMING", "SOAR_SERVING_CARD_FILE", "SOAR_SERVING_CARD_SHA256"] as const;
export type GeneralSetupKey = typeof GENERAL_SETUP_KEYS[number];
export const REQUIRED_NODE_MAJOR = 22;
export const SETUP_PROBE_TIMEOUT_MS = 30_000;

export interface GeneralSetupProbes {
  dockerEndpoint: () => Promise<string>;
  /** Returns the image id Docker reports for `imageId`, or undefined when it is not installed. */
  imageId: (endpoint: string, imageId: string) => Promise<string | undefined>;
  fetchJson: (url: string, init: { method: "GET" | "POST"; headers: Record<string, string>; body?: string }) => Promise<{ status: number; json: unknown }>;
}
export interface GeneralSetupReport {
  node: { version: string; ok: boolean };
  settings: { file: string; present: GeneralSetupKey[]; wrote: GeneralSetupKey[] };
  docker: { ok: boolean; reason?: string };
  image: { qualifiedId: string; installed: boolean; configuredMatchesQualified: boolean };
  model: { configured: boolean; endpointSha256?: string; modelsOk: boolean; modelListed: boolean; completionOk: boolean; completionMs?: number; reason?: string;
    /** Printable values only: an unsafe value (path, URL, address, host:port, the configured host) is withheld as null. */
    identity?: EndpointIdentity;
    /** The window against the larger of the profile's request guard and, under flash_next_v1, the configured context; ok is null when the endpoint reports no max_model_len, false when the contract and context settings are ones the app refuses. */
    window?: { requiredTokens: number; ok: boolean | null; reason?: string } };
  /**
   * The card as the headless driver reads it (#128, decision (2)): its pair and expectation come from
   * the driver's sources (`sources`), with the cache salt the driver assumes (`cacheSalt`); `appDiffers` names the card-relevant keys whose
   * value the app's sources give differently, never a value.
   */
  card: { configured: boolean; sources: "headless_driver"; cacheSalt?: "assumed_on"; appDiffers?: CardKey[]; sha256?: string; date?: string; entry?: string;
    status?: "matches" | "differs" | "refused" | "unchecked" | "incomplete"; code?: string; fields?: IdentityComparison[]; reason?: string };
  /**
   * The cloud check's profile, read from this shell's environment as the app reads it at launch: whether it is set and with which identity,
   * sending nothing. Off (missing) is ready; a profile set but incomplete or invalid is not, since the app then refuses to create tasks.
   */
  cloudCheck: CloudCheckProfileInspection;
  /**
   * The check's own ledger, read without writing, when its profile is ready: the campaign's identity, ceiling, spend and what remains,
   * unsettled reservations at their full amount, and any stop with its cause, so the operator can reconcile it with the program ledger.
   * Absent or open is ready; closed or unreadable is not, since every check would then hold.
   */
  cloudCheckLedger?: CloudCheckLedgerReport;
  /**
   * The data folder's scan-hit stop markers, read without writing, with or without the check's profile: absent, stopped (a marker not
   * cleared, which refuses every cloud call, a consultation's included), cleared, or unreadable (which refuses them too). With the profile,
   * markers that would refuse its checks after the app's next launch make the report not ready.
   */
  cloudCheckStopMarkers: CloudCheckStopMarkerReport;
  ready: boolean;
}
export const IDENTITY_FIELDS = ["servedModel", "modelRootBasename", "engineVersion", "contextTokens"] as const;
export type IdentityField = typeof IDENTITY_FIELDS[number];
export interface EndpointIdentity { servedModel: string | null; modelRootBasename: string | null; engineVersion: string | null; contextTokens: number | null }
/** card_unknown: the card recorded null; endpoint_unknown: the card has a value the endpoint no longer reports (blocks). */
export interface IdentityComparison { field: IdentityField; state: "match" | "differs" | "card_unknown" | "endpoint_unknown"; card: string | number | null; endpoint: string | number | null }
type RawIdentity = { [K in IdentityField]?: K extends "contextTokens" ? number : string };

/**
 * What the profile's own request guard can send (profiles.ts): its body cap at the guard's 3 bytes per token plus its output
 * limit. Heavy is designed for a 262,144-token window; a smaller window still fits every request the guard admits down to this.
 */
export function profileContextTokens(profile: { maxRequestBytes: number; maxOutputTokens: number }): number {
  return Math.ceil(profile.maxRequestBytes / 3) + profile.maxOutputTokens;
}
// The serving-card writer's patterns (scripts/serving-card.py URL_RE, IPV4_RE, IPV6_*_RE, HOST_PORT_RE), so a glued address such as
// "v10.0.0.7" is caught as the writer catches it.
const CONTROL = /[\x00-\x1f\x7f]/u, URL_LIKE = /[a-z][a-z0-9+.-]*:\/\//iu, IPV4 = /(?<![\d.])(?:\d{1,3}\.){3}\d{1,3}(?![\d.])/u;
const IPV6_FULL = /(?<![0-9a-z:])(?:[0-9a-f]{1,4}:){5,7}[0-9a-f]{1,4}(?![0-9a-z:])/iu;
const IPV6_COMPRESSED = /(?<![0-9a-z])(?:[0-9a-f]{1,4}:)*[0-9a-f]{0,4}::(?:[0-9a-f]{1,4}(?::[0-9a-f]{1,4})*)?(?![0-9a-z])/iu;
const HOST_PORT = /(?<![\w.:-])(?=[a-z0-9.-]*[a-z])[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?:\d{2,5}(?!\w)/iu;
/**
 * An identity value safe to print, else null: plain text within `max`, with no URL, IPv4 or IPv6 literal, host:port, backslash
 * or the configured host; a basename has no slash, other text is not path-like (the serving-card writer's rule). Card values
 * are screened too: the writer screens only the hosts it can see, which need not include the owner's endpoint.
 */
export function printableIdentity(value: unknown, max: number, host: string, kind: "text" | "basename" = "text"): string | null {
  if (typeof value !== "string" || value.length === 0 || value.length > max || CONTROL.test(value)) return null;
  if (URL_LIKE.test(value) || IPV4.test(value) || IPV6_FULL.test(value) || IPV6_COMPRESSED.test(value) || HOST_PORT.test(value) || value.includes("\\")) return null;
  if (host && value.toLowerCase().includes(host.toLowerCase())) return null;
  return (kind === "basename" ? value.includes("/") : looksLikePath(value)) ? null : value;
}
/** Probe P1's basename: `root` without trailing slashes, after the last slash; empty means unknown. */
function rootBasename(root: unknown): string | undefined {
  if (typeof root !== "string") return undefined;
  return root.replace(/\/+$/u, "").split("/").pop() || undefined;
}
/**
 * The app's rule for the pair (config.ts): SOAR_VLLM_CONTEXT_TOKENS only with SOAR_VLLM_REPLY_CONTRACT=flash_next_v1, which
 * requires it as an integer above 16,384. A pair the app refuses is an issue, never a silently dropped value.
 */
export function configuredContext(settings: Partial<Record<GeneralSetupKey, string>>): { tokens?: number; issue?: string } {
  const contract = settings.SOAR_VLLM_REPLY_CONTRACT, raw = settings.SOAR_VLLM_CONTEXT_TOKENS;
  if (contract !== undefined && contract !== "flash_next_v1") return { issue: "SOAR_VLLM_REPLY_CONTRACT accepts only flash_next_v1." };
  if (contract === undefined) return raw === undefined ? {} : { issue: "SOAR_VLLM_CONTEXT_TOKENS requires SOAR_VLLM_REPLY_CONTRACT=flash_next_v1." };
  const tokens = raw === undefined || raw.trim() === "" ? Number.NaN : Number(raw);
  return Number.isSafeInteger(tokens) && tokens > 16_384 ? { tokens }
    : { issue: "SOAR_VLLM_REPLY_CONTRACT=flash_next_v1 requires SOAR_VLLM_CONTEXT_TOKENS, an integer above 16,384." };
}
const PRINT_RULE: Record<IdentityField, { max: number; kind: "text" | "basename" }> = { servedModel: { max: 256, kind: "text" }, modelRootBasename: { max: 256, kind: "basename" },
  engineVersion: { max: 128, kind: "text" }, contextTokens: { max: 0, kind: "text" } };
/** Compares raw endpoint values with the adopted card's identity; prints both sides only through printableIdentity. */
export function compareIdentity(card: LoadedServingCard["identity"], raw: RawIdentity, printable: EndpointIdentity, host: string): IdentityComparison[] {
  return IDENTITY_FIELDS.map(field => {
    const recorded = card[field], live = raw[field];
    const state = recorded === null ? "card_unknown" : live === undefined ? "endpoint_unknown" : live === recorded ? "match" : "differs";
    const shown = typeof recorded === "string" ? printableIdentity(recorded, PRINT_RULE[field].max, host, PRINT_RULE[field].kind) : recorded;
    return { field, state, card: shown, endpoint: printable[field] };
  });
}

/** `KEY=VALUE` lines; quotes are not interpreted, matching the app's own loader. */
export function parseEnvFile(text: string): Partial<Record<GeneralSetupKey, string>> {
  const values: Partial<Record<GeneralSetupKey, string>> = {};
  for (const raw of text.split(/\r?\n/u)) {
    const line = raw.trim(); if (!line || line.startsWith("#")) continue;
    const index = line.indexOf("="); if (index <= 0) continue;
    const key = line.slice(0, index).trim() as GeneralSetupKey;
    if ((GENERAL_SETUP_KEYS as readonly string[]).includes(key) && values[key] === undefined) values[key] = line.slice(index + 1).trim();
  }
  return values;
}
/**
 * The settings a card depends on: its pair, the streaming switch, and the endpoint, alias and reply contract its expectation and
 * comparison read (#128).
 */
export const CARD_KEYS = ["SOAR_SERVING_CARD_FILE", "SOAR_SERVING_CARD_SHA256", "SOAR_STREAMING", "SOAR_VLLM_BASE_URL", "SOAR_VLLM_MODEL",
  "SOAR_VLLM_REPLY_CONTRACT", "SOAR_VLLM_CONTEXT_TOKENS", "SOAR_VLLM_COST_POLICY", "SOAR_ALLOW_INSECURE_VLLM_HTTP"] as const satisfies readonly GeneralSetupKey[];
export type CardKey = typeof CARD_KEYS[number];
/** Exactly the app's own loader and precedence (SOAR_ENV_FILE, user data, cwd, app path), so the doctor sees what the app sees. */
export function resolveSettings(env: NodeJS.ProcessEnv, userDataFile: string, cwdFile: string): Partial<Record<GeneralSetupKey, string>> {
  const merged = loadEnvironmentFiles({ cwd: dirname(cwdFile), appPath: dirname(cwdFile), userDataPath: dirname(userDataFile), environment: env });
  const resolved: Partial<Record<GeneralSetupKey, string>> = {};
  for (const key of GENERAL_SETUP_KEYS) if (merged[key] !== undefined) resolved[key] = merged[key];
  return resolved;
}
/**
 * The headless driver's sources, as its loadConfig() call reads them: the same loader with no user-data path, so the process
 * environment, SOAR_ENV_FILE, then the working directory's .env.local and .env. The card is the driver's alone; the desktop passes none.
 */
export function resolveDriverSettings(env: NodeJS.ProcessEnv, cwdFile: string): Partial<Record<GeneralSetupKey, string>> {
  const merged = loadEnvironmentFiles({ cwd: dirname(cwdFile), appPath: dirname(cwdFile), environment: env });
  const resolved: Partial<Record<GeneralSetupKey, string>> = {};
  for (const key of GENERAL_SETUP_KEYS) if (merged[key] !== undefined) resolved[key] = merged[key];
  return resolved;
}
/** The general tasks' data folder as the app derives it: beside the app's database, which SOAR_DB_PATH may move from the user-data folder. */
export function generalTasksDataRoot(env: NodeJS.ProcessEnv, cwd: string, userDataFile: string): string {
  const userDataPath = dirname(userDataFile), databasePath = loadEnvironmentFiles({ cwd, appPath: cwd, userDataPath, environment: env }).SOAR_DB_PATH;
  return join(dirname(resolve(cwd, databasePath ?? join(userDataPath, "soar.sqlite"))), "general-tasks");
}

export function userDataEnvFile(home = homedir(), platform = process.platform): string {
  const base = platform === "darwin" ? join(home, "Library", "Application Support", "SOAR") : platform === "win32" ? join(process.env.APPDATA ?? join(home, "AppData", "Roaming"), "SOAR") : join(home, ".config", "SOAR");
  return join(base, ".env.local");
}
/**
 * Backlog item 13a, requirement A: the settings file of the folder the app chooses from the same settings, so `--write` never writes
 * the default folder's file from a checkout with the local research beta on, nor through a link that leads out of the beta folder.
 * Every refusal is the app's own, before start (the folder) and after its settings are read (the flag and the database), so the
 * doctor never reports ready where the app refuses.
 */
export function setupUserDataEnvFile(env: NodeJS.ProcessEnv, cwd: string, home = homedir(), platform = process.platform): { file: string } | { refused: string } {
  const fallback = userDataEnvFile(home, platform), defaultFolder = dirname(fallback);
  // Backlog item 13b, part 4: either beta flag chooses the one beta folder, as the app does.
  const chosen = loadEnvironmentFiles({ cwd, appPath: cwd, environment: env });
  const folder = decideUserDataFolder({ research: chosen.SOAR_ENABLE_LOCAL_RESEARCH_BETA, review: chosen.SOAR_ENABLE_DOCUMENT_REVIEW_BETA }, defaultFolder);
  if (folder.kind === "refused") return { refused: folder.reason };
  const userDataPath = folder.kind === "beta" ? folder.path : defaultFolder;
  const settings = loadEnvironmentFiles({ cwd, appPath: cwd, environment: env, userDataPath });
  const issue = researchBetaFolderIssue({ folder, localResearchBeta: settings.SOAR_ENABLE_LOCAL_RESEARCH_BETA === "true",
    documentReviewBeta: settings.SOAR_ENABLE_DOCUMENT_REVIEW_BETA === "true", userDataPath, databasePath: settings.SOAR_DB_PATH });
  return issue !== undefined ? { refused: issue } : { file: join(userDataPath, ".env.local") };
}

export async function runGeneralSetup(input: { env: NodeJS.ProcessEnv; cwd: string; userDataFile: string; write: boolean; nodeVersion: string; probes: GeneralSetupProbes }): Promise<GeneralSetupReport> {
  const settings = resolveSettings(input.env, input.userDataFile, join(input.cwd, ".env.local"));
  const present = GENERAL_SETUP_KEYS.filter(key => settings[key] !== undefined);
  const major = Number(input.nodeVersion.replace(/^v/u, "").split(".")[0]);
  const node = { version: input.nodeVersion, ok: major === REQUIRED_NODE_MAJOR };
  let docker: GeneralSetupReport["docker"] = { ok: false }, installed = false, endpoint: string | undefined;
  try { endpoint = await input.probes.dockerEndpoint(); docker = { ok: true }; }
  catch { docker = { ok: false, reason: "Docker is not reachable. Start Docker Desktop (or the configured context) and run this again." }; }
  if (endpoint) { try { installed = (await input.probes.imageId(endpoint, QUALIFIED_IMAGE)) === QUALIFIED_IMAGE; } catch { installed = false; } }
  const image = { qualifiedId: QUALIFIED_IMAGE, installed, configuredMatchesQualified: settings.SOAR_GENERAL_TASK_IMAGE_ID === QUALIFIED_IMAGE };
  const model: GeneralSetupReport["model"] = { configured: Boolean(settings.SOAR_VLLM_BASE_URL && settings.SOAR_VLLM_MODEL), modelsOk: false, modelListed: false, completionOk: false };
  const profileName = isCoordinatorProfileName(settings.SOAR_GENERAL_TASK_PROFILE) ? settings.SOAR_GENERAL_TASK_PROFILE : DEFAULT_COORDINATOR_PROFILE;
  const coordinator = COORDINATOR_PROFILES[profileName], context = configuredContext(settings);
  let raw: RawIdentity | undefined, host = "";
  // The app's endpoint acknowledgments apply before any request or key leaves this machine.
  const policyIssue = model.configured ? vllmEndpointPolicyIssue(settings) : undefined;
  if (policyIssue) model.reason = policyIssue;
  else if (model.configured) {
    const base = settings.SOAR_VLLM_BASE_URL!.replace(/\/+$/u, ""), headers: Record<string, string> = { accept: "application/json" };
    if (settings.SOAR_VLLM_API_KEY) headers.authorization = `Bearer ${settings.SOAR_VLLM_API_KEY}`;
    model.endpointSha256 = createHash("sha256").update(base).digest("hex");
    // The policy check above has parsed the URL; the host only screens printed values, the origin serves /version.
    const endpointUrl = new URL(base);
    host = endpointUrl.hostname.replace(/^\[|\]$/gu, "");
    try {
      const models = await input.probes.fetchJson(`${base}/models`, { method: "GET", headers });
      const data = (models.json as { data?: unknown })?.data;
      const rows = Array.isArray(data) ? data.filter((row): row is Record<string, unknown> => row !== null && typeof row === "object") : [];
      model.modelsOk = models.status === 200; model.modelListed = rows.map(row => String(row.id ?? "")).includes(settings.SOAR_VLLM_MODEL!);
      if (model.modelsOk) {
        // Probe P1's derivation for the configured alias's row: the alias, the basename of `root`, and `max_model_len`.
        const row = rows.find(item => item.id === settings.SOAR_VLLM_MODEL), basename = rootBasename(row?.root), context = row?.max_model_len;
        raw = { ...(row ? { servedModel: settings.SOAR_VLLM_MODEL! } : {}), ...(basename !== undefined ? { modelRootBasename: basename } : {}),
          ...(typeof context === "number" && Number.isSafeInteger(context) && context > 0 ? { contextTokens: context } : {}) };
      }
    } catch { model.reason = "The model list could not be fetched."; }
    if (raw) {
      // GET /version at the origin, as probe P1 does; any failure leaves the engine version unknown.
      try {
        const version = await input.probes.fetchJson(`${endpointUrl.origin}/version`, { method: "GET", headers });
        const value = (version.json as { version?: unknown })?.version;
        if (version.status === 200 && typeof value === "string" && value) raw.engineVersion = value;
      } catch { /* the engine version stays unknown */ }
      model.identity = { servedModel: printableIdentity(raw.servedModel, 256, host), modelRootBasename: printableIdentity(raw.modelRootBasename, 256, host, "basename"),
        engineVersion: printableIdentity(raw.engineVersion, 128, host), contextTokens: raw.contextTokens ?? null };
      // Under flash_next_v1 the app's token admission is pinned to the configured context, so the window must hold that too.
      const guardTokens = profileContextTokens(coordinator), requiredTokens = Math.max(guardTokens, context.tokens ?? 0);
      const floor = requiredTokens > guardTokens ? `SOAR_VLLM_CONTEXT_TOKENS (${requiredTokens} tokens), which the app's token admission uses`
        : `what the ${profileName} profile's request guard can send (${requiredTokens} tokens)`;
      model.window = context.issue ? { requiredTokens, ok: false, reason: context.issue }
        : raw.contextTokens === undefined ? { requiredTokens, ok: null, reason: "The endpoint reports no max_model_len, so the context floor is unchecked." }
        : raw.contextTokens >= requiredTokens ? { requiredTokens, ok: true }
        : { requiredTokens, ok: false, reason: `The endpoint's context window (${raw.contextTokens} tokens) is smaller than ${floor}.` };
    }
    if (model.modelsOk) {
      const started = Date.now();
      try {
        // The exact shape the agent loop sends for the profile in effect: one tool definition and the profile's thinking settings.
        const completion = await input.probes.fetchJson(`${base}/chat/completions`, { method: "POST", headers: { ...headers, "content-type": "application/json" },
          body: JSON.stringify({ model: settings.SOAR_VLLM_MODEL, messages: [{ role: "user", content: "Reply with the word ok." }],
            tools: [{ type: "function", function: { name: "noop", description: "Does nothing.", parameters: { type: "object", properties: {}, additionalProperties: false } } }],
            tool_choice: "auto", parallel_tool_calls: false, stream: false, max_tokens: 1,
            ...(coordinator.thinking === "disabled" ? { chat_template_kwargs: { enable_thinking: false } } : { reasoning_effort: "medium", ...(coordinator.sampling ?? {}) }) }) });
        const usage = (completion.json as { usage?: { completion_tokens?: unknown } })?.usage;
        model.completionOk = completion.status === 200 && typeof usage?.completion_tokens === "number" && usage.completion_tokens <= 1;
        model.completionMs = Date.now() - started;
      } catch { model.reason = "The one-token completion probe failed."; }
    }
  } else model.reason = "Set SOAR_VLLM_BASE_URL and SOAR_VLLM_MODEL in the user-data .env.local (never in the repository).";
  const card = checkServingCard(input.env, input.cwd, input.userDataFile, settings, raw, model.identity, host);
  const wrote: GeneralSetupKey[] = [];
  if (input.write) {
    const additions: [GeneralSetupKey, string][] = [];
    if (installed && settings.SOAR_GENERAL_TASK_IMAGE_ID === undefined) additions.push(["SOAR_GENERAL_TASK_IMAGE_ID", QUALIFIED_IMAGE]);
    if (settings.SOAR_GENERAL_TASK_PROFILE === undefined) additions.push(["SOAR_GENERAL_TASK_PROFILE", "heavy"]);
    if (additions.length) {
      mkdirSync(join(input.userDataFile, ".."), { recursive: true });
      const existing = existsSync(input.userDataFile) ? readFileSync(input.userDataFile, "utf8") : "";
      appendFileSync(input.userDataFile, `${existing && !existing.endsWith("\n") ? "\n" : ""}${additions.map(([key, value]) => `${key}=${value}`).join("\n")}\n`);
      wrote.push(...additions.map(([key]) => key));
    }
  }
  const cloudCheck = inspectCloudCheckProfile(input.env);
  const checkProfile = cloudCheck.status === "ready" ? resolveCloudCheckProfile(input.env) : undefined;
  const cloudCheckLedger = checkProfile ? inspectCloudCheckLedger(checkProfile) : undefined;
  // The data folder's scan-hit stop markers, shown with or without the check's profile (the coordinator's decision of 2026-12-06). With the
  // profile, a campaign whose ledger shows no stop (open, or closed only by an overrun or a spent allocation) clears, at the app's next launch,
  // the stops before its ledger first recorded it, as the app itself decides; a ledger without the campaign records it at that launch.
  const shows = cloudCheckLedger?.status === "open" || cloudCheckLedger?.status === "closed" && cloudCheckLedger.stop === undefined && cloudCheckLedger.campaign?.matchesProfile === true;
  const since = cloudCheckLedger?.status === "absent" ? new Date().toISOString() : shows ? cloudCheckLedger?.campaign?.createdAt : undefined;
  const cloudCheckStopMarkers = inspectCloudCheckStopMarkers(generalTasksDataRoot(input.env, input.cwd, input.userDataFile),
    checkProfile ? { campaignId: checkProfile.campaignId, ...(since ? { since } : {}) } : undefined);
  // A window below the profile's assumption, or a set card pair that is refused, unchecked or differs, is not ready; an unknown window is not.
  const ready = node.ok && docker.ok && installed && (image.configuredMatchesQualified || wrote.includes("SOAR_GENERAL_TASK_IMAGE_ID")) && model.modelsOk && model.modelListed && model.completionOk
    && model.window?.ok !== false && (!card.configured || card.status === "matches") && cloudCheck.status !== "invalid"
    && (cloudCheckLedger === undefined || cloudCheckLedger.status === "absent" || cloudCheckLedger.status === "open") && cloudCheckStopMarkers.checkRefused !== true;
  return { node, settings: { file: input.userDataFile, present, wrote }, docker, image, model, card, cloudCheck, ...(cloudCheckLedger ? { cloudCheckLedger } : {}),
    cloudCheckStopMarkers, ready };
}

/**
 * The pair as the headless driver reads it, through the pinned reader the driver uses (loadServingCard), then a field-by-field
 * comparison with the endpoint. Reports the card's sha256, date and adopting entry, a fixed refusal code or field names; never
 * the path.
 */
/** The app's loader for one set of sources; undefined when it refuses them (its message can echo a value, so it never leaves). */
function tryLoadConfig(options: Parameters<typeof loadConfig>[0]): SoarConfig | undefined {
  try { return loadConfig(options); } catch { return undefined; }
}
function checkServingCard(env: NodeJS.ProcessEnv, cwd: string, userDataFile: string, app: Partial<Record<GeneralSetupKey, string>>, raw: RawIdentity | undefined, printable: EndpointIdentity | undefined, host: string): GeneralSetupReport["card"] {
  const driver = resolveDriverSettings(env, join(cwd, ".env.local"));
  const paired = (settings: Partial<Record<GeneralSetupKey, string>>) => settings.SOAR_SERVING_CARD_FILE !== undefined || settings.SOAR_SERVING_CARD_SHA256 !== undefined;
  // Only names leave this comparison, and only when either side sets a card pair: the report never prints either side's value.
  const differs = CARD_KEYS.filter(key => driver[key] !== app[key]);
  const base = { sources: "headless_driver" as const, ...(differs.length && (paired(driver) || paired(app)) ? { appDiffers: differs } : {}) };
  const file = driver.SOAR_SERVING_CARD_FILE, sha256 = driver.SOAR_SERVING_CARD_SHA256;
  if (file === undefined && sha256 === undefined) return { configured: false, ...base };
  const head0 = { configured: true, ...base, cacheSalt: "assumed_on" as const };
  if (!file || !sha256 || !/^[a-f0-9]{64}$/u.test(sha256)) {
    return { ...head0, status: "incomplete", reason: "Set SOAR_SERVING_CARD_FILE (an absolute path) and SOAR_SERVING_CARD_SHA256 together, or neither." };
  }
  // The driver's own call (loadConfig() with no user-data path): its defaults, its endpoint policy and its pair's validation. The pair
  // read above is the one that call validates; only the driver's builder takes the descriptor from the config (the reader's R10).
  const config = tryLoadConfig({ cwd, environment: env });
  if (!config) {
    return { ...head0, sha256, status: "refused", code: "driver_settings_refused",
      reason: "The app's loader refuses the headless driver's settings, so the driver would stop before it read the card." };
  }
  let loaded: LoadedServingCard;
  try { loaded = loadServingCard({ path: file, sha256 }, servingCardExpectation(config, true)); }
  catch (error) {
    const code = servingCardRefusal(error)?.code ?? "serving_card_unreadable";
    return { ...head0, sha256, status: "refused", code, reason: `The serving-card reader refuses the pinned card (${code}), as the headless driver would.` };
  }
  const head = { ...head0, sha256, date: loaded.date, entry: loaded.entry };
  // The doctor probed the app's endpoint and alias; when the driver's are others (its defaults included), that probe says nothing about them.
  const appConfig = tryLoadConfig({ cwd, userDataPath: dirname(userDataFile), environment: env });
  const otherEndpoint = (["SOAR_VLLM_BASE_URL", "SOAR_VLLM_MODEL"] as const).filter(key => !appConfig
    || (key === "SOAR_VLLM_BASE_URL" ? appConfig.vllm.baseUrl !== config.vllm.baseUrl : appConfig.vllm.model !== config.vllm.model));
  if (otherEndpoint.length) {
    const defaulted = otherEndpoint.some(key => driver[key] === undefined);
    return { ...head, status: "unchecked", reason: `The headless driver's ${otherEndpoint.join(" and ")} ${otherEndpoint.length === 1 ? "differs" : "differ"} from the app's`
      + `${defaulted ? " (the driver uses its default where none of its sources sets one)" : ""}, so the card was not compared with the endpoint the doctor probed. `
      + "SOAR_ENV_FILE set to the user-data .env.local gives the driver the app's settings." };
  }
  if (!raw || !printable) return { ...head, status: "unchecked", reason: "The endpoint's identity is unknown, so the card was not compared." };
  const fields = compareIdentity(loaded.identity, raw, printable, host);
  const differing = fields.filter(item => item.state === "differs" || item.state === "endpoint_unknown").map(item => item.field);
  return differing.length ? { ...head, status: "differs", fields, reason: `The endpoint differs from the adopted serving card in: ${differing.join(", ")}.` }
    : { ...head, status: "matches", fields };
}

const exec = promisify(execFile);
export const liveProbes: GeneralSetupProbes = {
  dockerEndpoint: () => DockerSandbox.currentEndpoint(),
  async imageId(endpoint, imageId) {
    const result = await exec("docker", ["--host", endpoint, "image", "inspect", "--format", "{{.Id}}", imageId], { timeout: SETUP_PROBE_TIMEOUT_MS });
    return result.stdout.trim() || undefined;
  },
  async fetchJson(url, init) {
    const response = await fetch(url, { ...init, redirect: "error", signal: AbortSignal.timeout(SETUP_PROBE_TIMEOUT_MS) });
    const text = await response.text();
    let json: unknown = null; try { json = JSON.parse(text); } catch { json = null; }
    return { status: response.status, json };
  },
};

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2);
  if (args.some(arg => arg !== "--write")) { process.stderr.write("Usage: pnpm setup:general [--write]\n"); process.exitCode = 2; }
  else {
    const target = setupUserDataEnvFile(process.env, process.cwd());
    if ("refused" in target) { process.stderr.write(`${target.refused}\n`); process.exitCode = 2; }
    else {
      const report = await runGeneralSetup({ env: process.env, cwd: process.cwd(), userDataFile: target.file, write: args.includes("--write"), nodeVersion: process.version, probes: liveProbes });
      process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
      process.exitCode = report.ready ? 0 : 2;
    }
  }
}
