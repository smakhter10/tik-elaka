import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { fileURLToPath, URL } from "node:url";

export default defineConfig(({ mode }) => ({
  plugins: [react()],
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
    },
  },
  server: {
    port: 5173,
    watch: {
      // Original master artwork folders are not served by the app; ignoring
      // them avoids dev-server crashes while large files are being downloaded.
      ignored: ["**/artworks/**"],
    },
  },
  build: {
    outDir: mode === "qa" ? "dist-qa" : "dist",
    rollupOptions: {
      input: {
        main: fileURLToPath(new URL("./index.html", import.meta.url)),
        ...(mode === "qa" && {
          showcase: fileURLToPath(new URL("./showcase.html", import.meta.url)),
          battlefieldPreview: fileURLToPath(new URL("./battlefield-preview.html", import.meta.url)),
          vfxPreview: fileURLToPath(new URL("./vfx-preview.html", import.meta.url)),
        }),
      },
    },
  },
}));
