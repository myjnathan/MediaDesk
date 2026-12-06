import { fileURLToPath } from "node:url";
import { defineConfig } from "electron-vite";
import react from "@vitejs/plugin-react";

const fromRoot = (relative: string): string => fileURLToPath(new URL(relative, import.meta.url));

export default defineConfig({
  main: {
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
    plugins: [react()],
    build: {
      outDir: fromRoot("./dist/electron-vite/renderer"),
      emptyOutDir: true,
      rolldownOptions: {
        input: fromRoot("./apps/desktop/src/renderer-react/index.html"),
      },
    },
  },
});
