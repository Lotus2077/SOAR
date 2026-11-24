import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { scanVendorMaterial } from "../../src/main/general-tasks/vendor-privacy";

let root: string;
beforeEach(() => {
  root = mkdtempSync(path.join(tmpdir(), "vendor-text-scan-"));
  const file = path.join(root, "policy.json");
  writeFileSync(file, JSON.stringify({ ownerNames: ["Synthetic Private Name"], endpointHosts: ["hidden.invalid"],
    materialRoots: [root] }), { mode: 0o600 });
  vi.stubEnv("SOAR_E5_SCAN_POLICY_FILE", file);
});
afterEach(() => {
  vi.unstubAllEnvs();
  rmSync(root, { recursive: true, force: true });
});

test("accepts an ordinary multiline memo including prices and percentages", () => {
  expect(() => scanVendorMaterial(["Compare public bids.", "Bid A costs $2,400.\nThe quote includes a 5% discount."])).not.toThrow();
});

test.each(["Synthetic Private Name", "see hidden.invalid for terms", "see /Users/test/file", "buyer@example.com", "https://localhost:3000/"])(
  "withholds sensitive text without echoing the input", text => {
    expect(() => scanVendorMaterial(["Clean source.", text])).toThrow(/^vendor_material_scan_refused$/);
  },
);

test("fails closed if the configured policy is unavailable", () => {
  vi.stubEnv("SOAR_E5_SCAN_POLICY_FILE", path.join(root, "missing"));
  expect(() => scanVendorMaterial(["Clean copy."])).toThrow(/^vendor_material_scan_refused$/);
});
