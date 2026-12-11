import { useCallback, useState } from 'react';
import { useToast } from '@/hooks/use-toast';
import { downloadSTEPFile } from '@/utils/downloadUtils';
import {
  StepExportFailure,
  exportStepFromStl,
  isStepEngineLoaded,
} from '@/utils/stepExport';
import type { StepExportProgress } from '@/worker/stepTypes';

function formatDeviation(mm: number): string {
  if (!Number.isFinite(mm)) return 'unknown';
  if (mm < 0.001) return `${(mm * 1000).toFixed(2)} µm`;
  return `${mm.toFixed(3)} mm`;
}

function failureTitle(code: StepExportFailure['code']): string {
  switch (code) {
    case 'faceted-only':
      return 'STEP needs analytic geometry';
    case 'not-solid':
      return 'Model is not a closed solid';
    case 'too-complex':
      return 'Model is too complex for STEP';
    case 'engine-load-failed':
      return 'STEP engine failed to load';
    case 'invalid-input':
      return 'Nothing to export';
    default:
      return 'STEP export failed';
  }
}

/**
 * Shared STEP export flow for the desktop and mobile parameter panels.
 *
 * Keeps the heavy conversion out of React: the hook only owns the spinner and
 * the user-facing toasts. The worker is created on first use and reused.
 */
export function useStepExport(stl: Blob | undefined) {
  const { toast } = useToast();
  const [isExporting, setIsExporting] = useState(false);
  const [progress, setProgress] = useState<StepExportProgress | null>(null);

  const exportStep = useCallback(async () => {
    if (!stl || isExporting) return;

    const firstLoad = !isStepEngineLoaded();
    setIsExporting(true);
    setProgress(firstLoad ? 'engine' : 'reconstructing');

    if (firstLoad) {
      toast({
        title: 'Preparing the STEP engine',
        description:
          'The first STEP export downloads a ~25 MB geometry engine. Later exports reuse it.',
      });
    }

    try {
      const result = await exportStepFromStl(stl, { onProgress: setProgress });
      downloadSTEPFile(result.step);

      const { meta } = result;
      const details = [
        `${meta.faces.toLocaleString()} analytic faces`,
        `${meta.bodies} ${meta.bodies === 1 ? 'solid body' : 'solid bodies'}`,
        `max deviation ${formatDeviation(meta.maxDeviationMm)}`,
      ];
      if (meta.features.length > 0) {
        details.push(meta.features.slice(0, 2).join(', '));
      }

      toast({
        title: 'STEP file exported',
        description: `${details.join(' · ')}. Opens as an editable solid in SolidWorks, Creo, and AutoCAD.`,
      });
    } catch (error) {
      const failure =
        error instanceof StepExportFailure
          ? error
          : new StepExportFailure({
              code: 'unexpected',
              message: error instanceof Error ? error.message : String(error),
            });
      console.error('[STEP] Export failed:', failure);
      toast({
        title: failureTitle(failure.code),
        description: failure.message,
        variant: 'destructive',
      });
    } finally {
      setIsExporting(false);
      setProgress(null);
    }
  }, [isExporting, stl, toast]);

  return { exportStep, isExporting, progress };
}
