/**
 * Wire protocol for the lazy STEP reconstruction worker.
 *
 * The worker is the only place that touches `brepjs`, `occt-wasm` and
 * `brepjs-mesh2solid`. Keeping the protocol in a dependency-free module lets
 * the main thread import the types without pulling the ~25 MB WASM stack into
 * the main bundle.
 */

export type StepExportErrorCode =
  | 'invalid-input'
  | 'too-complex'
  | 'engine-load-failed'
  | 'conversion-failed'
  | 'faceted-only'
  | 'not-solid'
  | 'export-failed'
  | 'unexpected';

export type StepExportFeatureSummary = {
  /** Highest reconstruction tier reached: 1 = analytic surfaces, 2 = feature program. */
  tierReached: 1 | 2;
  /** B-rep faces in the exported shape. */
  faces: number;
  /** Input triangles after repair. */
  triangles: number;
  /** Bodies (solids) in the result. */
  bodies: number;
  /** Largest deviation between the source mesh and the reconstructed solid, in mm. */
  maxDeviationMm: number;
  /** RMS deviation, in mm. */
  rmsDeviationMm: number;
  /** Recognized features when tier 2 succeeded (e.g. "extruded slab with holes"). */
  features: string[];
  warnings: string[];
};

export type StepWorkerRequest = {
  id: number;
  /** Binary STL bytes (OpenSCAD output, millimetres). */
  stl: ArrayBuffer;
};

export type StepExportProgress = 'engine' | 'reconstructing' | 'exporting';

export type StepWorkerResponse =
  | {
      id: number;
      ok: true;
      /** STEP AP214 text. */
      step: string;
      meta: StepExportFeatureSummary;
    }
  | {
      id: number;
      ok: false;
      code: StepExportErrorCode;
      message: string;
    }
  | {
      id: number;
      progress: StepExportProgress;
    };
