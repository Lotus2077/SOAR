import { mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { CLOUD_CHECK_PROFILE_PREFIX, cloudCheckProfileState, inspectCloudCheckProfile, resolveCloudCheckProfile } from "../../src/main/general-tasks/cloud-check-config";
import { canonical, digest } from "../../src/main/private-agent/contracts";
import { CLOUD_CHECK_DESTINATION_ID, CLOUD_CHECK_MAX_OUTPUT_TOKENS, CLOUD_CHECK_MAX_REQUEST_BYTES, CLOUD_CHECK_MAX_RESPONSE_BYTES,
  CLOUD_CHECK_TASK_CAP_MICROUSD } from "../../src/main/private-agent/cloud-check";

const prefix = "SOAR_CLOUD_CHECK_";
const REQUIRED = ["ENDPOINT", "MODEL", "ACCOUNT_ID", "CREDENTIAL_VERSION", "API_KEY", "INPUT_MICROUSD_PER_MILLION", "OUTPUT_MICROUSD_PER_MILLION",
  "TIMEOUT_MS", "PRIVATE_MARKERS", "ALLOCATION_MICROUSD", "CAMPAIGN_ID", "LEDGER_DIR"];
// Fixture values only: no real endpoint, account, key or person. The path token stands for a private gateway path.
const KEY = "fixture-cloud-check-key-0001", ACCOUNT = "acct-fixture-cloud-check-4471", PATH_TOKEN = "tenant-fixture-gateway";
const MARKERS = ["Quillon Ashgrove", "Ashgrove Holdings Fixture"];
const SECURE: Record<string, string> = { ENDPOINT: `https://api.example.test/${PATH_TOKEN}/v1/chat/completions`, MODEL: "fixture-check-model", ACCOUNT_ID: ACCOUNT,
  CREDENTIAL_VERSION: "1", API_KEY: KEY, INPUT_MICROUSD_PER_MILLION: "2000000", OUTPUT_MICROUSD_PER_MILLION: "10000000", TIMEOUT_MS: "120000",
  PRIVATE_MARKERS: MARKERS.join("|"), ALLOCATION_MICROUSD: "30000000", CAMPAIGN_ID: "cloud-check-fixture-1", LEDGER_DIR: tmpdir() };
/** Another existing directory, and a file where the ledger's directory should be. */
const OTHER_DIR = mkdtempSync(join(tmpdir(), "soar-cloud-check-ledger-dir-")), A_FILE = join(OTHER_DIR, "not-a-directory");
writeFileSync(A_FILE, "");
const LOOPBACK = { ENDPOINT: `http://127.0.0.1:9/${PATH_TOKEN}/v1/chat/completions`, LOOPBACK_FIXTURE: "true" }, TEST_RUNNER = { NODE_ENV: "test" };
/** The profile's variables (field names without the prefix; undefined removes one) over SECURE, beside `outer` variables such as NODE_ENV. */
function env(changes: Record<string, string | undefined> = {}, outer: NodeJS.ProcessEnv = {}): NodeJS.ProcessEnv {
  const result: NodeJS.ProcessEnv = { ...outer };
  for (const [name, value] of Object.entries({ ...SECURE, ...changes })) if (value !== undefined) result[prefix + name] = value;
  return result;
}
/** Built at runtime so no e-mail-shaped literal sits in this file. */
const withUser = (user: string, rest: string) => [user, rest].join("@");
function expectInvalid(variables: NodeJS.ProcessEnv, field: string, label: string): void {
  expect(inspectCloudCheckProfile(variables), label).toEqual({ status: "invalid", reason: expect.any(String), missingFields: [], invalidFields: [prefix + field] });
  expect(resolveCloudCheckProfile(variables), label).toBeUndefined();
  expect(cloudCheckProfileState(variables), label).toBe("invalid");
}
const expectReady = (variables: NodeJS.ProcessEnv, label: string) => expect(inspectCloudCheckProfile(variables).status, label).toBe("ready");

describe("cloud check profile", () => {
  it("is off with no field set: missing, every required field named, and no profile for the controller", () => {
    expect(CLOUD_CHECK_PROFILE_PREFIX).toBe(prefix);
    for (const variables of [{}, { OPENAI_API_KEY: "legacy", SOAR_GENERAL_CONSULTANT_API_KEY: "consultant-fixture-key", NODE_ENV: "test" },
      Object.fromEntries([...REQUIRED, "CACHED_INPUT_MICROUSD_PER_MILLION", "LOOPBACK_FIXTURE", "SERVICE_TIER", "PROXY_FAKE_IP"].map(name => [prefix + name, ""]))]) {
      const label = JSON.stringify(Object.keys(variables));
      expect(inspectCloudCheckProfile(variables), label).toEqual({ status: "missing", reason: expect.stringContaining("off"), missingFields: REQUIRED.map(name => prefix + name), invalidFields: [] });
      expect(resolveCloudCheckProfile(variables), label).toBeUndefined();
      expect(cloudCheckProfileState(variables), label).toBeUndefined();
    }
  });

  it("is ready with every required field, under an identity, and the doctor's view holds no key, account, marker or endpoint path", () => {
    const variables = env(), profile = resolveCloudCheckProfile(variables)!, inspection = inspectCloudCheckProfile(variables);
    expect(profile.identity).toMatch(/^[a-f0-9]{64}$/u);
    expect(inspection).toEqual({ status: "ready", reason: expect.stringContaining("sends nothing"), missingFields: [], invalidFields: [], identity: profile.identity,
      summary: { model: "fixture-check-model", origin: "https://api.example.test", inputMicrousdPerMillion: 2_000_000, outputMicrousdPerMillion: 10_000_000,
        maxOutputTokens: CLOUD_CHECK_MAX_OUTPUT_TOKENS, maxRequestBytes: CLOUD_CHECK_MAX_REQUEST_BYTES, timeoutMs: 120_000, taskCapMicrousd: CLOUD_CHECK_TASK_CAP_MICROUSD,
        allocationMicrousd: 30_000_000, campaignId: "cloud-check-fixture-1", privateMarkers: 2, loopbackFixture: false } });
    expect(inspection.reason).toContain("have not been verified");
    expect(cloudCheckProfileState(variables)).toEqual(profile);
    // Neither a value nor a standalone digest of the key or the markers leaves in the doctor's view.
    const printed = JSON.stringify(inspection);
    for (const secret of [KEY, ACCOUNT, PATH_TOKEN, "/v1/chat/completions", ...MARKERS, digest(KEY), digest(canonical(MARKERS))]) expect(printed, secret).not.toContain(secret);
    // The same profile resolves to the same identity every time.
    expect(resolveCloudCheckProfile(env())!.identity).toBe(profile.identity);
  });

  it("reads the optional cached price and default service tier into the model and the summary", () => {
    const variables = env({ CACHED_INPUT_MICROUSD_PER_MILLION: "500000", SERVICE_TIER: "default" }), profile = resolveCloudCheckProfile(variables)!;
    expect(profile.model).toEqual({ destinationId: CLOUD_CHECK_DESTINATION_ID, model: "fixture-check-model", inputMicrousdPerMillion: 2_000_000,
      outputMicrousdPerMillion: 10_000_000, cachedInputMicrousdPerMillion: 500_000, serviceTier: "default" });
    expect(inspectCloudCheckProfile(variables).summary).toMatchObject({ cachedInputMicrousdPerMillion: 500_000, serviceTier: "default" });
    const plain = resolveCloudCheckProfile(env())!;
    expect(plain.model).toEqual({ destinationId: CLOUD_CHECK_DESTINATION_ID, model: "fixture-check-model", inputMicrousdPerMillion: 2_000_000, outputMicrousdPerMillion: 10_000_000 });
    expect(inspectCloudCheckProfile(env()).summary).not.toHaveProperty("cachedInputMicrousdPerMillion");
    expect(inspectCloudCheckProfile(env()).summary).not.toHaveProperty("serviceTier");
    // A cached price equal to the input price, or zero, is accepted.
    for (const cached of ["2000000", "0"]) expectReady(env({ CACHED_INPUT_MICROUSD_PER_MILLION: cached }), cached);
  });

  it("builds a grant-free synthetic-only cloud destination that admits no private data, and freezes the host-only profile", () => {
    const profile = resolveCloudCheckProfile(env())!;
    expect(profile.destination).toEqual({ id: CLOUD_CHECK_DESTINATION_ID, kind: "cloud_model", endpoint: `https://api.example.test/${PATH_TOKEN}/v1/chat/completions`,
      accountId: ACCOUNT, credentialVersion: 1, apiKey: KEY, syntheticOnly: true, privateDataAdmitted: false, grantFreeSynthetic: true,
      maxResponseBytes: CLOUD_CHECK_MAX_RESPONSE_BYTES, timeoutMs: 120_000 });
    expect(CLOUD_CHECK_DESTINATION_ID).toBe("desktop_cloud_check");
    expect(profile.privateMarkers).toEqual(MARKERS);
    expect(profile).toMatchObject({ allocationMicrousd: 30_000_000, campaignId: "cloud-check-fixture-1", ledgerDirectory: realpathSync(tmpdir()) });
    expect(Object.keys(profile).sort()).toEqual(["allocationMicrousd", "campaignId", "destination", "identity", "ledgerDirectory", "model", "privateMarkers"]);
    for (const part of [profile, profile.destination, profile.model, profile.privateMarkers]) expect(Object.isFrozen(part)).toBe(true);
    // Under the test runner, a literal loopback fixture over plain HTTP, and only then, is marked as one.
    const fixture = resolveCloudCheckProfile(env(LOOPBACK, TEST_RUNNER))!;
    expect(fixture.destination).toMatchObject({ endpoint: LOOPBACK.ENDPOINT, loopbackFixture: true, syntheticOnly: true, grantFreeSynthetic: true, privateDataAdmitted: false });
    expect(inspectCloudCheckProfile(env(LOOPBACK, TEST_RUNNER)).summary).toMatchObject({ origin: "http://127.0.0.1:9", loopbackFixture: true });
    expect(resolveCloudCheckProfile(env({ ENDPOINT: `http://[::1]:9/${PATH_TOKEN}/v1/chat/completions`, LOOPBACK_FIXTURE: "true" }, TEST_RUNNER))!.destination.loopbackFixture).toBe(true);
    expect(profile.destination).not.toHaveProperty("loopbackFixture");
  });

  it("is invalid when partly set, naming each missing field, so the controller refuses a task rather than run it unchecked", () => {
    for (const name of REQUIRED) {
      for (const removed of [env({ [name]: undefined }), env({ [name]: "" })]) {
        expect(inspectCloudCheckProfile(removed), name).toEqual({ status: "invalid", reason: expect.stringContaining("incomplete"), missingFields: [prefix + name], invalidFields: [] });
        expect(resolveCloudCheckProfile(removed), name).toBeUndefined();
        expect(cloudCheckProfileState(removed), name).toBe("invalid");
      }
    }
    // One field alone, or only an optional one, leaves the rest named in order.
    expect(inspectCloudCheckProfile({ [prefix + "API_KEY"]: KEY })).toMatchObject({ status: "invalid", missingFields: REQUIRED.filter(name => name !== "API_KEY").map(name => prefix + name) });
    for (const optional of [{ SERVICE_TIER: "default" }, { LOOPBACK_FIXTURE: "true" }, { CACHED_INPUT_MICROUSD_PER_MILLION: "1" }, { PROXY_FAKE_IP: "true" }]) {
      const variables = Object.fromEntries(Object.entries(optional).map(([name, value]) => [prefix + name, value]));
      expect(inspectCloudCheckProfile(variables)).toMatchObject({ status: "invalid", missingFields: REQUIRED.map(name => prefix + name) });
      expect(cloudCheckProfileState(variables)).toBe("invalid");
    }
  });

  it("names the endpoint when it is not an HTTPS URL without credentials, query or fragment", () => {
    for (const endpoint of ["not a url", "api.example.test/v1/chat/completions", withUser("https://fixture-user:fixture-pass", "api.example.test/v1"),
      withUser("https://fixture-user", "api.example.test/v1"), "https://api.example.test/v1/chat/completions?tenant=fixture", "https://api.example.test/v1/chat/completions#part",
      "https://api.example.test/v1 /chat", "https://api.example.test\\v1\\chat", "http://api.example.test/v1/chat/completions", "http://127.0.0.1:9/v1/chat/completions",
      "ftp://api.example.test/v1", `https://api.example.test/${"a".repeat(2049)}`]) expectInvalid(env({ ENDPOINT: endpoint }), "ENDPOINT", endpoint.slice(0, 80));
    // Plain HTTP to a literal loopback needs the fixture flag itself, even under the test runner.
    expectInvalid(env({ ENDPOINT: LOOPBACK.ENDPOINT }, TEST_RUNNER), "ENDPOINT", "loopback http without the fixture flag");
  });

  it("names the loopback fixture outside the test runner, on any host but a literal loopback, or with any value but true", () => {
    expectInvalid(env(LOOPBACK), "LOOPBACK_FIXTURE", "no NODE_ENV");
    expectInvalid(env(LOOPBACK, { NODE_ENV: "production" }), "LOOPBACK_FIXTURE", "production");
    for (const host of ["localhost", "127.0.0.2", "192.168.1.1", "api.example.test"]) {
      expectInvalid(env({ ENDPOINT: `http://${host}:9/v1/chat/completions`, LOOPBACK_FIXTURE: "true" }, TEST_RUNNER), "LOOPBACK_FIXTURE", host);
    }
    expectInvalid(env({ LOOPBACK_FIXTURE: "true" }, TEST_RUNNER), "LOOPBACK_FIXTURE", "https remote host");
    for (const value of ["false", "TRUE", "1", "yes"]) expectInvalid(env({ ...LOOPBACK, LOOPBACK_FIXTURE: value }, TEST_RUNNER), "LOOPBACK_FIXTURE", value);
  });

  it("takes the fake-IP proxy opt-in only as true, into the destination and the summary, and never with the loopback fixture or an IP literal", () => {
    // Absent: no field anywhere, as before the opt-in existed.
    const plain = resolveCloudCheckProfile(env())!;
    expect(plain.destination).not.toHaveProperty("proxyFakeIp");
    expect(inspectCloudCheckProfile(env()).summary).not.toHaveProperty("proxyFakeIp");
    // True: the destination carries it and the doctor's summary shows it; the model is unchanged and the identity is another.
    const opted = resolveCloudCheckProfile(env({ PROXY_FAKE_IP: "true" }))!;
    expect(opted.destination).toEqual({ ...plain.destination, proxyFakeIp: true });
    expect(inspectCloudCheckProfile(env({ PROXY_FAKE_IP: "true" })).summary).toEqual({ ...inspectCloudCheckProfile(env()).summary, proxyFakeIp: true });
    expect(opted.model).toEqual(plain.model);
    expect(opted.identity).not.toBe(plain.identity);
    // The app-wide switch for public sources does not reach this destination.
    expect(resolveCloudCheckProfile(env({}, { SOAR_PROXY_FAKE_IP: "true" }))!.destination).not.toHaveProperty("proxyFakeIp");
    // Any other value is named, and so is true beside the loopback fixture or an IP-literal endpoint, which the broker would refuse.
    for (const value of ["false", "TRUE", "1", "yes", " true", ""]) expectInvalid(env({ PROXY_FAKE_IP: value }), "PROXY_FAKE_IP", JSON.stringify(value));
    // The fixture's literal loopback host trips the IP-literal rule as well; the fixture rule stays as a backstop if the fixture's hosts change.
    expectInvalid(env({ ...LOOPBACK, PROXY_FAKE_IP: "true" }, TEST_RUNNER), "PROXY_FAKE_IP", "loopback fixture");
    for (const endpoint of ["https://198.18.0.5/v1/chat/completions", "https://[2001:db8::5]/v1/chat/completions"]) {
      expectInvalid(env({ ENDPOINT: endpoint, PROXY_FAKE_IP: "true" }), "PROXY_FAKE_IP", endpoint);
      expectReady(env({ ENDPOINT: endpoint }), `${endpoint} without the opt-in`);
    }
  });

  it("names each other invalid field by its own name", () => {
    const cases: [string, string[]][] = [
      ["API_KEY", ["fixture key with spaces", "fixture-key\r\nX-Injected: 1", " fixture-key", "fixture-kéy", "k".repeat(8193)]],
      ["MODEL", ["fixture\u0000model", " fixture-model", "m".repeat(129), "-fixture-model", "fixture model", "https://api.example.test/model", "org//model"]],
      ["ACCOUNT_ID", ["acct\nfixture", "a".repeat(257)]],
      ["CREDENTIAL_VERSION", ["-1", "1.0", "01", "v1", "1e3"]],
      ["INPUT_MICROUSD_PER_MILLION", ["0", "1.5", "1e6", "-1", "2,000,000", "9007199254740992"]],
      ["OUTPUT_MICROUSD_PER_MILLION", ["0", "ten", "10000000.0"]],
      ["CACHED_INPUT_MICROUSD_PER_MILLION", ["2000001", "1.5", "-1"]],
      ["SERVICE_TIER", ["auto", "priority", "flex", "Default", " default", ""]],
      ["PRIVATE_MARKERS", ["Q", "Quillon Ashgrove|", "Quillon Ashgrove||Ashgrove Holdings Fixture", "Quillon Ashgrove|x", `Quillon Ashgrove|${"m".repeat(201)}`,
        Array.from({ length: 51 }, (_, i) => `marker-${i}`).join("|"), " Quillon Ashgrove"]],
      ["CAMPAIGN_ID", ["Cloud-Check-1", "ab", "-abc", "cloud_check", "cloud check", "c".repeat(65)]],
      ["ALLOCATION_MICROUSD", ["0", "300000001", "1.5", "-1", "30e6"]],
      ["TIMEOUT_MS", ["0", "999", "300001", "60s"]],
      // The ledger's directory: absolute and existing, so every launch with the profile reaches the same ledger file.
      ["LEDGER_DIR", ["relative/ledger", ".", "src", "~/ledger", join(OTHER_DIR, "missing"), A_FILE, `${OTHER_DIR}\n`]],
    ];
    for (const [field, values] of cases) for (const value of values) expectInvalid(env({ [field]: value }), field, `${field}=${value.slice(0, 40)}`);
    // Both prices at zero: the input price is named first.
    expectInvalid(env({ INPUT_MICROUSD_PER_MILLION: "0", OUTPUT_MICROUSD_PER_MILLION: "0" }), "INPUT_MICROUSD_PER_MILLION", "both prices zero");
    // The limits themselves are accepted.
    const accepted: Record<string, string>[] = [{ ALLOCATION_MICROUSD: "1" }, { ALLOCATION_MICROUSD: "300000000" }, { TIMEOUT_MS: "1000" }, { TIMEOUT_MS: "300000" },
      { CAMPAIGN_ID: "abc" }, { CAMPAIGN_ID: "0-a" }, { CAMPAIGN_ID: "c".repeat(64) }, { PRIVATE_MARKERS: "Qa" }, { PRIVATE_MARKERS: "m".repeat(200) },
      { PRIVATE_MARKERS: Array.from({ length: 50 }, (_, i) => `marker-${i}`).join("|") }, { PRIVATE_MARKERS: "Quillon Ashgrove | Ashgrove Holdings Fixture" },
      { CREDENTIAL_VERSION: "0" }, { INPUT_MICROUSD_PER_MILLION: "1", OUTPUT_MICROUSD_PER_MILLION: "1" }, { MODEL: "m".repeat(128) }, { MODEL: "org/model:tag-1.0" }, { API_KEY: "k".repeat(8192) }, { LEDGER_DIR: OTHER_DIR }, { LEDGER_DIR: `${OTHER_DIR}/` }];
    for (const changes of accepted) expectReady(env(changes), JSON.stringify(changes).slice(0, 80));
  });

  it("reports only field names for invalid values, never the values themselves", () => {
    const canaries: [string, string][] = [["ENDPOINT", "https://private-canary.example.test/v1?token=synthetic-query-canary"], ["API_KEY", "synthetic-secret-canary\r\nAuthorization: forbidden"],
      ["ACCOUNT_ID", "synthetic-account-canary\n"], ["MODEL", "synthetic-model-canary\u0000"], ["PRIVATE_MARKERS", "Quillon Ashgrove-canary|"],
      ["CAMPAIGN_ID", "Synthetic-Campaign-Canary"], ["SERVICE_TIER", "synthetic-tier-canary"], ["PROXY_FAKE_IP", "synthetic-proxy-canary"]];
    for (const [field, value] of canaries) {
      const inspection = inspectCloudCheckProfile(env({ [field]: value })), printed = JSON.stringify(inspection);
      expect(inspection, field).toMatchObject({ status: "invalid", invalidFields: [prefix + field] });
      expect(Object.keys(inspection).sort(), field).toEqual(["invalidFields", "missingFields", "reason", "status"]);
      for (const fragment of ["canary", "private-canary", "Quillon", "Authorization"]) expect(printed, field).not.toContain(fragment);
    }
  });

  it("changes identity with the key, a marker, the allocation, the campaign, a price, the destination or the ledger's directory, and with nothing else", () => {
    const baseline = resolveCloudCheckProfile(env())!.identity;
    const changed: Record<string, string>[] = [{ API_KEY: "fixture-cloud-check-key-0002" }, { PRIVATE_MARKERS: "Quillon Ashgrove|Other Fixture Marker" },
      { PRIVATE_MARKERS: "Quillon Ashgrove" }, { ALLOCATION_MICROUSD: "30000001" }, { CAMPAIGN_ID: "cloud-check-fixture-2" }, { INPUT_MICROUSD_PER_MILLION: "2000001" },
      { OUTPUT_MICROUSD_PER_MILLION: "10000001" }, { CACHED_INPUT_MICROUSD_PER_MILLION: "1000000" }, { SERVICE_TIER: "default" }, { MODEL: "fixture-check-model-2" },
      { ENDPOINT: "https://api.example.test/other-gateway/v1/chat/completions" }, { ACCOUNT_ID: "acct-fixture-cloud-check-4472" }, { CREDENTIAL_VERSION: "2" },
      { TIMEOUT_MS: "120001" }, { LEDGER_DIR: OTHER_DIR }, { PROXY_FAKE_IP: "true" }];
    const seen = new Set([baseline]);
    for (const changes of changed) {
      const identity = resolveCloudCheckProfile(env(changes))?.identity, label = JSON.stringify(changes);
      expect(identity, label).toMatch(/^[a-f0-9]{64}$/u); expect(seen.has(identity!), label).toBe(false); seen.add(identity!);
    }
    // The fixture flag is part of the destination: the same HTTPS loopback endpoint differs with and without it.
    const loopbackHttps = { ENDPOINT: `https://127.0.0.1:9/${PATH_TOKEN}/v1/chat/completions` };
    expect(resolveCloudCheckProfile(env({ ...loopbackHttps, LOOPBACK_FIXTURE: "true" }, TEST_RUNNER))!.identity).not.toBe(resolveCloudCheckProfile(env(loopbackHttps))!.identity);
    // Unrelated variables (the app-wide fake-IP switch for public sources among them), the test runner alone, and spaces around the marker
    // separators do not.
    for (const same of [env({}, { UNRELATED: "ignored", OPENAI_API_KEY: "legacy", SOAR_GENERAL_CONSULTANT_API_KEY: "consultant-fixture-key", SOAR_PROXY_FAKE_IP: "true" }), env({}, TEST_RUNNER),
      env({ PRIVATE_MARKERS: MARKERS.join(" | ") }), env({ LEDGER_DIR: `${tmpdir()}/` })]) expect(resolveCloudCheckProfile(same)!.identity).toBe(baseline);
    // The ledger's directory is named by the profile, bound by its real path, and never shown by the doctor's view.
    expect(resolveCloudCheckProfile(env({ LEDGER_DIR: `${OTHER_DIR}/` }))!.ledgerDirectory).toBe(realpathSync(OTHER_DIR));
    for (const shown of [OTHER_DIR, realpathSync(OTHER_DIR)]) expect(JSON.stringify(inspectCloudCheckProfile(env({ LEDGER_DIR: OTHER_DIR })))).not.toContain(shown);
    // A link is read through: it is the profile of the directory it names now, and another once it names another.
    const link = join(mkdtempSync(join(tmpdir(), "soar-cloud-check-ledger-link-")), "ledger");
    try {
      symlinkSync(OTHER_DIR, link);
      const linked = resolveCloudCheckProfile(env({ LEDGER_DIR: link }))!;
      expect([linked.identity, linked.ledgerDirectory]).toEqual([resolveCloudCheckProfile(env({ LEDGER_DIR: OTHER_DIR }))!.identity, realpathSync(OTHER_DIR)]);
      rmSync(link); symlinkSync(tmpdir(), link);
      expect(resolveCloudCheckProfile(env({ LEDGER_DIR: link }))!.identity).toBe(baseline);
    } finally { rmSync(join(link, ".."), { recursive: true, force: true }); }
  });
});
