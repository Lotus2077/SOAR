import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { digest } from "../../src/main/private-agent/contracts";
import { harnessCloudCheckProfile, harnessSettings, readCheckTask, recordCode, recordCount, workspaceInputPath } from "../../scripts/cloud-check-harness";

const cleanups: (() => void)[] = [];
afterEach(() => { for (const done of cleanups.splice(0).reverse()) done(); });
function folder(): string {
  const path = mkdtempSync(join(tmpdir(), "soar-cloud-check-harness-")); cleanups.push(() => rmSync(path, { recursive: true, force: true }));
  return path;
}
/** Every field of a ready check profile on the loopback fixture, as the test runner admits one. Fixture values only. */
function profileFields(ledgerDirectory: string): Record<string, string> {
  const fields = { ENDPOINT: "http://127.0.0.1:9/harness-fixture/v1/chat/completions", LOOPBACK_FIXTURE: "true", MODEL: "fixture-check-model", ACCOUNT_ID: "acct-fixture-harness",
    CREDENTIAL_VERSION: "1", API_KEY: "fixture-harness-key-3f9a", INPUT_MICROUSD_PER_MILLION: "2000000", OUTPUT_MICROUSD_PER_MILLION: "10000000", TIMEOUT_MS: "60000",
    PRIVATE_MARKERS: "Quillon Ashgrove", ALLOCATION_MICROUSD: "30000000", CAMPAIGN_ID: "harness-fixture", LEDGER_DIR: ledgerDirectory };
  return Object.fromEntries(Object.entries(fields).map(([name, value]) => [`SOAR_CLOUD_CHECK_${name}`, value]));
}

describe("the harness's profile comes from the raw process environment only", () => {
  it("never takes a SOAR_CLOUD_CHECK_* field from SOAR_ENV_FILE, which feeds only the local settings", () => {
    const root = folder(), ledger = folder(), envFile = join(folder(), "settings.env");
    const fields = profileFields(ledger);
    writeFileSync(envFile, [`SOAR_VLLM_BASE_URL=http://127.0.0.1:9/v1`, ...Object.entries(fields).map(([name, value]) => `${name}=${value}`), ""].join("\n"));
    // The same fields in the environment itself make a ready profile, so only their source differs below.
    const control = harnessCloudCheckProfile({ NODE_ENV: "test", ...fields });
    expect(control).toMatchObject({ campaignId: "harness-fixture", allocationMicrousd: 30_000_000 });
    const keysBefore = Object.keys(process.env).sort();
    const environment: NodeJS.ProcessEnv = { NODE_ENV: "test", SOAR_ENV_FILE: envFile };
    const settings = harnessSettings(root, environment);
    // The file was read for the local settings...
    expect(settings.config.vllm.baseUrl).toBe("http://127.0.0.1:9/v1");
    // ...but none of its check fields reached the profile, and neither the given environment nor the process's own changed.
    expect(settings.profile).toBeUndefined();
    expect(environment).toEqual({ NODE_ENV: "test", SOAR_ENV_FILE: envFile });
    expect(Object.keys(process.env).sort()).toEqual(keysBefore);
    expect(Object.keys(process.env).some(name => name.startsWith("SOAR_CLOUD_CHECK_"))).toBe(false);
  });
  it("keeps both betas off whatever the settings say, as outside the beta folder", () => {
    const envFile = join(folder(), "settings.env");
    writeFileSync(envFile, "SOAR_VLLM_BASE_URL=http://127.0.0.1:9/v1\nSOAR_ENABLE_LOCAL_RESEARCH_BETA=true\nSOAR_ENABLE_DOCUMENT_REVIEW_BETA=true\n");
    const settings = harnessSettings(folder(), { NODE_ENV: "test", SOAR_ENV_FILE: envFile });
    expect([settings.config.localResearchBeta, settings.config.documentReviewBeta]).toEqual([false, false]);
  });
  it("reads the profile in one place, from the environment it is given; no script merges the settings files into it", () => {
    const sources = Object.fromEntries(["cloud-check-harness.ts", "cloud-check-probe.ts", "cloud-check-trial.ts"]
      .map(name => [name, readFileSync(join(__dirname, "..", "..", "scripts", name), "utf8")]));
    for (const text of Object.values(sources)) {
      expect(text).not.toContain("loadEnvironmentFiles");
      expect(text).not.toContain("resolveCloudCheckProfile");
    }
    expect(sources["cloud-check-harness.ts"]!.match(/cloudCheckProfileState\(/gu)).toHaveLength(1);
    expect(sources["cloud-check-harness.ts"]).toContain("return cloudCheckProfileState(env);");
    for (const name of ["cloud-check-probe.ts", "cloud-check-trial.ts"]) expect(sources[name]).not.toContain("cloudCheckProfileState(");
  });
});

describe("a task folder", () => {
  function task(options: { brief?: string | Buffer; inputs?: Record<string, string>; output?: Record<string, string>; record?: string } = {}): string {
    const directory = folder();
    writeFileSync(join(directory, "brief.md"), options.brief ?? "  Write a one-page memo for the synthetic pilot.\n\nUse only the notes.\n");
    mkdirSync(join(directory, "input"));
    for (const [name, text] of Object.entries(options.inputs ?? { "b-notes.txt": "Budget: USD 40 per seat.", "a-terms.md": "Term: 12 months." }))
      writeFileSync(join(directory, "input", name), text);
    if (options.output) { mkdirSync(join(directory, "output")); for (const [name, text] of Object.entries(options.output)) writeFileSync(join(directory, "output", name), text); }
    if (options.record !== undefined) writeFileSync(join(directory, "task.json"), options.record);
    return directory;
  }
  it("reads the trimmed brief, the inputs in name order under the controller's workspace paths, and task.json", () => {
    const read = readCheckTask(task({ record: JSON.stringify({ id: "D01", family: "deck" }) }), { deliverable: false });
    expect(read.brief).toBe("Write a one-page memo for the synthetic pilot.\n\nUse only the notes.");
    expect(read.briefSha256).toBe(digest(read.brief));
    expect(read.inputs.map(input => input.path)).toEqual(["input/01-a-terms.md", "input/02-b-notes.txt"]);
    expect(read.inputs[1]!.bytes.toString()).toBe("Budget: USD 40 per seat.");
    expect(read.deliverable).toEqual([]);
    expect(read.record).toEqual({ id: "D01", family: "deck" });
    expect(workspaceInputPath(11, "na:me é.txt")).toBe("input/12-na_me é.txt");
  });
  it("reads the fixed deliverable only when asked", () => {
    expect(readCheckTask(task({ output: { "memo.md": "# Memo" } }), { deliverable: true }).deliverable.map(file => file.path)).toEqual(["output/memo.md"]);
  });
  it("refuses a link, a missing or non-UTF-8 brief, an empty input folder and a task.json with other fields", () => {
    const linked = task();
    symlinkSync(join(linked, "brief.md"), join(linked, "input", "c-link.txt"));
    expect(() => readCheckTask(linked, { deliverable: false })).toThrow("task_folder_invalid");
    expect(() => readCheckTask(task({ brief: Buffer.from([0xff, 0xfe]) }), { deliverable: false })).toThrow();
    expect(() => readCheckTask(task({ inputs: {} }), { deliverable: false })).toThrow("task_folder_invalid");
    expect(() => readCheckTask(task({ record: JSON.stringify({ id: "D01", family: "deck", gold: "x" }) }), { deliverable: false })).toThrow("task_record_invalid");
    const noBrief = task(); rmSync(join(noBrief, "brief.md"));
    expect(() => readCheckTask(noBrief, { deliverable: false })).toThrow();
  });
});

describe("record fields", () => {
  it("keep codes and counts, and replace anything else with a fixed value", () => {
    expect(recordCode("check_unavailable")).toBe("check_unavailable");
    expect(recordCode("The launch is approved.")).toBe("other");
    expect(recordCode(undefined, "none")).toBe("none");
    expect([recordCount(3), recordCount(-1), recordCount(1.5), recordCount("3")]).toEqual([3, null, null, null]);
  });
});
