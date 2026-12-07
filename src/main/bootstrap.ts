import path from "node:path";

import { app, BrowserWindow, powerSaveBlocker } from "electron";

import { SessionRunner, type RuntimeUpdate } from "./agent/run-session";
import { CloudCredentialStatusService } from "./cloud-credential-service";
import { withFakeCredentialOperationStatus } from "./cloud-credential-status-test-fixture";
import { loadConfig } from "./config";
import { researchBetaFolderIssue, withResearchBetaFolder, type UserDataFolder } from "./user-data-folder";
import { createCredentialLeaseAuthority } from "./credentials/native-credential-lease-broker";
import { CredentialOperationJournal } from "./credentials/credential-operation-journal";
import { createSoarDatabase, type SoarDatabase } from "./database";
import { EventStore } from "./event-store";
import {
  assertHybridSimulationRuntimeV1,
  hybridSimulationAuthoritySnapshotV1,
} from "./hybrid-simulation-runtime";
import { HybridSimulationConsentChallengeStore } from "./hybrid-simulation-consent";
import {
  registerIpcHandlers,
  type CredentialIpcAuthority,
} from "./ipc";
import { recoverRunningSessions } from "./recovery";
import { toRendererSessionUpdate } from "./session-view";
import {
  installRendererNavigationPolicy,
  resolvePreloadPath,
  resolveRendererTarget,
  type RendererTarget,
} from "./window-security";
import { createRuntimeProviderCatalog } from "./providers/runtime-catalog";
import { IPC_CHANNELS } from "../shared/contracts";
import { PATCH_RUN_IPC_CHANNELS } from "../shared/patch-run-contracts";
import { PatchRunStore } from "./patch-runs/store";
import { PatchRunController } from "./patch-runs/controller";
import { loadPatchRuntimeConfig } from "./patch-runs/config";
import { GeneralTaskController } from "./general-tasks/controller";
import { resolveConsultantProfile } from "./general-tasks/consultant-config";
import { cloudCheckProfileState } from "./general-tasks/cloud-check-config";
import { openCloudCheckLedger, type CloudCheckLedgerHandle } from "./general-tasks/cloud-check-ledger";
import { registerGeneralTaskIpc } from "./general-tasks-ipc";
import { generalTaskRuntimeIdentity } from "./general-task-runtime";
import { GENERAL_TASK_IPC_CHANNELS } from "../shared/general-task-contracts";

export interface BootstrapController {
  close(): Promise<void>;
  /** True while a general task or a Labs patch run is running or cleaning up. */
  busy(): boolean;
  /** Backlog item 13a: true while a running general task is inside its research stage, which a pause or a quit ends. */
  researchStageRunning(): boolean;
}

function createWindowShell(
  target: RendererTarget,
  preloadPath: string,
): BrowserWindow {
  const window = new BrowserWindow({
    width: 1_420,
    height: 900,
    minWidth: 760,
    minHeight: 560,
    show: false,
    backgroundColor: "#f8faff",
    title: "SOAR",
    titleBarStyle: "hiddenInset",
    trafficLightPosition: { x: 18, y: 18 },
    webPreferences: {
      preload: preloadPath,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webviewTag: false,
    },
  });
  installRendererNavigationPolicy(window.webContents, target.expectedUrl);
  window.once("ready-to-show", () => window.show());
  return window;
}

async function loadRenderer(
  window: BrowserWindow,
  target: RendererTarget,
): Promise<void> {
  // One URL value is both loaded and admitted by credential IPC.
  await window.loadURL(target.expectedUrl);
}

function publish(store: EventStore, update: RuntimeUpdate): void {
  const payload = toRendererSessionUpdate(store, update);
  for (const window of BrowserWindow.getAllWindows()) {
    if (!window.isDestroyed()) {
      window.webContents.send(IPC_CHANNELS.sessionUpdate, payload);
    }
  }
}

/**
 * Called only by the primary process after app readiness and lock admission. `userDataFolder` is the folder index.ts chose before
 * the lock (backlog item 13a, requirement A); absent, it is the default folder.
 */
export async function bootstrap(options: { userDataFolder?: UserDataFolder } = {}): Promise<BootstrapController> {
  const userDataFolder = options.userDataFolder ?? { kind: "default" };
  let database: SoarDatabase | undefined;
  let unregisterIpc: (() => void) | undefined;
  let mainWindow: BrowserWindow | undefined;
  let disposed = false;
  let patchRuns: PatchRunController | undefined;
  let generalTasks: GeneralTaskController | undefined;
  /** The cloud check's ledger file, opened once for the profile's identity and closed with the app. */
  let cloudCheckLedger: { identity: string; handle: CloudCheckLedgerHandle } | undefined;
  const closeCloudCheckLedger = () => { try { cloudCheckLedger?.handle.close(); } catch { /* Closing never blocks a quit. */ } cloudCheckLedger = undefined; };
  let unregisterGeneralTaskIpc: (() => void) | undefined;
  let closeOperation: Promise<void> | undefined;

  const rendererTarget = resolveRendererTarget({
    isPackaged: app.isPackaged,
    // app.getAppPath() is stable even though this module is emitted as a
    // code-split chunk under out/main/chunks in production.
    applicationPath: app.getAppPath(),
    ...(!app.isPackaged && process.env.ELECTRON_RENDERER_URL !== undefined
      ? { developmentUrl: process.env.ELECTRON_RENDERER_URL }
      : {}),
  });
  const preloadPath = resolvePreloadPath(app.getAppPath());
  const credentialIpcAuthority: CredentialIpcAuthority = Object.freeze({
    expectedRendererUrl: rendererTarget.expectedUrl,
    currentWindow: () => mainWindow,
  });

  const openWindow = async (): Promise<void> => {
    if (disposed || mainWindow !== undefined) return;
    const window = createWindowShell(rendererTarget, preloadPath);
    mainWindow = window;
    window.once("closed", () => {
      if (mainWindow === window) mainWindow = undefined;
    });
    try {
      await loadRenderer(window, rendererTarget);
    } catch (error) {
      if (mainWindow === window) mainWindow = undefined;
      if (!window.isDestroyed()) window.destroy();
      throw error;
    }
  };

  const activate = (): void => {
    if (mainWindow !== undefined || disposed) return;
    void openWindow().catch((error: unknown) => {
      console.error("SOAR could not recreate its main window", error);
    });
  };

  try {
    const userDataPath = app.getPath("userData");
    const config = loadConfig({
      appPath: app.getAppPath(),
      userDataPath,
    });
    // Requirement A: the research beta runs only in its own folder, with its database inside it. Checked before the database opens.
    const folderIssue = researchBetaFolderIssue({ folder: userDataFolder, localResearchBeta: config.localResearchBeta === true, documentReviewBeta: config.documentReviewBeta === true, userDataPath, databasePath: config.databasePath });
    if (folderIssue !== undefined) throw new Error(folderIssue);
    const databasePath =
      config.databasePath ?? path.join(userDataPath, "soar.sqlite");
    database = createSoarDatabase(databasePath);
    const store = new EventStore(database);
    patchRuns = new PatchRunController(new PatchRunStore(database), loadPatchRuntimeConfig({ appPath: app.getAppPath(), userDataPath }), (snapshot) => {
      if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send(PATCH_RUN_IPC_CHANNELS.patchRunUpdate, snapshot);
    });
    let powerSave: number | undefined;
    const generalTasksRoot = path.join(path.dirname(databasePath), "general-tasks");
    generalTasks = new GeneralTaskController({
      database,
      dataRoot: generalTasksRoot,
      // Outside the beta folder the research flag stays off, whatever a settings file says after start.
      config: () => withResearchBetaFolder(loadConfig({ appPath: app.getAppPath(), userDataPath }), userDataFolder),
      imageId: () => loadConfig({ appPath: app.getAppPath(), userDataPath }).generalTaskImageId,
      runtimeIdentity: () => generalTaskRuntimeIdentity(app.getAppPath(), !app.isPackaged && process.env.ELECTRON_RENDERER_URL !== undefined),
      consultantProfile: () => resolveConsultantProfile(),
      // The cloud check (docs/experiments/cloud-check-card-2026-12-05.md): off unless its profile is set in the launch shell. Its ledger is
      // main's budget ledger on its own file, in the directory the profile names, never soar.sqlite.
      cloudCheckProfile: () => cloudCheckProfileState(),
      cloudCheckLedger: profile => {
        if (cloudCheckLedger?.identity !== profile.identity) {
          closeCloudCheckLedger();
          // The profile names the ledger's directory, so every data folder launched with it shares one ledger and one allocation.
          cloudCheckLedger = { identity: profile.identity, handle: openCloudCheckLedger(profile.ledgerDirectory, profile) };
        }
        return cloudCheckLedger.handle;
      },
      // PR-B: keep the machine from suspending while a task runs.
      onActivity: active => {
        if (active && powerSave === undefined) powerSave = powerSaveBlocker.start("prevent-app-suspension");
        else if (!active && powerSave !== undefined) { powerSaveBlocker.stop(powerSave); powerSave = undefined; }
      },
      onUpdate: snapshot => {
        if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send(GENERAL_TASK_IPC_CHANNELS.update, snapshot);
      },
    });
    recoverRunningSessions(store);
    const credentialOperationJournal = new CredentialOperationJournal(database);
    // A prior process can disappear after securityd accepted a request but
    // before its observer recorded completion. Reconcile persisted journal
    // state before status IPC or renderer code can observe it.
    credentialOperationJournal.recoverAfterRestart();

    const credentialAuthority = createCredentialLeaseAuthority({
      deterministicFake: config.providerMode === "fake",
    });
    const baseCloudCredentialStatus = new CloudCredentialStatusService(
      credentialAuthority,
      credentialOperationJournal,
    );
    const cloudCredentialStatus = withFakeCredentialOperationStatus({
      base: baseCloudCredentialStatus,
      providerMode: config.providerMode,
      testWorkspace: config.testWorkspace,
      fixture: config.testCredentialOperationState,
      packagedRuntime: app.isPackaged,
    });
    const providerCatalog = createRuntimeProviderCatalog(config);
    const hybridSimulationConsent =
      providerCatalog.hybridSimulationRuntime === undefined
        ? undefined
        : new HybridSimulationConsentChallengeStore({
            authority: hybridSimulationAuthoritySnapshotV1(
              providerCatalog.hybridSimulationRuntime,
              assertHybridSimulationRuntimeV1({
                runtime: providerCatalog.hybridSimulationRuntime,
                providerRegistry: providerCatalog.registry,
                defaultLocalProviderId: providerCatalog.defaultLocalProviderId,
              }),
            ),
          });
    const runner = new SessionRunner({
      store,
      providerRegistry: providerCatalog.registry,
      defaultLocalProviderId: providerCatalog.defaultLocalProviderId,
      ...(providerCatalog.hybridSimulationRuntime === undefined
        ? {}
        : { hybridSimulationRuntime: providerCatalog.hybridSimulationRuntime }),
      limits: config.limits,
      context: config.context,
      localReviewSensitiveValues: [
        ...(config.vllm.sensitiveApiKey === undefined
          ? []
          : [config.vllm.sensitiveApiKey]),
        config.vllm.baseUrl,
      ],
      onUpdate: (update) => publish(store, update),
    });

    // Create without loading; install exact IPC authority before renderer code.
    mainWindow = createWindowShell(rendererTarget, preloadPath);
    const initialWindow = mainWindow;
    initialWindow.once("closed", () => {
      if (mainWindow === initialWindow) mainWindow = undefined;
    });
    unregisterIpc = await registerIpcHandlers({
      store,
      runner,
      config,
      credentialIpcAuthority,
      cloudCredentialStatus,
      patchRuns,
      ...(hybridSimulationConsent === undefined
        ? {}
        : { hybridSimulationConsent }),
    });
    unregisterGeneralTaskIpc = registerGeneralTaskIpc({ controller: generalTasks, authority: credentialIpcAuthority });
    await loadRenderer(initialWindow, rendererTarget);
    app.on("activate", activate);

    return Object.freeze({
      busy: () => (generalTasks?.busy() ?? false) || (patchRuns?.busy() ?? false),
      researchStageRunning: () => generalTasks?.researchStageRunning() ?? false,
      close(): Promise<void> {
        if (closeOperation) return closeOperation;
        closeOperation = (async () => {
          if (disposed) return;
          disposed = true;
          app.removeListener("activate", activate);
          unregisterIpc?.();
          unregisterIpc = undefined;
          unregisterGeneralTaskIpc?.();
          unregisterGeneralTaskIpc = undefined;
          await generalTasks?.close();
          closeCloudCheckLedger();
          await patchRuns?.close();
          if (mainWindow !== undefined && !mainWindow.isDestroyed()) {
            mainWindow.destroy();
          }
          mainWindow = undefined;
          database?.close();
          database = undefined;
        })();
        return closeOperation;
      },
    });
  } catch (error) {
    disposed = true;
    unregisterIpc?.();
    unregisterGeneralTaskIpc?.();
    await generalTasks?.close();
    closeCloudCheckLedger();
    await patchRuns?.close();
    if (mainWindow !== undefined && !mainWindow.isDestroyed()) {
      mainWindow.destroy();
    }
    database?.close();
    throw error;
  }
}
