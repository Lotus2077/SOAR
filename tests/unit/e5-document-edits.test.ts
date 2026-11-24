import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import { expect, it } from "vitest";

it("checks whole-document edit targeting, numeric preservation and individual refusals", () => {
  const suite = resolve(__dirname, "../python/test_e5_document_edits.py");
  const result = spawnSync("python3", ["-IB", suite], { encoding: "utf8" });
  expect(result.status, result.stderr).toBe(0);
});
