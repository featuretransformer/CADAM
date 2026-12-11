/**
 * Lazy STEP reconstruction worker.
 *
 * OpenSCAD's kernel is mesh-only, so a real, editable STEP solid has to be
 * rebuilt from the STL we already generate. `brepjs-mesh2solid` segments the
 * mesh into analytic surfaces (planes, cylinders, cones, spheres, tori),
 * sews them into a valid B-rep solid, and `brepjs` exports it as AP214 STEP.
 *
 * This worker is only spawned when the user picks STEP, so the ~25 MB of
 * WASM (`occt-wasm` + the mesh engine) never lands in the normal bundle.
 *
 * Quality gate: tier 0 is a faceted solid (one planar face per triangle) and
 * is rejected. A STEP file like that opens as an uneditable triangle soup in
 * SolidWorks/Creo/AutoCAD, which is exactly what this feature exists to
 * avoid. We require tier 1 (analytic surfaces) or tier 2 (feature program).
 */

import { OcctWasmAdapter, exportSTEPConfigured, registerKernel } from 'brepjs';
import { loadMeshEngine, meshToSolid } from 'brepjs-mesh2solid';
import meshEngineWasm from 'brepjs-mesh2solid/index_bg.wasm?url';
import { OcctKernel } from 'occt-wasm';
import occtWasmUrl from 'occt-wasm/dist/occt-wasm.wasm?url';
import type {
  StepExportErrorCode,
  StepExportFeatureSummary,
  StepWorkerRequest,
  StepWorkerResponse,
} from './stepTypes';

/** Refuse absurd meshes early; the reconstruction is O(triangles) with a large constant. */
const MAX_TRIANGLES = 1_000_000;
/** Budget handed to the mesh engine after repair/decimation. */
const MESH_TRIANGLE_BUDGET = 400_000;

let enginePromise: Promise<void> | null = null;

function post(message: StepWorkerResponse): void {
  self.postMessage(message);
}

/**
 * Fetch a WASM asset and verify it is a real WebAssembly binary.
 *
 * Emscripten and wasm-bindgen both accept binary sources, and handing them
 * bytes lets us catch the common deployment failure where a dev server or SPA
 * fallback answers an asset request with `index.html` (HTTP 200, HTML body).
 * Passing a URL would defer that failure into `WebAssembly.instantiate`, which
 * only reports the cryptic "expected magic word" error.
 */
async function fetchWasm(url: string, label: string): Promise<ArrayBuffer> {
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(
      `${label} failed to download from ${url} (HTTP ${response.status}).`,
    );
  }
  const bytes = await response.arrayBuffer();
  if (bytes.byteLength < 4) {
    throw new Error(`${label} downloaded an empty file from ${url}.`);
  }
  const magic = new Uint8Array(bytes, 0, 4);
  if (
    magic[0] !== 0x00 ||
    magic[1] !== 0x61 ||
    magic[2] !== 0x73 ||
    magic[3] !== 0x6d
  ) {
    throw new Error(
      `${label} did not return a WebAssembly binary from ${url}; the server answered with ${
        new TextDecoder().decode(new Uint8Array(bytes, 0, 12)).startsWith('<!')
          ? 'an HTML page'
          : 'an unexpected file'
      }.`,
    );
  }
  return bytes;
}

/**
 * Load both WASM engines once per worker. `brepjs`'s own `init()` resolves
 * `occt-wasm` through a bare dynamic import that bundlers leave untouched
 * (`@vite-ignore`), so we initialise the kernel explicitly and register the
 * adapter ourselves.
 */
async function ensureEngines(): Promise<void> {
  if (!enginePromise) {
    enginePromise = (async () => {
      const [occtBytes, meshBytes] = await Promise.all([
        fetchWasm(occtWasmUrl, 'The OCCT kernel'),
        fetchWasm(meshEngineWasm, 'The mesh reconstruction engine'),
      ]);
      const kernel = await OcctKernel.init({ wasm: occtBytes });
      registerKernel('occt-wasm', OcctWasmAdapter.fromKernel(kernel));
      await loadMeshEngine(meshBytes);
    })().catch((error) => {
      // Allow a later attempt (e.g. a transient fetch failure) to retry.
      enginePromise = null;
      throw error;
    });
  }
  return enginePromise;
}

function describeError(error: unknown): string {
  if (error instanceof Error && error.message) return error.message;
  if (error && typeof error === 'object') {
    const message = (error as { message?: unknown }).message;
    if (typeof message === 'string' && message) return message;
    try {
      return JSON.stringify(error);
    } catch {
      // Fall through to String().
    }
  }
  return String(error);
}

/**
 * Binary STL stores the triangle count in the header; confirm it against the
 * byte length so a corrupt/ASCII file doesn't produce a nonsense count.
 */
function countStlTriangles(bytes: ArrayBuffer): number | null {
  if (bytes.byteLength < 84) return null;
  const declared = new DataView(bytes).getUint32(80, true);
  if (84 + declared * 50 === bytes.byteLength) return declared;

  const header = new TextDecoder()
    .decode(new Uint8Array(bytes, 0, Math.min(bytes.byteLength, 256)))
    .trimStart();
  if (!/^solid\b/i.test(header)) return null;

  // ASCII STL fallback. Rare here (OpenSCAD emits binary), but cheap enough.
  const text = new TextDecoder().decode(new Uint8Array(bytes));
  return (text.match(/facet\s+normal/gi) ?? []).length;
}

type Failure = { code: StepExportErrorCode; message: string };

async function convert(id: number, stl: ArrayBuffer): Promise<void> {
  const triangles = countStlTriangles(stl);
  if (triangles === 0) {
    throw {
      code: 'invalid-input',
      message: 'The STL is empty. Build a model before exporting STEP.',
    } satisfies Failure;
  }
  if (triangles !== null && triangles > MAX_TRIANGLES) {
    throw {
      code: 'too-complex',
      message: `This model has ${triangles.toLocaleString()} triangles, above the ${MAX_TRIANGLES.toLocaleString()} triangle limit for STEP reconstruction. Lower the circle resolution ($fn) or simplify the model, then try again.`,
    } satisfies Failure;
  }

  post({ id, progress: 'engine' });
  try {
    await ensureEngines();
  } catch (error) {
    throw {
      code: 'engine-load-failed',
      message: `The STEP geometry engine failed to load. Check your connection and try again. (${describeError(error)})`,
    } satisfies Failure;
  }

  post({ id, progress: 'reconstructing' });
  const conversion = await meshToSolid(stl, {
    fileName: 'model.stl',
    units: 'mm',
    tier: 2,
    maxTriangles: MESH_TRIANGLE_BUDGET,
  });

  if (!conversion.ok) {
    throw {
      code: 'conversion-failed',
      message: `The mesh could not be rebuilt as a solid. ${describeError(conversion.error)}`,
    } satisfies Failure;
  }

  const { shape, solid, report } = conversion.value;

  try {
    if (report.input.triangles === 0) {
      throw {
        code: 'invalid-input',
        message: 'The STL contained no usable triangles.',
      } satisfies Failure;
    }

    // Tier 0 is a faceted (triangle-soup) solid: formally STEP, practically
    // uneditable in SolidWorks/Creo/AutoCAD. Never export it silently.
    if (report.tierReached < 1) {
      const reason = report.tier1?.fallbackReason;
      throw {
        code: 'faceted-only',
        message: `STEP export needs analytic faces (planes, cylinders), but this shape could only be rebuilt as flat facets.${reason ? ` Reason: ${reason}` : ''} Organic or heavily curved models can't be exported as an editable solid yet — use STL instead.`,
      } satisfies Failure;
    }

    const bodyCount = report.bodies.length;
    const openBodies = report.bodies.filter(
      (body) => !body.closed || !body.manifold,
    ).length;
    if (bodyCount === 0 || openBodies > 0 || (!solid && bodyCount === 1)) {
      throw {
        code: 'not-solid',
        message: `The mesh is not a closed, manifold solid (${bodyCount} bodies, ${openBodies} open). Check for non-manifold geometry or holes, then try again.`,
      } satisfies Failure;
    }

    post({ id, progress: 'exporting' });
    const exported = exportSTEPConfigured([{ shape, name: 'CADAM model' }], {
      unit: 'mm',
      schema: 214,
    });
    if (!exported.ok) {
      throw {
        code: 'export-failed',
        message: `The reconstructed solid could not be written as STEP. ${describeError(exported.error)}`,
      } satisfies Failure;
    }

    const meta: StepExportFeatureSummary = {
      tierReached: report.tierReached as 1 | 2,
      faces: report.faces.faces,
      triangles: report.input.triangles,
      bodies: report.bodies.filter((body) => body.closed).length,
      maxDeviationMm: report.deviation.max,
      rmsDeviationMm: report.deviation.rms,
      features: [...(report.tier2?.features ?? [])],
      warnings: [...report.warnings],
    };

    post({ id, ok: true, step: exported.value, meta });
  } finally {
    try {
      shape.delete();
    } catch {
      // Already disposed by a failing kernel call; nothing to reclaim.
    }
  }
}

self.addEventListener('message', (event: MessageEvent<StepWorkerRequest>) => {
  const data = event.data;
  if (
    !data ||
    typeof data.id !== 'number' ||
    !(data.stl instanceof ArrayBuffer)
  ) {
    return;
  }

  void convert(data.id, data.stl).catch((error: unknown) => {
    const failure =
      error &&
      typeof error === 'object' &&
      'code' in error &&
      'message' in error
        ? (error as Failure)
        : {
            code: 'unexpected' as const,
            message: describeError(error),
          };
    post({
      id: data.id,
      ok: false,
      code: failure.code,
      message: failure.message,
    });
  });
});
