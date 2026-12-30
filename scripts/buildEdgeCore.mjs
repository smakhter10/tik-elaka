/**
 * Builds the Phase 9C authoritative combat core into a single ESM file that the
 * `match-api` Supabase Edge Function imports. esbuild bundles the shared engine
 * and data modules so Deno never needs JSON imports or relative paths outside
 * `supabase/functions`.
 *
 * Usage: npm run build:edge
 */
import { build } from "esbuild";
import { mkdir, readFile, stat } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const outfile = resolve(root, "supabase/functions/_shared/serverCore.js");
const entry = resolve(root, "src/multiplayer/server/edgeEntry.ts");

await mkdir(dirname(outfile), { recursive: true });

await build({
  entryPoints: [entry],
  outfile,
  bundle: true,
  format: "esm",
  platform: "neutral",
  target: "es2022",
  conditions: ["import", "default"],
  define: {
    "import.meta.env": "undefined",
  },
  legalComments: "none",
  logLevel: "info",
});

const bundle = await readFile(outfile, "utf8");
const forbidden = ["import.meta.env", "import.meta.glob", "localStorage", "document.", "window."];
for (const token of forbidden) {
  if (bundle.includes(token)) {
    throw new Error(`Edge core bundle unexpectedly contains browser-only token: ${token}`);
  }
}
for (const required of ["handleMatchApiRequest", "createSupabaseMatchStore", "handleRoomRequest"]) {
  if (!bundle.includes(required)) {
    throw new Error(`Edge core bundle is missing export: ${required}`);
  }
}
const { size } = await stat(outfile);
console.log(`Built ${outfile} (${(size / 1024).toFixed(1)} KiB)`);
