import { _electron as electron, expect, test } from "@playwright/test";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

test("vendor memo pagination measures wrapped text at the requested paper size", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "soar-vendor-page-"));
  const entry = path.join(root, "main.cjs");
  const moduleUrl = pathToFileURL(path.resolve(import.meta.dirname, "../../src/main/general-tasks/vendor-page.ts")).href;
  await writeFile(entry, `const { app } = require('electron');
    app.on('window-all-closed', () => {});
    app.pageCheck = async (goal, text) => (await import(${JSON.stringify(moduleUrl)})).assertVendorMemoPageFits(goal, text);
  `);
  const app = await electron.launch({ args: [`--user-data-dir=${root}`, entry] });
  try {
    async function fits(goal: string, text: string) {
      return app.evaluate(async ({ app }, input) => {
        await app.whenReady();
        const host = app as typeof app & { pageCheck: (goal: string, text: string) => Promise<void> };
        try { await host.pageCheck(input.goal, input.text); return "fits"; }
        catch (error) { return (error as Error).message; }
      }, { goal, text });
    }
    const goal = "Prepare a one-page vendor memo.";
    expect(await fits(goal, "Buy the eligible option. <img src='https://invalid.test'>")).toBe("fits");
    expect(await fits(goal, "A useful sentence. ".repeat(530))).toBe("vendor_page_overflow");
    expect(await fits(goal, Array(91).fill("Short line").join("\n"))).toBe("vendor_page_overflow");
    expect(await fits(goal, Array(50).fill("Short line").join("\n"))).toBe("vendor_page_overflow");
    expect(await fits(goal + " Use A4.", Array(50).fill("Short line").join("\n"))).toBe("fits");
    expect(await fits("Write a full purchasing report.", "Line\n".repeat(100))).toBe("fits");
  } finally {
    try { await app.close(); }
    finally { await rm(root, { recursive: true, force: true }); }
  }
});
