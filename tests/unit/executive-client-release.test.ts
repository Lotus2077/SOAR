import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import { expect, it } from "vitest";

it("verifies client email delivery against the final rendered text and review evidence", () => {
  const suite = resolve(__dirname, "../python/test_executive_client_release.py");
  const result = spawnSync("python3", ["-IB", suite], { encoding: "utf8" });
  expect(result.status, result.stderr).toBe(0);
}, 120_000);
