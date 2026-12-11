import { History, Redo2, Undo2 } from 'lucide-react';
import type { CadVersion } from '@shared/cadState';
import { Button } from '@/components/ui/button';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover';
import { ScrollArea } from '@/components/ui/scroll-area';

interface VersionHistoryProps {
  versions: CadVersion[];
  currentKey?: string;
  onRestore: (version: CadVersion) => void;
  onUndo: () => void;
  onRedo: () => void;
  canUndo: boolean;
  canRedo: boolean;
  disabled?: boolean;
  compact?: boolean;
}

/**
 * Undo / redo / version-list controls for the current CAD branch.
 *
 * Every restore is append-only: the target artifact is inserted as a new
 * assistant message, so the version list grows instead of rewriting history.
 * Undo therefore steps back from the current version (or from the version a
 * restore copied, via `restoredFromKey`), while redo replays versions the user
 * left in this session.
 */
export function VersionHistory({
  versions,
  currentKey,
  onRestore,
  onUndo,
  onRedo,
  canUndo,
  canRedo,
  disabled = false,
  compact = false,
}: VersionHistoryProps) {
  const newestFirst = [...versions].reverse();

  return (
    <div className="flex items-center gap-1">
      <Button
        variant="ghost"
        size="icon"
        className="h-8 w-8 rounded-full p-0 text-adam-text-primary transition-colors [@media(hover:hover)]:hover:bg-adam-neutral-950 [@media(hover:hover)]:hover:text-adam-neutral-10"
        disabled={disabled || !canUndo}
        onClick={onUndo}
        aria-label="Undo last CAD version"
        title="Undo last CAD version"
      >
        <Undo2 className="h-4 w-4" />
      </Button>
      <Button
        variant="ghost"
        size="icon"
        className="h-8 w-8 rounded-full p-0 text-adam-text-primary transition-colors [@media(hover:hover)]:hover:bg-adam-neutral-950 [@media(hover:hover)]:hover:text-adam-neutral-10"
        disabled={disabled || !canRedo}
        onClick={onRedo}
        aria-label="Redo CAD version"
        title="Redo CAD version"
      >
        <Redo2 className="h-4 w-4" />
      </Button>
      <Popover>
        <PopoverTrigger asChild>
          <Button
            variant="ghost"
            className={`h-8 rounded-full px-2 text-adam-text-primary transition-colors [@media(hover:hover)]:hover:bg-adam-neutral-950 [@media(hover:hover)]:hover:text-adam-neutral-10 ${
              compact ? 'gap-1' : 'gap-1.5'
            }`}
            disabled={disabled || versions.length === 0}
            aria-label="Open CAD version history"
            title="CAD version history"
          >
            <History className="h-4 w-4" />
            <span className="text-xs tabular-nums">{versions.length}</span>
          </Button>
        </PopoverTrigger>
        <PopoverContent
          align="end"
          className="w-80 border border-adam-neutral-700 bg-adam-neutral-800 p-0 text-adam-text-primary shadow-lg"
        >
          <div className="flex items-center justify-between border-b border-adam-neutral-700 px-4 py-3">
            <div>
              <p className="text-sm font-semibold">CAD versions</p>
              <p className="text-[11px] text-adam-text-secondary">
                Restoring appends a new version
              </p>
            </div>
            <span className="text-xs tabular-nums text-adam-text-secondary">
              {versions.length}
            </span>
          </div>
          <ScrollArea className="max-h-80">
            <div className="flex flex-col gap-1 p-2">
              {newestFirst.map((version) => {
                const isCurrent = version.key === currentKey;
                return (
                  <div
                    key={version.key}
                    className={`rounded-md border px-3 py-2 ${
                      isCurrent
                        ? 'border-adam-blue/60 bg-adam-blue/10'
                        : 'border-transparent hover:bg-adam-neutral-700/50'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-2">
                        <span className="font-mono text-xs text-adam-text-secondary">
                          {version.label}
                        </span>
                        <span className="truncate text-xs font-medium">
                          {version.artifact.title}
                        </span>
                      </div>
                      {isCurrent ? (
                        <span className="shrink-0 rounded-full bg-adam-blue/20 px-2 py-0.5 text-[10px] font-medium text-adam-blue">
                          Current
                        </span>
                      ) : (
                        <Button
                          variant="ghost"
                          size="sm"
                          className="hover:bg-adam-neutral-600 h-6 shrink-0 rounded px-2 text-[11px] text-adam-text-primary"
                          disabled={disabled}
                          onClick={() => onRestore(version)}
                        >
                          Restore
                        </Button>
                      )}
                    </div>
                    <p className="mt-1 line-clamp-2 text-[11px] leading-snug text-adam-text-secondary">
                      {version.instruction}
                    </p>
                    {version.restoredFromKey && (
                      <p className="mt-0.5 text-[10px] text-adam-text-secondary/70">
                        Restored copy
                      </p>
                    )}
                  </div>
                );
              })}
            </div>
          </ScrollArea>
        </PopoverContent>
      </Popover>
    </div>
  );
}
