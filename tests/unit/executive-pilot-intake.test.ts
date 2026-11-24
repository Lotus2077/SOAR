import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import { expect, it } from "vitest";

it("stages scoped executive pilot intakes and keeps rehearsals separate", () => {
  const suite = resolve(__dirname, "../python/test_executive_pilot_intake.py");
  const result = spawnSync("python3", ["-IB", suite], { encoding: "utf8" });
  expect(result.status, result.stderr).toBe(0);
});
