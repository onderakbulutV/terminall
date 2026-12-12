import { resolve } from "node:path";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "electron-vite";

const shared = { alias: { "@shared": resolve("src/shared") } };

export default defineConfig({
  main: { resolve: shared, build: { externalizeDeps: true } },
  preload: { resolve: shared, build: { externalizeDeps: true } },
  renderer: { resolve: shared, plugins: [react(), tailwindcss()] },
});
