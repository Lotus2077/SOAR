import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import { expect, it } from "vitest";

it("verifies source-grounded executive staffing finalization", () => {
  const suite = resolve(__dirname, "../python/test_e5_staffing_finish.py");
  const result = spawnSync("python3", ["-IB", suite], { encoding: "utf8" });
  expect(result.status, result.stderr).toBe(0);
});
