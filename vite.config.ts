import { execSync } from "node:child_process";

import { defineConfig, type Plugin } from "vite-plus";
import { interloquarium } from "./server/interloquarium";

const WASM_BUILD = "wasm-pack build wasm --target web --release";

/** Rebuild the wasm pkg when the Rust side changes; Vite then reloads the page. */
function wasmHotRebuild(): Plugin {
  let building = false;
  return {
    name: "wasm-hot-rebuild",
    configureServer(server) {
      server.watcher.on("change", (path) => {
        if (building || !/wasm\/(src\/.*\.rs|Cargo\.(toml|lock))$/.test(path)) return;
        building = true;
        server.config.logger.info("Rebuilding WASM...", { timestamp: true });
        try {
          execSync(WASM_BUILD, { stdio: "inherit" });
          server.config.logger.info("WASM rebuild complete", { timestamp: true });
        } catch {
          server.config.logger.error("WASM rebuild failed", { timestamp: true });
        } finally {
          building = false;
        }
      });
    },
  };
}

/**
 * OFFLINE=1: one JS chunk, one CSS file and every asset (wasm included)
 * inlined as a data URL, so scripts/inline-offline.mjs can fold the build into
 * a single HTML file that opens from file://. Runs after Slidev's own config
 * hook, whose manualChunks would otherwise conflict with codeSplitting: false.
 */
function offlineBundle(): Plugin {
  return {
    name: "offline-bundle",
    apply: "build",
    enforce: "post",
    config(config) {
      const output = config.build?.rollupOptions?.output;
      if (output && !Array.isArray(output)) {
        delete output.manualChunks;
        delete output.chunkFileNames;
      }
      return {
        build: {
          assetsInlineLimit: () => true,
          cssCodeSplit: false,
          modulePreload: false,
          rollupOptions: { output: { codeSplitting: false } },
        },
      };
    },
  };
}

// Slidev merges this file into its own Vite config.
export default defineConfig({
  staged: {
    "*": "vp check --fix",
  },
  fmt: {
    // The markdown formatter splits Slidev's per-slide frontmatter
    // (`---` / `layout: …` / `---`) with blank lines, which breaks it.
    ignorePatterns: ["slides.md"],
  },
  lint: {
    jsPlugins: [{ name: "vite-plus", specifier: "vite-plus/oxlint-plugin" }],
    rules: { "vite-plus/prefer-vite-plus-imports": "error" },
  },
  run: {
    tasks: {
      "wasm:build": {
        command: WASM_BUILD,
        // Uncached: with the [patch] in wasm/Cargo.toml pointing oxifoc-core
        // at a local checkout, vp's input globs cannot see its changes. An
        // incremental cargo build is fast anyway.
        cache: false,
      },
    },
  },
  plugins: [
    wasmHotRebuild(),
    interloquarium(),
    ...(process.env.OFFLINE === "1" ? [offlineBundle()] : []),
  ],
  server: {
    watch: {
      ignored: ["**/wasm/target/**"],
    },
  },
});
