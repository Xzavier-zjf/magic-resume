import { build } from "esbuild";
import { mkdir } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const outfile = resolve(root, "packages/mcp-server/dist/index.mjs");

await mkdir(dirname(outfile), { recursive: true });
await build({
  entryPoints: [resolve(root, "packages/mcp-server/src/index.ts")],
  outfile,
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node20",
  minify: false,
  sourcemap: false,
  legalComments: "none",
  banner: {
    js: 'import { createRequire as __magicRequire } from "node:module";\nconst require = __magicRequire(import.meta.url);'
  },
  logLevel: "info"
});

console.log(`Built ${outfile}`);
