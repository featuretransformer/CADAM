/**
 * Main-thread entry point for STEP export.
 *
 * Owns a lazily-created singleton worker, request routing, and a hard timeout.
 * The worker is terminated after a timeout or crash so a hung OCCT call can
 * never wedge subsequent exports.
 */

import type {
  StepExportErrorCode,
  StepExportFeatureSummary,
  StepExportProgress,
  StepWorkerRequest,
  StepWorkerResponse,
} from '@/worker/stepTypes';

export type StepExportResult = {
  step: string;
  meta: StepExportFeatureSummary;
};

export type StepExportError = {
  code: StepExportErrorCode;
  message: string;
};

export class StepExportFailure extends Error {
  readonly code: StepExportErrorCode;

  constructor({ code, message }: StepExportError) {
    super(message);
    this.name = 'StepExportFailure';
    this.code = code;
  }
}

export type StepExportOptions = {
  /** Hard limit per export, including first-time engine download. Default 180s. */
  timeoutMs?: number;
  /** Coarse phase updates for the UI. */
  onProgress?: (progress: StepExportProgress) => void;
};

type PendingExport = {
  resolve: (result: StepExportResult) => void;
  reject: (error: StepExportFailure) => void;
  onProgress?: (progress: StepExportProgress) => void;
  timer: ReturnType<typeof setTimeout>;
};

const DEFAULT_TIMEOUT_MS = 180_000;

let worker: Worker | null = null;
let nextRequestId = 1;
let engineLoaded = false;
const pending = new Map<number, PendingExport>();

/** True once a STEP export has completed in this page session. */
export function isStepEngineLoaded(): boolean {
  return engineLoaded;
}

function disposeWorker(error: StepExportFailure): void {
  worker?.terminate();
  worker = null;
  pending.forEach((request) => {
    clearTimeout(request.timer);
    request.reject(error);
  });
  pending.clear();
}

function getWorker(): Worker {
  if (worker) return worker;

  const instance = new Worker(
    new URL('../worker/stepWorker.ts', import.meta.url),
    {
      type: 'module',
    },
  );
  instance.addEventListener(
    'message',
    (event: MessageEvent<StepWorkerResponse>) => {
      const data = event.data;
      if (!data || typeof data.id !== 'number') return;
      const request = pending.get(data.id);
      if (!request) return;

      if ('progress' in data) {
        request.onProgress?.(data.progress);
        return;
      }

      pending.delete(data.id);
      clearTimeout(request.timer);
      if (data.ok) {
        engineLoaded = true;
        request.resolve({ step: data.step, meta: data.meta });
      } else {
        request.reject(new StepExportFailure(data));
      }
    },
  );
  instance.addEventListener('error', (event) => {
    event.preventDefault();
    disposeWorker(
      new StepExportFailure({
        code: 'unexpected',
        message:
          event.message ||
          'The STEP worker crashed. This model may be too complex to reconstruct.',
      }),
    );
  });
  instance.addEventListener('messageerror', () => {
    disposeWorker(
      new StepExportFailure({
        code: 'unexpected',
        message: 'The STEP worker returned an unreadable response.',
      }),
    );
  });

  worker = instance;
  return instance;
}

/**
 * Reconstruct the STL as an analytic B-rep solid and return AP214 STEP text.
 *
 * Rejects with a `StepExportFailure` whose `code` distinguishes faceted-only
 * geometry (`faceted-only`), non-solid meshes, timeouts, and engine failures.
 */
export async function exportStepFromStl(
  stl: Blob,
  options: StepExportOptions = {},
): Promise<StepExportResult> {
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const instance = getWorker();
  const id = nextRequestId++;

  let stlBuffer: ArrayBuffer;
  try {
    stlBuffer = await stl.arrayBuffer();
  } catch (error) {
    throw new StepExportFailure({
      code: 'invalid-input',
      message: `Could not read the STL for STEP export. ${
        error instanceof Error ? error.message : String(error)
      }`,
    });
  }
  if (stlBuffer.byteLength === 0) {
    throw new StepExportFailure({
      code: 'invalid-input',
      message: 'The STL is empty. Build a model before exporting STEP.',
    });
  }

  return new Promise<StepExportResult>((resolve, reject) => {
    const timer = setTimeout(() => {
      pending.delete(id);
      disposeWorker(
        new StepExportFailure({
          code: 'unexpected',
          message:
            'STEP export timed out while reconstructing the solid. The model is likely too complex for the browser engine — try lowering its curve resolution or exporting STL instead.',
        }),
      );
    }, timeoutMs);

    pending.set(id, {
      resolve,
      reject,
      onProgress: options.onProgress,
      timer,
    });

    const request: StepWorkerRequest = { id, stl: stlBuffer };
    try {
      instance.postMessage(request, [stlBuffer]);
    } catch (error) {
      pending.delete(id);
      clearTimeout(timer);
      reject(
        new StepExportFailure({
          code: 'unexpected',
          message: `Could not start the STEP worker. ${
            error instanceof Error ? error.message : String(error)
          }`,
        }),
      );
    }
  });
}
