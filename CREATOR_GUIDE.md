# CADAM Creator Guide

> **Audience:** the person who owns, maintains, deploys, or hands off this
> checkout. This document assumes you have read [`README.md`](./README.md) for
> installation and user-facing behavior. Here you will find the internals,
> request lifecycles, data model, operational procedures, local modifications,
> and technical debt.
>
> **Secrets policy:** this file never contains real API keys, service-role
> tokens, database passwords, or project secrets. Those live only in
> `.env.local` (gitignored) or in the deployment platform's secret store.

---

## 1. Executive summary

CADAM is a TanStack Start + React 19 application that turns natural language
into parametric OpenSCAD or organic 3D meshes.

The current checkout is a **local testing installation**:

- Hosted Supabase Cloud free-tier project (no Docker).
- All seven SQL migrations applied.
- Private storage buckets `images`, `meshes`, `previews` created.
- `ENVIRONMENT="local"` bypasses the external billing service and reports a
  fake **Pro / 3,000,000-token** account.
- The default parametric model is the free OpenRouter model
  `nvidia/nemotron-3.5-super-vl:free`.
- Parametric generation has been verified end-to-end with a 10 mm cube:
  rendered preview, parameter control, STL export, and conversational reply.
- Paid model providers, Google OAuth, creative mode, analytics, and error
  reporting are not configured.

The baseline upstream commit is `e339e3a` (`feat(models): swap Gemini 3.1 Pro
for Gemini 4 Argon (#269)`). The working tree also contains the local changes
listed in [section 17](#17-local-modifications-vs-upstream).

---

## 2. System map and trust boundaries

```text
┌──────────────────────────────── Browser (untrusted) ────────────────────────────────┐
│ React 19 / TanStack Router / TanStack Query / Tailwind / shadcn                     │
│                                                                                     │
│  PromptView / EditorView                                                            │
│    ├─ useChat + DefaultChatTransport  ──► SSE to /cadam/api/*                       │
│    ├─ Supabase JS (anon key + user JWT) ──► Auth / Postgres / Storage               │
│    ├─ OpenSCAD WASM Web Worker ──► compile, STL/DXF, inspection render              │
│    └─ Three.js viewer                                                                │
└───────────────────────────────────────┬─────────────────────────────────────────────┘
                                        │ HTTPS
┌───────────────────────────────────────▼─────────────────────────────────────────────┐
│ TanStack Start server routes (trusted; Nitro; base path /cadam)                     │
│                                                                                     │
│  aiChat.ts       provider routing, streaming, persistence, chat billing             │
│  mesh.ts         creative job orchestration, fixed 30-token charge                  │
│  imageGen.ts     gpt-image-2 → Gemini → fal Flux fallback chain                     │
│  falWebhook.ts   provider callback, storage upload, status updates                  │
│  billingClient.ts local bypass or external billing service                          │
│  deleteUser...   account teardown and storage cleanup                               │
│  supabaseClient  anon client (user JWT) + service-role admin client                 │
└───────────────────────────────────────┬─────────────────────────────────────────────┘
                                        │ service role / SQL / Storage API
┌───────────────────────────────────────▼─────────────────────────────────────────────┐
│ Supabase (trusted backend)                                                          │
│ Postgres + RLS • Auth • Storage • Realtime broadcasts                               │
└─────────────────────────────────────────────────────────────────────────────────────┘
```

Trust rules:

- The browser is untrusted. The server never accepts a client-supplied message
  history for generation; it reads the branch from the database.
- The Supabase anon key is public. The service-role key is server-only and must
  never be bundled or exposed.
- Storage objects are private; access is granted through RLS policies and
  short-lived signed URLs.
- The external billing service is authoritative for balances in production.

---

## 3. Runtime, build, and routing

### 3.1 Framework

- **Vite 8** builds the client and server environments.
- **TanStack Start** provides file-based routing and server route handlers.
- **Nitro** is the server runtime integration.
- **React 19.2.1** with StrictMode.
- The app is a **SPA-masked TanStack Start app** (`spa.enabled: true`,
  `maskPath: '/cadam'`), but it still has server routes for API work.

### 3.2 Base path

The base path is **`/cadam`** and is defined in three coordinated places in
`vite.config.ts`:

```ts
const appBase = '/cadam';
const normalizedAppBase = appBase.replace(/\/$/, '');
```

- `base: appBase`
- `tanstackStart({ router: { basepath: normalizedAppBase }, spa: { maskPath: normalizedAppBase } })`
- `nitro({ baseURL: normalizedAppBase })`

Changing the base path requires changing all three and auditing absolute URLs
in the client. Do not change only one.

### 3.3 Development server

- `npm run dev` → Vite on port **3000** (`server.port: 3000`).
- No `strictPort`, so Vite silently chooses the next free port if 3000 is
  occupied.
- `start-cadam.ps1` probes only `http://localhost:3000/cadam` and can therefore
  start a duplicate server if 3000 is occupied by a non-CADAM process.
- The custom `serveOpenScadWasmInDev` plugin serves
  `src/vendor/openscad-wasm/openscad.wasm` with the correct MIME type during
  development.

### 3.4 Production build

```text
npm run build
  ├─ tsc -b
  └─ vite build
       ├─ client → dist/cadam
       └─ server → dist/server
```

- `npm run preview` serves the production build on port **4173**.
- `vercel.json` is empty. No Nitro preset is pinned. Confirm host support before
  deploying.
- The Sentry Vite plugin is always registered (`org: adamcad`,
  `project: adamcad`). Source-map upload needs `SENTRY_AUTH_TOKEN`; without it
  the plugin should be treated as optional/no-op.

### 3.5 Environment loading

- Vite loads `.env.local` for both client and server in development.
- Only `VITE_`-prefixed variables are exposed to `import.meta.env` in the
  browser.
- Server code uses the `env(name)` helper in `src/server/env.ts`, which reads
  `process.env`.
- Restart the dev server after changing `.env.local`; HMR does not re-read
  server environment variables reliably.

---

## 4. Repository map

| Path                                    | Responsibility                                                           |
| --------------------------------------- | ------------------------------------------------------------------------ |
| `src/routes/__root.tsx`                 | Root document, providers, global layout                                  |
| `src/routes/_layout.tsx`                | Shared layout shell                                                      |
| `src/routes/_layout/index.tsx`          | Prompt / new conversation page                                           |
| `src/routes/_layout/_auth/`             | Authenticated pages (`history`, `settings`, `editor/$id`)                |
| `src/routes/_layout/share/$id.tsx`      | Public read-only conversation                                            |
| `src/routes/api/`                       | TanStack Start server route handlers                                     |
| `src/views/PromptView.tsx`              | New-conversation UI, initial message persistence                         |
| `src/views/EditorView.tsx`              | Conversation tree, model selection, preview, parameters, version restore |
| `src/views/HistoryView.tsx`             | Conversation list, privacy toggles                                       |
| `src/views/ShareView.tsx`               | Read-only branch rendering                                               |
| `src/components/chat/ChatSession.tsx`   | `useChat`, SSE transport, client tool execution                          |
| `src/components/chat/MessageBubble.tsx` | Message and tool-part rendering                                          |
| `src/components/viewer/`                | Three.js OpenSCAD and mesh viewers                                       |
| `src/components/parameter/`             | Parameter sliders, sheet, and version history                            |
| `src/services/messageService.ts`        | Message inserts/updates, branch restore                                  |
| `src/services/conversationService.ts`   | Conversation CRUD                                                        |
| `src/services/profileService.ts`        | Profile and avatar storage                                               |
| `src/lib/supabase.ts`                   | Browser Supabase client and SSO helpers                                  |
| `src/lib/aiMessages.ts`                 | DB rows ↔ AI SDK messages, image/mesh record setup                      |
| `src/lib/utils.ts`                      | Model picker catalog, parameter update helpers                           |
| `src/hooks/useStepExport.ts`            | STEP spinner, success, and failure flow                                  |
| `src/utils/stepExport.ts`               | Lazy STEP worker client, request routing, timeout                        |
| `src/worker/openSCAD.ts`                | OpenSCAD WASM compile/export worker                                      |
| `src/worker/toolWorker.ts`              | Worker wrapper used by chat tool calls                                   |
| `src/worker/stepWorker.ts`              | STL → analytic B-rep → AP214 STEP worker                                 |
| `src/server/aiChat.ts`                  | Chat handler, system prompts, tools, pricing, persistence                |
| `src/server/modelCapabilities.ts`       | Provider routing and model capability gates                              |
| `src/server/mesh.ts`                    | Creative mesh job orchestration                                          |
| `src/server/imageGen.ts`                | Image generation provider chain                                          |
| `src/server/falWebhook.ts`              | fal.ai callback handler                                                  |
| `src/server/billingClient.ts`           | Billing API client and local bypass                                      |
| `src/server/deleteUserTeardown.ts`      | Account deletion and storage cleanup                                     |
| `src/server/supabaseClient.ts`          | Anon and service-role Supabase factories                                 |
| `src/server/api.ts`                     | CORS, JSON, auth, and error helpers                                      |
| `shared/cadState.ts`                    | Success-only CAD projection, versions, prompt context                    |
| `shared/parametricParts.ts`             | Parametric artifact/tool-part helpers                                    |
| `shared/`                               | Types and pure logic shared by client and server                         |
| `supabase/migrations/`                  | Applied SQL history (source of truth)                                    |
| `supabase/schemas/`                     | Readable schema snapshots for CLI diffing                                |
| `public/libraries/`                     | BOSL, BOSL2, MCAD zips                                                   |
| `benchmarks/`                           | Example prompts, `.scad` sources, rendered GIFs                          |

---

## 5. Data model

### 5.1 Enums

After the final migration, the remaining application enums are:

| Enum                | Values                          | Used by                                                       |
| ------------------- | ------------------------------- | ------------------------------------------------------------- |
| `conversation-type` | `parametric`, `creative`        | `conversations.type`                                          |
| `generation-status` | `pending`, `success`, `failure` | `images`, `meshes`, `previews`                                |
| `mesh_file_type`    | `glb`, `stl`, `obj`, `fbx`      | `meshes.file_type`                                            |
| `mesh_model_type`   | `quality`, `fast`               | Legacy/auxiliary; creative UI uses `quality`, `fast`, `ultra` |
| `privacy_type`      | `public`, `private`             | `conversations.privacy`                                       |
| `prompt_type`       | `mesh`, `image`, `chat`         | `prompts.type`                                                |

The billing enums `stripe-level`, `subscription_level`, `token_operation_type`,
and `token_source_type` were created by earlier migrations and dropped by
`20260429225347_drop_local_billing_schema.sql`.

### 5.2 Tables

| Table           | Key columns                                                                                                    | Notes                                                                                                     |
| --------------- | -------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| `conversations` | `id`, `user_id`, `title`, `type`, `privacy`, `settings`, `current_message_leaf_id`, `created_at`, `updated_at` | One row per conversation. `settings` stores the selected `model` and generated `suggestions`.             |
| `messages`      | `id`, `conversation_id`, `role`, `parts`, `metadata`, `content`, `rating`, `parent_message_id`, `created_at`   | `parts` is the AI SDK UI parts array. `content` is a legacy fallback. `rating` is `smallint` (default 0). |
| `images`        | `id`, `user_id`, `conversation_id`, `status`, `image_generation_call_id`, `prompt`                             | Tracks uploaded/generated seed images and their provider call IDs.                                        |
| `meshes`        | `id`, `user_id`, `conversation_id`, `status`, `images`, `prompt`, `file_type`                                  | One row per creative mesh job. `images` is a UUID array of seed images.                                   |
| `previews`      | `id`, `user_id`, `conversation_id`, `mesh_id`, `status`, `created_at`, `updated_at`                            | GLB preview jobs per mesh.                                                                                |
| `profiles`      | `id`, `user_id`, `full_name`, `notifications_enabled`, `avatar_path`, timestamps                               | Created automatically by an auth trigger.                                                                 |
| `prompts`       | `id`, `user_id`, `type`, `created_at`                                                                          | Lightweight prompt audit table.                                                                           |

Relationships:

```text
auth.users
  ├─< conversations.user_id
  ├─< images.user_id
  ├─< meshes.user_id
  ├─< previews.user_id
  ├─< profiles.user_id
  └─< prompts.user_id

conversations
  ├─< messages.conversation_id
  ├─< images.conversation_id
  ├─< meshes.conversation_id
  └─< previews.conversation_id

meshes
  └─< previews.mesh_id
```

`messages.parent_message_id` and `conversations.current_message_leaf_id` are
**logical pointers**, not foreign keys. This is deliberate: branches can be
re-pointed, restored, and copied without cascading deletes. Treat them as
untrusted and guard against cycles (the client `Tree.getPath` does).

### 5.3 RLS policies

RLS is enabled on every application table.

| Table           | Policy                                                          | Effect                                                    |
| --------------- | --------------------------------------------------------------- | --------------------------------------------------------- |
| `conversations` | `Anyone can view a public conversation`                         | `anon`/`authenticated` can read `privacy = 'public'` rows |
| `conversations` | `Users can manage their own conversations`                      | Full access when `auth.uid() = user_id`                   |
| `messages`      | `Public conversations messages`                                 | Read messages of public conversations                     |
| `messages`      | `Users can manage messages in their conversations`              | Full access when the user owns the conversation           |
| `images`        | `Public conversations images`                                   | Read images of public conversations                       |
| `images`        | `User can manage their data`                                    | Full access to own rows                                   |
| `meshes`        | `Everyone can view meshes associated with public conversations` | Read meshes of public conversations                       |
| `meshes`        | `Users can manage their meshes`                                 | Full access to own rows                                   |
| `previews`      | `Users can manage their own previews`                           | Own rows only; no public sharing                          |
| `profiles`      | `Users can manage their own profile`                            | Own row only                                              |
| `prompts`       | `Users can view their own prompts`                              | Read-only own rows                                        |

### 5.4 Triggers

| Trigger                      | Table                     | Function                     | Effect                                                                       |
| ---------------------------- | ------------------------- | ---------------------------- | ---------------------------------------------------------------------------- |
| `update_leaf_trigger`        | `messages` AFTER INSERT   | `update_conversation_leaf()` | Sets `conversations.current_message_leaf_id = NEW.id` and bumps `updated_at` |
| `on_auth_user_created`       | `auth.users` AFTER INSERT | `handle_new_user()`          | Inserts a `profiles` row with `full_name` from metadata or email prefix      |
| `update_previews_updated_at` | `previews` BEFORE UPDATE  | `update_updated_at_column()` | Maintains `updated_at`                                                       |

The old `mesh_insert_prompt_trigger` and `mesh_status_update_trigger` were
dropped by the billing-schema cleanup migration.

### 5.5 Storage policies

Buckets are private. Core policies:

- `images`, `meshes`, `previews`: users can select/insert/update/delete objects
  whose first path segment equals `auth.uid()::text`.
- Public conversations: `anon` and `authenticated` can read `images` and
  `meshes` objects whose second path segment is a public conversation ID.
- `previews` are never publicly readable.
- `temp-multiview` policies exist in `supabase/schemas/storage_policies.sql` but
  the bucket is not created and no active code path uses it. Treat it as
  legacy.

---

## 6. Message tree and persistence

### 6.1 Why a tree

Every message has a `parent_message_id`. A conversation has one
`current_message_leaf_id`; the visible branch is the path from the root to that
leaf. Other children of any node are alternative branches.

This enables:

- **Retry:** point the leaf back at the user message, generate a new assistant
  response, and the new response becomes a sibling.
- **Edit:** insert a new user message under the original parent, then generate
  from there.
- **Restore:** copy an old assistant message (same parent) to create a new
  sibling, then point the leaf at the copy.
- **Branch navigation:** arrows flip between siblings without deleting history.
- **Sharing:** the share view reads the same tree and shows the current branch.

`shared/Tree.ts` builds a `Map<id, node>` in two passes, links parents and
children, exposes `siblings`, and walks `getPath(leafId)` with a visited-set
cycle guard.

### 6.2 Message shape

Rows are written through `src/services/messageService.ts` and read by
`useMessagesQuery`.

```ts
type MessageRow = {
  id: string;
  conversation_id: string;
  role: 'user' | 'assistant';
  parts: AppUIMessage['parts']; // AI SDK UI parts
  metadata: {
    model?: string;
    billingTokens?: number;
    originalCode?: string; // first-authored OpenSCAD, for stable defaults
    [key: string]: unknown;
  };
  parent_message_id: string | null;
  rating: number;
  created_at: string;
};
```

`parts` can contain:

- `text`
- `reasoning`
- `file` (image attachments)
- `data-mesh-context`, `data-mesh-preferences`
- `tool-build_parametric_model`, `tool-answer_user`, `tool-create_mesh`
- transient `data-title-update`, `data-suggestions-update` (never persisted in
  `parts`; the client folds them into the conversation cache)

The database enforces that `parts` is non-empty **or** legacy `content` is
present.

### 6.3 Write order and race handling

Parametric tool calls are resolved by the **browser**, not the server. That
creates a persistence race the code handles explicitly:

1. The server streams an assistant message with a pending
   `build_parametric_model` tool call.
2. The browser compiles the OpenSCAD, uploads the inspection image, and updates
   the assistant row's `parts` with the tool output.
3. The server's `onFinish` may run before or after that update.

`decidePersistAction` chooses:

- **insert** — new assistant row for a fresh turn or retry.
- **update** — continuation with all tool calls resolved or pure text.
- **skip** — continuation still ending in a pending client tool; the client owns
  `parts`, so the server writes **metadata only** to avoid clobbering.

`persistAssistantParts` retries up to 6 times with 350 ms delays (~1.7 s) because
a matched-nothing update is silent in PostgREST and would lose the tool output.
If it still fails, the UI pauses auto-continuation instead of sending a stale
branch.

### 6.4 Server branch loading

`handleAiChatRequest` accepts only:

```json
{ "conversationId": "...", "model": "...", "thinking": true }
```

Everything else in the request body is ignored. The server:

1. Validates the Supabase JWT.
2. Loads the conversation by `id` and `user_id`.
3. Requires `current_message_leaf_id`.
4. Walks `parent_message_id` from the leaf to the root.
5. Converts rows to AI SDK messages and rehydrates image parts from storage.

This makes retries and branch switches reliable: the client only needs to move
the leaf; it cannot smuggle a fabricated history into the model context.

---

## 7. Parametric pipeline end-to-end

### 7.1 New conversation

1. `PromptView` creates a `conversations` row (`type = 'parametric'`,
   `privacy = 'private'`, `settings.model = selected model`).
2. It inserts the first user message with:
   - text parts,
   - optional image `file` parts,
   - optional `data-mesh-context` / `data-mesh-preferences`.
3. The `update_leaf_trigger` advances `current_message_leaf_id` to the new user
   message.
4. `useChat` posts to `/cadam/api/parametric-chat` with the Supabase access
   token in `Authorization`.

### 7.2 Server pre-flight

`handleAiChatRequest` in `src/server/aiChat.ts`:

1. Handles CORS/OPTIONS.
2. Rejects non-POST.
3. Authenticates with the anon client + user JWT.
4. Validates the body.
5. Loads the conversation and leaf.
6. Calls `billing.getStatus(user.email)` and rejects with HTTP 402 when
   `tokens.total <= 0`.
7. Loads the branch and converts it to model messages.
8. Rehydrates image parts:
   - Reads `imageId` from the file part's filename.
   - Downloads `${userId}/${conversationId}/${imageId}` from the private
     `images` bucket.
   - Sniffs the real MIME type with `image-type`.
   - Inlines the bytes as a `data:` URL.
   - Drops unresolvable images rather than sending a broken URL.

### 7.3 Model selection and streaming

`chatModel()`:

- `creative` → hardcoded `anthropic/claude-sonnet-4.5`.
- `parametric` → `normalizeModelId(requested model)`.

`buildChatModel()` routes by prefix:

- `anthropic/*` → direct Anthropic provider.
- `google/*` → direct Google provider.
- everything else → OpenRouter.

`streamText` configuration:

- System prompt: `PARAMETRIC_AGENT_PROMPT` (or creative prompt).
- Tools: `build_parametric_model`, `compile_parametric_model`,
  `answer_user`, plus shared chat tools.
- Max output: 64,000 tokens.
- Thinking budget: 9,000 tokens when enabled.
- `smoothStream({ delayInMs: 30 })` for word-sized text cadence.
- `onError` logs provider failures instead of silently emitting error parts.

### 7.4 Forced build step

On the first step of a parametric user turn, `prepareStep` restricts active
tools to `build_parametric_model` **only when the current branch has no
successful model yet**. Once a model exists, follow-ups may choose between
`modify_parametric_parameters`, `restore_cad_version`, `build_parametric_model`,
or `answer_user`.

- Models that accept a forced tool choice get `toolChoice` pinned.
- Anthropic rejects forced tool use while thinking is enabled, so thinking is
  disabled for that single step; later steps keep adaptive thinking.
- Some Claude models reject forced tool use entirely; those fall back to auto
  tool choice and rely on the system prompt. The handler logs a server error if
  such a turn finishes without calling `build_parametric_model`.
- Follow-ups with a current model are never forced. Finishing without calling
  any CAD tool leaves the viewport unchanged, so the server logs that outcome as
  a degraded turn instead of letting it fail silently.

### 7.5 Authoritative CAD state and follow-up edits

`shared/cadState.ts` projects the current message branch into the model the app
trusts. A version is counted only when its tool part is `output-available`,
the compile status is `success`, and the artifact is well formed.

- `selectCadState(messages)` returns `{ current, versions, parameters }`.
- `buildCadContextPrompt(state)` injects a **CURRENT CAD STATE** block into the
  system prompt: current title, editable parameters with ranges/defaults, recent
  version history with instructions, and the current OpenSCAD source.
- The viewport, parameter panel, shared links, and server prompt all read this
  projection, so a failed build can never replace the last good model.
- Conversation chat history is the version store; there is no separate version
  table yet.
- `restore_cad_version` is client-resolved: `EditorView` appends a new assistant
  message carrying the restored artifact (plus `metadata.cadRestoreSource`)
  instead of mutating history. Undo steps past restore copies.

### 7.6 Client compile and tool output

The browser resolves every CAD tool call; the server never executes OpenSCAD.

**`build_parametric_model`** (`ChatSession.tsx`):

1. Receives the tool input (`code`, `title`, `version`).
2. Compiles and renders with `previewScadColoredViaToolWorker` in the OpenSCAD
   WASM worker.
3. Generates a multi-view inspection sheet (`generateInspectionPreview`).
4. Uploads it to
   `${userId}/${conversationId}/inspection-preview-${toolCallId}` in `images`.
5. Persists the assistant row's `parts` with the tool output.
6. Calls `chat.addToolOutput(...)`.
7. `sendAutomaticallyWhen` detects the completed build and continues the
   conversation.

**`modify_parametric_parameters`** (structured edit):

1. Receives only changed parameter names/values and the source version key.
2. Applies them with `updateParameter` to the current artifact's code.
3. Compiles the result; success commits a new version, failure returns the
   compiler message so the model can correct it.
4. A failed compile never updates the viewport or the version list.

**`restore_cad_version`** (undo/rollback):

1. Resolves the requested version against the authoritative version list.
2. `EditorView` appends a new assistant message containing that artifact and
   `metadata.cadRestoreSource`.
3. History is never rewritten, so the restore instruction stays in the
   transcript for the next follow-up.

The server receives the inspection image on the build continuation and can
review the render.

### 7.7 Parameters

The model is instructed to declare parameters with OpenSCAD customizer
annotations:

```scad
// [20:1:80]
cup_radius = 40;
```

`shared/parseParameters.ts` extracts name, default, min, max, and step.
`ParameterSection` renders sliders. Editing a parameter:

- rewrites the artifact's `code` locally,
- recompiles in the worker,
- updates the preview without an AI request,
- writes the edited artifact into whichever tool part produced the current
  version (`replaceParametricArtifact` handles build input vs structured-edit
  and restore output),
- and, on first edit, stashes `metadata.originalCode` so the slider
  home/reset defaults remain stable.

### 7.8 Final answer and billing

When the model calls `answer_user` (or produces final text), the server:

1. Finalizes streaming parts to `done`.
2. Removes redundant text from parametric build messages.
3. Computes billing tokens from actual provider usage.
4. Persists the assistant row (or updates it, per the race rules).
5. Calls `billing.consume` with operation `parametric`.
6. Emits title and suggestion parts if Anthropic is configured.

### 7.9 Exports

- **STL:** OpenSCAD WASM worker exports binary STL.
- **SCAD:** the artifact source is downloaded directly.
- **DXF:** `dxfUtils` converts the relevant 2D geometry.
- **STEP:** lazy Web Worker reconstructs the STL as an analytic B-rep solid.

The STEP path exists because OpenSCAD is mesh-only. `src/worker/stepWorker.ts`
loads `occt-wasm` and `brepjs-mesh2solid`, then:

1. Repairs the STL and segments it into planes, cylinders, cones, spheres, and
   tori.
2. Sews the surfaces into a closed, manifold solid.
3. Writes AP214 STEP in millimetres with `exportSTEPConfigured`.

Quality gates matter more than success here: tier 0 is a faceted solid with one
planar face per triangle and is rejected (`faceted-only`). The worker also
rejects open/non-manifold meshes and meshes over the triangle budget. The first
export downloads ~25 MB of WASM; later exports reuse the singleton worker.

`src/utils/stepExport.ts` owns the worker, request routing, and a 180-second
timeout. `src/hooks/useStepExport.ts` provides the shared spinner and success or
failure toast for the desktop and mobile parameter panels. In development,
`vite.config.ts` serves the two engine `.wasm` files directly because TanStack
Start's dev HTML fallback answers same-origin `fetch()` asset requests with
`index.html`.

---

## 8. Creative pipeline end-to-end

### 8.1 Chat

Creative conversations still use the same `/api/creative-chat` handler but:

- The chat model is **hardcoded** to `anthropic/claude-sonnet-4.5`.
- The system prompt is `CREATIVE_AGENT_PROMPT`.
- The model calls `create_mesh` with text, image IDs, mesh ID, quality tier,
  topology, and polygon count.

This means creative chat requires `ANTHROPIC_API_KEY` even if the user selected
a non-Anthropic creative tier.

### 8.2 `POST /api/mesh`

1. Authenticates the user.
2. Charges **30 billing tokens** (`MESH_TOKEN_COST`) before doing work.
3. Parses the request body.
4. Chooses the output file type:
   - `quality`/`ultra` + `quads` → `preferredFormat` or `fbx`.
   - otherwise → `glb`.
5. Inserts a `meshes` row with `status = 'pending'`.
6. Starts background tasks (preview + mesh generation).
7. Returns `{ id, fileType }` immediately.

The 30-token charge happens **before** generation. A failed job currently does
not automatically refund those tokens.

### 8.3 Seed image generation

`generateMeshImage` tries, in order:

1. **OpenAI `gpt-image-2`** via the Responses API.
   - `fast` uses `quality: low`.
   - `quality`/`ultra` use `quality: high`.
   - Multiturn edits thread the prior `image_generation_call_id` when possible.
2. **Google Gemini multi-turn image generation** (`nano-banana-pro` path).
3. **fal.ai Flux** (`fal-ai/flux-pro/kontext/max/multi`).

The generated image is uploaded to `images/` and its row is marked `success`
with the provider call ID when available.

### 8.4 3D generation

| Tier      | UI name     | Provider path                                                                                                                                         |
| --------- | ----------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ultra`   | Max Quality | fal.ai `fal-ai/meshy/v6-preview/image-to-3d`; PBR, optional quads, default 30k polys (clamped 200–300k)                                               |
| `quality` | Draft       | fal.ai `fal-ai/sam-3/3d-objects`, with `fal-ai/sam-3/image` masks and `fal-ai/moondream3-preview/caption`; Gemini 2.5 Flash Lite genericizes captions |
| `fast`    | Textureless | fal.ai `tripo3d/tripo/v2.5/image-to-3d`, texture off, face limit 50k                                                                                  |

Each path also creates a preview with
`fal-ai/hunyuan3d/v2/mini/turbo`.

### 8.5 Webhook and completion

fal.ai calls:

```text
<WEBHOOK_BASE_URL>/cadam/api/fal-webhook?id=<meshId>
```

`handleFalWebhookRequest`:

1. Loads the mesh or preview row.
2. Ignores non-pending jobs.
3. Downloads the provider output (including zip handling with `fflate`).
4. Uploads the model to `meshes` or the GLB to `previews`.
5. Updates `status` to `success` or `failure`.
6. Broadcasts a `mesh-updated` event on the user's Supabase Realtime channel.

The client polls/queries `meshes` and `previews` through `useMeshData` and
`useGlbPreview`.

### 8.6 Operational requirements

- `WEBHOOK_BASE_URL` must be publicly reachable. `localhost` cannot receive
  fal.ai callbacks.
- The server process must stay alive while jobs run; serverless functions need a
  host that supports background work/webhooks.
- `OPENAI_API_KEY`, `GOOGLE_API_KEY`, and `FAL_KEY` are all required for the
  fallback chain.
- The webhook has **no provider signature verification** in the current code.

---

## 9. AI routing, capabilities, and pricing

### 9.1 Provider routing

`src/server/modelCapabilities.ts`:

```ts
providerFor('anthropic/claude-sonnet-5.5'); // 'anthropic'
providerFor('google/gemini-4-argon'); // 'google'
providerFor('openai/gpt-6.1-sol'); // 'openrouter'
```

Key consequences:

- An OpenRouter key alone cannot run Claude or Gemini.
- A Claude key alone cannot run GPT/Grok/DeepSeek/GLM.
- `openai/*` models are **not** sent to the OpenAI API for chat; they go through
  OpenRouter. `OPENAI_API_KEY` is used for creative image generation, not chat.

### 9.2 Capability gates

- `supportsTools` — must be true for agentic CAD; the model must emit
  `build_parametric_model` or `create_mesh`.
- `supportsThinking` — controls the reasoning toggle.
- `supportsVision` — controls whether images can be attached.
- Unknown legacy model IDs fall back to “vision supported” so old conversations
  still render.

### 9.3 Thinking behavior

- **Anthropic:** newer models use adaptive thinking with summarized display;
  older models use a token budget. Forced build steps disable thinking for that
  step.
- **Google:** `thinkingConfig.includeThoughts = true`.
- **OpenRouter:** `reasoning.max_tokens` when thinking is enabled.

### 9.4 Legacy model IDs

`shared/models.ts` maps retired IDs to successors so persisted conversations
keep working:

- `openai/gpt-5.5`, `openai/gpt-5.6-sol` → `openai/gpt-6.1-sol`
- `google/gemini-3-*` → `google/gemini-3.8-flash`
- `google/gemini-3-pro-preview`, `3.1-pro-preview` → `google/gemini-4-argon`
- `anthropic/claude-fable-5` → `claude-fable-5.1`
- `anthropic/claude-opus-4.8` → `claude-opus-5.5`
- `anthropic/claude-sonnet-5` → `claude-sonnet-5.5`
- `x-ai/grok-4.5`, `4.6` → `4.7`
- `z-ai/glm-5.2` → `z-ai/glm-5.3`
- `stealth/ox-alpha` → `z-ai/glm-...` (see file for the exact target)

When adding a model:

1. Add it to `PARAMETRIC_MODELS` in `src/lib/utils.ts` with capability flags.
2. Add its rate card to `MODEL_PRICES` in `src/server/aiChat.ts`.
3. Add a legacy mapping if it replaces another ID.
4. Verify the provider routing prefix.
5. Test tool calling, thinking, and image input.

### 9.5 Price cards

`MODEL_PRICES` stores USD per **million** tokens. Selected rates:

| Model                               |  Input | Output |  Cache read |  Cache write |
| ----------------------------------- | -----: | -----: | ----------: | -----------: |
| `anthropic/claude-fable-5.1`        |    $10 |    $50 |       $0.25 |       $12.50 |
| `anthropic/claude-opus-5.5`         |     $4 |    $20 |       $0.20 |           $5 |
| `anthropic/claude-sonnet-5.5`       |     $2 |    $10 | default 10% | default 125% |
| `anthropic/claude-sonnet-4.5`       |     $3 |    $15 | default 10% | default 125% |
| `anthropic/claude-haiku-4.5`        |     $1 |     $5 | default 10% | default 125% |
| `google/gemini-4-argon`             |     $2 |    $10 |       $0.10 |           $2 |
| `google/gemini-3.8-flash`           |  $0.75 |  $3.75 |      $0.075 |        $0.75 |
| `openai/gpt-6-astra`                |    $10 |    $50 |          $1 |       $12.50 |
| `openai/gpt-6.1-sol`                |     $2 |    $10 |       $0.10 |        $2.50 |
| `nvidia/nemotron-3.5-super-vl:free` |     $0 |     $0 |           — |            — |
| `x-ai/grok-4.7`                     |     $2 |     $6 |       $0.50 |           $2 |
| `moonshotai/kimi-k3`                |     $3 |    $15 |       $0.30 |           $3 |
| `deepseek/deepseek-v4-pro-0813`     | $0.435 |  $0.87 |   $0.003625 |       $0.435 |
| `z-ai/glm-5.3`                      |  $1.40 |  $4.40 |       $0.26 |        $1.40 |
| `z-ai/glm-5.3-flash`                |  $0.15 |  $0.50 |       $0.03 |        $0.15 |

Long-context cards:

- `openai/gpt-6-astra`: above 272k input tokens → $20 / $75, cache $2 / $25.
- `openai/gpt-6.1-sol`: above 272k → $4 / $15, cache $0.20 / $5.
- `x-ai/grok-4.7`: above 200k → $4 / $12, cache $1 / $4.

Unknown models fall through to `FALLBACK_MODEL_PRICE` ($15 input / $75 output)
so an unlisted model never accidentally free-bills.

### 9.6 Billing token formula

```ts
usdCost =
  (noCacheInput * input +
    cacheRead * cacheReadRate +
    cacheWrite * cacheWriteRate +
    output * outputRate) /
  1_000_000;

billingTokens = Math.max(1, Math.ceil((usdCost * billingMultiplier()) / 0.01));
```

- `USD_PER_BILLING_TOKEN = 0.01`.
- Minimum **1 token** per assistant turn.
- `CADAM_BILLING_MULTIPLIER` defaults to 1.
- The free model has a zero rate but still costs the 1-token minimum in real
  billing.
- Mesh jobs cost a flat **30 tokens**.

---

## 10. Billing subsystem

### 10.1 Local bypass

`src/server/billingClient.ts` checks:

```ts
const isBypassed = () => env('ENVIRONMENT') === 'local';
```

When true:

- `getStatus` returns a fake Pro subscription with 1M free + 1M subscription +
  1M purchased = **3M tokens**.
- `consume` and `refund` return success without changing anything.
- `createCheckout` rejects with HTTP 503 / `reason: 'bypassed'`.
- `cancelSubscription` reports success.
- Products come from `devProducts` (Standard $20/4k, Pro $40/10k, Max
  $200/50k, token pack $10/100k).

This is intentional for local development and must never be enabled in
production.

### 10.2 External service contract

Outside local mode, `billingClient` calls `BILLING_SERVICE_URL` with a bearer
`BILLING_SERVICE_KEY`:

| Method | Endpoint                               | Purpose                             |
| ------ | -------------------------------------- | ----------------------------------- |
| GET    | `/v1/users/:email/status`              | Subscription + token balances       |
| POST   | `/v1/users/:email/consume`             | Deduct tokens (accepts 422 partial) |
| POST   | `/v1/users/:email/refund`              | Refund tokens                       |
| POST   | `/v1/users/:email/checkout`            | Create Stripe checkout              |
| POST   | `/v1/users/:email/cancel-subscription` | Cancel subscription                 |
| GET    | `/v1/products?type=subscription\|pack` | Product catalog                     |
| GET    | `/v1/products`                         | Full catalog                        |

Emails are lowercased and URL-encoded. Responses are validated with Zod.

### 10.3 Chat billing flow

1. **Pre-flight:** `getStatus`; reject `tokens.total <= 0` with HTTP 402.
2. **Stream:** generate the response.
3. **Post-finish:** compute actual usage, persist the message, then call
   `consume`. A consume failure is logged but does not discard the message.
4. The service may partially deduct to zero and record a `<operation>_partial`
   audit row; the next request is blocked by the pre-flight.

### 10.4 Mesh billing flow

`/api/mesh` calls `consume(..., 30, 'mesh', referenceId)` before inserting the
mesh row or starting provider work. If the balance is insufficient, it returns
HTTP 402 before any generation.

There is no automatic refund path for failed creative jobs in the current code.
If this becomes a paid production product, add a failure/refund policy and wire
`billing.refund` into the failure path.

### 10.5 UI and plans

- `src/config/billing.ts` links plans/manage/credits to
  `https://accounts.adam.new/billing`.
- `src/config/plan-features.ts` contains marketing copy for free/standard/pro/max.
- The local subscription page is a shell around the external billing portal.

---

## 11. Auth and account lifecycle

### 11.1 Email/password

- Supabase Auth handles sign-up, sign-in, reset, and update password.
- `src/lib/supabase.ts` creates the browser client from `VITE_SUPABASE_URL` and
  `VITE_SUPABASE_ANON_KEY`.
- `AuthContext` tracks the session and exposes `user`.
- `AuthGuard` protects `_layout/_auth` routes.
- `requireUser` and the chat handlers validate the bearer token server-side.

### 11.2 Google OAuth

- `supabase/config.toml` declares a Google provider using
  `env(GOOGLE_CLIENT_ID)` / `env(GOOGLE_SECRET)`.
- The hosted project currently has **no** Google provider configured, so the
  Google button cannot complete a flow.
- To enable: configure the provider in Supabase and Google Cloud, then add the
  Supabase callback URL to the Google client.

### 11.3 SSO-only mode

Optional environment variables:

- `VITE_SSO_PROVIDER` — forces sign-in/sign-up through a Supabase OAuth
  provider slug (for example `custom:my-idp`), bounces native auth routes to
  `/`, and redirects unauthenticated deep links to the provider.
- `VITE_ACCOUNT_URL` — points profile/password/delete management at an external
  account page instead of the in-app controls.

Leave both unset for the native auth UI.

### 11.4 Profiles

The `on_auth_user_created` trigger inserts a `profiles` row. `full_name` comes
from `raw_user_meta_data.full_name` or the email prefix. Users can update their
profile and upload an avatar to `images/${userId}/profile` (max 5 MB; JPEG,
PNG, or WebP).

### 11.5 Account deletion

Two paths:

1. **User-initiated:** `POST /api/delete-user` validates the user's JWT, then
   `teardownUser` cancels billing (if configured), deletes the auth user, and
   removes storage objects. Storage cleanup may run in the background.
2. **Server-to-server purge:** `POST /api/internal/account/delete` requires
   `Authorization: Bearer <ACCOUNT_PURGE_SECRET>`, compares in constant time,
   and is disabled (503) when the secret is unset. It awaits storage deletion
   before removing the auth user so a 200 means the data is gone.

`deleteUserStorageItems` lists and removes objects under the user's folder in
`images`, `meshes`, and `previews`, in batches of 1000.

---

## 12. Storage and file lifecycle

```text
images/
  <userId>/<conversationId>/<imageId>                         seeds and generated images
  <userId>/<conversationId>/inspection-preview-<toolCallId>   multi-view sheet
  <userId>/<conversationId>/preview-<toolCallId>              chat thumbnail
  <userId>/profile                                            avatar

meshes/
  <userId>/<conversationId>/<meshId>.<ext>                    final mesh

previews/
  <userId>/<conversationId>/<previewId>.glb                   GLB preview
```

- Uploads use the browser Supabase client (user JWT + storage RLS).
- Server jobs use the service-role client.
- Private downloads use the user client and RLS.
- The share view uses public-read policies for images/meshes of public
  conversations.
- Signed URLs are used for provider access (fal.ai, OpenAI, Gemini).
- `reformatSignedUrl` in `src/server/messageUtils.ts` rewrites local Supabase
  signed URLs when `NGROK_URL` or `ENVIRONMENT=local` requires a public host.

Orphan risks:

- A failed job may leave `pending` rows or partial uploads.
- Deleting a conversation cascades DB rows but storage objects are removed only
  by the account-deletion path; there is no per-conversation storage cleanup in
  the current code.
- `temp-multiview` is legacy and unused.

---

## 13. Configuration matrix

| Variable                         | Client | Server | Required               | If missing                                                             |
| -------------------------------- | :----: | :----: | ---------------------- | ---------------------------------------------------------------------- |
| `VITE_SUPABASE_URL`              |   ✅   |   ✅   | Yes                    | App shows config-missing state / auth fails                            |
| `VITE_SUPABASE_ANON_KEY`         |   ✅   |   ✅   | Yes                    | Same                                                                   |
| `SUPABASE_SERVICE_ROLE_KEY`      |   ❌   |   ✅   | For admin/storage jobs | Mesh uploads, deletion, webhook persistence fail                       |
| `OPENROUTER_API_KEY`             |   ❌   |   ✅   | For OpenRouter models  | Non-Anthropic/Google chats fail 503                                    |
| `ANTHROPIC_API_KEY`              |   ❌   |   ✅   | Optional               | Claude, titles, suggestions, prompt generator, creative chat fail/skip |
| `OPENAI_API_KEY`                 |   ❌   |   ✅   | Optional               | Creative seed image generation falls back                              |
| `GOOGLE_API_KEY`                 |   ❌   |   ✅   | Optional               | Gemini chat and creative fallbacks fail                                |
| `FAL_KEY`                        |   ❌   |   ✅   | Optional               | Creative mesh/preview generation fails                                 |
| `ENVIRONMENT`                    |   ❌   |   ✅   | Yes                    | Billing bypass/debug behavior is wrong                                 |
| `ADAM_URL`                       |   ❌   |   ✅   | Optional               | Checkout redirects to default `adam.new/app`                           |
| `WEBHOOK_BASE_URL`               |   ❌   |   ✅   | For creative           | Webhook URL uses request origin, often localhost                       |
| `NGROK_URL`                      |   ❌   |   ✅   | Optional               | Local signed URLs may be unreachable by providers                      |
| `VITE_POSTHOG_PROJECT_KEY`       |   ✅   |   ❌   | Optional               | Analytics disabled                                                     |
| `VITE_POSTHOG_HOST`              |   ✅   |   ❌   | Optional               | Defaults to PostHog proxy                                              |
| `VITE_SENTRY_DSN`                |   ✅   |   ❌   | Optional               | Sentry no-op                                                           |
| `VITE_SENTRY_ENVIRONMENT`        |   ✅   |   ❌   | Optional               | Defaults to `local`                                                    |
| `VITE_SENTRY_TRACES_SAMPLE_RATE` |   ✅   |   ❌   | Optional               | Defaults to 1.0 dev / 0.1 prod                                         |
| `BILLING_SERVICE_URL`            |   ❌   |   ✅   | Non-local              | Billing calls throw                                                    |
| `BILLING_SERVICE_KEY`            |   ❌   |   ✅   | Non-local              | Billing calls throw                                                    |
| `ACCOUNT_PURGE_SECRET`           |   ❌   |   ✅   | Optional               | Internal purge endpoint 503s                                           |
| `CADAM_BILLING_MULTIPLIER`       |   ❌   |   ✅   | Optional               | Defaults to 1                                                          |
| `ANTHROPIC_BASE_URL`             |   ❌   |   ✅   | Optional               | SDK default                                                            |
| `DEBUG_LOGS`                     |   ❌   |   ✅   | Optional               | Only `ENVIRONMENT=local` logs debug                                    |
| `VITE_SSO_PROVIDER`              |   ✅   |   ❌   | Optional               | Native auth UI                                                         |
| `VITE_ACCOUNT_URL`               |   ✅   |   ❌   | Optional               | In-app account controls                                                |

Secrets live in:

- `.env.local` (local, gitignored)
- the deployment platform's environment/secret store (production)
- Supabase dashboard (project keys, DB password)
- provider dashboards (OpenRouter, Anthropic, OpenAI, Google, fal.ai, PostHog,
  Sentry)

---

## 14. Local development runbook

### 14.1 Start

```powershell
.\start-cadam.ps1
# or
npm run dev
```

Open `http://localhost:3000/cadam`.

The launcher:

- checks Node is installed,
- runs `npm install` if `node_modules` is missing,
- warns if `.env.local` is missing,
- returns immediately if `http://localhost:3000/cadam` already responds 200,
- opens the browser after a 12-second delay unless `-NoBrowser` is passed,
- runs `npm run dev`.

### 14.2 Stop

- `Ctrl+C` in the owning terminal.
- If a process is orphaned:

```powershell
Get-NetTCPConnection -State Listen -LocalPort 3000
Get-Process -Id <PID>
Stop-Process -Id <PID>
```

Only stop processes whose command line points at **this** repository. Port 3001
belongs to a separate `cad-ai-workstation` app on this machine and must not be
stopped during CADAM cleanup.

### 14.3 Fresh hosted Supabase checklist

1. Create the project.
2. `npx supabase login`
3. `npx supabase link --project-ref <ref>`
4. `npx supabase db push`
5. Create private buckets `images`, `meshes`, `previews`.
6. Create/confirm a test user.
7. Set Auth Site URL and redirect URLs to `http://localhost:3000/cadam...`.
8. Fill `.env.local`.
9. `npm run dev`.
10. Generate a cube and export STL.

Detailed commands are in the README.

### 14.4 Local Supabase alternative

Requires Docker Desktop:

```powershell
npx supabase start
npx supabase db reset
npm run dev
```

Use the local API URL and keys printed by `supabase start`. `db reset` applies
migrations and the local `seed.sql`. No `functions serve` is needed.

### 14.5 Health checks

| Check                             | Expected                                    |
| --------------------------------- | ------------------------------------------- |
| `GET http://localhost:3000/cadam` | 200 HTML                                    |
| Browser login                     | Test user reaches `/history` or prompt page |
| Dashboard token count             | 3.0M in local mode                          |
| Parametric chat                   | SSE stream, model preview, final text       |
| Supabase dashboard                | Migration list matches the seven files      |
| Storage dashboard                 | Three private buckets                       |
| `npm run typecheck`               | Passes                                      |

---

## 15. Operations runbook

### 15.1 Logs

- Dev server console: API errors, provider errors, debug logs.
- `ENVIRONMENT=local` enables debug logs automatically.
- `DEBUG_LOGS=true` enables them outside local mode.
- `src/server/serverLog.ts` centralizes error logging.
- Sentry is optional and no-op without a DSN.

### 15.2 Restart after configuration changes

Restart the dev server after changing:

- `.env.local`
- `vite.config.ts`
- server route files
- `supabase/config.toml`

### 15.3 Supabase free-tier pause

Free projects pause after roughly a week of inactivity. Restore from the
dashboard. The app will show auth/network errors while paused.

### 15.4 Migrations

Workflow:

```powershell
npx supabase migration new <name>
# edit the generated SQL
npx supabase db push
```

Keep `supabase/schemas/` in sync for readable diffs, but treat
`supabase/migrations/` as the applied source of truth. Never edit or rename an
already-applied migration; add a new one.

The first migration has a double extension
(`20250830041942_initialize.sql.sql`). Leave it as-is; renaming an applied
migration breaks the migration history.

### 15.5 Backups

- Supabase dashboard backups depend on the plan.
- For a manual logical backup, use the project's Postgres connection string and
  `pg_dump`. Keep the database password out of shell history and docs.
- Storage objects are not included in a database dump; back up the buckets
  separately if they matter.

### 15.6 Key rotation

1. Rotate the key in the provider dashboard.
2. Update `.env.local` and the deployment secret store.
3. Restart the server.
4. Revoke the old key.
5. If the Supabase service-role key was exposed, rotate it in Supabase and
   redeploy immediately.

### 15.7 Storage cleanup

- Account deletion removes the user's `images`, `meshes`, and `previews`
  objects.
- There is no automatic per-conversation cleanup or orphan sweeper.
- If storage grows, list objects by `userId/conversationId` and remove those
  whose conversation no longer exists.
- Ignore `temp-multiview` unless you resurrect the legacy feature.

### 15.8 Deployment

1. Build with `npm run build`.
2. Use a Node-compatible host with TanStack Start/Nitro support.
3. Serve under `/cadam` or change the base path consistently.
4. Set production env vars.
5. Set `ENVIRONMENT` to a non-local value.
6. Configure billing service URL/key.
7. Set a public `WEBHOOK_BASE_URL`.
8. Add deployed Auth redirect URLs.
9. Smoke-test login, chat, storage, export, and (if configured) creative mode.

---

## 16. Testing and quality

### 16.1 Available checks

```powershell
npm run typecheck
npm run lint
npm run build
```

`npm run typecheck` passes on the current checkout. The other commands should be
run before a release.

### 16.2 Test files

There is no `test` npm script, but `node:test` files exist:

- `src/server/modelCapabilities.test.ts` — provider routing/capability gates.
- `src/server/chatToolPersistence.test.ts` — tool-part persistence decisions.
- `src/components/chat/stuckToolRecovery.test.ts` — dangling tool recovery.
- `shared/parametricParts.test.ts` — artifact/tool-part helpers.
- `shared/suggestions.test.ts` — suggestion normalization.

They require a TypeScript-aware Node test runner or a small script addition. Do
not assume they run in CI.

### 16.3 Manual end-to-end checklist

1. Login with the test account.
2. Generate `Create a 10 mm cube.`
3. Confirm preview, `Cube Size` parameter, and reply.
4. Move the slider; confirm local recompilation.
5. Export STL; confirm file opens.
6. Reload; confirm conversation and artifact persist.
7. Retry the assistant; confirm branch arrows appear.
8. Edit the user message; confirm a second branch.
9. Toggle public; open `/share/<id>` in a private window.
10. Delete a test conversation; confirm history updates.
11. (If configured) generate a creative mesh and confirm webhook completion.
12. (If configured) confirm token deduction in the external billing service.

---

## 17. Local modifications vs upstream

Baseline: `e339e3a`.

### Modified files

| File                       | Change                                                           | Why                                                   |
| -------------------------- | ---------------------------------------------------------------- | ----------------------------------------------------- |
| `src/lib/utils.ts`         | Added `nvidia/nemotron-3.5-super-vl:free` to `PARAMETRIC_MODELS` | Free OpenRouter model for zero-credit testing         |
| `src/server/aiChat.ts`     | Added zero-price rate card for the free model                    | Prevent fallback to the expensive unknown-model price |
| `src/views/PromptView.tsx` | Default model → free model                                       | New conversations use the free model                  |
| `src/views/EditorView.tsx` | Default model → free model                                       | Existing conversations without a saved model use it   |
| `src/routeTree.gen.ts`     | Regenerated route tree                                           | Generated by TanStack; do not hand-edit               |
| `README.md`                | Rewritten with the complete local/hosted setup guide             | Project handoff documentation                         |

### New files

| File               | Purpose                                        |
| ------------------ | ---------------------------------------------- |
| `start-cadam.ps1`  | Windows launcher with dependency/health checks |
| `start-cadam.cmd`  | Double-click wrapper                           |
| `CREATOR_GUIDE.md` | This document                                  |

### Untracked / local-only

- `.env.local` — real Supabase/OpenRouter keys; gitignored.
- `node_modules/` — installed dependencies.
- Dev-server processes — not part of the repository.

### Explicitly untouched

- `C:\Users\shiva\OneDrive\Desktop\cad-ai-workstation-main` and its Next.js
  server on port 3001.
- No application feature code was changed for the documentation task.

---

## 18. Known issues and technical debt

Prioritized for a future maintainer:

### High priority

1. **No strict port enforcement.** `vite.config.ts` sets port 3000 but not
   `strictPort`; the launcher probes only 3000. A busy port can silently start
   the app on 3002 and the launcher may start a duplicate. Fix by adding
   `--strictPort` to the launcher or `strictPort: true` to Vite.
2. **Creative mode requires four paid providers.** There is no free/local
   creative path. Document this clearly for users.
3. **Creative chat is hardcoded to Claude Sonnet 4.5.** The selected creative
   tier only affects mesh generation, not the chat model.
4. **Mesh tokens are charged before generation and not refunded on failure.**
   Add a refund policy if creative mode becomes a paid feature.
5. **fal webhook has no signature verification.** Anyone who learns the URL and
   a pending mesh ID could post a fake completion. Add provider signature
   validation or a shared secret.
6. **`ENVIRONMENT=local` disables billing.** A misconfigured production deploy
   would give away unlimited tokens. Add a startup guard that refuses `local`
   when `NODE_ENV=production`.

### Medium priority

7. **Anthropic-only side features.** Titles, suggestions, and the prompt
   generator silently disappear or fail without `ANTHROPIC_API_KEY`.
8. **Google OAuth is declared but not configured.** The button is visible but
   cannot complete.
9. **Free-tier Supabase pauses.** Production on free tier is not reliable.
10. **No `test` npm script.** Existing `node:test` files are not runnable with a
    documented command.
11. **`temp-multiview` legacy policies.** Remove the policies or create the
    bucket only if the feature returns.
12. **`supabase/config.toml` enables Google with env placeholders.** A local
    `supabase start` without those env vars may fail or warn.
13. **Sentry plugin always registered.** Builds without `SENTRY_AUTH_TOKEN` may
    warn or fail depending on the plugin version.

### Low priority / cleanup

14. `package.json` name is still `vite-react-typescript-starter`.
15. `vercel.json` is empty; no deployment preset is pinned.
16. `README.md` previously documented `supabase functions serve`, which does not
    apply to this TanStack Start implementation. The new README corrects it.
17. `supabase/seed.sql` is local-only and contains a weak test password.
18. The test account (`test@adamcad.com` / `password`) is convenient but should
    be rotated or removed before a public deployment.
19. Storage has no orphan sweeper for conversations deleted outside the account
    deletion path.
20. `NGROK_URL` is a legacy local-provider workaround; hosted Supabase makes it
    unnecessary.
21. `ADAM_URL` is used for checkout redirects and may need the `/cadam` base
    path depending on the billing service.
22. The `routeTree.gen.ts` diff is large because it is generated; avoid manual
    edits and let TanStack regenerate it.

---

## 19. Security and secrets

### Rules

- Never commit `.env.local`, `.env`, or any file containing a real key.
- Never expose `SUPABASE_SERVICE_ROLE_KEY` to the browser.
- Only `VITE_` variables are public; treat them as visible to every user.
- Keep RLS enabled on every table.
- Keep storage buckets private.
- Use HTTPS in production.
- Rotate keys immediately if they appear in logs, screenshots, issues, or chat.
- Treat the test account as disposable.

### Current secret locations

| Secret                           | Location                                           |
| -------------------------------- | -------------------------------------------------- |
| Supabase URL / anon key          | `.env.local`                                       |
| Supabase service-role key        | `.env.local`; deployment secret store              |
| Supabase DB password             | password manager / Supabase dashboard; not in repo |
| OpenRouter key                   | `.env.local`; deployment secret store              |
| Anthropic/OpenAI/Google/fal keys | empty locally; deployment secret store             |
| Billing service URL/key          | empty locally; deployment secret store             |
| Account purge secret             | empty locally; deployment secret store             |
| PostHog/Sentry keys              | empty locally; deployment secret store             |

### Not in this document

- Real API keys
- Service-role tokens
- Database passwords
- Project refs tied to credentials
- Other users' email addresses

---

## 20. Deployment checklist

Use this before exposing the app:

- [ ] Supabase project created and healthy.
- [ ] Seven migrations applied (`npx supabase db push`).
- [ ] `images`, `meshes`, `previews` buckets created and private.
- [ ] Storage policies verified.
- [ ] Auth Site URL and redirect URLs set to the deployed `/cadam` paths.
- [ ] Google OAuth configured if the button should work.
- [ ] `VITE_SUPABASE_URL` / `VITE_SUPABASE_ANON_KEY` set.
- [ ] `SUPABASE_SERVICE_ROLE_KEY` set server-only.
- [ ] Chat provider keys set for every model exposed in the picker.
- [ ] Creative provider keys set if creative mode is exposed.
- [ ] `ENVIRONMENT` set to a non-local value.
- [ ] `BILLING_SERVICE_URL` / `BILLING_SERVICE_KEY` set.
- [ ] `WEBHOOK_BASE_URL` public and HTTPS.
- [ ] `ACCOUNT_PURGE_SECRET` set if the internal purge endpoint is used.
- [ ] `npm run typecheck`, `npm run lint`, `npm run build` pass.
- [ ] Base path `/cadam` matches the host routing.
- [ ] Login, chat, storage upload, export, and sharing smoke-tested.
- [ ] Test account removed or password rotated.
- [ ] Sentry/PostHog keys set or intentionally disabled.
- [ ] Backups and key rotation plan documented.

---

## 21. Decision log

| Decision                                             | Rationale                                                                              |
| ---------------------------------------------------- | -------------------------------------------------------------------------------------- |
| Use hosted Supabase Cloud instead of local Docker    | Docker caused local problems and consumed disk; hosted free tier was already available |
| Apply migrations with `npx supabase db push`         | Reproducible schema without running the full local stack                               |
| Create test user via Auth Admin API                  | `seed.sql` is local-only and unsafe for a hosted project                               |
| Create buckets via Storage API/dashboard             | `config.toml` bucket declarations only apply to the local stack                        |
| Default to `nvidia/nemotron-3.5-super-vl:free`       | OpenRouter account has zero credits; free model enables end-to-end testing             |
| Keep `ENVIRONMENT="local"`                           | Enables the 3,000,000-token billing bypass for local testing                           |
| Do not change application features while documenting | User requested documentation only                                                      |
| Leave `cad-ai-workstation-main` untouched            | Separate project; its Next.js server on port 3001 must not be disturbed                |

---

## 22. Glossary

| Term                 | Meaning                                                                               |
| -------------------- | ------------------------------------------------------------------------------------- |
| **Parametric**       | CAD mode that generates editable OpenSCAD with named parameters                       |
| **Creative**         | Mesh mode that generates organic/textured 3D assets                                   |
| **Leaf**             | The message ID at the end of the currently visible branch                             |
| **Branch**           | A path from a root message to a leaf; siblings are alternative versions               |
| **Part**             | One element of an AI SDK UI message (`text`, `file`, `tool-*`, `data-*`)              |
| **Tool call**        | A model request to run a function; parametric build tools are resolved in the browser |
| **Inspection sheet** | Multi-view render sent back to the model to review a CAD build                        |
| **Billing token**    | Internal unit worth $0.01 of inference spend                                          |
| **RLS**              | Postgres Row Level Security; isolates rows by `auth.uid()`                            |
| **Service role**     | Supabase admin key that bypasses RLS; server-only                                     |
| **SSE**              | Server-Sent Events; the chat streaming transport                                      |
| **WASM**             | WebAssembly; runs OpenSCAD in the browser                                             |
| **Nitro**            | Server runtime used by TanStack Start                                                 |
| **fal**              | fal.ai, the provider used for creative mesh jobs and some image generation            |

---

<div align="center">

**End of creator guide.** For setup and user-facing instructions, return to
[`README.md`](./README.md).

</div>
