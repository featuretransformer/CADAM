import type { AppUIMessage } from './chatAi.ts';
import {
  asParametricParts,
  getParametricText,
  isParametricArtifact,
} from './parametricParts.ts';
import parseParameters from './parseParameters.ts';
import type { Parameter, ParametricArtifact } from './types.ts';

/**
 * A single successful, compiled CAD artifact on the current conversation
 * branch. Chat history is the storage layer; this projection is the
 * authoritative CAD state the server and the viewport read from.
 *
 * `key` is stable for the lifetime of the message (`messageId:toolCallId`)
 * and is what version restore operations point back to.
 */
export type CadVersion = {
  key: string;
  messageId: string;
  toolCallId: string;
  artifact: ParametricArtifact;
  /** The user instruction that produced this version. */
  instruction: string;
  versionNumber: number;
  label: string;
  /**
   * Set when this version was created by restoring another version. Points at
   * the restored version's key so undo can step past the restore copy.
   */
  restoredFromKey?: string;
};

export type CadState = {
  current: CadVersion | null;
  versions: CadVersion[];
  parameters: Parameter[];
};

type ToolPart = AppUIMessage['parts'][number];

function toolOutput(part: ToolPart): unknown {
  return (part as { output?: unknown }).output;
}

/**
 * Returns the artifact for a *successfully compiled* CAD tool part, or null.
 *
 * This is deliberately stricter than `getBuildParametricModelOutput` in
 * `parametricParts.ts`: that helper also returns the tool input while a build
 * is still pending and has no way to know whether compilation succeeded. The
 * viewport, version list, and prompt context must never treat a pending or
 * failed build as the current model.
 */
export function successfulArtifactFromPart(part: ToolPart): {
  artifact: ParametricArtifact;
  toolCallId: string;
  restoredFromKey?: string;
} | null {
  if (!('toolCallId' in part) || typeof part.toolCallId !== 'string') {
    return null;
  }
  if (!('state' in part) || part.state !== 'output-available') {
    return null;
  }

  if (part.type === 'tool-build_parametric_model') {
    const output = toolOutput(part) as { status?: unknown } | undefined;
    if (output?.status !== 'success' || !isParametricArtifact(part.input)) {
      return null;
    }
    return { artifact: part.input, toolCallId: part.toolCallId };
  }

  if (
    part.type === 'tool-modify_parametric_parameters' ||
    part.type === 'tool-restore_cad_version'
  ) {
    const output = toolOutput(part) as
      | { status?: unknown; artifact?: unknown; restoredFromKey?: unknown }
      | undefined;
    if (
      output?.status !== 'success' ||
      !isParametricArtifact(output.artifact)
    ) {
      return null;
    }
    return {
      artifact: output.artifact,
      toolCallId: part.toolCallId,
      restoredFromKey:
        typeof output.restoredFromKey === 'string'
          ? output.restoredFromKey
          : undefined,
    };
  }

  return null;
}

/**
 * Project the conversation branch into the authoritative CAD state.
 *
 * Only successful artifacts count. A failed or still-compiling
 * `build_parametric_model` part is ignored, so the last good model remains
 * current until a new one validates.
 */
export function selectCadState(messages: readonly AppUIMessage[]): CadState {
  const versions: CadVersion[] = [];
  let instruction = 'Initial model';

  for (const message of messages) {
    if (message.role === 'user') {
      const text = getParametricText(message.parts).trim();
      if (text) instruction = text;
      continue;
    }
    if (message.role !== 'assistant') continue;

    const restoreSource =
      typeof message.metadata?.cadRestoreSource === 'string'
        ? message.metadata.cadRestoreSource
        : undefined;

    for (const part of asParametricParts(message.parts)) {
      const success = successfulArtifactFromPart(part);
      if (!success) continue;

      const versionNumber = versions.length + 1;
      versions.push({
        key: `${message.id}:${success.toolCallId}`,
        messageId: message.id,
        toolCallId: success.toolCallId,
        // The model-emitted `version` field is not trustworthy (it is usually
        // "v1" on every build). Position in the branch is the source of truth.
        artifact: { ...success.artifact, version: `v${versionNumber}` },
        instruction,
        versionNumber,
        label: `v${versionNumber}`,
        restoredFromKey: success.restoredFromKey ?? restoreSource,
      });
    }
  }

  const current = versions.at(-1) ?? null;
  return {
    current,
    versions,
    parameters: current ? parseParameters(current.artifact.code) : [],
  };
}

export function getCurrentCadArtifact(
  messages: readonly AppUIMessage[],
): ParametricArtifact | undefined {
  return selectCadState(messages).current?.artifact;
}

function formatValue(value: Parameter['value']): string {
  if (typeof value === 'string') return JSON.stringify(value);
  if (Array.isArray(value)) return JSON.stringify(value);
  return String(value);
}

function formatParameter(parameter: Parameter): string {
  const type =
    parameter.type ??
    (typeof parameter.value === 'boolean'
      ? 'boolean'
      : typeof parameter.value === 'number'
        ? 'number'
        : 'string');
  const details: string[] = [type];

  if (formatValue(parameter.defaultValue) !== formatValue(parameter.value)) {
    details.push(`default ${formatValue(parameter.defaultValue)}`);
  }
  if (parameter.range) {
    const min = parameter.range.min;
    const step = parameter.range.step;
    const max = parameter.range.max;
    if (min !== undefined || max !== undefined) {
      const range = [min, step, max]
        .filter((value): value is number => value !== undefined)
        .join(':');
      details.push(`range ${range}`);
    }
  }
  if (parameter.options?.length) {
    details.push(
      `options ${parameter.options.map((option) => String(option.value)).join(', ')}`,
    );
  }
  if (parameter.description) {
    details.push(parameter.description);
  }

  return `- ${parameter.name} = ${formatValue(parameter.value)} (${details.join('; ')})`;
}

function truncate(text: string, maxLength: number): string {
  const singleLine = text.replace(/\s+/g, ' ').trim();
  return singleLine.length > maxLength
    ? `${singleLine.slice(0, maxLength - 1)}…`
    : singleLine;
}

/**
 * Compact, explicit "current model" block injected into the system prompt.
 *
 * The conversation transcript already contains every artifact ever built, so
 * without this block the model has to infer which one is current from tool
 * ordering. Injecting the resolved state removes that ambiguity, keeps the
 * model from resurrecting a failed build, and lets follow-up edits target the
 * actual live parameters.
 */
export function buildCadContextPrompt(
  state: CadState,
  { maxVersions = 8 }: { maxVersions?: number } = {},
): string {
  if (!state.current) return '';

  const lines: string[] = [
    '# CURRENT CAD STATE',
    '',
    `Current model: ${state.current.artifact.title} (${state.current.label})`,
    'This is the authoritative live model. Ignore any earlier tool call in the',
    'conversation that shows different code. The user can see this model in the',
    'viewport.',
    '',
    'Editable parameters:',
  ];

  if (state.parameters.length === 0) {
    lines.push('- (none — this model has no top-level Customizer parameters)');
  } else {
    for (const parameter of state.parameters) {
      lines.push(formatParameter(parameter));
    }
  }

  const recent = state.versions.slice(-maxVersions);
  if (recent.length > 0) {
    lines.push('', 'Version history (oldest → newest):');
    for (const version of recent) {
      const restored = version.restoredFromKey
        ? ` [restored from ${version.label}]`
        : '';
      lines.push(
        `- ${version.label}: "${truncate(version.instruction, 120)}"${restored}`,
      );
    }
  }

  lines.push(
    '',
    'Current OpenSCAD source:',
    '```openscad',
    state.current.artifact.code,
    '```',
  );

  return lines.join('\n');
}
