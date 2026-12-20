import {buildSync} from "esbuild";
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { defineConfig } from "electron-vite";
import type { Plugin } from "vite";
import react from "@vitejs/plugin-react";

const fromRoot = (relative: string): string => fileURLToPath(new URL(relative, import.meta.url));

// Studio card/WeChat handlers read design-tokens.css from the renderer output dir at runtime.
const emitDesignTokens = (): Plugin => ({
  name: "emit-design-tokens",
  generateBundle() {
    this.emitFile({
      type: "asset",
      fileName: "design-tokens.css",
      source: fs.readFileSync(fromRoot("./apps/desktop/src/renderer/design-tokens.css"), "utf8"),
    });
  },
});

export default defineConfig({
  main: {
    define:{__ARTICLE__:JSON.stringify(buildSync({entryPoints:[fromRoot("./apps/desktop/src/main/article.ts")],bundle:true,write:false,format:"iife",globalName:"Reader"}).outputFiles[0].text)},
    plugins: [{
      name: "bundle-creator-skills",
      generateBundle() {
        const folder = fromRoot("./apps/desktop/src/main/creator-skills");
        for (const name of fs.readdirSync(folder).filter(n => /\.(md|txt)$/.test(n))) {
          this.emitFile({ type: "asset", fileName: "creator-skills/" + name, source: fs.readFileSync(folder + "/" + name) });
        }
      },
    }],
    build: {
      outDir: fromRoot("./dist/electron-vite/main"),
      emptyOutDir: true,
      rolldownOptions: {
        input: { index: fromRoot("./apps/desktop/src/main/react-main.ts") },
        output: { format: "es", entryFileNames: "index.mjs" },
      },
    },
  },
  preload: {
    build: {
      outDir: fromRoot("./dist/electron-vite/preload"),
      emptyOutDir: true,
      rolldownOptions: {
        input: { index: fromRoot("./apps/desktop/src/preload/index.ts") },
        output: { format: "cjs", entryFileNames: "index.cjs" },
      },
    },
  },
  renderer: {
    root: fromRoot("./apps/desktop/src/renderer-react"),
    plugins: [react(), emitDesignTokens()],
    build: {
      outDir: fromRoot("./dist/electron-vite/renderer"),
      emptyOutDir: true,
      rolldownOptions: {
        input: fromRoot("./apps/desktop/src/renderer-react/index.html"),
      },
    },
  },
});
