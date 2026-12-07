/**
 * What the cloud check's probe and trial share (docs/experiments/cloud-check-card-2026-12-05.md, sections 4 and 5): their settings, a task
 * folder as the authors wrote it, and the check's text extraction in the offline container, as the runner runs it.
 */
import { closeSync, constants, fstatSync, lstatSync, openSync, readSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import { loadConfig, type SoarConfig } from "../src/main/config";
import { cloudCheckProfileState, type CloudCheckProfile } from "../src/main/general-tasks/cloud-check-config";
import { digest } from "../src/main/private-agent/contracts";
import { cloudCheckExtractCommand, cloudCheckExtractionAlias, parseCloudCheckExtraction, type CloudCheckExtraction } from "../src/main/private-agent/cloud-check-extract";
import { DockerSandbox } from "../src/main/private-agent/sandbox";

export const CHECK_TASK_FAMILIES = ["document_review", "deck", "website"] as const;
export type CheckTaskFamily = typeof CHECK_TASK_FAMILIES[number];
/** A code the records may hold: lower-case letters, digits and underscores, never free text. */
export const RECORD_CODE = /^[a-z][a-z0-9_]{0,79}$/u;
const MAX_TASK_FILES = 16, MAX_FILE_BYTES = 1024 * 1024, MAX_BRIEF_BYTES = 32 * 1024;

/**
 * The check's profile, from the raw process environment only, as the app's bootstrap and the doctor read it. The files `loadConfig()`
 * merges (`SOAR_ENV_FILE` and the `.env` files) hold the local endpoint's settings alone: no `SOAR_CLOUD_CHECK_*` field may come from
 * them, so their merged object is never passed here.
 */
export function harnessCloudCheckProfile(env: NodeJS.ProcessEnv = process.env): CloudCheckProfile | "invalid" | undefined {
  return cloudCheckProfileState(env);
}
/** The local settings, as the app reads them from the repository root, with both betas off as outside the beta folder; and the profile. */
export function harnessSettings(root: string, env: NodeJS.ProcessEnv = process.env): { config: SoarConfig; profile: CloudCheckProfile | "invalid" | undefined } {
  const config = loadConfig({ appPath: root, cwd: root, environment: env });
  return { config: { ...config, localResearchBeta: false, documentReviewBeta: false }, profile: harnessCloudCheckProfile(env) };
}

/** A regular file read once, never through a link, within `maxBytes`. */
export function readRegularFile(path: string, maxBytes: number): Buffer {
  const descriptor = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const info = fstatSync(descriptor);
    if (!info.isFile() || info.size > maxBytes) throw new Error("task_file_invalid");
    const buffer = Buffer.alloc(info.size + 1); let length = 0;
    while (length < buffer.length) { const read = readSync(descriptor, buffer, length, buffer.length - length, null); if (!read) break; length += read; }
    if (length !== info.size) throw new Error("task_file_changed");
    return buffer.subarray(0, length);
  } finally { closeSync(descriptor); }
}
/** The regular files directly in a folder, sorted by name; a link, a subfolder or anything else refuses the folder. */
function folderFiles(directory: string): { name: string; path: string }[] {
  const info = lstatSync(directory);
  if (!info.isDirectory() || info.isSymbolicLink()) throw new Error("task_folder_invalid");
  const names = readdirSync(directory).sort();
  if (!names.length || names.length > MAX_TASK_FILES) throw new Error("task_folder_invalid");
  return names.map(name => {
    const entry = lstatSync(join(directory, name));
    if (!entry.isFile() || entry.isSymbolicLink()) throw new Error("task_folder_invalid");
    return { name, path: join(directory, name) };
  });
}
/** The workspace path the controller gives an input it imports: its position and its sanitised name (`importInputs`). */
export function workspaceInputPath(index: number, name: string): string {
  return `input/${String(index + 1).padStart(2, "0")}-${name.normalize("NFC").replace(/[^\p{L}\p{N} ._-]/gu, "_").slice(0, 100)}`;
}

const TaskRecordSchema = z.strictObject({ id: z.string().regex(/^[A-Z][A-Z0-9]{1,15}$/u), family: z.enum(CHECK_TASK_FAMILIES) });
export interface CheckTask {
  brief: string; briefSha256: string;
  /** The task's sources: their files on disk and the workspace paths the check reads them under. */
  inputs: { path: string; file: string; bytes: Buffer }[];
  /** The fixed deliverable under output/, when asked for. */
  deliverable: { path: string; bytes: Buffer }[];
  /** task.json, when the folder has one. */
  record?: { id: string; family: CheckTaskFamily };
}
/** A task folder as the author brief has it: brief.md, sources under input/, task.json, and for the probe a fixed deliverable under output/. */
export function readCheckTask(directory: string, options: { deliverable: boolean }): CheckTask {
  const briefBytes = readRegularFile(join(directory, "brief.md"), MAX_BRIEF_BYTES);
  const brief = new TextDecoder("utf-8", { fatal: true }).decode(briefBytes).trim();
  if (!brief || brief.length > 16_000) throw new Error("task_brief_invalid");
  const inputs = folderFiles(join(directory, "input")).map((entry, index) =>
    ({ path: workspaceInputPath(index, entry.name), file: entry.path, bytes: readRegularFile(entry.path, MAX_FILE_BYTES) }));
  const deliverable = options.deliverable ? folderFiles(join(directory, "output")).map(entry => ({ path: `output/${entry.name}`, bytes: readRegularFile(entry.path, MAX_FILE_BYTES) })) : [];
  let record: CheckTask["record"];
  try { record = TaskRecordSchema.parse(JSON.parse(readRegularFile(join(directory, "task.json"), 4096).toString("utf8"))); }
  catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw new Error("task_record_invalid"); }
  return { brief, briefSha256: digest(brief), inputs, deliverable, ...(record ? { record } : {}) };
}

/**
 * The check's text extraction in a fresh offline container, as the runner's own (`extractForCloudCheck`): each file under a safe alias
 * that keeps what decides its format, and the answer's paths mapped back to the workspace's.
 */
export async function extractInContainer(input: { imageId: string; jobId: string; contextId: string; signal: AbortSignal;
  requested: readonly { path: string; role: "source" | "deliverable" }[]; files: ReadonlyMap<string, Buffer> }): Promise<CloudCheckExtraction | undefined> {
  const items = input.requested.map((item, index) => {
    const bytes = input.files.get(item.path); if (!bytes) throw new Error("cloud_check_file_missing");
    return { ...item, alias: cloudCheckExtractionAlias(index, item.path, bytes), bytes };
  });
  const workspacePath = new Map(items.map(item => [item.alias, item.path]));
  const original = (alias: string) => { const path = workspacePath.get(alias); if (path === undefined) throw new Error("cloud_check_extraction_path"); return path; };
  const extractor = await DockerSandbox.create({ imageId: input.imageId, jobId: input.jobId, contextId: input.contextId,
    files: items.map(item => ({ path: item.alias, bytes: item.bytes })), lifetimeSeconds: 240 });
  try {
    const response = await extractor.execute(cloudCheckExtractCommand(items.map(item => ({ path: item.alias, role: item.role }))), { signal: input.signal, timeoutMs: 120_000 });
    if (response.exitCode !== 0) return undefined;
    const extraction = parseCloudCheckExtraction(response.stdout);
    return "documents" in extraction ? { ...extraction, documents: extraction.documents.map(document => ({ ...document, path: original(document.path) })),
      unreadable: extraction.unreadable.map(item => ({ ...item, path: original(item.path) })) } : extraction;
  } finally { await extractor.close(); }
}

/** A code from a record field, or a fixed fallback when the field holds anything else: records never carry free text. */
export function recordCode(value: unknown, fallback = "other"): string {
  return typeof value === "string" && RECORD_CODE.test(value) ? value : fallback;
}
/** A non-negative safe integer from a record field, or null. */
export function recordCount(value: unknown): number | null {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : null;
}
