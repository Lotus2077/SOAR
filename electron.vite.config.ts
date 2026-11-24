import { resolve } from "node:path";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

import react from "@vitejs/plugin-react";
import { defineConfig, externalizeDepsPlugin } from "electron-vite";

export default defineConfig({
  main: {
    define: {
      __SOAR_VENDOR_SCANNER_PINS__: JSON.stringify(Object.fromEntries(
        ["scripts/vendor-memo-scan.py", "scripts/e5-proxy-stage.py", "runtime/privacy-filter/adapter.py"].map(file =>
          [file, createHash("sha256").update(readFileSync(resolve(file))).digest("hex")]),
      )),
    },
    plugins: [externalizeDepsPlugin()],
    build: {
      rollupOptions: {
        input: resolve("src/main/index.ts"),
      },
    },
  },
  preload: {
    plugins: [externalizeDepsPlugin()],
    build: {
      rollupOptions: {
        input: resolve("src/preload/index.ts"),
        output: {
          format: "cjs",
          entryFileNames: "index.cjs",
        },
      },
    },
  },
  renderer: {
    root: resolve("src/renderer"),
    plugins: [react()],
    build: {
      rollupOptions: {
        input: resolve("src/renderer/index.html"),
      },
    },
  },
});
