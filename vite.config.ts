import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

import {
  blockLingoPreviewPlugin,
  parsePreviewHost,
  parsePreviewPort,
  previewCspNonce,
} from "./scripts/devWeb.mjs";

const projectRoot = dirname(fileURLToPath(import.meta.url));
const webRoot = resolve(
  projectRoot,
  "src/client/resources/blocklingo-web",
);
const outputRoot = resolve(
  projectRoot,
  "build/generated/clientWeb/blocklingo-web",
);
const previewHost = parsePreviewHost(
  process.env.BLOCKLINGO_PREVIEW_HOST,
);
const previewPort = parsePreviewPort(
  process.env.BLOCKLINGO_PREVIEW_PORT,
);

export default defineConfig(({ command }) => ({
  root: webRoot,
  base: "/",
  publicDir: false,
  plugins: [
    react(),
    blockLingoPreviewPlugin({ previewHost, previewPort }),
  ],
  ...(command === "serve"
    ? { html: { cspNonce: previewCspNonce } }
    : {}),
  server: {
    host: previewHost,
    port: previewPort,
    strictPort: true,
    cors: false,
    fs: {
      allow: [projectRoot],
    },
  },
  build: {
    target: "es2021",
    outDir: outputRoot,
    emptyOutDir: true,
    cssCodeSplit: false,
    rolldownOptions: {
      output: {
        entryFileNames: "assets/app.js",
        chunkFileNames: "assets/[name].js",
        assetFileNames: "assets/[name][extname]",
        codeSplitting: false,
      },
    },
  },
}));
