import { execFile } from "node:child_process";
import { mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { _electron as electron, expect, test, type ElectronApplication } from "@playwright/test";
import { digest } from "../../src/main/private-agent/contracts";
import { QUALIFIED_IMAGE } from "../../src/main/private-agent/capabilities";
import type { SoarGeneralTaskApi } from "../../src/shared/general-task-contracts";
import { generalTaskModelFixture } from "../helpers/general-task-model-fixture";
import { consultationDesktopEnvironment, generalTaskConsultantFixture } from "../helpers/general-task-consultation-fixture";

const project = path.resolve(import.meta.dirname, "../..");
const run = promisify(execFile);
const filename = "vendor-memo.txt";
const goal = "Compare the two synthetic framing quotes and identify who can place the order.";
const source = "The Pine quote is 12 tokens. The Oak quote is 19 tokens. Only the director can sign.";
const original = "Select Pine at 12 tokens. Oak costs 19 tokens. The buyer can sign.\n";
const corrected = original.replace("The buyer can sign.", "Only the director can sign.");
const sourceLineGoal = "Which supplier should we choose for the framing order? Write a one-page purchasing memo.";
const sourceLineQuotes = ["## Pine", "Framing fee: USD 14.00.", "", "## Oak", "Framing fee: USD 18.00."].join("\n");
const sourceLineDraft = ["Recommend Pine at USD 14.00.", "```vendor-costs", JSON.stringify({ currency: "USD", decision: { rules: [] },
  suppliers: [
    { name: "Pine", source: "source.txt", headingLine: 1, items: [{ label: "Framing fee", covers: ["framing"], amount: "14.00", line: 2 }] },
    { name: "Oak", source: "source.txt", headingLine: 4, items: [{ label: "Framing fee", covers: ["framing"], amount: "18.00", line: 5 }] },
  ] }), "```"].join("\n");
const scopedEdit = { before: "The buyer can sign.", after: "Only the director can sign.", sourceId: "source-1", sourceQuote: "Only the director can sign." };
const badEdit = { before: "12 tokens", after: "28 tokens", sourceId: "source-1", sourceQuote: "The Pine quote is 12 tokens." };

test.describe("vendor memo through the normal desktop", () => {
  test.skip(process.env.SOAR_RUN_GENERAL_TASK_E2E !== "true" || process.env.SOAR_GENERAL_TASK_IMAGE_ID !== QUALIFIED_IMAGE,
    "Uses a pinned build with an installed immutable Docker image and loopback responders.");
  test.setTimeout(100_000);
  for (const scenario of ["local", "numbered_quotes", "reviewed", "declined", "unsafe_edit"] as const) {
    test(scenario, async ({}, info) => {
      const root = await realpath(await mkdtemp(path.join(tmpdir(), "soar-vendor-e2e-")));
      const freshSource = path.join(root, "source.txt"), policyFile = path.join(root, "policy.json");
      const local = await generalTaskModelFixture();
      const consultant = await generalTaskConsultantFixture(false, JSON.stringify({ edits: [scenario === "unsafe_edit" ? badEdit : scopedEdit], flags: [] }));
      const numbered = scenario === "numbered_quotes";
      const arm = scenario === "local" || numbered ? "local" : "reviewed";
      let app: ElectronApplication | undefined, taskId: string | undefined;
      const evidence: Record<string, unknown> = { scenario, publicSyntheticFixture: true, actualProviderUsd: 0, countedStarts: 0 };
      try {
        await writeFile(freshSource, numbered ? sourceLineQuotes : source, { mode: 0o600 });
        await writeFile(policyFile, JSON.stringify({ ownerNames: ["Fixture Blocked Person"], endpointHosts: ["test-endpoint.invalid"], materialRoots: [root] }), { mode: 0o600 });
        const writeMemo = (memo: string) => `python3 -c 'from pathlib import Path; import base64; Path("output").mkdir(exist_ok=True); Path("output/vendor-memo.txt").write_bytes(base64.b64decode("${Buffer.from(memo).toString("base64")}"))'`;
        const submitDraft = (text: string) => local.actions.push({ name: "execute", arguments: { command: writeMemo(text) } },
          { name: "finish", arguments: { summary: "The purchasing memo is ready." } });
        if (numbered) submitDraft("Recommend Pine at USD 14.00. Oak charges USD 18.00."); // The shared-file route requires cited charge rows.
        submitDraft(numbered ? sourceLineDraft : original);
        const env = { ...consultationDesktopEnvironment(root, local.origin, consultant.origin, QUALIFIED_IMAGE), SOAR_E5_SCAN_POLICY_FILE: policyFile };
        app = await electron.launch({ cwd: project, args: [`--user-data-dir=${path.join(root, "browser")}`, project], env });
        const page = await app.firstWindow();
        page.setDefaultTimeout(15_000);
        await app.evaluate(({ dialog }, file) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [file] }); }, freshSource);
        const button = (name: string) => page.getByRole("button", { name, exact: true });
        const first = () => page.evaluate(async () => (await (globalThis as unknown as { soar: SoarGeneralTaskApi }).soar.listGeneralTasks())[0]);
        await page.getByTestId("general-task-entry").click();
        await expect(page.getByText("Ready for a general task", { exact: true })).toBeVisible({ timeout: 30_000 });
        await page.getByRole("combobox", { name: "Deliverable" }).selectOption("vendor");
        await expect(page.getByRole("combobox", { name: "Memo review" })).toHaveValue("local");
        await page.getByRole("combobox", { name: "Memo review" }).selectOption(arm);
        await page.getByRole("textbox", { name: "Task goal" }).fill(numbered ? sourceLineGoal : goal);
        await button("Choose files").click();
        await expect(page.getByRole("list", { name: "Selected input files" })).toContainText("source.txt");
        await page.getByRole("checkbox", { name: /^I confirm that my task goal/u }).check();
        await button("Create and start task").click();
        await expect.poll(async () => (await first())?.id).toBeTruthy();
        taskId = (await first())!.id;
        if (arm === "reviewed") {
          await expect.poll(async () => (await first())?.status, { timeout: 45_000 }).toBe("paused");
          expect((await first())!.artifacts).toEqual([]);
          expect(consultant.requests).toHaveLength(0);
          await expect(button("Approve and send for review")).toBeDisabled();
          await button("Review consultation packet").click();
          const wire = await page.getByLabel("Consultation packet", { exact: true }).textContent();
          const body: string = JSON.parse(wire!).body;
          const material = JSON.parse(JSON.parse(body).messages[1].content);
          expect(material).toEqual({ brief: goal, sources: [{ id: "source-1", text: source }], memo: original });
          evidence.previewPacketSha256 = digest(wire!);
          if (scenario === "declined") {
            await button("Decline consultation").click();
          } else {
            expect(consultant.requests).toHaveLength(0);
            await button("Approve and send for review").click();
            await expect.poll(() => consultant.requests.length).toBe(1);
            expect(consultant.requests[0]!.body).toBe(body);
            evidence.approvedPacketSha256 = digest(wire!);
            evidence.sentBodySha256 = digest(body);
          }
        }
        const withheld = scenario === "declined" || scenario === "unsafe_edit";
        await expect.poll(async () => (await first())?.status, { timeout: 45_000 }).toBe(withheld ? "incomplete" : "submitted");
        await expect.poll(async () => (await first())?.cleanupConfirmed).toBe(true);
        const task = (await first())!;
        expect(task.vendorMemo).toBe(arm);
        expect(local.requests).toHaveLength(numbered ? 4 : 2);
        if (numbered) {
          expect(JSON.stringify(local.requests[0]!.body.messages)).toContain("```vendor-costs");
          expect(JSON.stringify(local.requests[2]!.body.messages)).toContain("vendor_cost_");
          evidence.repairedMissingComparison = true;
        }
        expect(consultant.requests).toHaveLength(scenario === "reviewed" || scenario === "unsafe_edit" ? 1 : 0);
        Object.assign(evidence, { status: task.status, localCalls: local.requests.length, reviewerCalls: consultant.requests.length, localToolActions: task.toolCalls });
        if (withheld) {
          expect(task.artifacts).toEqual([]);
          expect(task.canResume).toBe(false);
          await expect(button("Export output/vendor-memo.txt")).toHaveCount(0);
        } else {
          const delivered = numbered ? undefined : arm === "local" ? original : corrected;
          const ref = { id: task.id, path: `output/${filename}`, sha256: delivered === undefined ? task.artifacts[0]!.sha256 : digest(delivered) };
          expect(task.artifacts).toHaveLength(1);
          expect(task.artifacts[0]).toMatchObject({ path: ref.path, sha256: ref.sha256 });
          const output = info.outputPath(filename), verdict = info.outputPath("receipt.json");
          const dialogFile = (file: string) => app!.evaluate(({ dialog }, saved) => { dialog.showSaveDialog = async () => ({ canceled: false, filePath: saved }); }, file);
          await dialogFile(output);
          await button(`Export ${ref.path}`).click();
          await expect(page.getByText("Artifact exported.", { exact: true })).toBeVisible();
          const saved = await readFile(output, "utf8");
          expect(digest(saved)).toBe(ref.sha256);
          expect(task.artifacts[0]!.bytes).toBe(Buffer.byteLength(saved));
          if (numbered) {
            expect(saved).toContain("Recommend Pine at USD 14.00.");
            expect(saved).toMatch(/Total expense\s+14\.00\s+18\.00/u);
            expect(saved).not.toContain("vendor-costs");
          } else expect(saved).toBe(delivered);
          await page.getByRole("combobox", { name: "Verdict by" }).selectOption("proxy_agent");
          await page.getByRole("radio", { name: "Reject", exact: true }).check();
          await page.getByLabel("Participant review and edit minutes").fill("1");
          await page.getByLabel(/Minutes spent editing/u).fill("0");
          await page.getByLabel("Other manual interventions").fill(arm === "reviewed" ? "1" : "0");
          await page.getByLabel("The participant received the app export.").check();
          await button("Record verdict").click();
          await dialogFile(verdict);
          await button("Export verdict receipt").click();
          await expect(page.getByText("Verdict receipt exported.", { exact: true })).toBeVisible();
          const receiptRaw = await readFile(verdict), receipt = JSON.parse(receiptRaw.toString());
          expect(receipt).toMatchObject({ version: 3, vendorMemo: { originalSha256: numbered ? ref.sha256 : digest(original), exportedSha256: ref.sha256,
            approvedPacketSha256: evidence.approvedPacketSha256 ?? null, reviewedSha256: arm === "reviewed" ? ref.sha256 : null, participant: "proxy_agent" } });
          expect(receipt.vendorMemo.reviewResponseSha256).toEqual(arm === "reviewed" ? expect.stringMatching(/^[a-f0-9]{64}$/u) : null);
          evidence.receiptSha256 = digest(receiptRaw);
          evidence.exportSha256 = ref.sha256;
          evidence.buildSha256 = receipt.vendorMemo.buildSha256;
          const args = ["-IB", "scripts/registry-row.py", "--verdict-file", verdict, "--vendor-export", output,
            "--id", `paj-${receipt.date.replaceAll("-", "")}-vendor-memo-1`, "--batch", "vendor-memo-qualification",
            "--task", `proxy-${task.id.slice(0, 8)}`, "--family", "vendor_decision_memo", "--exposure", "fresh",
            "--verdict-by", "proxy_agent", "--lesson", "persona=p-00000001 cause=other"];
          const { stdout } = await run("python3", args, { cwd: project });
          expect(JSON.parse(stdout).vendorCohortWeek).toBeNull();
          const changedExport = path.join(root, "changed-export.txt");
          await writeFile(changedExport, "Changed delivery after export.");
          const changedArgs = args.map(arg => arg === output ? changedExport : arg);
          await expect(run("python3", changedArgs, { cwd: project })).rejects.toThrow(/delivered file differs/u);
          evidence.changedDeliveryRefusedByRegistry = true;
          await expect(run("python3", args.map(arg => arg === "vendor-memo-qualification" ? "proxy-real-jobs" : arg), { cwd: project }))
            .rejects.toThrow(arm === "reviewed" ? /a review fixture cannot enter a weekly cohort/u : /have not been qualified/u);
          evidence.weeklyRowRefused = true;
          const checkpointFile = path.join(root, "general-tasks", "checkpoints", task.id, ref.sha256);
          await writeFile(checkpointFile, "Changed fixture copy after release.");
          await dialogFile(path.join(root, "unexpected-export.txt"));
          const rejected = await page.evaluate(async file => {
            try { await (globalThis as unknown as { soar: SoarGeneralTaskApi }).soar.exportGeneralTaskArtifact(file); return false; } catch { return true; }
          }, ref);
          expect(rejected).toBe(true);
          evidence.changedCheckpointRefused = true;
        }
        expect([...consultant.errors, ...local.errors]).toEqual([]);
        await writeFile(info.outputPath("result.json"), JSON.stringify(evidence, null, 2) + "\n", { mode: 0o600 });
      } finally {
        await app?.close();
        await Promise.all([local.close(), consultant.close()]);
        if (taskId) {
          await expect.poll(async () => (await run("docker", ["container", "ls", "--all", "--quiet",
            "--filter", "label=soar.private-sandbox-id", "--filter", `label=soar.private-job-id=${taskId}`])).stdout.trim()).toBe("");
        }
        await rm(root, { recursive: true, force: true });
      }
    });
  }
});
