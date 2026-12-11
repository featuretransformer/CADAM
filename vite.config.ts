import { sentryVitePlugin } from '@sentry/vite-plugin';
import { tanstackStart } from '@tanstack/react-start/plugin/vite';
import { nitro } from 'nitro/vite';
import fs from 'node:fs';
import path from 'path';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';

const appBase = '/cadam';
const normalizedAppBase = appBase.replace(/\/$/, '');

function serveOpenScadWasmInDev(): Plugin {
  return {
    name: 'serve-openscad-wasm-in-dev',
    configureServer(server) {
      const wasmPath = path.resolve(
        __dirname,
        'src/vendor/openscad-wasm/openscad.wasm',
      );

      server.middlewares.use((req, res, next) => {
        if (!req.url) return next();

        const url = new URL(req.url, 'http://localhost');
        if (
          url.pathname !==
          `${normalizedAppBase}/src/vendor/openscad-wasm/openscad.wasm`
        ) {
          return next();
        }

        res.statusCode = 200;
        res.setHeader('Content-Type', 'application/wasm');
        res.setHeader('Cache-Control', 'no-cache');
        fs.createReadStream(wasmPath)
          .on('error', (error) => next(error))
          .pipe(res);
      });
    },
  };
}

/**
 * Serve the STEP exporter's engine binaries in dev.
 *
 * The STEP worker fetches `occt-wasm.wasm` and the mesh engine's
 * `index_bg.wasm` from `node_modules` URLs produced by Vite's `?url` imports.
 * TanStack Start's dev HTML fallback answers those same-origin fetches
 * (`Sec-Fetch-Dest: empty`) with `index.html`, which then fails
 * `WebAssembly.instantiate` with "expected magic word". Production serves the
 * hashed copies from `assets/`, so this middleware is dev-only.
 */
function serveStepEngineWasmInDev(): Plugin {
  return {
    name: 'serve-step-engine-wasm-in-dev',
    configureServer(server) {
      const wasmFiles = new Map<string, string>([
        [
          `${normalizedAppBase}/node_modules/occt-wasm/dist/occt-wasm.wasm`,
          path.resolve(__dirname, 'node_modules/occt-wasm/dist/occt-wasm.wasm'),
        ],
        [
          `${normalizedAppBase}/node_modules/brepjs-mesh2solid/wasm/index_bg.wasm`,
          path.resolve(
            __dirname,
            'node_modules/brepjs-mesh2solid/wasm/index_bg.wasm',
          ),
        ],
      ]);

      server.middlewares.use((req, res, next) => {
        if (!req.url) return next();

        const url = new URL(req.url, 'http://localhost');
        // Vite serves `?url` imports as a JavaScript module that exports the
        // asset path. Let those through; only the follow-up asset fetch (no
        // `import` query) needs the raw bytes.
        if (url.searchParams.has('import')) return next();

        const wasmPath = wasmFiles.get(url.pathname);
        if (!wasmPath) return next();

        res.statusCode = 200;
        res.setHeader('Content-Type', 'application/wasm');
        res.setHeader('Cache-Control', 'no-cache');
        fs.createReadStream(wasmPath)
          .on('error', (error) => next(error))
          .pipe(res);
      });
    },
  };
}

export default defineConfig({
  base: appBase,
  plugins: [
    serveOpenScadWasmInDev(),
    serveStepEngineWasmInDev(),
    tanstackStart({
      router: {
        basepath: normalizedAppBase,
      },
      spa: {
        enabled: true,
        maskPath: normalizedAppBase,
      },
    }),
    nitro({
      baseURL: normalizedAppBase,
      inlineDynamicImports: true,
    }),
    react(),
    sentryVitePlugin({
      org: 'adamcad',
      project: 'adamcad',
    }),
  ],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
      '@shared': path.resolve(__dirname, './shared'),
    },
  },
  build: {
    chunkSizeWarningLimit: 1000,

    outDir: 'dist/cadam',
    emptyOutDir: true,

    sourcemap: true,
  },
  environments: {
    client: {
      build: {
        outDir: 'dist/cadam',
        rollupOptions: {
          output: {
            manualChunks(id) {
              if (
                id.includes('/node_modules/react/') ||
                id.includes('/node_modules/react-dom/') ||
                id.includes('/node_modules/@tanstack/react-router/') ||
                id.includes('/node_modules/@tanstack/react-start/') ||
                id.includes('/node_modules/lucide-react/')
              ) {
                return 'vendor';
              }
            },
          },
        },
      },
    },
    server: {
      build: {
        outDir: 'dist/server',
      },
    },
  },
  preview: {
    port: 4173,
    host: true,
  },
  server: {
    port: 3000,
    strictPort: true,
    open: false,
  },
  optimizeDeps: {
    exclude: ['@zip.js/zip.js', 'three', 'three-stdlib', '@sentry/vite-plugin'],
  },
});
