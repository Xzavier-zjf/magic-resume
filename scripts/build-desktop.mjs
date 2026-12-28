import { build } from "esbuild";
import { mkdir, rm } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
await rm(resolve(root, "dist-electron"), { recursive: true, force: true });
await mkdir(resolve(root, "dist-electron"), { recursive: true });

const shared = {
  bundle: true,
  platform: "node",
  target: "node20",
  minify: false,
  sourcemap: false,
  legalComments: "none",
  external: ["electron"],
  logLevel: "error",
  define: {
    "process.env.NODE_ENV": '"production"'
  }
};

await build({
  ...shared,
  entryPoints: [resolve(root, "electron/main.ts")],
  outfile: resolve(root, "dist-electron/main.cjs"),
  format: "cjs",
  define: {
    ...shared.define,
    "import.meta.url": "__magicImportMetaUrl"
  },
  banner: {
    js: 'const __magicImportMetaUrl = require("node:url").pathToFileURL(__filename).href;'
  }
});

await build({
  ...shared,
  entryPoints: [resolve(root, "electron/preload.ts")],
  outfile: resolve(root, "dist-electron/preload.cjs"),
  format: "cjs"
});

console.log("Built Electron main and preload bundles.");
