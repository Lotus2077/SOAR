/** @vitest-environment jsdom */
import "@testing-library/jest-dom/vitest";
import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { GeneralTaskWorkspace } from "../../src/renderer/src/GeneralTaskWorkspace";
import { App } from "../../src/renderer/src/App";
import { GENERAL_TASK_REVIEW_DELIVERABLES, type GeneralTaskArtifactPreview, type GeneralTaskAvailability, type GeneralTaskConsultationPreview, type GeneralTaskInputSelection,
  type GeneralTaskResearch, type GeneralTaskResearchStage, type GeneralTaskSnapshot, type SoarGeneralTaskApi } from "../../src/shared/general-task-contracts";
afterEach(cleanup);
const id = "00000000-0000-4000-8000-000000000101";
const otherId = "00000000-0000-4000-8000-000000000102";
const selectedFiles: GeneralTaskInputSelection = { id: "00000000-0000-4000-8000-000000000103", files: [{ name: "invoices.csv", path: "input/invoices.csv", bytes: 43, sha256: "a".repeat(64) }] };
const ready: GeneralTaskAvailability = { available: true, reason: "Local runtime configured.", limits: { modelCalls: 20, toolCalls: 30, elapsedMs: 900000 }, publicOrSyntheticOnly: true, executionMode: "local" };
const artifact = { path: "output/report.md", bytes: 250, sha256: "b".repeat(64) };
function task(overrides: Partial<GeneralTaskSnapshot> = {}): GeneralTaskSnapshot {
  return { id, goal: "Audit the invoice batch", outputName: "report.md", status: "queued", reason: "waiting_for_start", createdAt: 1000, updatedAt: 1000, revision: 1, inputs: selectedFiles.files, artifacts: [], modelCalls: 0, toolCalls: 0, elapsedMs: 0, checks: [], cleanupConfirmed: true, independentAcceptance: "not_evaluated", events: [], canResume: false, ...overrides };
}
function submitted(overrides: Partial<GeneralTaskSnapshot> = {}) { return task({ status: "submitted", reason: "independent_acceptance_pending", artifacts: [artifact], modelCalls: 6, toolCalls: 5, elapsedMs: 45000, revision: 4, updatedAt: 5000, checks: [{ id: "artifact_exists", passed: true }], ...overrides }); }
function deferred<T>() { let resolve!: (value: T) => void; let reject!: (error: Error) => void; const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; }); return { promise, resolve, reject }; }
function fixture(history: GeneralTaskSnapshot[] = [], availability = ready) {
  let listener: ((snapshot: GeneralTaskSnapshot) => void) | undefined;
  const unsubscribe = vi.fn();
  const api = {
    getGeneralTaskAvailability: vi.fn().mockResolvedValue(availability),
    chooseGeneralTaskInputs: vi.fn().mockResolvedValue(selectedFiles),
    createGeneralTask: vi.fn().mockResolvedValue(task()),
    listGeneralTasks: vi.fn().mockResolvedValue(history),
    getGeneralTask: vi.fn(async (key: string) => history.find(row => row.id === key) ?? task()),
    startGeneralTask: vi.fn().mockResolvedValue(task({ status: "running", revision: 2, modelCalls: 1, cleanupConfirmed: false })),
    pauseGeneralTask: vi.fn().mockResolvedValue(task({ status: "paused", revision: 3, canResume: true })),
    resumeGeneralTask: vi.fn().mockResolvedValue(task({ status: "running", revision: 4, modelCalls: 2, cleanupConfirmed: false })),
    cancelGeneralTask: vi.fn().mockResolvedValue(task({ status: "cancelled", revision: 5 })),
    previewGeneralTaskConsultation: vi.fn(),
    decideGeneralTaskConsultation: vi.fn(),
    readGeneralTaskArtifact: vi.fn().mockResolvedValue({ id, ...artifact, kind: "text", text: "# Report\n\nThree rows need review.", truncated: false } satisfies GeneralTaskArtifactPreview),
    exportGeneralTaskArtifact: vi.fn().mockResolvedValue({ exported: true, filePath: "/tmp/report.md" }),
    exportGeneralTaskBundle: vi.fn().mockResolvedValue({ exported: true, filePath: "/tmp/task.zip" }),
    recordGeneralTaskVerdict: vi.fn(),
    exportGeneralTaskVerdictReceipt: vi.fn().mockResolvedValue({ exported: true, filePath: "/tmp/verdict-receipt.json" }),
    overrideGeneralTaskCloudCheck: vi.fn(),
    subscribeGeneralTasks: vi.fn((value: (snapshot: GeneralTaskSnapshot) => void) => { listener = value; return unsubscribe; }),
  } satisfies SoarGeneralTaskApi;
  return { api, unsubscribe, emit: (value: GeneralTaskSnapshot) => listener?.(value) };
}
async function fill(user: ReturnType<typeof userEvent.setup>) {
  await screen.findByText("Ready for a general task");
  await user.type(screen.getByRole("textbox", { name: "Task goal" }), "Audit the invoice batch");
  await user.click(screen.getByRole("button", { name: "Choose files" }));
  await user.click(screen.getByRole("checkbox"));
}
const proposalId = "00000000-0000-4000-8000-000000000104";
function consultationTask(overrides: Partial<GeneralTaskSnapshot> = {}) {
  return task({ status: "paused", routing: "ask_before_consulting", revision: 3, updatedAt: 3000,
    consultation: { proposalId, proposalSha256: "c".repeat(64), state: "pending", model: "test-consultant", maxFeeMicrousd: 100000 },
    fees: { reservedMicrousd: 0, settledMicrousd: 0 }, ...overrides });
}
function exactPreview(): GeneralTaskConsultationPreview {
  return { ...consultationTask().consultation!, packet: '<script>do not execute</script>\nSynthetic question', packetSha256: "d".repeat(64),
    contextSha256: "e".repeat(64), checkpointSha256: "f".repeat(64), profileSha256: "a".repeat(64),
    destination: { id: "desktop_consultant", endpoint: "https://consultant.example/v1/chat/completions", accountId: "fixture-account", credentialVersion: 1 },
    prices: { inputMicrousdPerMillion: 1000000, outputMicrousdPerMillion: 2000000, cachedInputMicrousdPerMillion: 500000 },
    maxOutputTokens: 4096, selectedPaths: ["input/public.txt"], omittedPaths: ["output/partial.md"], expiresAt: Date.now() + 60000 };
}
describe("exact consultation review", () => {
  it("defaults to local only and explains disabled consultation; opt-in reaches only creation", async () => {
    const user = userEvent.setup(), unavailable = fixture();
    const first = render(<GeneralTaskWorkspace api={unavailable.api} />);
    await screen.findByText("Ready for a general task");
    expect(screen.getByRole("combobox", { name: "Consultation mode" })).toHaveValue("local_only");
    expect(screen.getByRole("option", { name: "Ask before consulting" })).toBeDisabled();
    expect(screen.getByText(/Configure an explicit host consultant profile/u)).toBeVisible();
    first.unmount();
    const { api } = fixture([], { ...ready, consultation: { available: true, reason: "Configured", model: "test-consultant" } });
    render(<GeneralTaskWorkspace api={api} />); await fill(user);
    await user.selectOptions(screen.getByRole("combobox", { name: "Consultation mode" }), "ask_before_consulting");
    await user.click(screen.getByRole("button", { name: "Create and start task" }));
    expect(api.createGeneralTask).toHaveBeenCalledWith(expect.objectContaining({ routing: "ask_before_consulting" }));
    expect(api.decideGeneralTaskConsultation).not.toHaveBeenCalled();
  });
  it("requires the exact preview before approval, escapes its packet, and needs a separate Resume", async () => {
    const user = userEvent.setup(), pending = consultationTask(), { api } = fixture([pending]);
    api.previewGeneralTaskConsultation.mockResolvedValue(exactPreview());
    api.decideGeneralTaskConsultation.mockResolvedValue({ ...pending, revision: 4, canResume: true, consultation: { ...pending.consultation!, state: "approved" } });
    const { container } = render(<GeneralTaskWorkspace api={api} />);
    expect(await screen.findByRole("button", { name: "Approve exact consultation" })).toBeDisabled();
    expect(screen.queryByRole("button", { name: "Resume task" })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Review consultation packet" }));
    const preview = await screen.findByRole("region", { name: "Exact consultation preview" });
    expect(preview).toHaveTextContent("fixture-account"); expect(preview).toHaveTextContent("USD 0.100000");
    expect(preview).toHaveTextContent("input/public.txt"); expect(preview).toHaveTextContent("output/partial.md");
    expect(preview).toHaveTextContent("<script>do not execute</script>"); expect(container.querySelector("script,img,iframe")).toBeNull();
    await user.click(screen.getByRole("button", { name: "Approve exact consultation" }));
    expect(api.decideGeneralTaskConsultation).toHaveBeenCalledExactlyOnceWith({ id, proposalId, proposalSha256: "c".repeat(64), decision: "approve" });
    expect(api.resumeGeneralTask).not.toHaveBeenCalled();
    await user.click(await screen.findByRole("button", { name: "Resume task" }));
    expect(api.resumeGeneralTask).toHaveBeenCalledExactlyOnceWith(id);
  });
  it("rejects a late preview after the proposal changes", async () => {
    const user = userEvent.setup(), wait = deferred<GeneralTaskConsultationPreview>(), { api, emit } = fixture([consultationTask()]);
    api.previewGeneralTaskConsultation.mockReturnValue(wait.promise);
    render(<GeneralTaskWorkspace api={api} />); await user.click(await screen.findByRole("button", { name: "Review consultation packet" }));
    await act(async () => emit(consultationTask({ revision: 4, consultation: { ...consultationTask().consultation!, proposalSha256: "b".repeat(64) } })));
    await act(async () => wait.resolve(exactPreview()));
    expect(await screen.findByRole("alert")).toHaveTextContent("changed or expired");
    expect(screen.getByRole("button", { name: "Approve exact consultation" })).toBeDisabled();
    expect(api.decideGeneralTaskConsultation).not.toHaveBeenCalled();
  });
  it.each([{ maxFeeMicrousd: 100001 }, { model: "different" }, { packetSha256: "invalid" }])(
    "rejects inconsistent preview fields %j", async changed => {
      const user = userEvent.setup(), { api } = fixture([consultationTask()]); api.previewGeneralTaskConsultation.mockResolvedValue({ ...exactPreview(), ...changed });
      render(<GeneralTaskWorkspace api={api} />); await user.click(await screen.findByRole("button", { name: "Review consultation packet" }));
      expect(await screen.findByRole("alert")).toHaveTextContent("changed or expired");
      expect(screen.getByRole("button", { name: "Approve exact consultation" })).toBeDisabled();
    });
  it.each(["pending", "settled", "declined", "revoked", "uncertain"] as const)("keeps expired %s packets readable without approval", async state => {
    const user = userEvent.setup(), base = consultationTask(), { api } = fixture([consultationTask({ consultation: { ...base.consultation!, state } })]);
    api.previewGeneralTaskConsultation.mockResolvedValue({ ...exactPreview(), state, expiresAt: 1 });
    render(<GeneralTaskWorkspace api={api} />); await user.click(await screen.findByRole("button", { name: "Review consultation packet" }));
    expect(await screen.findByRole("region", { name: "Exact consultation preview" })).toHaveTextContent("available for review only");
    if (state === "pending") expect(screen.getByRole("button", { name: "Approve exact consultation" })).toBeDisabled();
    else expect(screen.queryByRole("button", { name: "Approve exact consultation" })).not.toBeInTheDocument();
    expect(api.decideGeneralTaskConsultation).not.toHaveBeenCalled();
  });
  it.each([{ status: "running", cleanupConfirmed: false }, { status: "paused", cleanupConfirmed: false }] as const)("blocks pending decisions before inactive cleanup %j", async changed => {
    const user = userEvent.setup(), { api } = fixture([consultationTask(changed)]);
    api.previewGeneralTaskConsultation.mockResolvedValue(exactPreview());
    render(<GeneralTaskWorkspace api={api} />); await user.click(await screen.findByRole("button", { name: "Review consultation packet" }));
    await screen.findByRole("region", { name: "Exact consultation preview" });
    expect(screen.getByRole("button", { name: "Approve exact consultation" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Decline consultation" })).toBeDisabled();
    expect(api.decideGeneralTaskConsultation).not.toHaveBeenCalled();
  });
  it("discards a loaded preview on source/proposal change and does not approve it", async () => {
    const user = userEvent.setup(), { api, emit } = fixture([consultationTask()]); api.previewGeneralTaskConsultation.mockResolvedValue(exactPreview());
    render(<GeneralTaskWorkspace api={api} />); await user.click(await screen.findByRole("button", { name: "Review consultation packet" }));
    await screen.findByRole("region", { name: "Exact consultation preview" });
    await act(async () => emit(consultationTask({ revision: 4, consultation: { ...consultationTask().consultation!, proposalSha256: "b".repeat(64) } })));
    expect(screen.queryByRole("region", { name: "Exact consultation preview" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Approve exact consultation" })).toBeDisabled();
  });
  it("records decline/revoke separately, shows dispatch uncertainty and retains fee totals", async () => {
    const user = userEvent.setup(), pending = consultationTask(), { api, emit } = fixture([pending]);
    api.decideGeneralTaskConsultation.mockResolvedValue({ ...pending, revision: 4, canResume: true, consultation: { ...pending.consultation!, state: "declined" } });
    render(<GeneralTaskWorkspace api={api} />); await user.click(await screen.findByRole("button", { name: "Decline consultation" }));
    expect(api.resumeGeneralTask).not.toHaveBeenCalled();
    await act(async () => emit({ ...pending, revision: 5, status: "running", consultation: { ...pending.consultation!, state: "dispatching" }, fees: { reservedMicrousd: 100000, settledMicrousd: 64 } }));
    expect(screen.getByText(/data already disclosed cannot be recalled/u)).toBeVisible();
    expect(screen.getByRole("article", { name: "Selected general task" })).toHaveTextContent("USD 0.000064");
    api.decideGeneralTaskConsultation.mockResolvedValue({ ...pending, revision: 6, consultation: { ...pending.consultation!, state: "uncertain" } });
    await user.click(screen.getByRole("button", { name: "Revoke consultation" }));
    expect(api.decideGeneralTaskConsultation).toHaveBeenLastCalledWith({ id, proposalId, proposalSha256: "c".repeat(64), decision: "revoke" });
    expect(screen.queryByRole("button", { name: "Resume task" })).not.toBeInTheDocument(); expect(api.resumeGeneralTask).not.toHaveBeenCalled();
  });
});
describe("general task workspace", () => {
  it("exports the displayed multi-file bundle without changing unfinished-work acceptance", async () => {
    const user = userEvent.setup(), bundle = { manifestSha256: "c".repeat(64), fileCount: 2, totalBytes: 1024 };
    const asset = { path: "output/assets/theme.css", bytes: 774, sha256: "d".repeat(64) };
    const { api } = fixture([submitted({ status: "incomplete", artifacts: [artifact, asset], bundle })]);
    render(<GeneralTaskWorkspace api={api} />);
    const panel = await screen.findByRole("region", { name: "Task artifacts" });
    expect(panel).toHaveTextContent("2 files · 1.0 KB");
    expect(panel).toHaveTextContent("ZIP contains all output files with their folder structure.");
    expect(within(panel).getByRole("button", { name: "Export output/assets/theme.css" })).toBeEnabled();
    expect(screen.getByText(/saved artifacts are unfinished work/u)).toBeVisible();
    await user.click(within(panel).getByRole("button", { name: "Export all as ZIP" }));
    expect(api.exportGeneralTaskBundle).toHaveBeenCalledExactlyOnceWith({ id, manifestSha256: bundle.manifestSha256 });
    expect(await screen.findByText("ZIP bundle exported.")).toBeVisible();
    expect(screen.getByText(/saved artifacts are unfinished work/u)).toBeVisible();
    expect(api.startGeneralTask).not.toHaveBeenCalled(); expect(api.resumeGeneralTask).not.toHaveBeenCalled();
    expect(api.createGeneralTask).not.toHaveBeenCalled(); expect(api.exportGeneralTaskArtifact).not.toHaveBeenCalled();
  });
  it.each([{ status: "running", cleanupConfirmed: true }, { status: "cancelled", cleanupConfirmed: false }] as const)(
    "blocks bundle export during work or unconfirmed cleanup %j", async changed => {
      const { api } = fixture([submitted({ ...changed, bundle: { manifestSha256: "c".repeat(64), fileCount: 1, totalBytes: artifact.bytes } })]);
      render(<GeneralTaskWorkspace api={api} />);
      expect(await screen.findByRole("button", { name: "Export all as ZIP" })).toBeDisabled();
      expect(api.exportGeneralTaskBundle).not.toHaveBeenCalled();
    });
  it("disables duplicate exports while the dialog is pending and uses a refreshed manifest next time", async () => {
    const user = userEvent.setup(), pending = deferred<{ exported: boolean }>();
    const bundle = { manifestSha256: "c".repeat(64), fileCount: 1, totalBytes: artifact.bytes };
    const { api, emit } = fixture([submitted({ bundle })]); api.exportGeneralTaskBundle.mockReturnValueOnce(pending.promise);
    render(<GeneralTaskWorkspace api={api} />);
    await user.click(await screen.findByRole("button", { name: "Export all as ZIP" }));
    expect(screen.getByRole("button", { name: "Export all as ZIP" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Export output/report.md" })).toBeDisabled();
    await act(async () => emit(submitted({ revision: 5, bundle: { ...bundle, manifestSha256: "d".repeat(64) } })));
    await act(async () => pending.resolve({ exported: false }));
    expect(await screen.findByText("ZIP export cancelled.")).toBeVisible();
    expect(screen.queryByText("ZIP bundle exported.")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Export all as ZIP" }));
    expect(api.exportGeneralTaskBundle).toHaveBeenNthCalledWith(2, { id, manifestSha256: "d".repeat(64) });
  });
  it("keeps individual exports available when a bundle is unavailable and renders the reason inertly", async () => {
    const { api } = fixture([submitted({ bundleUnavailableReason: "ZIP unavailable: <script>unsafe names</script>" })]);
    const { container } = render(<GeneralTaskWorkspace api={api} />);
    expect(await screen.findByText("ZIP unavailable: <script>unsafe names</script>")).toBeVisible();
    expect(screen.queryByRole("button", { name: "Export all as ZIP" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Export output/report.md" })).toBeEnabled();
    expect(container.querySelector("script,img,iframe")).toBeNull();
  });
  it("reports bundle export errors without displaying host details or a success message", async () => {
    const user = userEvent.setup(), { api } = fixture([submitted({ bundle: { manifestSha256: "c".repeat(64), fileCount: 1, totalBytes: artifact.bytes } })]);
    api.exportGeneralTaskBundle.mockRejectedValue(new Error("private host diagnostic"));
    render(<GeneralTaskWorkspace api={api} />);
    await user.click(await screen.findByRole("button", { name: "Export all as ZIP" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("The ZIP bundle could not be exported");
    expect(screen.queryByText(/private host diagnostic/u)).not.toBeInTheDocument();
    expect(screen.queryByText("ZIP bundle exported.")).not.toBeInTheDocument();
  });
  it("starts from a goal alone without granting retrieval to a URL mentioned in the goal", async () => {
    const user = userEvent.setup(), { api } = fixture(); render(<GeneralTaskWorkspace api={api} />);
    await screen.findByText("Ready for a general task");
    const goal = "Write an offline example mentioning https://example.org/source";
    await user.type(screen.getByRole("textbox", { name: "Task goal" }), goal);
    await user.click(screen.getByRole("checkbox", { name: /^I confirm/u }));
    await user.click(screen.getByRole("button", { name: "Create and start task" }));
    expect(api.chooseGeneralTaskInputs).not.toHaveBeenCalled();
    expect(api.createGeneralTask).toHaveBeenCalledExactlyOnceWith({ goal, outputName: "report.md", publicOrSynthetic: true });
  });
  it("requires separate retrieval consent and sends the exact URL list with the default system resolver", async () => {
    const user = userEvent.setup(), { api } = fixture(); render(<GeneralTaskWorkspace api={api} />);
    await screen.findByText("Ready for a general task");
    await user.type(screen.getByRole("textbox", { name: "Task goal" }), "Compare these public sources");
    await user.type(screen.getByRole("textbox", { name: "Public source URLs (optional)" }), "https://example.org/a?year=2026\nhttps://example.org/b");
    expect(screen.getByRole("combobox", { name: "Hostname lookup" })).toHaveValue("system");
    await user.click(screen.getByRole("checkbox", { name: /^I confirm/u }));
    expect(screen.getByRole("button", { name: "Create and start task" })).toBeDisabled();
    await user.click(screen.getByRole("checkbox", { name: /^Allow SOAR/u }));
    await user.click(screen.getByRole("button", { name: "Create and start task" }));
    expect(api.createGeneralTask).toHaveBeenCalledExactlyOnceWith({ goal: "Compare these public sources", outputName: "report.md", publicOrSynthetic: true,
      publicSources: { urls: ["https://example.org/a?year=2026", "https://example.org/b"], allowPublicRetrieval: true, dnsResolver: "system" } });
  });
  it("revokes retrieval consent after URL and resolver changes and discloses Cloudflare only when selected", async () => {
    const user = userEvent.setup(), { api } = fixture(); render(<GeneralTaskWorkspace api={api} />); await fill(user);
    await user.type(screen.getByRole("textbox", { name: "Public source URLs (optional)" }), "https://example.org/a");
    expect(screen.getByRole("checkbox", { name: /^I confirm/u })).not.toBeChecked();
    expect(screen.queryByText(/Cloudflare receives hostname lookups/u)).not.toBeInTheDocument();
    await user.click(screen.getByRole("checkbox", { name: /^Allow SOAR/u }));
    await user.selectOptions(screen.getByRole("combobox", { name: "Hostname lookup" }), "cloudflare_v1");
    expect(screen.getByRole("checkbox", { name: /^Allow SOAR/u })).not.toBeChecked();
    expect(screen.getByText(/Cloudflare receives hostname lookups/u)).toBeVisible();
    await user.click(screen.getByRole("checkbox", { name: /^Allow SOAR/u }));
    await user.type(screen.getByRole("textbox", { name: "Public source URLs (optional)" }), "?revision=2");
    expect(screen.getByRole("checkbox", { name: /^Allow SOAR/u })).not.toBeChecked();
    expect(api.createGeneralTask).not.toHaveBeenCalled();
  });
  it("clears file and URL authority when optional inputs are removed", async () => {
    const user = userEvent.setup(), { api } = fixture(); render(<GeneralTaskWorkspace api={api} />); await fill(user);
    await user.type(screen.getByRole("textbox", { name: "Public source URLs (optional)" }), "https://example.org/a");
    await user.click(screen.getByRole("checkbox", { name: /^Allow SOAR/u }));
    await user.clear(screen.getByRole("textbox", { name: "Public source URLs (optional)" }));
    await user.click(screen.getByRole("button", { name: "Clear files" }));
    expect(screen.queryByRole("checkbox", { name: /^Allow SOAR/u })).not.toBeInTheDocument();
    await user.click(screen.getByRole("checkbox", { name: /^I confirm/u }));
    await user.click(screen.getByRole("button", { name: "Create and start task" }));
    expect(api.createGeneralTask).toHaveBeenCalledExactlyOnceWith({ goal: "Audit the invoice batch", outputName: "report.md", publicOrSynthetic: true });
  });
  it.each(["http://example.org/source", "https://example.org/source#fragment", "https://example.org/a\nhttps://example.org/b\nhttps://example.org/c\nhttps://example.org/d"])(
    "rejects an invalid or excessive explicit public-source list", async urls => {
      const user = userEvent.setup(), { api } = fixture(); render(<GeneralTaskWorkspace api={api} />); await fill(user);
      await user.type(screen.getByRole("textbox", { name: "Public source URLs (optional)" }), urls);
      expect(screen.getByRole("textbox", { name: "Public source URLs (optional)" })).toHaveAttribute("aria-invalid", "true");
      expect(screen.getByRole("checkbox", { name: /^Allow SOAR/u })).toBeDisabled();
      expect(screen.getByRole("button", { name: "Create and start task" })).toBeDisabled();
      expect(api.createGeneralTask).not.toHaveBeenCalled();
    });
  it("restores approved URLs and actual host receipts as inert metadata without granting acceptance", async () => {
    const url = "https://example.org/source?q=%3Cimg%3E", source = { dispatchId: "dispatch-1", url, sha256: "d".repeat(64), bytes: 1234, retrievedAt: 1700000000000 };
    const { api, emit } = fixture([submitted({ inputs: [], network: { urls: [url], dnsResolver: "cloudflare_v1", maxFetches: 5, maxResponseBytes: 65536 }, sources: [], publicFetches: 0 })]);
    const { container } = render(<GeneralTaskWorkspace api={api} />);
    expect(await screen.findByRole("region", { name: "Approved public sources" })).toHaveTextContent(url);
    expect(screen.getByRole("region", { name: "Host source receipts" })).toHaveTextContent("No completed source receipt yet");
    await act(async () => emit(submitted({ revision: 5, inputs: [], network: { urls: [url], dnsResolver: "cloudflare_v1", maxFetches: 5, maxResponseBytes: 65536 }, sources: [source], publicFetches: 1 })));
    expect(screen.getByRole("region", { name: "Approved public sources" })).toHaveTextContent("1 / 5 GET attempts");
    const receipts = screen.getByRole("region", { name: "Host source receipts" });
    expect(receipts).toHaveTextContent(source.sha256); expect(receipts).toHaveTextContent(source.dispatchId); expect(receipts).toHaveTextContent(url);
    expect(within(receipts).queryByRole("link")).not.toBeInTheDocument();
    expect(container.querySelector("a,img,iframe,script")).toBeNull();
    expect(screen.getByText(/has not been independently evaluated for correctness/u)).toBeVisible();
  });
  it("starts through the opaque selection only after explicit goal-and-input attestation", async () => {
    const user = userEvent.setup(), { api } = fixture(); render(<GeneralTaskWorkspace api={api} />);
    expect(screen.getByRole("button", { name: "Create and start task" })).toBeDisabled();
    await fill(user);
    expect(screen.getByRole("textbox", { name: "Output filename" })).toHaveValue("report.md");
    await user.click(screen.getByRole("button", { name: "Create and start task" }));
    expect(api.createGeneralTask).toHaveBeenCalledExactlyOnceWith({ goal: "Audit the invoice batch", inputSelectionId: selectedFiles.id, outputName: "report.md", publicOrSynthetic: true });
    expect(api.startGeneralTask).toHaveBeenCalledExactlyOnceWith(id);
    expect(await screen.findByRole("article", { name: "Selected general task" })).toHaveTextContent("Working");
  });
  it("revokes the declaration after a goal/file change and refuses path-like output names", async () => {
    const user = userEvent.setup(), { api } = fixture(); render(<GeneralTaskWorkspace api={api} />); await fill(user);
    await user.type(screen.getByRole("textbox", { name: "Task goal" }), " carefully");
    expect(screen.getByRole("checkbox")).not.toBeChecked();
    await user.click(screen.getByRole("checkbox"));
    await user.click(screen.getByRole("button", { name: "Change files" }));
    expect(screen.getByRole("checkbox")).not.toBeChecked();
    await user.clear(screen.getByRole("textbox", { name: "Output filename" }));
    await user.type(screen.getByRole("textbox", { name: "Output filename" }), "../report.md");
    await user.click(screen.getByRole("checkbox"));
    expect(screen.getByRole("button", { name: "Create and start task" })).toBeDisabled();
    expect(api.createGeneralTask).not.toHaveBeenCalled();
  });
  it("retains a queued task when starting fails and retries its start without creating a duplicate", async () => {
    const user = userEvent.setup(), { api } = fixture(); api.startGeneralTask.mockRejectedValueOnce(new Error("private diagnostic"));
    render(<GeneralTaskWorkspace api={api} />); await fill(user); await user.click(screen.getByRole("button", { name: "Create and start task" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("saved but could not start");
    expect(screen.getByRole("alert")).not.toHaveTextContent("private diagnostic");
    await user.click(screen.getByRole("button", { name: "Start task" }));
    expect(api.createGeneralTask).toHaveBeenCalledOnce(); expect(api.startGeneralTask).toHaveBeenCalledTimes(2);
  });
  it("restores saved state and uses host-authorized pause, resume and cancel actions", async () => {
    const user = userEvent.setup(), { api } = fixture([task({ status: "running", revision: 2, cleanupConfirmed: false })]);
    render(<GeneralTaskWorkspace api={api} />);
    await user.click(await screen.findByRole("button", { name: "Pause task" }));
    expect(api.pauseGeneralTask).toHaveBeenCalledExactlyOnceWith(id);
    await user.click(await screen.findByRole("button", { name: "Resume task" }));
    expect(api.resumeGeneralTask).toHaveBeenCalledExactlyOnceWith(id);
    await user.click(await screen.findByRole("button", { name: "Cancel task" }));
    expect(api.cancelGeneralTask).toHaveBeenCalledExactlyOnceWith(id);
    expect(await screen.findByText(/did not submit a completed deliverable/u)).toBeVisible();
    expect(api.createGeneralTask).not.toHaveBeenCalled();
  });
  it("retries cancelled cleanup through the cancellation action and keeps export blocked until confirmed", async () => {
    const user = userEvent.setup(), failed = task({ status: "cancelled", cleanupConfirmed: false, canRetryCleanup: true, artifacts: [artifact] });
    const { api, emit } = fixture([failed]);
    api.cancelGeneralTask.mockResolvedValue({ ...failed, revision: 2, canRetryCleanup: false, cleanupInProgress: true });
    render(<GeneralTaskWorkspace api={api} />);
    expect(await screen.findByRole("button", { name: "Retry cleanup" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "Export output/report.md" })).toBeDisabled();
    await user.click(screen.getByRole("button", { name: "Retry cleanup" }));
    expect(api.cancelGeneralTask).toHaveBeenCalledExactlyOnceWith(id);
    expect(await screen.findByRole("button", { name: "Cleaning up…" })).toBeDisabled();
    expect(screen.getByText(/Cleanup keeps this task cancelled and sends no model requests/u)).toBeVisible();
    await act(async () => emit({ ...failed, revision: 3, canRetryCleanup: true, cleanupInProgress: false }));
    expect(screen.getByRole("button", { name: "Retry cleanup" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "Export output/report.md" })).toBeDisabled();
    api.cancelGeneralTask.mockResolvedValue({ ...failed, revision: 4, canRetryCleanup: false, cleanupInProgress: true });
    await user.click(screen.getByRole("button", { name: "Retry cleanup" }));
    await act(async () => emit({ ...failed, revision: 5, cleanupConfirmed: true, canRetryCleanup: false, cleanupInProgress: false }));
    expect(screen.queryByRole("button", { name: "Retry cleanup" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Export output/report.md" })).toBeEnabled();
    expect(screen.getByText(/did not submit a completed deliverable/u)).toBeVisible();
    expect(api.createGeneralTask).not.toHaveBeenCalled(); expect(api.startGeneralTask).not.toHaveBeenCalled(); expect(api.resumeGeneralTask).not.toHaveBeenCalled();
  });
  it("keeps submitted work distinct from independent acceptance and exports the exact artifact reference", async () => {
    const user = userEvent.setup(), { api } = fixture([submitted()]); render(<GeneralTaskWorkspace api={api} />);
    expect(await screen.findByText(/has not been independently evaluated for correctness/u)).toBeVisible();
    expect(screen.getByRole("region", { name: "Approved public sources" })).toHaveTextContent("Public retrieval is not permitted");
    await user.click(screen.getByRole("button", { name: "Export output/report.md" }));
    expect(api.exportGeneralTaskArtifact).toHaveBeenCalledExactlyOnceWith({ id, path: artifact.path, sha256: artifact.sha256 });
    expect(await screen.findByText("Artifact exported.")).toBeVisible();
  });
  it("renders hostile Markdown without active HTML, images, links or embedded content", async () => {
    const user = userEvent.setup(), { api } = fixture([submitted()]);
    api.readGeneralTaskArtifact.mockResolvedValue({ id, ...artifact, kind: "text", text: '# Audit\n\n<script>alert(1)</script>\n<iframe src="https://invalid.example"></iframe>\n![remote](https://invalid.example/track)\n[Source](https://invalid.example)\n[Bad](javascript:alert(1))\n\n| Item | Amount |\n|---|---|\n| Row | 2 |', truncated: false });
    const { container } = render(<GeneralTaskWorkspace api={api} />);
    await user.click(await screen.findByRole("button", { name: "Preview output/report.md" }));
    expect(await screen.findByRole("heading", { name: "Audit" })).toBeVisible();
    const panel = within(screen.getByRole("region", { name: "Artifact preview" }));
    expect(panel.getByRole("table")).toBeVisible();
    expect(panel.queryByRole("link")).not.toBeInTheDocument();
    expect(container.querySelector("img,script,iframe,object,embed")).toBeNull();
  });
  it("treats HTML as literal text and binary files as metadata with native export only", async () => {
    const user = userEvent.setup(), binary = { path: "output/deck.pptx", bytes: 900, sha256: "c".repeat(64) }, html = { ...artifact, path: "output/page.html" };
    const { api } = fixture([submitted({ artifacts: [binary, html] })]);
    api.readGeneralTaskArtifact.mockImplementation(async ref => ({ ...ref, bytes: ref.path === binary.path ? 900 : 250, kind: ref.path === binary.path ? "binary" : "text", text: ref.path === binary.path ? null : '<img src="https://invalid.example">', truncated: false }));
    const { container } = render(<GeneralTaskWorkspace api={api} />);
    await user.click(await screen.findByRole("button", { name: "Preview output/deck.pptx" }));
    expect(await screen.findByText(/no text preview/u)).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Preview output/page.html" }));
    expect(await screen.findByText('<img src="https://invalid.example">')).toBeVisible(); expect(container.querySelector("img")).toBeNull();
  });
  it("rejects a mismatched preview identity and labels truncation", async () => {
    const user = userEvent.setup(), { api } = fixture([submitted()]);
    api.readGeneralTaskArtifact.mockResolvedValueOnce({ id: otherId, ...artifact, kind: "text", text: "wrong task", truncated: false });
    render(<GeneralTaskWorkspace api={api} />);
    await user.click(await screen.findByRole("button", { name: "Preview output/report.md" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("could not be verified"); expect(screen.queryByText("wrong task")).not.toBeInTheDocument();
    api.readGeneralTaskArtifact.mockResolvedValue({ id, ...artifact, kind: "text", text: "Partial text", truncated: true });
    await user.click(screen.getByRole("button", { name: "Preview output/report.md" }));
    expect(await screen.findByText(/preview is truncated/u)).toBeVisible();
  });
  it("ignores an older list response after a newer subscribed snapshot", async () => {
    const pending = deferred<GeneralTaskSnapshot[]>(), { api, emit } = fixture(); api.listGeneralTasks.mockReturnValue(pending.promise);
    render(<GeneralTaskWorkspace api={api} />);
    await act(async () => emit(submitted())); await act(async () => pending.resolve([task()]));
    expect(await screen.findByRole("article", { name: "Selected general task" })).toHaveTextContent("Submitted for review");
    expect(screen.queryByRole("button", { name: "Start task" })).not.toBeInTheDocument();
  });
  it("does not show a late artifact from a previously selected task", async () => {
    const user = userEvent.setup(), pending = deferred<GeneralTaskArtifactPreview>();
    const second = submitted({ id: otherId, goal: "Prepare another report", updatedAt: 4000 });
    const { api } = fixture([submitted(), second]); api.readGeneralTaskArtifact.mockReturnValue(pending.promise);
    render(<GeneralTaskWorkspace api={api} />);
    await user.click(await screen.findByRole("button", { name: "Preview output/report.md" }));
    await user.click(screen.getByRole("button", { name: /Prepare another report/u }));
    await act(async () => pending.resolve({ id, ...artifact, kind: "text", text: "Old private artifact", truncated: false }));
    expect(screen.queryByText("Old private artifact")).not.toBeInTheDocument();
    expect(screen.getByRole("article", { name: "Selected general task" })).toHaveTextContent("Prepare another report");
  });
  it("rejects a stale artifact after its host snapshot changes", async () => {
    const user = userEvent.setup(), pending = deferred<GeneralTaskArtifactPreview>(), { api, emit } = fixture([submitted()]); api.readGeneralTaskArtifact.mockReturnValue(pending.promise);
    render(<GeneralTaskWorkspace api={api} />); await user.click(await screen.findByRole("button", { name: "Preview output/report.md" }));
    await act(async () => emit(submitted({ revision: 5, artifacts: [{ ...artifact, sha256: "c".repeat(64) }] })));
    await act(async () => pending.resolve({ id, ...artifact, kind: "text", text: "Stale bytes", truncated: false }));
    expect(await screen.findByRole("alert")).toHaveTextContent("changed"); expect(screen.queryByText("Stale bytes")).not.toBeInTheDocument();
  });
  it("advances same-revision elapsed time and expires resume without accepting an older reversal", async () => {
    const initial = task({ status: "paused", revision: 3, canResume: true, elapsedMs: 1000 });
    const { api, emit } = fixture([initial]); render(<GeneralTaskWorkspace api={api} />);
    expect(await screen.findByRole("button", { name: "Resume task" })).toBeVisible();
    await act(async () => emit({ ...initial, elapsedMs: 19000, canResume: false }));
    expect(screen.queryByRole("button", { name: "Resume task" })).not.toBeInTheDocument();
    expect(screen.getByRole("article", { name: "Selected general task" })).toHaveTextContent("19s");
    await act(async () => emit(initial));
    expect(screen.queryByRole("button", { name: "Resume task" })).not.toBeInTheDocument();
    expect(screen.getByRole("article", { name: "Selected general task" })).toHaveTextContent("19s");
  });
  it.each([task({ status: "running", artifacts: [artifact] }), task({ status: "cancelled", cleanupConfirmed: false, artifacts: [artifact] })])(
    "keeps artifact access disabled during work or unconfirmed cleanup", async value => {
      const { api } = fixture([value]); render(<GeneralTaskWorkspace api={api} />);
      expect(await screen.findByRole("button", { name: "Preview output/report.md" })).toBeDisabled();
      expect(screen.getByRole("button", { name: "Export output/report.md" })).toBeDisabled();
      expect(api.readGeneralTaskArtifact).not.toHaveBeenCalled(); expect(api.exportGeneralTaskArtifact).not.toHaveBeenCalled();
    });
  it("handles missing runtime and partial bridges without attempting unsupported calls", async () => {
    const probe = vi.fn(); Object.defineProperty(window, "soar", { configurable: true, value: { getGeneralTaskAvailability: probe } });
    const view = render(<GeneralTaskWorkspace />); expect(screen.getByText("General tasks are unavailable in this build")).toBeVisible(); expect(probe).not.toHaveBeenCalled(); view.unmount();
    const { api } = fixture([], { ...ready, available: false, executionMode: "unavailable", reason: "Configure the local runtime first." });
    render(<GeneralTaskWorkspace api={api} />); expect(await screen.findByText("Task runtime unavailable")).toBeVisible(); expect(screen.getByRole("button", { name: "Create and start task" })).toBeDisabled();
  });
  it("marks scripted execution and treats cancelled native export as cancellation", async () => {
    const user = userEvent.setup(), { api } = fixture([submitted()], { ...ready, executionMode: "scripted" }); api.exportGeneralTaskArtifact.mockResolvedValue({ exported: false });
    render(<GeneralTaskWorkspace api={api} />); expect(await screen.findByText(/Scripted test/u)).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Export output/report.md" })); expect(await screen.findByText("Export cancelled.")).toBeVisible(); expect(screen.queryByText("Artifact exported.")).not.toBeInTheDocument();
  });
  it("sends the chosen model profile with the create request and leaves it out by default", async () => {
    const user = userEvent.setup(), { api } = fixture([], { ...ready, profile: "heavy", profiles: ["standard", "heavy"] });
    render(<GeneralTaskWorkspace api={api} />);
    await user.type(await screen.findByLabelText("Task goal"), "Make a memo.");
    await user.click(screen.getByRole("checkbox")); await user.click(screen.getByRole("button", { name: "Create and start task" }));
    expect(api.createGeneralTask.mock.calls[0]![0]).not.toHaveProperty("profile");
    await user.click(screen.getByRole("button", { name: "New general task" }));
    await user.type(await screen.findByLabelText("Task goal"), "Make a memo.");
    await user.selectOptions(screen.getByLabelText("Model profile"), "standard");
    await user.click(screen.getByRole("checkbox")); await user.click(screen.getByRole("button", { name: "Create and start task" }));
    expect(api.createGeneralTask.mock.calls[1]![0]).toMatchObject({ profile: "standard" });
  });
  it("shows the agent's plan and finish summary as untrusted, reported issues, claim judgements and per-action details", async () => {
    const judged: GeneralTaskSnapshot = { ...submitted(), profile: "heavy", plan: "1. Read. 2. Write.", finishSummary: "Wrote the memo.", reportedIssues: ["1 finish attempt failed the host checks before the final one passed."],
      entailment: { counts: { supported: 3, partial: 1, unsupported: 0, contradicted: 0, not_judged: 0 }, entailmentCalls: 4, truncated: false, claims: [{ id: "C1", verdict: "supported" }, { id: "C2", verdict: "partial", reason: "weaker form" }] },
      events: [{ sequence: 1, type: "tool_started", summary: "Executing an admitted action.", detail: "execute: python3 compute.py" }] };
    const { api } = fixture([judged]);
    render(<GeneralTaskWorkspace api={api} />);
    expect(await screen.findByRole("heading", { name: "Submitted with reported issues" })).toBeVisible();
    expect(screen.getByText("1 finish attempt failed the host checks before the final one passed.")).toBeVisible();
    expect(screen.getByRole("region", { name: "What the agent did" })).toHaveTextContent("Untrusted");
    expect(screen.getByText("1. Read. 2. Write.")).toBeVisible(); expect(screen.getByText("Wrote the memo.")).toBeVisible();
    expect(screen.getByRole("region", { name: "Claim judgements" })).toHaveTextContent("C2 · partial · judge says: “weaker form”");
    expect(screen.getByText(/Monospace action lines are the agent's own tool-call text/u)).toHaveTextContent("Untrusted");
    expect(screen.getByText("Model profile: heavy")).toBeVisible();
    // Progress details are collapsed by default; the action line is present and labelled untrusted.
    expect(screen.getByText("execute: python3 compute.py")).toBeInTheDocument(); expect(screen.getByText("execute: python3 compute.py")).toHaveAttribute("title", expect.stringContaining("Untrusted"));
  });
  it("treats a pending new-task request as one-shot: it opens the form over a saved task and is acknowledged", async () => {
    const { api } = fixture([submitted()]); const handled = vi.fn();
    render(<GeneralTaskWorkspace api={api} newTaskRequest={1} onNewTaskRequestHandled={handled} />);
    expect(await screen.findByRole("form", { name: "New general task" })).toBeVisible(); expect(handled).toHaveBeenCalledOnce();
    // Plain navigation (no request) still opens on the latest saved task.
    render(<GeneralTaskWorkspace api={fixture([submitted()]).api} />);
    expect(await screen.findByRole("article", { name: "Selected general task" })).toBeVisible();
  });
  it("hides every legacy entry point with Labs off, including saved investigator sessions", async () => {
    const user = userEvent.setup(), { api } = fixture(); const legacyCreate = vi.fn();
    const legacy = { id: "s-legacy", title: "Old investigation", status: "completed", updatedAt: new Date().toISOString(), workspaceRoot: "/tmp/repo" };
    const shell = { ...api, listSessions: vi.fn().mockResolvedValue([legacy]), getSession: vi.fn().mockRejectedValue(new Error("gone")), subscribeSessionEvents: vi.fn().mockReturnValue(() => undefined), createSession: legacyCreate,
      getReviewAvailability: vi.fn().mockResolvedValue({ local: { enabled: false, label: "Local model", reason: "x", declaredTokenFeeMicrousd: 0, costAccountingSummary: "", evidenceTransportSummary: "" }, hybrid: { enabled: false, reason: "", separatelyConfiguredPaidProviderReachable: false, reachabilitySummary: "", consent: "none" } }) };
    Object.defineProperty(window, "soar", { configurable: true, value: shell });
    const view = render(<App />);
    expect(await screen.findByRole("form", { name: "New general task" })).toBeVisible();
    await new Promise(resolve => setTimeout(resolve, 20));
    expect(screen.queryByText("Old investigation")).toBeNull(); expect(screen.queryByRole("form", { name: "New task" })).toBeNull(); expect(legacyCreate).not.toHaveBeenCalled();
    view.unmount();
    // Labs on: the saved session is listed and opens the legacy surface.
    api.getGeneralTaskAvailability.mockResolvedValue({ ...ready, labs: true });
    Object.defineProperty(window, "soar", { configurable: true, value: { ...shell, getGeneralTaskAvailability: api.getGeneralTaskAvailability } });
    render(<App />);
    await user.click(await screen.findByText("Old investigation"));
    expect(screen.queryByRole("form", { name: "New general task" })).toBeNull();
  });
  it("records the owner's verdict on a submitted task with the exact payload and no free text, then offers the receipt", async () => {
    const user = userEvent.setup(), { api } = fixture([submitted()]);
    const recorded = submitted({ revision: 5, verdict: { decision: "accept", ownerMinutes: 8, interventions: 1, exportedThroughApp: true, recordedAt: 1700000000000 } });
    api.recordGeneralTaskVerdict.mockResolvedValue(recorded);
    render(<GeneralTaskWorkspace api={api} />);
    const section = await screen.findByRole("region", { name: "Owner verdict" });
    expect(within(section).queryByRole("textbox")).not.toBeInTheDocument();
    const submit = within(section).getByRole("button", { name: "Record verdict" }); expect(submit).toBeDisabled();
    await user.click(within(section).getByRole("radio", { name: "Accept" }));
    await user.type(within(section).getByRole("spinbutton", { name: "Your minutes on this job" }), "8");
    expect(submit).toBeDisabled();
    await user.type(within(section).getByRole("spinbutton", { name: "Manual interventions" }), "1");
    expect(submit).toBeEnabled();
    await user.click(within(section).getByRole("checkbox", { name: /exported the deliverable through the app/u }));
    await user.click(submit);
    expect(api.recordGeneralTaskVerdict).toHaveBeenCalledExactlyOnceWith({ id, decision: "accept", ownerMinutes: 8, interventions: 1, exportedThroughApp: true });
    expect(await screen.findByText("Verdict recorded. Export the verdict receipt to write its registry row.")).toBeVisible();
    const shown = screen.getByRole("region", { name: "Owner verdict" });
    expect(shown).toHaveTextContent("Accepted"); expect(shown).toHaveTextContent("Exported through the app: yes");
    expect(within(shown).queryByRole("button", { name: "Record verdict" })).not.toBeInTheDocument();
    expect(screen.getByText(/has not been independently evaluated for correctness/u)).toBeVisible();
    await user.click(within(shown).getByRole("button", { name: "Export verdict receipt" }));
    expect(api.exportGeneralTaskVerdictReceipt).toHaveBeenCalledExactlyOnceWith(id);
    expect(await screen.findByText("Verdict receipt exported.")).toBeVisible();
    expect(api.startGeneralTask).not.toHaveBeenCalled(); expect(api.resumeGeneralTask).not.toHaveBeenCalled(); expect(api.createGeneralTask).not.toHaveBeenCalled();
  });
  it("reports a refused verdict without host details and keeps the form", async () => {
    const user = userEvent.setup(), { api } = fixture([submitted()]); api.recordGeneralTaskVerdict.mockRejectedValue(new Error("general_task_verdict_recorded private diagnostic"));
    render(<GeneralTaskWorkspace api={api} />);
    const section = await screen.findByRole("region", { name: "Owner verdict" });
    await user.click(within(section).getByRole("radio", { name: "Reject" }));
    await user.type(within(section).getByRole("spinbutton", { name: "Your minutes on this job" }), "3");
    await user.type(within(section).getByRole("spinbutton", { name: "Manual interventions" }), "0");
    await user.click(within(section).getByRole("button", { name: "Record verdict" }));
    expect(api.recordGeneralTaskVerdict).toHaveBeenCalledExactlyOnceWith({ id, decision: "reject", ownerMinutes: 3, interventions: 0, exportedThroughApp: false });
    expect(await screen.findByRole("alert")).toHaveTextContent("The verdict could not be recorded");
    expect(screen.queryByText(/private diagnostic/u)).not.toBeInTheDocument();
    expect(within(screen.getByRole("region", { name: "Owner verdict" })).getByRole("button", { name: "Record verdict" })).toBeInTheDocument();
  });
  it.each([task({ status: "incomplete", artifacts: [artifact] }), task({ status: "cancelled" }), task({ status: "paused", canResume: true }), task({ status: "running", cleanupConfirmed: false })])(
    "shows no verdict section for a task that did not submit (%j)", async value => {
      const { api } = fixture([value]); render(<GeneralTaskWorkspace api={api} />);
      await screen.findByRole("article", { name: "Selected general task" });
      expect(screen.queryByRole("region", { name: "Owner verdict" })).not.toBeInTheDocument();
    });
  it("shows a held cloud check's failing units as untrusted text, keeps export closed until the override, and opens the held run's verdict", async () => {
    const user = userEvent.setup(), bundle = { manifestSha256: "c".repeat(64), fileCount: 1, totalBytes: artifact.bytes };
    const check = { model: "fixture-checker", state: "held_unsupported" as const, calls: 2, settledMicrousd: 6000, reservedMicrousd: 0, failingCount: 3, exportMode: "ask" as const, verdictOpen: true,
      failing: [{ unit: "U2", file: "output/report.md", text: "Revenue rose 40 percent.", kind: "number", status: "unsupported" as const, reason: "<b>No source gives 40.</b>", rewrite: "Revenue rose." }] };
    const held = submitted({ status: "incomplete", reason: "held", bundle, cloudCheck: check });
    const { api } = fixture([held]);
    api.overrideGeneralTaskCloudCheck.mockResolvedValue({ ...held, revision: 5, cloudCheck: { ...check, exportMode: "override", override: { recordedAt: "2026-12-06T10:00:00.000Z", failingUnits: 3 } } });
    render(<GeneralTaskWorkspace api={api} />);
    const section = await screen.findByRole("region", { name: "Cloud check" });
    // The task says what its check sends, and to which model.
    expect(screen.getByText(/once a deliverable passes the host's checks/u)).toHaveTextContent("goes to fixture-checker, a cloud model");
    expect(section).toHaveTextContent("Held: unsupported statements remain"); expect(section).toHaveTextContent("2 of 3"); expect(section).toHaveTextContent("USD 0.0060");
    expect(section).toHaveTextContent("3 failing units, the first 1 shown"); expect(section).toHaveTextContent("untrusted");
    expect(within(section).getByText("Revenue rose 40 percent.")).toBeVisible();
    // The checker's reason is literal text: no markup reaches the page.
    expect(within(section).getByText("<b>No source gives 40.</b>", { exact: false })).toBeVisible(); expect(section.querySelector("b")).toBeNull();
    const panel = screen.getByRole("region", { name: "Task artifacts" });
    expect(within(panel).getByRole("button", { name: "Export output/report.md" })).toBeDisabled();
    expect(within(panel).getByRole("button", { name: "Export all as ZIP" })).toBeDisabled();
    expect(within(panel).getByRole("button", { name: "Preview output/report.md" })).toBeEnabled();
    expect(screen.getByRole("region", { name: "Owner verdict" })).toBeInTheDocument();
    await user.click(within(section).getByRole("button", { name: "Export as it is" }));
    expect(api.overrideGeneralTaskCloudCheck).toHaveBeenCalledExactlyOnceWith(id);
    expect(await screen.findByText(/these files may now be exported as they are/u)).toBeVisible();
    expect(within(screen.getByRole("region", { name: "Cloud check" })).queryByRole("button", { name: "Export as it is" })).not.toBeInTheDocument();
    await user.click(within(screen.getByRole("region", { name: "Task artifacts" })).getByRole("button", { name: "Export output/report.md" }));
    expect(api.exportGeneralTaskArtifact).toHaveBeenCalledExactlyOnceWith({ id, path: artifact.path, sha256: artifact.sha256 });
  });
  it("offers a passed check's files for export, and reports a refused override without the host's details", async () => {
    const user = userEvent.setup(), passed = submitted({ cloudCheck: { model: "fixture-checker", state: "passed", calls: 1, settledMicrousd: 3000, reservedMicrousd: 0, failing: [], failingCount: 0, exportMode: "checked", verdictOpen: false } });
    const first = fixture([passed]); const view = render(<GeneralTaskWorkspace api={first.api} />);
    const section = await screen.findByRole("region", { name: "Cloud check" });
    expect(section).toHaveTextContent("Export offers exactly the files that passed."); expect(within(section).queryByRole("button")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Export output/report.md" })).toBeEnabled();
    view.unmount();
    const unchecked = submitted({ status: "incomplete", cloudCheck: { model: "fixture-checker", state: "not_checked", calls: 0, settledMicrousd: 0, reservedMicrousd: 0, failing: [], failingCount: 0, exportMode: "ask", verdictOpen: false,
      note: "No deliverable has reached the check: the run has not yet passed the host's checks." } });
    const { api } = fixture([unchecked]); api.overrideGeneralTaskCloudCheck.mockRejectedValue(new Error("general_task_cloud_check_override_denied private diagnostic"));
    render(<GeneralTaskWorkspace api={api} />);
    expect(await screen.findByText(/No deliverable has reached the check/u)).toBeVisible();
    expect(screen.queryByRole("region", { name: "Owner verdict" })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Export as it is" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("The override could not be recorded");
    expect(screen.queryByText(/private diagnostic/u)).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Export output/report.md" })).toBeDisabled();
  });
  it("says before a task is created what the cloud check sends and to which model, in the notice and the declaration, and never for a review", async () => {
    const checked: GeneralTaskAvailability = { ...ready, cloudCheck: { available: true, reason: "New tasks other than a document review are checked by a cloud model before they complete.", model: "fixture-checker" } };
    const first = fixture([], checked); const view = render(<GeneralTaskWorkspace api={first.api} />);
    await screen.findByText("Ready for a general task");
    const notice = screen.getByText(/The cloud check is on for this task/u);
    expect(notice).toHaveTextContent("goes to fixture-checker, a cloud model, through the check's prepaid account");
    expect(screen.getByRole("checkbox", { name: /only public or synthetic material/u })).toHaveAccessibleName(expect.stringContaining("go to fixture-checker, a cloud model, for the check"));
    view.unmount();
    // A profile that is set but unusable says why new tasks are refused, and the declaration names no cloud model.
    const refused = fixture([], { ...ready, cloudCheck: { available: false, reason: "The cloud check's profile is incomplete or invalid." } });
    const second = render(<GeneralTaskWorkspace api={refused.api} />);
    expect(await screen.findByText("The cloud check's profile is incomplete or invalid.")).toBeVisible();
    expect(screen.queryByText(/The cloud check is on/u)).not.toBeInTheDocument();
    expect(screen.getByRole("checkbox", { name: /only public or synthetic material/u })).not.toHaveAccessibleName(expect.stringContaining("cloud model"));
    second.unmount();
    // Without the profile nothing about the check is shown.
    const third = render(<GeneralTaskWorkspace api={fixture().api} />);
    await screen.findByText("Ready for a general task");
    expect(screen.queryByText(/cloud check/iu)).not.toBeInTheDocument();
    third.unmount();
    // A document review never takes the check, so ticking one removes the notice.
    const user = userEvent.setup(), reviewing = fixture([], { ...reviewReady, cloudCheck: checked.cloudCheck });
    render(<GeneralTaskWorkspace api={reviewing.api} />);
    expect(await screen.findByText(/The cloud check is on for this task/u)).toBeVisible();
    await user.click(await screen.findByRole("checkbox", { name: reviewOption }));
    expect(screen.queryByText(/The cloud check is on for this task/u)).not.toBeInTheDocument();
  });
  it("hides the verdict section when the bridge lacks the verdict method, keeping the rest of the workspace", async () => {
    const { recordGeneralTaskVerdict: _record, exportGeneralTaskVerdictReceipt: _export, ...partial } = fixture([submitted()]).api;
    render(<GeneralTaskWorkspace api={partial as unknown as SoarGeneralTaskApi} />);
    await screen.findByRole("article", { name: "Selected general task" });
    expect(screen.queryByRole("region", { name: "Owner verdict" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Export output/report.md" })).toBeEnabled();
    expect(screen.getByText(/has not been independently evaluated for correctness/u)).toBeVisible();
  });
  it("unsubscribes and ignores a history response after unmount", async () => {
    const pending = deferred<GeneralTaskSnapshot[]>(), { api, unsubscribe } = fixture(); api.listGeneralTasks.mockReturnValue(pending.promise);
    const view = render(<GeneralTaskWorkspace api={api} />); view.unmount(); await act(async () => pending.resolve([submitted()])); expect(unsubscribe).toHaveBeenCalledOnce();
  });
  it("opens on the general task by default, keeps ⌘N there, and shows the legacy tracks only with Labs on", async () => {
    const user = userEvent.setup(), { api } = fixture(); const legacyCreate = vi.fn();
    const shell = { ...api, listSessions: vi.fn().mockResolvedValue([]), subscribeSessionEvents: vi.fn().mockReturnValue(() => undefined), createSession: legacyCreate,
      getReviewAvailability: vi.fn().mockResolvedValue({ local: { enabled: false, label: "Local model", reason: "x", declaredTokenFeeMicrousd: 0, costAccountingSummary: "", evidenceTransportSummary: "" }, hybrid: { enabled: false, reason: "", separatelyConfiguredPaidProviderReachable: false, reachabilitySummary: "", consent: "none" } }) };
    Object.defineProperty(window, "soar", { configurable: true, value: shell });
    render(<App />);
    expect(await screen.findByRole("form", { name: "New general task" })).toBeVisible();
    expect(screen.queryByTestId("review-current-changes")).toBeNull(); expect(screen.queryByTestId("coding-task-entry")).toBeNull(); expect(screen.queryByTestId("legacy-task-entry")).toBeNull();
    await user.keyboard("{Meta>}n{/Meta}");
    expect(screen.getByRole("form", { name: "New general task" })).toBeVisible(); expect(legacyCreate).not.toHaveBeenCalled();
    // Labs on: the legacy entries return and the legacy "New task" opens the investigator composer.
    api.getGeneralTaskAvailability.mockResolvedValue({ ...ready, labs: true });
    Object.defineProperty(window, "soar", { configurable: true, value: { ...shell, getGeneralTaskAvailability: api.getGeneralTaskAvailability } });
    render(<App />);
    expect(await screen.findByTestId("review-current-changes")).toBeVisible();
    await user.click(screen.getByTestId("legacy-task-entry")); expect(screen.getByRole("form", { name: "New task" })).toBeVisible();
  });
});

// Backlog item 13a, part 3: local research in the task view.
const researchReady: GeneralTaskAvailability = { ...ready, research: { available: true, reason: "Local research (beta) reads your text files with the adopted serving card, on the local model only.",
  card: { date: "2026-11-17", sha256: "a".repeat(64) } } };
const researchOption = /Local research first \(beta\)/u, attestation = /only public or synthetic material/u;
function research(overrides: Partial<GeneralTaskResearch> = {}): GeneralTaskResearch {
  return { route: "local_beta", card: { date: "2026-11-17", sha256: "a".repeat(64) }, stage: "transferred", stages: [], requests: 0, ...overrides };
}

describe("local research in the task view (backlog item 13a, part 3)", () => {
  it("offers local research only when the host reports it, and shows why it is off", async () => {
    const plain = fixture(), first = render(<GeneralTaskWorkspace api={plain.api} />);
    await screen.findByText("Ready for a general task");
    expect(screen.queryByRole("checkbox", { name: researchOption })).toBeNull();
    first.unmount();
    const off = fixture([], { ...ready, research: { available: false, code: "serving_card_pin_drift", reason: "Local research (beta) is off: the serving card was refused (serving_card_pin_drift)." } });
    render(<GeneralTaskWorkspace api={off.api} />);
    expect(await screen.findByRole("checkbox", { name: researchOption })).toBeDisabled();
    expect(screen.getByText(/the serving card was refused \(serving_card_pin_drift\)/u)).toBeVisible();
  });

  it("creates a research task on the heavy profile, local only and without URLs, from at least one file and a document deliverable", async () => {
    const user = userEvent.setup(), { api } = fixture([], { ...researchReady, profiles: ["standard", "heavy"], consultation: { available: true, reason: "Configured", model: "test-consultant" } });
    render(<GeneralTaskWorkspace api={api} />);
    await screen.findByText("Ready for a general task");
    await user.type(screen.getByRole("textbox", { name: "Task goal" }), "Summarize the notes");
    await user.selectOptions(screen.getByRole("combobox", { name: "Consultation mode" }), "ask_before_consulting");
    await user.type(screen.getByRole("textbox", { name: "Public source URLs (optional)" }), "https://example.org/a");
    await user.click(screen.getByRole("checkbox", { name: researchOption }));
    expect(screen.getByRole("combobox", { name: "Consultation mode" })).toHaveValue("local_only");
    expect(screen.getByRole("combobox", { name: "Consultation mode" })).toBeDisabled();
    expect(screen.getByRole("textbox", { name: "Public source URLs (optional)" })).toHaveValue("");
    expect(screen.getByRole("textbox", { name: "Public source URLs (optional)" })).toBeDisabled();
    expect(screen.getByRole("combobox", { name: "Model profile" })).toHaveValue("heavy");
    expect(screen.getByRole("combobox", { name: "Model profile" })).toBeDisabled();
    expect(screen.getByText(/Pausing or quitting while the research stage runs ends the task/u)).toBeVisible();
    // No input file yet: the task cannot be created.
    await user.click(screen.getByRole("checkbox", { name: attestation }));
    expect(screen.getByRole("button", { name: "Create and start task" })).toBeDisabled();
    await user.click(screen.getByRole("button", { name: "Choose files" }));
    await user.click(screen.getByRole("checkbox", { name: attestation }));
    expect(screen.getByRole("button", { name: "Create and start task" })).toBeEnabled();
    // A deliverable the claims check cannot read is refused here too.
    const output = screen.getByRole("textbox", { name: "Output filename" });
    await user.clear(output); await user.type(output, "deck.pptx"); await user.click(screen.getByRole("checkbox", { name: attestation }));
    expect(screen.getByRole("button", { name: "Create and start task" })).toBeDisabled();
    await user.clear(output); await user.type(output, "report.md"); await user.click(screen.getByRole("checkbox", { name: attestation }));
    await user.click(screen.getByRole("button", { name: "Create and start task" }));
    expect(api.createGeneralTask).toHaveBeenCalledWith({ goal: "Summarize the notes", outputName: "report.md", publicOrSynthetic: true, inputSelectionId: selectedFiles.id, research: "local_beta" });
  });

  it("shows the route, the card and the stage in a badge, with the gap state kept for the protocol's revision", async () => {
    const cases: [Partial<GeneralTaskResearch>, string][] = [[{ stage: "not_started" }, "not started"], [{ stage: "running" }, "reading the sources"],
      [{ stage: "transferred" }, "packet ready"], [{ stage: "transferred", gap: { chunks: 1 } }, "packet ready, with a disclosed gap (1 passage not resolved)"],
      [{ stage: "transferred", gap: { chunks: 2 } }, "packet ready, with a disclosed gap (2 passages not resolved)"],
      [{ stage: "stopped" }, "stopped before the writer"]];
    for (const [overrides, words] of cases) {
      const { api } = fixture([task({ profile: "heavy", research: research(overrides) })]), view = render(<GeneralTaskWorkspace api={api} />);
      expect(await screen.findByLabelText("Research route")).toHaveTextContent(new RegExp(`^Local research \\(beta\\) · serving card of 2026-11-17 · ${words.replace(/[()]/gu, "\\$&")}$`, "u"));
      view.unmount();
    }
  });

  it("lists each stage's own counts, and warns while the stage runs that a pause ends the task", async () => {
    const stages: GeneralTaskResearchStage[] = [{ stage: "index", calls: 1 }, { stage: "plan", calls: 2, truncatedReplies: 2, fallback: "host_plan" },
      { stage: "extract", calls: 9, chunksPlanned: 7, chunksComplete: 6, repairCalls: 3, secondRepairCalls: 1, secondRepairsComplete: 1, heldChunks: 7, heldKeptUnrepaired: 6, declaredGaps: 1,
        quotesVerified: 240, quotesInPacket: 120, quotesLeftByCap: 120, quotesLeftByPresentation: 4, questionsTrimmed: 2, conflictsNoted: 3, conflictsInPacket: 1 },
      { stage: "synthesise", calls: 2, fallback: "skeleton" }];
    const { api } = fixture([task({ status: "running", profile: "heavy", research: research({ stage: "running", stages, requests: 14 }) })]);
    render(<GeneralTaskWorkspace api={api} />);
    const section = await screen.findByRole("region", { name: "Research stage" });
    expect(within(section).getAllByRole("listitem").map(item => item.textContent)).toEqual(["Index: 1 call.",
      "Plan: 2 attempts, 2 cut at the output limit; none was accepted, so the host's plan was used.",
      "Extraction: 6 of 7 source passages resolved; 3 repairs (1 second, 1 completing their passage); 1 passage not resolved after its repairs, disclosed with the packet.",
      "6 of 7 passages held for a repair kept their first reading: the budget had no room for the optional repair.",
      "Evidence packet: 120 of 240 verified quotes kept; 120 left out at the packet's caps (4 by the presentation guard); 2 questions left without a quote in the packet.",
      "Conflicts: 1 of 3 noted conflicts in the packet.", "Synthesis: 2 attempts; none was accepted, so the writer gets the evidence skeleton."]);
    expect(section).toHaveTextContent("14 research requests to the local model, counted apart from the model attempts.");
    expect(screen.getByText(/Pausing now ends this task: a research stage in progress cannot resume/u)).toBeVisible();
    expect(within(screen.getByRole("complementary", { name: "Saved general tasks" })).getByText(/· local research$/u)).toBeVisible();
  });

  it("does not warn once the writer has the packet, and leaves out every count the stage did not record", async () => {
    const { api } = fixture([task({ status: "running", profile: "heavy", research: research({ stages: [{ stage: "extract", calls: 2, chunksPlanned: 2, chunksComplete: 2 }], requests: 1 }) })]);
    render(<GeneralTaskWorkspace api={api} />);
    const section = await screen.findByRole("region", { name: "Research stage" });
    expect(within(section).getAllByRole("listitem").map(item => item.textContent)).toEqual(["Extraction: 2 of 2 source passages resolved."]);
    expect(section).toHaveTextContent("1 research request to the local model");
    expect(screen.queryByText(/Pausing now ends this task/u)).toBeNull();
  });

  // #172's counts: the held line says how many held passages kept their first reading, and claims the budget only when one did.
  it("says how the held passages ended, whether or not one kept its first reading, and leaves out a gap of none", async () => {
    const cases: [Partial<GeneralTaskResearchStage>, string[]][] = [
      [{ heldChunks: 1, heldKeptUnrepaired: 1 }, ["1 of 1 passage held for a repair kept its first reading: the budget had no room for the optional repair."]],
      [{ heldChunks: 2, heldKeptUnrepaired: 0 }, ["2 passages held for a repair; each got its optional repair."]],
      [{ heldChunks: 1, heldKeptUnrepaired: 0 }, ["1 passage held for a repair; it got its optional repair."]],
      [{ heldChunks: 0, heldKeptUnrepaired: 0, declaredGaps: 0 }, []],
      [{ declaredGaps: 2 }, []]];
    for (const [counts, held] of cases) {
      const { api } = fixture([task({ status: "submitted", profile: "heavy", research: research({ stages: [{ stage: "extract", calls: 4, chunksPlanned: 4, chunksComplete: 4, ...counts }] }) })]);
      const view = render(<GeneralTaskWorkspace api={api} />);
      const lines = within(await screen.findByRole("region", { name: "Research stage" })).getAllByRole("listitem").map(item => item.textContent);
      expect(lines).toEqual([`Extraction: 4 of 4 source passages resolved${counts.declaredGaps ? `; ${counts.declaredGaps} passages not resolved after their repairs, disclosed with the packet` : ""}.`, ...held]);
      view.unmount();
    }
  });

  // The coordinating session's check: a passage read and declared unresolved is never worded as unread, in the badge, the lines or the stop.
  it("never words a passage that was read and left unresolved as unread: a packet with a gap and held passages, and a stage stopped unresolved", async () => {
    const stop = "The research stage could not resolve every source passage, even after its repairs, so nothing was handed to the writer. This task cannot resume; its research section shows how many passages were resolved.";
    const cases: [Partial<GeneralTaskSnapshot>, string, string[]][] = [
      [{ status: "submitted", research: research({ stage: "transferred", gap: { chunks: 1, source: "input/02-beta.md", questions: 1 },
        stages: [{ stage: "extract", calls: 9, chunksPlanned: 7, chunksComplete: 6, repairCalls: 3, heldChunks: 2, heldKeptUnrepaired: 1, declaredGaps: 1 }] }) },
        "packet ready, with a disclosed gap (1 passage not resolved)",
        ["Extraction: 6 of 7 source passages resolved; 3 repairs; 1 passage not resolved after its repairs, disclosed with the packet.",
          "1 of 2 passages held for a repair kept its first reading: the budget had no room for the optional repair."]],
      [{ status: "incomplete", reason: stop, research: research({ stage: "stopped", stages: [{ stage: "extract", calls: 4, chunksPlanned: 2, chunksComplete: 0, repairCalls: 2 }] }) },
        "stopped before the writer", ["Extraction: 0 of 2 source passages resolved; 2 repairs."]]];
    for (const [overrides, badge, lines] of cases) {
      const { api } = fixture([task({ profile: "heavy", ...overrides })]), view = render(<GeneralTaskWorkspace api={api} />);
      const article = await screen.findByRole("article", { name: "Selected general task" });
      expect(within(article).getByLabelText("Research route")).toHaveTextContent(new RegExp(`· ${badge.replace(/[()]/gu, "\\$&")}$`, "u"));
      expect(within(within(article).getByRole("region", { name: "Research stage" })).getAllByRole("listitem").map(item => item.textContent)).toEqual(lines);
      expect(article.textContent).not.toMatch(/\bnot read\b|\bunread\b|\bpassages? read\b|could not read/iu);
      view.unmount();
    }
  });

  it("names a disclosed gap's source and questions as not resolved, as the writer is told to state it, and never as no evidence", async () => {
    const words = "Disclosed gap: a passage of input/02-beta.md was not resolved after its repairs, for 2 research questions. The writer was told to state it as an unresolved limitation of this reading.";
    const cases: [GeneralTaskResearch["gap"], string | null][] = [[{ chunks: 1, source: "input/02-beta.md", questions: 2 }, words],
      [{ chunks: 1, source: "input/02-beta.md", questions: 1 }, words.replace("2 research questions", "1 research question")],
      [{ chunks: 1, source: "input/02-beta.md" }, words.replace(", for 2 research questions", "")], [{ chunks: 1 }, null], [undefined, null]];
    for (const [gap, line] of cases) {
      const { api } = fixture([task({ status: "running", profile: "heavy", research: research({ ...(gap ? { gap } : {}), stages: [{ stage: "extract", calls: 2, chunksPlanned: 2, chunksComplete: 1, declaredGaps: 1 }] }) })]);
      const view = render(<GeneralTaskWorkspace api={api} />);
      const section = await screen.findByRole("region", { name: "Research stage" });
      if (line) expect(within(section).getByText(line)).toBeVisible(); else expect(within(section).queryByText(/^Disclosed gap/u)).toBeNull();
      expect(section).not.toHaveTextContent(/no evidence/iu);
      view.unmount();
    }
  });

  // #168's review: a stopped row keeps the passage count it was created with (0 for the extraction), so it shows the calls that settled.
  it("shows a stopped row's settled calls, never its passage count, and no count a row does not hold", async () => {
    const stages: GeneralTaskResearchStage[] = [{ stage: "index", calls: 0, denied: true }, { stage: "plan", calls: 1, denied: true },
      { stage: "extract", calls: 3, truncatedReplies: 1, denied: true, chunksPlanned: 4, chunksComplete: 0, repairCalls: 2, secondRepairCalls: 1, secondRepairsComplete: 0,
        heldChunks: 2, heldKeptUnrepaired: 0, quotesVerified: 0, quotesInPacket: 0, conflictsNoted: 1, conflictsInPacket: 0 },
      { stage: "synthesise", calls: 2, denied: true }];
    const stopped = fixture([task({ status: "incomplete", profile: "heavy", research: research({ stage: "stopped", stages, requests: 9 }) })]), view = render(<GeneralTaskWorkspace api={stopped.api} />);
    const section = await screen.findByRole("region", { name: "Research stage" });
    expect(within(section).getAllByRole("listitem").map(item => item.textContent)).toEqual(["Index: stopped before any call was answered.", "Plan: stopped after 1 attempt.",
      "Extraction: stopped after 3 calls, 1 cut at the output limit; 2 repairs (1 second, 0 completing their passage).", "Synthesis: stopped after 2 attempts."]);
    view.unmount();
    // A row that did not stop, missing the counts that would complete a sentence, shows its calls and leaves those sentences out.
    const partial = fixture([task({ status: "incomplete", profile: "heavy", research: research({ stage: "stopped", requests: 4,
      stages: [{ stage: "extract", calls: 4, chunksPlanned: 4, repairCalls: 1, secondRepairCalls: 1, conflictsNoted: 2, quotesVerified: 3 }] }) })]);
    render(<GeneralTaskWorkspace api={partial.api} />);
    expect(within(await screen.findByRole("region", { name: "Research stage" })).getAllByRole("listitem").map(item => item.textContent)).toEqual(["Extraction: 4 calls; 1 repair (1 second)."]);
  });

  it("gives the form back when the option is unticked, and then sends a plain task", async () => {
    const user = userEvent.setup(), { api } = fixture([], { ...researchReady, profiles: ["standard", "heavy"], consultation: { available: true, reason: "Configured", model: "test-consultant" } });
    render(<GeneralTaskWorkspace api={api} />);
    await screen.findByText("Ready for a general task");
    await user.type(screen.getByRole("textbox", { name: "Task goal" }), "Summarize the notes");
    const option = screen.getByRole("checkbox", { name: researchOption });
    await user.click(option); expect(option).toBeChecked();
    await user.click(option); expect(option).not.toBeChecked();
    expect(screen.getByRole("combobox", { name: "Consultation mode" })).toBeEnabled();
    expect(screen.getByRole("combobox", { name: "Model profile" })).toBeEnabled();
    expect(screen.getByRole("combobox", { name: "Model profile" })).toHaveValue("");
    expect(screen.getByRole("textbox", { name: "Public source URLs (optional)" })).toBeEnabled();
    expect(screen.queryByText(/Pausing or quitting while the research stage runs ends the task/u)).toBeNull();
    // A plain task needs no input file and writes any deliverable.
    await user.selectOptions(screen.getByRole("combobox", { name: "Model profile" }), "standard");
    const output = screen.getByRole("textbox", { name: "Output filename" });
    await user.clear(output); await user.type(output, "deck.pptx");
    await user.click(screen.getByRole("checkbox", { name: attestation }));
    await user.click(screen.getByRole("button", { name: "Create and start task" }));
    expect(api.createGeneralTask).toHaveBeenCalledWith({ goal: "Summarize the notes", outputName: "deck.pptx", publicOrSynthetic: true, profile: "standard" });
  });

  it("frees the form when a later availability check withdraws the option, refused or absent, and sends a plain task", async () => {
    const refused: GeneralTaskAvailability = { ...ready, profiles: ["standard", "heavy"], research: { available: false, code: "serving_card_pin_drift", reason: "Local research (beta) is off: the serving card was refused (serving_card_pin_drift)." } };
    for (const later of [refused, { ...ready, profiles: ["standard", "heavy"] }, "failed"] as const) {
      const user = userEvent.setup(), { api } = fixture([], { ...researchReady, profiles: ["standard", "heavy"] });
      const view = render(<GeneralTaskWorkspace api={api} />);
      await screen.findByText("Ready for a general task");
      await user.type(screen.getByRole("textbox", { name: "Task goal" }), "Summarize the notes");
      await user.click(screen.getByRole("checkbox", { name: researchOption }));
      expect(screen.getByRole("textbox", { name: "Public source URLs (optional)" })).toBeDisabled();
      if (later === "failed") api.getGeneralTaskAvailability.mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce({ ...researchReady, profiles: ["standard", "heavy"] });
      else api.getGeneralTaskAvailability.mockResolvedValue(later);
      await user.click(screen.getByRole("button", { name: "Check availability again" }));
      if (later === "failed") {
        // A failed check leaves no availability; the next check that offers research again does not tick the box by itself.
        await screen.findByText("Task availability could not be checked. Try checking again.");
        await user.click(screen.getByRole("button", { name: "Check availability again" }));
        await screen.findByText("Ready for a general task");
        expect(screen.getByRole("checkbox", { name: researchOption })).not.toBeChecked();
      } else {
        await waitFor(() => expect(screen.getByRole("textbox", { name: "Public source URLs (optional)" })).toBeEnabled());
        if (later === refused) { expect(screen.getByRole("checkbox", { name: researchOption })).not.toBeChecked(); expect(screen.getByRole("checkbox", { name: researchOption })).toBeDisabled(); }
        else expect(screen.queryByRole("checkbox", { name: researchOption })).toBeNull();
        // A check that offers it again does not tick the box by itself.
        api.getGeneralTaskAvailability.mockResolvedValue({ ...researchReady, profiles: ["standard", "heavy"] });
        await user.click(screen.getByRole("button", { name: "Check availability again" }));
        await waitFor(() => expect(screen.getByRole("checkbox", { name: researchOption })).toBeEnabled());
        expect(screen.getByRole("checkbox", { name: researchOption })).not.toBeChecked();
      }
      expect(screen.getByRole("textbox", { name: "Public source URLs (optional)" })).toBeEnabled();
      expect(screen.getByRole("combobox", { name: "Consultation mode" })).toBeEnabled();
      expect(screen.getByRole("combobox", { name: "Model profile" })).toBeEnabled();
      await user.click(screen.getByRole("checkbox", { name: attestation }));
      await user.click(screen.getByRole("button", { name: "Create and start task" }));
      expect(api.createGeneralTask).toHaveBeenCalledWith({ goal: "Summarize the notes", outputName: "report.md", publicOrSynthetic: true });
      view.unmount();
    }
  });
});

// Backlog item 13b, part 3: the document review in the view.
const reviewReady: GeneralTaskAvailability = { ...ready, publicOrSyntheticOnly: false, review: { available: true,
  reason: "Document review (beta) sends the .docx, with any other file you add, in full, to your own model endpoint at 192.0.2.10:8000 over plain HTTP, and to nothing else." } };
const reviewOption = /Review one document \(beta\)/u;
const reviewFiles: GeneralTaskInputSelection = { id: "00000000-0000-4000-8000-000000000105", files: [
  { name: "notes.md", path: "input/01-notes.md", bytes: 12, sha256: "c".repeat(64) }, { name: "contract.docx", path: "input/02-contract.docx", bytes: 2048, sha256: "d".repeat(64) }] };
const twoDocuments: GeneralTaskInputSelection = { id: "00000000-0000-4000-8000-000000000106", files: [
  { name: "a.docx", path: "input/01-a.docx", bytes: 10, sha256: "e".repeat(64) }, { name: "b.DOCX", path: "input/02-b.DOCX", bytes: 10, sha256: "f".repeat(64) }] };
const reviewRoute = { route: "local_beta", transport: "owner_waived" } as const;
const sixSaved = GENERAL_TASK_REVIEW_DELIVERABLES.map((item, i) => ({ path: item.path, bytes: 100 + i, sha256: "abcdef"[i]!.repeat(64) }));

describe("document review in the task view (backlog item 13b, part 3)", () => {
  it("offers the review only when the host reports it, and shows where the document goes", async () => {
    const plain = fixture(), first = render(<GeneralTaskWorkspace api={plain.api} />);
    await screen.findByText("Ready for a general task");
    expect(screen.queryByRole("checkbox", { name: reviewOption })).toBeNull();
    first.unmount();
    render(<GeneralTaskWorkspace api={fixture([], reviewReady).api} />);
    expect(await screen.findByRole("checkbox", { name: reviewOption })).toBeEnabled();
    expect(screen.getByText(/to your own model endpoint at 192\.0\.2\.10:8000 over plain HTTP/u)).toBeVisible();
  });

  it("shows the required document and only the limits that apply when starting a review", async () => {
    const user = userEvent.setup(), { api } = fixture([], { ...reviewReady, profile: "standard" });
    render(<GeneralTaskWorkspace api={api} />);
    const option = await screen.findByRole("checkbox", { name: reviewOption });
    expect(screen.getByText(/Up to 20 model attempts, 30 tool actions/u)).toBeVisible();
    await user.click(option);
    expect(screen.getByText("Document to review (required)")).toBeVisible();
    expect(screen.getByRole("textbox", { name: "Task goal" })).toHaveAttribute("placeholder", "Describe what to review in your document.");
    expect(screen.getByText(/Choose one \.docx to start the review/u)).toBeVisible();
    expect(screen.queryByText(/You can start from a goal alone/u)).toBeNull();
    expect(screen.getByText(/Heavy profile limits apply/u)).toBeVisible();
    expect(screen.queryByText(/Up to 20 model attempts/u)).toBeNull();
    await user.click(option);
    expect(screen.getByText("Input files (optional)")).toBeVisible();
    expect(screen.getByRole("textbox", { name: "Task goal" })).toHaveAttribute("placeholder", expect.stringContaining("Add files or public sources"));
    expect(screen.getByText(/You can start from a goal alone/u)).toBeVisible();
    expect(screen.getByText(/Up to 20 model attempts, 30 tool actions/u)).toBeVisible();
  });

  it("creates a review with no declaration and the fixed summary name, heavy and local only, from one .docx chosen through the review's picker", async () => {
    const user = userEvent.setup(), { api } = fixture([], { ...reviewReady, profiles: ["standard", "heavy"], consultation: { available: true, reason: "Configured", model: "test-consultant" } });
    api.chooseGeneralTaskInputs.mockResolvedValue(reviewFiles);
    render(<GeneralTaskWorkspace api={api} />);
    await screen.findByText("Ready for a general task");
    await user.type(screen.getByRole("textbox", { name: "Task goal" }), "Review the contract for missing dates");
    await user.selectOptions(screen.getByRole("combobox", { name: "Consultation mode" }), "ask_before_consulting");
    await user.type(screen.getByRole("textbox", { name: "Public source URLs (optional)" }), "https://example.org/a");
    await user.click(screen.getByRole("checkbox", { name: reviewOption }));
    // A review's rules: no declaration, the fixed summary name, heavy and local only, and no URLs.
    expect(screen.queryByRole("checkbox", { name: attestation })).toBeNull();
    expect(screen.getByRole("textbox", { name: "Output filename" })).toHaveValue("review-summary.md");
    expect(screen.getByRole("textbox", { name: "Output filename" })).toBeDisabled();
    expect(screen.getByRole("combobox", { name: "Consultation mode" })).toHaveValue("local_only");
    expect(screen.getByRole("combobox", { name: "Consultation mode" })).toBeDisabled();
    expect(screen.getByRole("textbox", { name: "Public source URLs (optional)" })).toHaveValue("");
    expect(screen.getByRole("textbox", { name: "Public source URLs (optional)" })).toBeDisabled();
    expect(screen.getByRole("combobox", { name: "Model profile" })).toHaveValue("heavy");
    expect(screen.getByRole("combobox", { name: "Model profile" })).toBeDisabled();
    expect(screen.getByText(/You make no public-or-synthetic declaration for a review/u)).toBeVisible();
    // The readiness words no longer call the goal and files public or synthetic.
    expect(screen.queryByText(/Your public or synthetic goal/u)).toBeNull();
    expect(screen.getByText(/A document review sends your goal and its files to the configured owned model server/u)).toBeVisible();
    // No file yet, then exactly one .docx among them.
    expect(screen.getByRole("button", { name: "Create and start task" })).toBeDisabled();
    await user.click(screen.getByRole("button", { name: "Choose files" }));
    expect(api.chooseGeneralTaskInputs).toHaveBeenLastCalledWith({ review: true });
    expect(screen.getByRole("button", { name: "Create and start task" })).toBeEnabled();
    await user.click(screen.getByRole("button", { name: "Create and start task" }));
    expect(api.createGeneralTask).toHaveBeenCalledWith({ goal: "Review the contract for missing dates", outputName: "review-summary.md", inputSelectionId: reviewFiles.id, review: "local_beta" });
    // The next new task starts plain: the option is unticked and the declaration is asked for again.
    await user.click(screen.getByRole("button", { name: "New general task" }));
    expect(await screen.findByRole("checkbox", { name: reviewOption })).not.toBeChecked();
    expect(screen.getByRole("checkbox", { name: attestation })).not.toBeChecked();
    expect(screen.getByRole("textbox", { name: "Output filename" })).toBeEnabled();
  });

  it("refuses a review on no .docx or on two, and never beside local research", async () => {
    const user = userEvent.setup(), { api } = fixture([], { ...reviewReady, research: researchReady.research });
    render(<GeneralTaskWorkspace api={api} />);
    await screen.findByText("Ready for a general task");
    await user.type(screen.getByRole("textbox", { name: "Task goal" }), "Review the contract");
    await user.click(screen.getByRole("checkbox", { name: reviewOption }));
    expect(screen.getByRole("checkbox", { name: researchOption })).toBeDisabled();
    for (const [selection, enabled] of [[selectedFiles, false], [twoDocuments, false], [reviewFiles, true]] as const) {
      api.chooseGeneralTaskInputs.mockResolvedValueOnce(selection);
      await user.click(screen.getByRole("button", { name: /Choose files|Change files/u }));
      await screen.findByText(selection.files[0]!.name);
      if (enabled) expect(screen.getByRole("button", { name: "Create and start task" })).toBeEnabled();
      else expect(screen.getByRole("button", { name: "Create and start task" })).toBeDisabled();
    }
    // Unticked, research is offered again, and ticking it holds the review option off.
    await user.click(screen.getByRole("checkbox", { name: reviewOption }));
    await user.click(screen.getByRole("checkbox", { name: researchOption }));
    expect(screen.getByRole("checkbox", { name: reviewOption })).toBeDisabled();
  });

  it("gives the form back when the option is unticked: the declaration, the owner's own output name, the plain picker and a plain task", async () => {
    const user = userEvent.setup(), { api } = fixture([], { ...reviewReady, profiles: ["standard", "heavy"] });
    render(<GeneralTaskWorkspace api={api} />);
    await screen.findByText("Ready for a general task");
    await user.type(screen.getByRole("textbox", { name: "Task goal" }), "Summarize the notes");
    const output = screen.getByRole("textbox", { name: "Output filename" });
    await user.clear(output); await user.type(output, "notes.md");
    const option = screen.getByRole("checkbox", { name: reviewOption });
    await user.click(option); expect(output).toHaveValue("review-summary.md");
    await user.click(option); expect(option).not.toBeChecked();
    expect(output).toHaveValue("notes.md"); expect(output).toBeEnabled();
    expect(screen.getByRole("checkbox", { name: attestation })).not.toBeChecked();
    expect(screen.getByRole("combobox", { name: "Model profile" })).toBeEnabled();
    expect(screen.getByText(/Your public or synthetic goal and any files go to the configured owned model server/u)).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Choose files" }));
    expect(api.chooseGeneralTaskInputs.mock.lastCall).toEqual([]);
    await user.click(screen.getByRole("checkbox", { name: attestation }));
    await user.click(screen.getByRole("button", { name: "Create and start task" }));
    expect(api.createGeneralTask).toHaveBeenCalledWith({ goal: "Summarize the notes", outputName: "notes.md", publicOrSynthetic: true, inputSelectionId: selectedFiles.id });
  });

  it("frees the form when a later availability check withdraws the review, and does not tick it again by itself", async () => {
    const user = userEvent.setup(), { api } = fixture([], reviewReady);
    render(<GeneralTaskWorkspace api={api} />);
    await screen.findByText("Ready for a general task");
    await user.click(screen.getByRole("checkbox", { name: reviewOption }));
    expect(screen.queryByRole("checkbox", { name: attestation })).toBeNull();
    api.getGeneralTaskAvailability.mockResolvedValue(ready);
    await user.click(screen.getByRole("button", { name: "Check availability again" }));
    await waitFor(() => expect(screen.queryByRole("checkbox", { name: reviewOption })).toBeNull());
    expect(screen.getByRole("checkbox", { name: attestation })).not.toBeChecked();
    expect(screen.getByRole("textbox", { name: "Output filename" })).toHaveValue("report.md");
    api.getGeneralTaskAvailability.mockResolvedValue(reviewReady);
    await user.click(screen.getByRole("button", { name: "Check availability again" }));
    expect(await screen.findByRole("checkbox", { name: reviewOption })).not.toBeChecked();
    // A failed check unticks it too, and the next check that offers it does not tick it by itself.
    await user.click(screen.getByRole("checkbox", { name: reviewOption }));
    api.getGeneralTaskAvailability.mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce(reviewReady);
    await user.click(screen.getByRole("button", { name: "Check availability again" }));
    await screen.findByText("Task availability could not be checked. Try checking again.");
    await user.click(screen.getByRole("button", { name: "Check availability again" }));
    expect(await screen.findByRole("checkbox", { name: reviewOption })).not.toBeChecked();
    expect(screen.getByRole("checkbox", { name: attestation })).toBeVisible();
  });

  it("shows a review's badge, its six deliverables and which are saved, and says the flags file is never exported", async () => {
    const cases: [GeneralTaskSnapshot["status"], string][] = [["queued", "not started"], ["running", "reviewing"], ["paused", "paused"], ["submitted", "deliverables ready"],
      ["incomplete", "stopped"], ["cancelled", "stopped"]];
    for (const [status, words] of cases) {
      const view = render(<GeneralTaskWorkspace api={fixture([task({ status, profile: "heavy", review: reviewRoute })]).api} />);
      expect(await screen.findByLabelText("Review route")).toHaveTextContent(new RegExp(`^Document review \\(beta\\) · single sample · ${words}$`, "u"));
      view.unmount();
    }
    const done = task({ status: "submitted", profile: "heavy", review: reviewRoute, artifacts: sixSaved, cleanupConfirmed: true,
      bundle: { manifestSha256: "f".repeat(64), fileCount: 6, totalBytes: sixSaved.reduce((total, file) => total + file.bytes, 0) } });
    const first = render(<GeneralTaskWorkspace api={fixture([done]).api} />);
    const list = await screen.findByRole("region", { name: "Review deliverables" });
    const rows = within(list).getAllByRole("listitem");
    expect(rows.map(row => row.textContent)).toEqual(GENERAL_TASK_REVIEW_DELIVERABLES.map(item => `${item.label} · ${item.path}saved`));
    expect(within(list).getByText(/The host flags file stays in this task's record and is never exported/u)).toBeVisible();
    expect(within(list).getByText(/by your waiver of the Tier O safeguards; SOAR gives the document no privacy protection/u)).toBeVisible();
    expect(screen.getByText(/ZIP contains the review's six deliverables, the edit plan in its review folder; the host flags file is never exported\./u)).toBeVisible();
    expect(screen.queryByText(/ZIP contains all output files/u)).toBeNull();
    expect(screen.getByRole("button", { name: /Audit the invoice batch/u })).toHaveTextContent(/· document review$/u);
    expect(screen.getByText(/A document review sends your goal and its files/u)).toBeVisible();
    first.unmount();
    // Running, with the summary alone saved: one saved, five not.
    render(<GeneralTaskWorkspace api={fixture([task({ status: "running", profile: "heavy", review: reviewRoute, artifacts: sixSaved.slice(0, 1), cleanupConfirmed: false })]).api} />);
    const partial = within(await screen.findByRole("region", { name: "Review deliverables" })).getAllByRole("listitem").map(row => row.textContent);
    expect(partial.filter(text => text?.endsWith("not saved"))).toHaveLength(5);
    expect(partial[0]).toBe(`Review summary · output/review-summary.mdsaved`);
  });

  it("leaves a plain task's view as it was: no review badge, no deliverables list, and the plain ZIP words", async () => {
    const plain = task({ status: "submitted", artifacts: [artifact], bundle: { manifestSha256: "f".repeat(64), fileCount: 1, totalBytes: artifact.bytes } });
    render(<GeneralTaskWorkspace api={fixture([plain]).api} />);
    await screen.findByText(/ZIP contains all output files with their folder structure\./u);
    expect(screen.queryByLabelText("Review route")).toBeNull();
    expect(screen.queryByRole("region", { name: "Review deliverables" })).toBeNull();
    expect(screen.getByText(/Your public or synthetic goal and any files go to the configured owned model server/u)).toBeVisible();
  });
});

