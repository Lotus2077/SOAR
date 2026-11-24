import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { closeSync, constants, fstatSync, openSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

declare const __SOAR_VENDOR_SCANNER_PINS__: Record<string, string>;

/** Scan only the frozen visible fields. No policy value, content or path is logged. */
export function scanVendorMaterial(texts: readonly string[]): void {
  try {
    const configured = process.env.SOAR_E5_SCAN_POLICY_FILE;
    if (!configured || !path.isAbsolute(configured) || !texts.length) throw new Error();
    const fd = openSync(configured, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    let policy: Buffer;
    try {
      const stat = fstatSync(fd);
      if (!stat.isFile() || stat.uid !== process.getuid?.() || (stat.mode & 0o077) !== 0 || stat.size < 1 || stat.size > 65536) throw new Error();
      policy = readFileSync(fd);
    } finally { closeSync(fd); }

    let root = fileURLToPath(new URL("../../../", import.meta.url));
    if (process.versions.electron) {
      const { app } = createRequire(import.meta.url)("electron") as typeof import("electron");
      root = app.isPackaged ? path.join(process.resourcesPath, "vendor-privacy") : app.getAppPath();
      for (const [file, expected] of Object.entries(__SOAR_VENDOR_SCANNER_PINS__)) {
        if (createHash("sha256").update(readFileSync(path.join(root, file))).digest("hex") !== expected) throw new Error();
      }
    }
    const input = Buffer.concat([Buffer.from(JSON.stringify(texts) + "\n", "utf8"), policy]);
    const check = spawnSync("/usr/bin/python3", ["-IB", path.join(root, "scripts/vendor-memo-scan.py")], {
      input, encoding: "utf8", timeout: 10000, maxBuffer: 4096, env: { PATH: "/usr/bin:/bin" },
    });
    if (check.status !== 0 || check.stdout !== "clear\n") throw new Error();
  } catch {
    throw new Error("vendor_material_scan_refused");
  }
}
