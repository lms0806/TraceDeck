import { defineConfig } from "knip/config";

export default defineConfig({
  entry: ["src/main.tsx!", "src/**/*.test.ts!", "vite.config.ts!"],
  project: ["src/**/*.{ts,tsx,css}!", "vite.config.ts!"],
  include: [
    "dependencies",
    "unlisted",
    "binaries",
    "unresolved",
    "catalog",
    "catalogReferences",
    "exports",
    "nsExports",
    "types",
    "nsTypes",
    "enumMembers",
    "namespaceMembers",
    "duplicates",
    "files",
    "cycles",
  ],
  includeEntryExports: true,
  treatConfigHintsAsErrors: true,
  treatTagHintsAsErrors: true,
  rules: {
    cycles: "error",
    exports: "error",
  },
  ignoreExportsUsedInFile: {
    type: true,
    interface: true,
  },
  tags: ["-lintignore"],
  // Knip does not attribute these runtime/CSS-backed imports to the final
  // Tauri entry graph, although the CSS pipeline, workspace.ts, and
  // TerminalDock.tsx use them.
  ignoreDependencies: [
    "@tauri-apps/plugin-store",
    "@xterm/addon-fit",
    "@xterm/xterm",
    "tailwindcss",
  ],
});
