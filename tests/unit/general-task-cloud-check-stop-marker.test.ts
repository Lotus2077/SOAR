import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { CLOUD_CHECK_STOP_MARKER_FILE, clearCloudCheckStopMarkers, clearedCloudCheckStopMarkers, inspectCloudCheckStopMarkers, readCloudCheckStopMarkers,
  recordCloudCheckStopMarker, type CloudCheckStopMarker } from "../../src/main/general-tasks/cloud-check-stop-marker";

// The data folder's record of the cloud check's scan-hit stops (the coordinator's decision of 2026-12-06): temporary folders only.
const cleanup: (() => void)[] = [];
afterEach(() => { for (const done of cleanup.splice(0).reverse()) done(); });
function dataRoot(): string {
  const root = mkdtempSync(join(tmpdir(), "soar-cloud-check-markers-")); cleanup.push(() => rmSync(root, { recursive: true, force: true }));
  return root;
}
const file = (root: string) => join(root, CLOUD_CHECK_STOP_MARKER_FILE);
const T1 = "2026-12-06T10:00:00.000Z", T2 = "2026-12-06T11:00:00.000Z", T3 = "2026-12-06T12:00:00.000Z";
const markersOf = (root: string) => (readCloudCheckStopMarkers(root) as { markers: CloudCheckStopMarker[] }).markers;

describe("cloud check stop markers in the data folder", () => {
  it("reads absent until a stop is recorded, then its campaign, rules and time, and nothing else", () => {
    const root = dataRoot();
    expect(readCloudCheckStopMarkers(root)).toEqual({ status: "absent" });
    expect(readCloudCheckStopMarkers(join(root, "not-created-yet"))).toEqual({ status: "absent" });
    expect(readdirSync(root)).toEqual([]);
    recordCloudCheckStopMarker(root, { campaignId: "campaign-one", rules: ["private_marker", "credential", "private_marker"], stoppedAt: T1 });
    const marker = { campaignId: "campaign-one", rules: ["credential", "private_marker"], stoppedAt: T1 };
    expect(readCloudCheckStopMarkers(root)).toEqual({ status: "read", markers: [marker] });
    expect(JSON.parse(readFileSync(file(root), "utf8"))).toEqual({ version: 1, markers: [marker] });
    // Written whole, by a rename, and readable by its owner alone.
    expect(readdirSync(root)).toEqual([CLOUD_CHECK_STOP_MARKER_FILE]);
    expect(statSync(file(root)).mode & 0o777).toBe(0o600);
  });

  it("keeps a campaign's first stop while it is not cleared, and adds another once it is", () => {
    const root = dataRoot();
    recordCloudCheckStopMarker(root, { campaignId: "campaign-one", rules: ["local_path"], stoppedAt: T1 });
    recordCloudCheckStopMarker(root, { campaignId: "campaign-one", rules: ["credential"], stoppedAt: T2 });
    recordCloudCheckStopMarker(root, { campaignId: "campaign-two", rules: ["endpoint_address"], stoppedAt: T2 });
    expect(markersOf(root)).toEqual([{ campaignId: "campaign-one", rules: ["local_path"], stoppedAt: T1 }, { campaignId: "campaign-two", rules: ["endpoint_address"], stoppedAt: T2 }]);
    expect(clearCloudCheckStopMarkers(root, { campaignId: "campaign-three", at: T3, since: T3 })).toBe(2);
    recordCloudCheckStopMarker(root, { campaignId: "campaign-one", rules: ["credential"], stoppedAt: T3 });
    expect(markersOf(root)).toEqual([
      { campaignId: "campaign-one", rules: ["local_path"], stoppedAt: T1, cleared: { campaignId: "campaign-three", at: T3 } },
      { campaignId: "campaign-two", rules: ["endpoint_address"], stoppedAt: T2, cleared: { campaignId: "campaign-three", at: T3 } },
      { campaignId: "campaign-one", rules: ["credential"], stoppedAt: T3 }]);
  });

  it("notes a clearing in each marker not yet cleared of another campaign, keeps an earlier clearing, and never clears a campaign's own", () => {
    const one: CloudCheckStopMarker = { campaignId: "campaign-one", rules: ["local_path"], stoppedAt: T1 };
    const two: CloudCheckStopMarker = { campaignId: "campaign-two", rules: ["credential"], stoppedAt: T1, cleared: { campaignId: "campaign-three", at: T2 } };
    const four: CloudCheckStopMarker = { campaignId: "campaign-four", rules: ["private_marker"], stoppedAt: T2 };
    expect(clearedCloudCheckStopMarkers([one, two, four], { campaignId: "campaign-four", at: T3, since: T3 })).toEqual([{ ...one, cleared: { campaignId: "campaign-four", at: T3 } }, two, four]);
    const root = dataRoot();
    // Nothing recorded: nothing to clear, and nothing written.
    expect(clearCloudCheckStopMarkers(root, { campaignId: "campaign-four", at: T3, since: T3 })).toBe(0);
    expect(existsSync(file(root))).toBe(false);
    recordCloudCheckStopMarker(root, one);
    const written = readFileSync(file(root));
    expect(clearCloudCheckStopMarkers(root, { campaignId: "campaign-one", at: T3, since: T3 })).toBe(0);
    expect(readFileSync(file(root)).equals(written)).toBe(true);
    expect(clearCloudCheckStopMarkers(root, { campaignId: "campaign-five", at: T2, since: T2 })).toBe(1);
    // The first clearing stands.
    expect(clearCloudCheckStopMarkers(root, { campaignId: "campaign-six", at: T3, since: T3 })).toBe(0);
    expect(markersOf(root)).toEqual([{ ...one, cleared: { campaignId: "campaign-five", at: T2 } }]);
  });

  it("clears only the stops before the clearing campaign was first recorded, so an older campaign named again clears none after it", () => {
    const one: CloudCheckStopMarker = { campaignId: "campaign-one", rules: ["local_path"], stoppedAt: T1 };
    const two: CloudCheckStopMarker = { campaignId: "campaign-two", rules: ["credential"], stoppedAt: T3 };
    // Campaign three was first recorded at T2: after one's stop and before two's. A campaign recorded at a stop's very time is not new to it.
    expect(clearedCloudCheckStopMarkers([one, two], { campaignId: "campaign-three", at: T3, since: T2 })).toEqual([{ ...one, cleared: { campaignId: "campaign-three", at: T3 } }, two]);
    expect(clearedCloudCheckStopMarkers([one, two], { campaignId: "campaign-three", at: T3, since: T1 })).toEqual([one, two]);
    const root = dataRoot(); recordCloudCheckStopMarker(root, one); recordCloudCheckStopMarker(root, two);
    const written = readFileSync(file(root));
    expect(clearCloudCheckStopMarkers(root, { campaignId: "campaign-zero", at: T3, since: "2026-12-06T09:00:00.000Z" })).toBe(0);
    expect(readFileSync(file(root)).equals(written)).toBe(true);
    expect(clearCloudCheckStopMarkers(root, { campaignId: "campaign-three", at: T3, since: T2 })).toBe(1);
    expect(markersOf(root)).toEqual([{ ...one, cleared: { campaignId: "campaign-three", at: T3 } }, two]);
  });

  it("reads anything but markers as they are written as unreadable, and then records and clears nothing", () => {
    const valid = { campaignId: "campaign-one", rules: ["local_path"], stoppedAt: T1 };
    const bad: unknown[] = ["not json", "null", [], { version: 2, markers: [] }, { version: 1 }, { version: 1, markers: [], extra: true },
      // Anything from the packet, or any key but these.
      { version: 1, markers: [{ ...valid, text: "Quillon Ashgrove" }] },
      { version: 1, markers: [{ ...valid, rules: [] }] }, { version: 1, markers: [{ ...valid, rules: ["email"] }] },
      { version: 1, markers: [{ ...valid, rules: ["unknown_rule"] }] }, { version: 1, markers: [{ ...valid, rules: ["local_path", "credential"] }] },
      { version: 1, markers: [{ ...valid, rules: ["local_path", "local_path"] }] }, { version: 1, markers: [{ ...valid, campaignId: "Campaign One" }] },
      { version: 1, markers: [{ ...valid, stoppedAt: "yesterday" }] }, { version: 1, markers: [{ ...valid, cleared: { campaignId: "campaign-one", at: T2 } }] },
      { version: 1, markers: [{ ...valid, cleared: { campaignId: "campaign-two" } }] }, { version: 1, markers: [{ ...valid, cleared: { campaignId: "campaign-two", at: T2, by: "x" } }] },
      // Two markers of one campaign, neither cleared, and more markers than the file may hold.
      { version: 1, markers: [valid, { ...valid, stoppedAt: T2 }] },
      { version: 1, markers: Array.from({ length: 1025 }, (_, index) => ({ ...valid, campaignId: `campaign-${index}` })) }];
    for (const value of bad) {
      const root = dataRoot(), label = JSON.stringify(value).slice(0, 90);
      writeFileSync(file(root), typeof value === "string" ? value : JSON.stringify(value));
      const before = readFileSync(file(root));
      expect(readCloudCheckStopMarkers(root), label).toEqual({ status: "unreadable" });
      expect(() => recordCloudCheckStopMarker(root, { campaignId: "campaign-two", rules: ["credential"], stoppedAt: T2 }), label).toThrow("cloud_check_stop_markers_unreadable");
      expect(clearCloudCheckStopMarkers(root, { campaignId: "campaign-two", at: T3, since: T3 }), label).toBe(0);
      expect(readFileSync(file(root)).equals(before), label).toBe(true);
    }
    // 1,024 markers are within bounds.
    const full = dataRoot();
    writeFileSync(file(full), JSON.stringify({ version: 1, markers: Array.from({ length: 1024 }, (_, index) => ({ ...valid, campaignId: `campaign-${index}` })) }));
    expect(markersOf(full)).toHaveLength(1024);
    // A link, a directory, a FIFO (read without blocking) or a file over 256 KiB in its place is unreadable too.
    const linked = dataRoot(), target = join(dataRoot(), "elsewhere.json");
    writeFileSync(target, JSON.stringify({ version: 1, markers: [] })); symlinkSync(target, file(linked));
    const directory = dataRoot(); mkdirSync(file(directory));
    const fifo = dataRoot(); execFileSync("mkfifo", [file(fifo)], { timeout: 1000 });
    const large = dataRoot(); writeFileSync(file(large), `${JSON.stringify({ version: 1, markers: [] })}${" ".repeat(256 * 1024)}`);
    for (const root of [linked, directory, fifo, large]) expect(readCloudCheckStopMarkers(root)).toEqual({ status: "unreadable" });
    const small = dataRoot(); writeFileSync(file(small), `${JSON.stringify({ version: 1, markers: [] })}${" ".repeat(1024)}`);
    expect(readCloudCheckStopMarkers(small)).toEqual({ status: "read", markers: [] });
  });

  it("throws when a stop cannot be written, so its caller can hold it", () => {
    const root = dataRoot(); chmodSync(root, 0o500); cleanup.push(() => chmodSync(root, 0o700));
    expect(() => recordCloudCheckStopMarker(root, { campaignId: "campaign-one", rules: ["local_path"], stoppedAt: T1 })).toThrow();
    expect(readCloudCheckStopMarkers(root)).toEqual({ status: "absent" });
  });
});

describe("cloud check stop markers for the doctor", () => {
  it("reports what the data folder records without the check's profile, and never writes", () => {
    const root = dataRoot();
    expect(inspectCloudCheckStopMarkers(root)).toEqual({ status: "absent", reason: expect.stringContaining("No scan-hit stop is recorded") });
    recordCloudCheckStopMarker(root, { campaignId: "campaign-one", rules: ["private_marker"], stoppedAt: T1 });
    const written = readFileSync(file(root)), stopped = inspectCloudCheckStopMarkers(root);
    expect(stopped).toEqual({ status: "stopped", reason: expect.stringContaining("stopped every cloud call, a consultation's included, under campaign campaign-one"),
      markers: [{ campaignId: "campaign-one", rules: ["private_marker"], stoppedAt: T1 }] });
    expect(stopped.reason).toContain("Only a launch whose profile names a new campaign");
    clearCloudCheckStopMarkers(root, { campaignId: "campaign-two", at: T2, since: T2 });
    expect(inspectCloudCheckStopMarkers(root)).toEqual({ status: "cleared", reason: "Every scan-hit stop recorded in this data folder is cleared.",
      markers: [{ campaignId: "campaign-one", rules: ["private_marker"], stoppedAt: T1, cleared: { campaignId: "campaign-two", at: T2 } }] });
    writeFileSync(file(root), "{");
    expect(inspectCloudCheckStopMarkers(root)).toEqual({ status: "unreadable", reason: expect.stringContaining("cannot be read") });
    expect([readdirSync(root), written.length > 0]).toEqual([[CLOUD_CHECK_STOP_MARKER_FILE], true]);
  });

  it("with the profile, says whether the markers would refuse its checks once the app's next launch has noted any clearing", () => {
    // `since` is when the profile's ledger first recorded its campaign, given only when that ledger shows no stop.
    const root = dataRoot(), doctor = (campaignId: string, since?: string) => inspectCloudCheckStopMarkers(root, { campaignId, ...(since ? { since } : {}) });
    expect(doctor("campaign-two", T2)).toMatchObject({ status: "absent", checkRefused: false });
    recordCloudCheckStopMarker(root, { campaignId: "campaign-one", rules: ["credential"], stoppedAt: T1 });
    // A new campaign whose ledger shows no stop clears them at the next launch; one whose ledger shows a stop does not, nor one recorded before the stop.
    expect(doctor("campaign-two", T2)).toMatchObject({ status: "stopped", checkRefused: false, reason: expect.stringContaining("notes the clearing when it next starts") });
    expect(doctor("campaign-two")).toMatchObject({ status: "stopped", checkRefused: true, reason: expect.stringContaining("Only a launch whose profile names a new campaign, first recorded after the stop") });
    expect(doctor("campaign-two", T1)).toMatchObject({ status: "stopped", checkRefused: true, reason: expect.stringContaining("Only a launch whose profile names a new campaign, first recorded after the stop") });
    // A campaign recorded between two stops clears the earlier one at the next launch, and the later one holds.
    recordCloudCheckStopMarker(root, { campaignId: "campaign-three", rules: ["local_path"], stoppedAt: T3 });
    expect(doctor("campaign-two", T2)).toMatchObject({ status: "stopped", checkRefused: true, reason: expect.stringContaining("the app clears those when it next starts; campaign campaign-three still holds.") });
    // The stopped campaign, named again, never clears them, wherever its ledger is, and its checks stay refused once they are cleared.
    expect(doctor("campaign-one", "2026-12-06T13:00:00.000Z")).toMatchObject({ status: "stopped", checkRefused: true,
      reason: expect.stringContaining("The profile names campaign campaign-one, which a scan hit stopped here, so the app refuses its checks") });
    expect(doctor("campaign-one", "2026-12-06T13:00:00.000Z").reason).toContain("Only a launch whose profile names a new campaign");
    for (const phrase of ["notes the clearing", "clears those"]) expect(doctor("campaign-one", "2026-12-06T13:00:00.000Z").reason).not.toContain(phrase);
    clearCloudCheckStopMarkers(root, { campaignId: "campaign-two", at: T3, since: "2026-12-06T13:00:00.000Z" });
    expect(doctor("campaign-two")).toMatchObject({ status: "cleared", checkRefused: false });
    expect(doctor("campaign-one", "2026-12-06T13:00:00.000Z")).toMatchObject({ status: "cleared", checkRefused: true });
    writeFileSync(file(root), "{");
    expect(doctor("campaign-two", T2)).toMatchObject({ status: "unreadable", checkRefused: true });
  });
});
