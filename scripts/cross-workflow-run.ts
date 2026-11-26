// Experiment host. The normal desktop does not import this entrypoint.
import { createHash } from "node:crypto";
import { spawn, execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const repo = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(import.meta.url);
const sha = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");

function buildWorker() {
  // Use the build tool already pinned by Vite. Keep the separate experiment bundle
  // inside the checkout so bare package resolution uses the desktop's dependency tree.
  const esbuild = require(require.resolve("esbuild", { paths: [require.resolve("vite")] }));
  const scannerFiles = ["scripts/vendor-memo-scan.py", "scripts/e5-proxy-stage.py", "runtime/privacy-filter/adapter.py"];
  const scannerPins = Object.fromEntries(scannerFiles.map(file => [file, sha(readFileSync(join(repo, file)))]));
  const build = esbuild.buildSync({ absWorkingDir: repo, entryPoints: ["scripts/cross-workflow-electron.ts"],
    bundle: true, packages: "external", platform: "node", format: "esm", target: "node22", write: false,
    define: { __SOAR_VENDOR_SCANNER_PINS__: JSON.stringify(scannerPins) } });
  const bytes = build.outputFiles[0].contents as Uint8Array, digest = sha(bytes);
  const directory = join(repo, ".soar", "experiments", "cross-workflow-worker", digest);
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  const assets: [string, Uint8Array][] = [["worker.mjs",bytes],
    ["package.json",Buffer.from(JSON.stringify({name:"soar-cross-workflow",version:"1.0.0",type:"module",main:"worker.mjs"}))],
    ...scannerFiles.map((name):[string,Uint8Array]=>[name,readFileSync(join(repo,name))])];
  for (const [name,data] of assets) {
    const dest = join(directory,name);
    mkdirSync(dirname(dest),{recursive:true,mode:0o700});
    if (!existsSync(dest)) writeFileSync(dest,data,{flag:"wx",mode:0o400});
    if (sha(readFileSync(dest))!==sha(data)) throw Error("study_worker_changed");
  }
  return { directory, digest };
}

async function main() {
  const args = process.argv.slice(2);
  const { directory, digest } = buildWorker();
  if (args.length === 1 && args[0] === "--prepare") {
    console.log(digest);
    return;
  }
  const smoke = args[0] === "--offline-smoke" && args.length === 2;
  if (!smoke) {
    const [manifest, pin, id, out] = args;
    if (args.length !== 4 || !/^[a-f0-9]{64}$/.test(pin) || sha(readFileSync(manifest)) !== pin ||
      !/^s[0-9]{2}$/.test(id) || resolve(out) !== join(dirname(realpathSync(manifest)), "runs", id) ||
      process.env.SOAR_CROSS_WORKFLOW_GATE_SHA256 !== pin) throw Error("study_gate_required");
    const registration = JSON.parse(readFileSync(manifest, "utf8"));
    const head = execFileSync("git", ["rev-parse", "HEAD"], { cwd: repo, encoding: "utf8" }).trim();
    const dirty = execFileSync("git", ["status", "--porcelain"], { cwd: repo, encoding: "utf8" });
    if (registration.sourceCommit !== head || registration.projectRoot !== repo || dirty.trim() ||
      registration.workerSha256 !== digest) throw Error("study_source_or_worker_changed");
  }
  const out = resolve(smoke ? args[1] : args[3]);
  mkdirSync(out, { recursive: true, mode: 0o700 });
  const child = spawn(require("electron") as string, ["--disable-background-networking",
    "--user-data-dir=" + join(out, "chromium"), directory, ...args], {
    cwd: repo, env: { ...process.env, SOAR_EXPERIMENT_WORKER_SHA256: digest }, stdio: "inherit" });
  const signal = () => child.kill("SIGTERM");
  process.once("SIGTERM", signal);
  process.once("SIGINT", signal);
  try {
    const code = await new Promise<number>((done, reject) => {
      child.once("error", reject);
      child.once("exit", (value) => done(value ?? 2));
    });
    process.exitCode = code;
  } finally {
    process.off("SIGTERM", signal); process.off("SIGINT", signal);
  }
}

main().catch((error: unknown) => {
  const message = error instanceof Error && /^study_[a-z_]+$/.test(error.message) ? error.message : "study_launcher_unavailable";
  console.error(message); process.exitCode = 2;
});
