import { resolve } from "node:path";
import tailwindcss from "@tailwindcss/vite";
import babel from "@rolldown/plugin-babel";
import react, { reactCompilerPreset } from "@vitejs/plugin-react";
import { defineConfig } from "electron-vite";
import type { PluginOption } from "vite";

const shared = { alias: { "@shared": resolve("src/shared") } };

/** The worker plugin names this folder in a comment of the built code: it is left out of the app. */
const withoutFolder: PluginOption = {
  name: "without-folder",
  generateBundle(_options, bundle) {
    for (const file of Object.values(bundle)) if (file.type === "chunk") file.code = file.code.replaceAll(`${resolve(".")}/`, "");
  },
};

export default defineConfig({
  main: { resolve: shared, plugins: [withoutFolder], build: { externalizeDeps: true } },
  preload: { resolve: shared, build: { externalizeDeps: true } },
  // the React Compiler memoizes the page's components, so a part whose props didn't change isn't drawn again
  renderer: { resolve: shared, plugins: [react(), babel({ presets: [reactCompilerPreset()] }) as PluginOption, tailwindcss()] },
});
