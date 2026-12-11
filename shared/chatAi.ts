import { tool, type InferUITools, type UIMessage } from 'ai';
import { z } from 'zod';
import type { MeshFileType, Model } from './types.ts';

export const createMeshInputSchema = z.object({
  text: z.string().optional(),
  imageIds: z.array(z.string()).optional(),
  meshId: z.string().optional(),
  model: z.enum(['fast', 'quality', 'ultra']).optional(),
  meshTopology: z.enum(['quads', 'polys']).optional(),
  polygonCount: z.number().optional(),
});

export const createMeshOutputSchema = z.object({
  id: z.string(),
  fileType: z.enum(['glb', 'stl', 'obj', 'fbx']),
});

export const parametricArtifactSchema = z.object({
  title: z.string().min(1),
  version: z.string().default('v1'),
  code: z.string().min(20),
});

export const parametricCompileOutputSchema = z.object({
  status: z.literal('success'),
  message: z.string(),
  inspection: z
    .object({
      views: z.array(
        z.enum(['ISO', 'FRONT', 'BACK', 'LEFT', 'RIGHT', 'TOP', 'BOTTOM']),
      ),
      imageAttached: z.boolean(),
    })
    .optional(),
});

/**
 * Scalar parameter values accepted by the structured-edit tool. Array-valued
 * parameters (e.g. vector parameters) intentionally require a full rebuild:
 * the model would otherwise have to invent an array shape that the existing
 * code may not expect.
 */
export const parametricParameterValueSchema = z.union([
  z.string(),
  z.number(),
  z.boolean(),
]);

export const modifyParametricParametersInputSchema = z.object({
  changes: z
    .array(
      z.object({
        name: z.string().min(1),
        value: parametricParameterValueSchema,
      }),
    )
    .min(1)
    .max(24),
  summary: z.string().optional(),
});

export const modifyParametricParametersOutputSchema = z.object({
  status: z.literal('success'),
  message: z.string(),
  artifact: parametricArtifactSchema,
  applied: z.array(
    z.object({
      name: z.string(),
      previousValue: parametricParameterValueSchema,
      value: parametricParameterValueSchema,
    }),
  ),
});

export const restoreCadVersionInputSchema = z.object({
  // A version label such as "v2", or omitted to restore the version before
  // the current one. Labels are positional, so they stay stable even when
  // the artifact's own `version` field is stale.
  version: z.string().optional(),
});

export const restoreCadVersionOutputSchema = z.object({
  status: z.literal('success'),
  message: z.string(),
  artifact: parametricArtifactSchema,
  restoredFrom: z.string(),
  // Stable CadVersion key of the restored version. Opaque to the model; the
  // client uses it to make undo step past restore copies.
  restoredFromKey: z.string().optional(),
});

export const answerUserSchema = z.object({
  message: z.string().min(1),
});

export const chatTools = {
  build_parametric_model: tool({
    description:
      'Create or update the complete OpenSCAD CAD artifact. After the browser compiles it, inspect the returned multi-view preview sheet and call this tool again if the model needs another revision.',
    inputSchema: parametricArtifactSchema,
    outputSchema: parametricCompileOutputSchema,
  }),
  modify_parametric_parameters: tool({
    description:
      'Change one or more named parameters on the current CAD model without regenerating its geometry. Use this for simple value changes that map to an existing parameter (dimensions, hole diameters, counts, colors, booleans). The browser validates names and types, rewrites the live OpenSCAD source, compiles it, and only commits the result on success. Use build_parametric_model instead for new geometry, fillets/chamfers, added features, or any change no existing parameter covers.',
    inputSchema: modifyParametricParametersInputSchema,
    outputSchema: modifyParametricParametersOutputSchema,
  }),
  restore_cad_version: tool({
    description:
      'Restore an earlier successful CAD version as the new current version. Use when the user asks to undo the last change, roll back, or restore a specific previous version. This appends a new version instead of rewriting history.',
    inputSchema: restoreCadVersionInputSchema,
    outputSchema: restoreCadVersionOutputSchema,
  }),
  answer_user: tool({
    description:
      'Send the final user-facing chat message. Use this for normal non-CAD replies, and after a CAD build when the multi-view preview satisfies the user request.',
    inputSchema: answerUserSchema,
    outputSchema: answerUserSchema,
  }),
  create_mesh: tool({
    description:
      'Create a 3D mesh from text, images, or an existing mesh plus edit instructions.',
    inputSchema: createMeshInputSchema,
    outputSchema: createMeshOutputSchema,
  }),
};

export type AppTools = InferUITools<typeof chatTools>;

export type MeshContextData = {
  meshId: string;
  fileType: MeshFileType;
  filename?: string;
  boundingBox?: { x: number; y: number; z: number };
};

export type MeshPreferencesData = {
  topology: 'quads' | 'polys';
  polygonCount: number;
};

/**
 * Conversation-level signals the server emits as transient stream parts
 * (`writer.write({ transient: true, type: 'data-X', data })`). Transient
 * parts never land in `messages.parts` — they're side-channel updates the
 * client folds straight into the conversation query cache.
 *
 *  * `title-update`    fires once when the server generates a title for
 *    a fresh conversation; client updates `conversations.title`.
 *  * `suggestions-update` fires after each assistant turn finishes;
 *    client updates `conversations.settings.suggestions` so the pills
 *    below the input refresh in lock-step with the response.
 */
export type ConversationTitleUpdate = {
  conversationId: string;
  title: string;
};
export type ConversationSuggestionsUpdate = {
  conversationId: string;
  suggestions: string[];
};

export type AppDataTypes = {
  'mesh-context': MeshContextData;
  'mesh-preferences': MeshPreferencesData;
  'title-update': ConversationTitleUpdate;
  'suggestions-update': ConversationSuggestionsUpdate;
};

export const meshContextDataSchema = z.object({
  meshId: z.string(),
  fileType: z.enum(['glb', 'stl', 'obj', 'fbx']),
  filename: z.string().optional(),
  boundingBox: z
    .object({ x: z.number(), y: z.number(), z: z.number() })
    .optional(),
});

export const meshPreferencesDataSchema = z.object({
  topology: z.enum(['quads', 'polys']),
  polygonCount: z.number(),
});

export type AppUIMessage = UIMessage<
  {
    model?: Model;
    billingTokens?: number;
    // The model's original OpenSCAD for this message's artifact, captured
    // lazily on the FIRST parameter edit (see `persistParameterEdit`).
    // Parameter edits rewrite the live `tool-build_parametric_model` input
    // code in place, which would otherwise move the derived `defaultValue`
    // to the edited value on every reload. Stashing the original here —
    // message metadata is UI-only and NOT sent to the model by
    // `convertToModelMessages` — lets the client re-derive stable defaults
    // (Reset / slider home / auto range) with no second code copy in the
    // model's context, no migration, and no storage cost on the (common)
    // never-edited artifacts.
    originalCode?: string;
    // Set on an assistant message inserted by the version-history restore
    // action. Points at the CadVersion key (`messageId:toolCallId`) whose
    // artifact was copied. Undo uses this to walk past restore copies to the
    // version that logically preceded the restored one.
    cadRestoreSource?: string;
  },
  AppDataTypes,
  AppTools
>;
