<div align="center">
  <a href="https://adam.new/cadam">
    <img src="./public/cadam-launch.gif" alt="CADAM — text-to-CAD live demo" width="100%">
  </a>
</div>

<div align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="./public/Github-Banner-Dark.png">
    <source media="(prefers-color-scheme: light)" srcset="./public/Github-Banner-Light.png">
    <img src="./public/Github-Banner-Light.png" alt="CADAM Banner" width="100%"/>
  </picture>
</div>

<h1 align="center"> ⛮ CADAM — The Open Source Text-to-CAD Web App ⛮ </h1>

<div align="center">

[![License: GPL v3](https://img.shields.io/badge/License-GPLv3-blue.svg?style=flat)](https://www.gnu.org/licenses/gpl-3.0)
[![Node.js](https://img.shields.io/badge/Node.js-20.19%2B%20%7C%2022.12%2B-green.svg?style=flat&logo=node.js&logoColor=white)](https://nodejs.org/)
[![React](https://img.shields.io/badge/React-19-61DAFB.svg?style=flat&logo=react&logoColor=black)](https://reactjs.org/)
[![Supabase](https://img.shields.io/badge/Supabase-Backend-3ECF8E.svg?style=flat&logo=supabase&logoColor=white)](https://supabase.com/)
[![OpenSCAD](https://img.shields.io/badge/OpenSCAD-WASM-F9D64F.svg?style=flat)](https://openscad.org/)
[![Website](https://img.shields.io/badge/website-adam.new-blue?style=flat)](https://adam.new)

</div>

---

## Contents

- [What is CADAM?](#what-is-cadam)
- [Status of this working copy](#status-of-this-working-copy)
- [Features](#features)
- [Architecture at a glance](#architecture-at-a-glance)
- [Tech stack](#tech-stack)
- [Repository layout](#repository-layout)
- [Prerequisites](#prerequisites)
- [Quick start on this machine](#quick-start-on-this-machine)
- [Fresh setup with hosted Supabase (recommended, no Docker)](#fresh-setup-with-hosted-supabase-recommended-no-docker)
- [Optional local Supabase stack (Docker)](#optional-local-supabase-stack-docker)
- [Environment variables](#environment-variables)
- [AI providers and model selection](#ai-providers-and-model-selection)
- [Using the app](#using-the-app)
- [Storage layout](#storage-layout)
- [Billing and tokens](#billing-and-tokens)
- [Routes and API endpoints](#routes-and-api-endpoints)
- [Scripts](#scripts)
- [Checks and testing](#checks-and-testing)
- [Deployment](#deployment)
- [Troubleshooting](#troubleshooting)
- [Security notes](#security-notes)
- [Known limitations](#known-limitations)
- [Benchmarks](#benchmarks)
- [Creator documentation](#creator-documentation)
- [Contributing](#contributing)
- [Credits](#credits)
- [License](#license)

---

## What is CADAM?

CADAM is a browser-based text-to-CAD application. You describe a part in plain
English (or attach an image or reference mesh), and an AI agent writes
parametric OpenSCAD. The OpenSCAD source is compiled **in your browser** with
WebAssembly, rendered with Three.js, and exposed as live parameter controls so
dimensions can be changed without another AI request. Finished models can be
exported as `.STL`, `.SCAD`, or `.DXF`.

There are two conversation modes:

| Mode           | What it does                                                                 | Engine                                                        |
| -------------- | ---------------------------------------------------------------------------- | ------------------------------------------------------------- |
| **Parametric** | Produces editable OpenSCAD CAD with parameters, preview, and CAD exports     | Any configured chat model + client-side OpenSCAD WASM         |
| **Creative**   | Produces organic/textured 3D meshes (characters, sculptures, artistic forms) | Anthropic chat + OpenAI/Google/fal.ai image and mesh pipeline |

The app is a TanStack Start application: React on the client, server routes for
AI/billing/storage orchestration, Supabase for Postgres, Auth, and Storage.

---

## Status of this working copy

This checkout is configured to run **locally on Windows without Docker**. It
uses a hosted Supabase Cloud free-tier project and a free OpenRouter model.

| Item                        | Current value                                                                                                           |
| --------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| App URL                     | `http://localhost:3000/cadam`                                                                                           |
| Database / Auth / Storage   | Hosted Supabase Cloud project (Postgres 17, free tier)                                                                  |
| Docker                      | Not required                                                                                                            |
| Billing                     | Bypassed locally with `ENVIRONMENT="local"`; UI reports **Pro + 3,000,000 tokens**                                      |
| Default parametric model    | `nvidia/nemotron-3.5-super-vl:free` through OpenRouter                                                                  |
| Test login                  | `test@adamcad.com` / `password` — **local testing only**                                                                |
| Verified end-to-end         | Prompt `Create a 10 mm cube.` produced a rendered cube, `Cube Size` parameter, STL export, and a natural-language reply |
| STEP export                 | Browser-side reconstruction smoke-tested: tier 2 feature program, 6 analytic faces, one solid, AP214 output             |
| Paid AI providers           | Not configured (`ANTHROPIC_API_KEY`, `OPENAI_API_KEY`, `GOOGLE_API_KEY`, `FAL_KEY` empty)                               |
| Google sign-in              | Not configured on the hosted project; email/password works                                                              |
| Creative mesh mode          | Not usable locally until Anthropic + OpenAI/Google/fal.ai keys are supplied                                             |
| Analytics / error reporting | Disabled (empty PostHog and Sentry keys)                                                                                |

> **Important:** `ENVIRONMENT="local"` is what enables the fake 3,000,000-token
> billing bypass. Never use that value in a real deployment.

A companion document, [`CREATOR_GUIDE.md`](./CREATOR_GUIDE.md), contains the
deep architecture notes, request flows, data-model details, operational
runbook, local modifications, and technical debt.

---

## Features

- 🤖 **AI-powered generation** — natural language and image references become
  parametric CAD or creative meshes.
- 🎛️ **Live parameter controls** — the model annotates OpenSCAD variables with
  ranges; sliders update the preview locally without another AI call.
- 💬 **Iterative CAD chat** — follow-up instructions edit the same model. Simple
  dimension changes use structured parameter updates; feature changes rebuild
  from the current source instead of starting over.
- 🕘 **Version history** — every successful build or edit becomes a version with
  undo, redo, and append-only restore, so the conversation always shows which
  instruction produced which model.
- 📦 **Multiple exports** — `.STL`, `.SCAD`, `.DXF`, and `.STEP` (beta; a real
  analytic solid reconstructed in the browser).
- 🌐 **Browser CAD engine** — OpenSCAD compiled to WebAssembly; no desktop CAD
  installation and no server-side code execution.
- 🧠 **Reasoning and vision models** — model picker with capability gating for
  tools, thinking, and image input.
- 🖼️ **Image and mesh references** — upload reference images or attach an STL
  to guide an edit.
- 🔀 **Conversation branching** — edit, retry, and restore messages; every
  version is preserved as a sibling in a message tree.
- 🔗 **Shareable conversations** — make a conversation public and share a
  read-only link.
- 📚 **OpenSCAD libraries** — BOSL, BOSL2, and MCAD are bundled and downloadable
  in the app.
- 🔐 **Row-level security** — user data and files are isolated by Supabase RLS
  and per-user storage policies.

---

## Architecture at a glance

```text
┌──────────────────────────────────────────────────────────────────────┐
│ Browser                                                              │
│  React 19 + TanStack Router/Start                                    │
│  ├─ Chat UI (Vercel AI SDK `useChat`, SSE streaming)                 │
│  ├─ OpenSCAD WASM worker (compile, inspection render, STL/DXF)       │
│  ├─ Three.js / React Three Fiber viewer                              │
│  └─ Supabase JS client (Auth, Postgres reads/writes, Storage)        │
└───────────────────────────────┬──────────────────────────────────────┘
                                │ HTTPS + Supabase JWT
┌───────────────────────────────▼──────────────────────────────────────┐
│ TanStack Start server routes (Nitro, base path `/cadam`)             │
│  ├─ `/api/parametric-chat`, `/api/creative-chat` → AI providers      │
│  ├─ `/api/mesh` + `/api/fal-webhook` → creative mesh pipeline        │
│  ├─ `/api/billing-*` → external billing service (skipped locally)    │
│  ├─ `/api/title-generator`, `/api/prompt-generator` → Anthropic      │
│  └─ `/api/delete-user`, `/api/internal/account/delete`               │
└───────────────────────────────┬──────────────────────────────────────┘
                                │ Postgres / Auth / Storage
┌───────────────────────────────▼──────────────────────────────────────┐
│ Supabase                                                             │
│  Postgres + RLS  •  Auth (email/password, optional Google)           │
│  Storage buckets: `images`, `meshes`, `previews` (all private)       │
└──────────────────────────────────────────────────────────────────────┘
```

**AI routing in one sentence:** model IDs starting with `anthropic/` go
directly to the Anthropic API, IDs starting with `google/` go directly to the
Google API, and everything else goes through OpenRouter. A key for one provider
does not unlock models from another provider.

---

## Tech stack

| Layer            | Technology                                                                                 |
| ---------------- | ------------------------------------------------------------------------------------------ |
| UI               | React 19, TypeScript, TanStack Router, TanStack Query, Tailwind CSS, shadcn/ui             |
| App framework    | TanStack Start + Vite 8 + Nitro                                                            |
| 3D rendering     | Three.js, React Three Fiber, `@react-three/drei`                                           |
| CAD engine       | OpenSCAD compiled to WebAssembly (bundled in `src/vendor/openscad-wasm`)                   |
| STEP export      | `brepjs`, `brepjs-mesh2solid`, and `occt-wasm` in a lazy Web Worker (AP214 analytic B-rep) |
| AI SDK           | Vercel AI SDK (`ai`), `@ai-sdk/anthropic`, `@ai-sdk/google`, `@openrouter/ai-sdk-provider` |
| Backend services | TanStack Start server routes                                                               |
| Database / Auth  | Supabase (Postgres, Auth, Storage, RLS)                                                    |
| Creative mesh    | OpenAI `gpt-image-2`, Google Gemini image, fal.ai (Meshy, Tripo, SAM 3D, Hunyuan3D)        |
| Analytics        | PostHog (optional)                                                                         |
| Error reporting  | Sentry (optional)                                                                          |

---

## Repository layout

```text
CADAM/
├─ public/                     Static assets, bundled OpenSCAD libraries, brand images
├─ benchmarks/                 Example prompts, OpenSCAD sources, and rendered GIFs
├─ scripts/                    One-off maintenance scripts
├─ shared/                     Types and pure logic shared by client and server
│  ├─ cadState.ts              Success-only CAD projection, versions, prompt context
│  ├─ chatAi.ts                AI SDK message/tool/data types
│  ├─ database.ts              Generated Supabase Database type
│  ├─ models.ts                Legacy-model ID normalization
│  ├─ parseParameters.ts       OpenSCAD parameter annotation parser
│  ├─ parametricParts.ts       Parametric artifact/tool-part helpers
│  ├─ Tree.ts                  Message-tree builder and branch walker
│  └─ types.ts                 App-level domain types
├─ src/
│  ├─ components/              UI components (chat, viewer, parameters, auth, history)
│  ├─ contexts/                Auth, conversation, selected-items, PostHog providers
│  ├─ hooks/                   Data and UI hooks (messages, mesh, previews, models)
│  ├─ lib/                     Supabase client, model catalog, AI message helpers
│  ├─ routes/                  TanStack file routes (pages + server API routes)
│  ├─ server/                  Server-only AI, billing, mesh, storage, logging code
│  ├─ services/                Client data services (messages, conversations, profiles)
│  ├─ utils/                   Export, DXF, STEP, mesh, texture, and download helpers
│  ├─ vendor/openscad-wasm/    OpenSCAD WebAssembly distribution
│  ├─ views/                   Page-level views
│  └─ worker/                  OpenSCAD, tool, and STEP reconstruction workers
├─ supabase/
│  ├─ config.toml              Supabase CLI project/auth/storage configuration
│  ├─ migrations/              Seven ordered SQL migrations (the source of truth)
│  ├─ schemas/                 Readable schema snapshots used by the CLI
│  └─ seed.sql                 Local-only test user seed
├─ .env.local.template         Canonical environment-variable template
├─ start-cadam.ps1             PowerShell launcher for this machine
├─ start-cadam.cmd             Double-click wrapper for the PowerShell launcher
├─ vite.config.ts               Vite/TanStack/Nitro config; base path `/cadam`, port 3000
└─ package.json                Scripts, dependencies, Node/npm engine requirements
```

---

## Prerequisites

- **Node.js** `^20.19.0` or `>=22.12.0`
- **npm** `>=10`
- **Supabase CLI** — used through `npx supabase`, no global install required
- **Docker Desktop** — only if you choose the optional local Supabase stack
- **ngrok** — optional; only needed when a provider must fetch signed URLs from
  a locally running Supabase instance

---

## Quick start on this machine

The checkout already has dependencies installed and `.env.local` configured.

### Option A — double-click

Run `start-cadam.cmd`. It calls the PowerShell launcher, starts Vite, and opens
the app in your default browser.

### Option B — PowerShell

```powershell
.\start-cadam.ps1
```

Useful switches:

```powershell
.\start-cadam.ps1 -NoBrowser   # start without opening a browser
```

### Option C — plain npm

```powershell
npm run dev
```

Then open:

```text
http://localhost:3000/cadam
```

Sign in with the local test account:

```text
Email:    test@adamcad.com
Password: password
```

Stop the dev server with `Ctrl+C` in the terminal that owns it.

> **Port note:** `vite.config.ts` requests port `3000`, but the launcher does
> not pass `--strictPort`. If port 3000 is already occupied, Vite silently
> starts on the next free port (for example `3002`) while the launcher still
> checks only `http://localhost:3000/cadam`. Check the terminal output for the
> actual port. See [Troubleshooting](#troubleshooting).

### First useful test

1. Open `http://localhost:3000/cadam`.
2. Sign in with the test account.
3. Enter: `Create a 10 mm cube.`
4. Wait for the model to render.
5. Drag the `Cube Size` parameter slider.
6. Export the result as STL.

---

## Fresh setup with hosted Supabase (recommended, no Docker)

This is the path used by the current working copy. It avoids Docker entirely
and works on Supabase's free tier.

### 1. Create a Supabase project

1. Sign in at <https://supabase.com/dashboard>.
2. Create a new project.
3. Choose a region close to you.
4. Save the database password somewhere safe. It is needed for `db push` and is
   **not** the same as the anon or service-role key.
5. Wait until the project status is healthy.

### 2. Link the project and apply migrations

From the repository root:

```powershell
npx supabase login
npx supabase link --project-ref <YOUR_PROJECT_REF>
npx supabase db push
```

`db push` applies the seven migrations in `supabase/migrations/` in order. It
prompts for the database password when needed.

The migrations create the application tables, enums, indexes, RLS policies,
triggers, and the final cleanup that removes the retired in-database billing
schema.

### 3. Create the storage buckets

In **Supabase Dashboard → Storage**, create three **private** buckets:

| Bucket     | Public? | Contents                                              |
| ---------- | ------- | ----------------------------------------------------- |
| `images`   | No      | Uploads, generated images, inspection sheets, avatars |
| `meshes`   | No      | Generated STL/GLB/OBJ/FBX files                       |
| `previews` | No      | Multi-view GLB previews                               |

The per-user storage policies are created by the migrations. Do **not** create
`temp-multiview`; it is a legacy policy reference with no active code path.

### 4. Create a test user

Either use **Authentication → Users → Add user** in the dashboard and enable
“Auto Confirm User”, or use the Admin API:

```powershell
$env:SUPABASE_URL = "https://<YOUR_PROJECT_REF>.supabase.co"
$env:SERVICE_ROLE_KEY = "<YOUR_SERVICE_ROLE_KEY>"
$body = @{
  email = "test@adamcad.com"
  password = "password"
  email_confirm = $true
} | ConvertTo-Json

Invoke-RestMethod `
  -Method Post `
  -Uri "$env:SUPABASE_URL/auth/v1/admin/users" `
  -Headers @{
    apikey = $env:SERVICE_ROLE_KEY
    Authorization = "Bearer $env:SERVICE_ROLE_KEY"
    "Content-Type" = "application/json"
  } `
  -Body $body
```

Use a stronger password for anything other than a local test account.

> `supabase/seed.sql` also creates the test user, but it is intended for the
> local Docker stack only. Never run it against a production project.

### 5. Configure Auth URLs

In **Authentication → URL Configuration**:

- **Site URL:** `http://localhost:3000/cadam`
- **Redirect URLs:**
  - `http://localhost:3000/cadam`
  - `http://localhost:3000/cadam/reset-password`
  - `http://localhost:3000/cadam/update-password`
  - `http://localhost:3000/cadam/confirm-email`
  - `http://localhost:3000/cadam/**` (development convenience)

For email/password testing, either confirm users manually or disable “Confirm
email” while developing locally.

Google sign-in is optional. To enable it, add a Google OAuth client ID and
secret in **Authentication → Providers → Google**, and add the Supabase callback
URL to the Google Cloud console. The app also reads `VITE_SSO_PROVIDER` if you
want to force a single external identity provider.

### 6. Create `.env.local`

Copy the template and fill in the values:

```powershell
Copy-Item .env.local.template .env.local
```

Minimum working configuration for parametric CAD with the free model:

```dotenv
VITE_SUPABASE_URL="https://<YOUR_PROJECT_REF>.supabase.co"
VITE_SUPABASE_ANON_KEY="<YOUR_ANON_KEY>"
SUPABASE_SERVICE_ROLE_KEY="<YOUR_SERVICE_ROLE_KEY>"

OPENROUTER_API_KEY="<YOUR_OPENROUTER_KEY>"

ENVIRONMENT="local"
ADAM_URL="http://localhost:3000"
WEBHOOK_BASE_URL="http://localhost:3000"
```

Leave paid-provider keys empty unless you need those features. The full
variable reference is [below](#environment-variables).

### 7. Install and run

```powershell
npm install
npm run dev
```

Open `http://localhost:3000/cadam` and sign in.

---

## Optional local Supabase stack (Docker)

Use this only if you want a fully offline database and are willing to run
Docker Desktop.

```powershell
# Start Docker Desktop first
npx supabase start
npx supabase db reset
npm run dev
```

`supabase start` prints the local API URL, anon key, service-role key, and
Studio URL. Put those in `.env.local`:

```dotenv
VITE_SUPABASE_URL="http://127.0.0.1:54321"
VITE_SUPABASE_ANON_KEY="<local anon key>"
SUPABASE_SERVICE_ROLE_KEY="<local service role key>"
ENVIRONMENT="local"
```

Notes:

- `npx supabase db reset` re-applies all migrations and normally runs
  `supabase/seed.sql`, which creates `test@adamcad.com` / `password`.
- Storage buckets declared in `supabase/config.toml` are created by the local
  stack.
- No separate `supabase functions serve` step is needed. This project implements
  its API as TanStack Start server routes inside the Vite app, not as Supabase
  Edge Functions.
- Stop the stack with `npx supabase stop`.

---

## Environment variables

`.env.local` is gitignored. Only variables prefixed with `VITE_` are exposed to
the browser; everything else is server-only.

| Variable                         | Scope           | Required                   | Purpose                                                                       |
| -------------------------------- | --------------- | -------------------------- | ----------------------------------------------------------------------------- |
| `VITE_SUPABASE_URL`              | Client + server | Yes                        | Supabase project URL                                                          |
| `VITE_SUPABASE_ANON_KEY`         | Client + server | Yes                        | Public Supabase anon key                                                      |
| `SUPABASE_SERVICE_ROLE_KEY`      | Server          | Yes for admin/storage jobs | Bypasses RLS; never expose to the browser                                     |
| `OPENROUTER_API_KEY`             | Server          | For OpenRouter models      | OpenRouter chat completions                                                   |
| `ANTHROPIC_API_KEY`              | Server          | Optional                   | Claude models, title generation, suggestions, prompt generator, creative chat |
| `OPENAI_API_KEY`                 | Server          | Optional                   | Creative mesh seed images (`gpt-image-2`)                                     |
| `GOOGLE_API_KEY`                 | Server          | Optional                   | Direct Gemini models and creative image/quality fallbacks                     |
| `FAL_KEY`                        | Server          | Optional                   | Creative 3D generation and image fallbacks                                    |
| `ENVIRONMENT`                    | Server          | Yes                        | `local` enables billing bypass and debug logs                                 |
| `ADAM_URL`                       | Server          | Optional                   | Checkout/portal redirect target                                               |
| `WEBHOOK_BASE_URL`               | Server          | Optional                   | Public base URL for `/cadam/api/fal-webhook`; defaults to request origin      |
| `NGROK_URL`                      | Server          | Optional                   | Public tunnel for local Supabase signed URLs                                  |
| `VITE_POSTHOG_PROJECT_KEY`       | Client          | Optional                   | PostHog project key; analytics disabled when unset                            |
| `VITE_POSTHOG_HOST`              | Client          | Optional                   | PostHog host/proxy; defaults to `/cadam/api/jackson-pollock`                  |
| `VITE_SENTRY_DSN`                | Client          | Optional                   | Sentry browser DSN                                                            |
| `VITE_SENTRY_ENVIRONMENT`        | Client          | Optional                   | Sentry environment label                                                      |
| `VITE_SENTRY_TRACES_SAMPLE_RATE` | Client          | Optional                   | Sentry trace sample rate (`0`–`1`)                                            |
| `BILLING_SERVICE_URL`            | Server          | Non-local only             | External billing service base URL                                             |
| `BILLING_SERVICE_KEY`            | Server          | Non-local only             | External billing service bearer key                                           |
| `ACCOUNT_PURGE_SECRET`           | Server          | Optional                   | Shared secret for `/api/internal/account/delete`; unset disables it           |
| `CADAM_BILLING_MULTIPLIER`       | Server          | Optional                   | Multiplies computed USD cost before token conversion                          |
| `ANTHROPIC_BASE_URL`             | Server          | Optional                   | Override Anthropic API base URL                                               |
| `DEBUG_LOGS`                     | Server          | Optional                   | `true` enables debug logging outside local mode                               |
| `VITE_SSO_PROVIDER`              | Client          | Optional                   | Force SSO-only auth with a Supabase OAuth provider slug                       |
| `VITE_ACCOUNT_URL`               | Client          | Optional                   | External account-management URL used in SSO mode                              |

### Environment rules of thumb

- **Local parametric CAD:** Supabase URL/anon/service-role + `OPENROUTER_API_KEY`
  - `ENVIRONMENT="local"` is enough.
- **Claude models:** require `ANTHROPIC_API_KEY`, even if OpenRouter has credits.
- **Gemini models:** require `GOOGLE_API_KEY`, even if OpenRouter has credits.
- **Creative mode:** requires `ANTHROPIC_API_KEY`, `OPENAI_API_KEY`,
  `GOOGLE_API_KEY`, and `FAL_KEY`.
- **Production billing:** requires the billing service URL/key and
  `ENVIRONMENT` set to something other than `local`.

---

## AI providers and model selection

Model routing is defined in `src/server/modelCapabilities.ts`:

```text
anthropic/*  → direct Anthropic API      (ANTHROPIC_API_KEY)
google/*     → direct Google Gemini API  (GOOGLE_API_KEY)
everything else → OpenRouter             (OPENROUTER_API_KEY)
```

### Parametric model picker

The picker catalog lives in `src/lib/utils.ts`:

| Model ID                            | Display name                 | Provider route   |
| ----------------------------------- | ---------------------------- | ---------------- |
| `google/gemini-4-argon`             | Gemini 4 Argon               | Google direct    |
| `google/gemini-3.8-flash`           | Gemini 3.8 Flash             | Google direct    |
| `anthropic/claude-fable-5.1`        | Claude Fable 5.1             | Anthropic direct |
| `anthropic/claude-opus-5.5`         | Claude Opus 5.5              | Anthropic direct |
| `anthropic/claude-sonnet-5.5`       | Claude Sonnet 5.5            | Anthropic direct |
| `openai/gpt-6-astra`                | GPT-6 Astra                  | OpenRouter       |
| `openai/gpt-6.1-sol`                | GPT-6.1 Sol                  | OpenRouter       |
| `nvidia/nemotron-3.5-super-vl:free` | Nemotron 3.5 Super VL (Free) | OpenRouter       |
| `x-ai/grok-4.7`                     | Grok 4.7                     | OpenRouter       |
| `moonshotai/kimi-k3`                | Kimi K3                      | OpenRouter       |
| `deepseek/deepseek-v4-pro-0813`     | DeepSeek V4 Pro              | OpenRouter       |
| `z-ai/glm-5.3`                      | GLM 5.3                      | OpenRouter       |
| `z-ai/glm-5.3-flash`                | GLM 5.3 Flash                | OpenRouter       |

The default in `PromptView.tsx` and `EditorView.tsx` is the free OpenRouter
model. Capability flags (`supportsTools`, `supportsThinking`, `supportsVision`)
control which picker entries accept images and reasoning.

### Free-model caveats

- OpenRouter free models are rate-limited. At zero credits the practical limit
  is roughly **50 requests per day**, and the exact limit can change.
- Free models can be slower, can be queued, and may occasionally be unavailable.
- The free model is suitable for local testing, not production workloads.

### Paid-model caveats

- OpenRouter credits are separate from Anthropic/Google API keys.
- An OpenRouter account with `$0` credits rejects paid OpenRouter models even
  when the model appears in the picker.
- Claude and Gemini selections bypass OpenRouter entirely, so an OpenRouter key
  will not make them work.
- Creative chat is hardcoded to `anthropic/claude-sonnet-4.5` regardless of the
  creative model selected in the UI.

### Title and suggestion generation

Conversation titles and follow-up suggestion pills are generated with a small
Anthropic Haiku call. When `ANTHROPIC_API_KEY` is empty, those features are
skipped cleanly; chat generation still works. `/api/title-generator` and
`/api/prompt-generator` also require Anthropic.

---

## Using the app

### Parametric workflow

1. Sign in and choose **Parametric**.
2. Optionally attach reference images or an STL mesh.
3. Describe the part. Include dimensions where possible:
   `Create a 40 mm knurled knob with a 6 mm D-shaped bore.`
4. The agent calls `build_parametric_model` with OpenSCAD source.
5. The browser compiles it in the OpenSCAD WASM worker and shows a live preview.
   Only a successful compile becomes the current model; a failed build leaves
   the previous version on screen.
6. Parameters declared with `// [min:step:max]` annotations appear as controls.
7. Drag a slider to recompile locally without spending another AI request. The
   edit is saved back into the version that produced the current model.
8. Ask for follow-ups in the same conversation — for example
   `make it 8 mm thick`, `add four 4 mm corner holes`, or `round the outer
corners`. Value changes the existing parameters cover are applied with
   `modify_parametric_parameters`; feature changes call
   `build_parametric_model` with the current source as the starting point.
9. Use **Version history** to undo, redo, or restore any earlier successful
   version. Restores are append-only: the conversation records the restore
   instruction and the next follow-up edits the restored model.
10. Export STL, SCAD, DXF, or STEP.

### STEP export (beta)

OpenSCAD produces triangle meshes, while SolidWorks, Creo, and AutoCAD need a
B-rep solid with analytic faces. The **.STEP** entry in the export menu rebuilds
the current STL in a dedicated browser worker:

1. `brepjs-mesh2solid` repairs the mesh and segments it into planes, cylinders,
   cones, spheres, and tori.
2. `occt-wasm` sews those surfaces into a closed, manifold solid.
3. `brepjs` writes an AP214 STEP file in millimetres.

The first export downloads a ~25 MB geometry engine; later exports reuse it. The
worker rejects faceted-only results instead of quietly producing a triangle soup
that cannot be edited, so organic or heavily curved models may need STL instead.
The exported solid keeps exact planes and cylinders (for example, an extruded
plate with holes opens with an editable cylindrical hole feature).

### Creative workflow

1. Choose **Creative**.
2. Pick a quality tier: **Max Quality** (`ultra`), **Draft** (`quality`), or
   **Textureless** (`fast`).
3. Describe the object or attach a reference image.
4. The chat model calls `create_mesh`; the server starts an asynchronous
   image-to-3D job.
5. The mesh and previews appear when the provider webhook completes.

Creative mode requires the paid provider keys listed above.

### Branching, retry, and sharing

- **Retry** re-runs the assistant response and creates a sibling branch.
- **Edit** creates a new branch from the edited user message.
- **Restore** copies an old assistant response into a new sibling.
- Branch arrows switch between versions without losing history.
- Making a conversation public enables a read-only `/share/<id>` link.

---

## Storage layout

All buckets are private. Access is granted through Supabase storage policies
that compare the first path segment to `auth.uid()`.

```text
images/
  <userId>/<conversationId>/<imageId>                         uploaded/generated image
  <userId>/<conversationId>/inspection-preview-<toolCallId>   multi-view sheet for the model
  <userId>/<conversationId>/preview-<toolCallId>              chat thumbnail
  <userId>/profile                                            avatar (upserted)

meshes/
  <userId>/<conversationId>/<meshId>.<glb|stl|obj|fbx>        generated mesh

previews/
  <userId>/<conversationId>/<previewId>.glb                   rendered GLB preview
```

Public conversations expose **read-only** image and mesh objects through
additional policies. Previews remain private.

---

## Billing and tokens

### Local mode

When `ENVIRONMENT="local"`, `src/server/billingClient.ts` bypasses the external
billing service entirely and reports:

- Plan: **Pro**, active
- Free balance: **1,000,000**
- Subscription balance: **1,000,000**
- Purchased balance: **1,000,000**
- Total: **3,000,000**

No tokens are actually deducted. Checkout calls return `503` with
`reason: "bypassed"`.

### Production mode

Outside local mode, the app calls an external billing service with
`BILLING_SERVICE_URL` and `BILLING_SERVICE_KEY`. It exposes:

- status by email
- token consumption and refunds
- subscription checkout and cancellation
- product catalog

Plans and credit purchases are hosted at <https://accounts.adam.new/billing>.

### How chat cost is calculated

For each assistant turn:

```text
USD cost = (uncached input × input rate
          + cache reads × cache-read rate
          + cache writes × cache-write rate
          + output × output rate) / 1,000,000

billing tokens = ceil(USD cost × CADAM_BILLING_MULTIPLIER / 0.01)
minimum        = 1 token per assistant turn
```

- One billing token represents **$0.01** of inference spend.
- A free/zero-priced model still produces the **minimum 1 token** in real
  billing.
- Long-context price tiers are applied when the prompt crosses a model-specific
  threshold (for example 272k tokens for GPT-6 models, 200k for Grok 4.7).
- Mesh generation costs a flat **30 tokens**.

A pre-flight check rejects new chat requests with HTTP `402
insufficient_tokens` when the total balance is zero.

---

## Routes and API endpoints

All paths are under the Vite base path `/cadam`.

### Pages

| Path                                   | Purpose                                          |
| -------------------------------------- | ------------------------------------------------ |
| `/`                                    | Prompt / new conversation                        |
| `/signin`, `/signup`, `/signup-email`  | Authentication                                   |
| `/confirm-email`                       | Email confirmation landing                       |
| `/reset-password`, `/update-password`  | Password recovery                                |
| `/history`                             | Conversation history                             |
| `/editor/$id`                          | Conversation editor                              |
| `/settings`                            | Profile, avatar, notifications, account deletion |
| `/share/$id`                           | Read-only public conversation                    |
| `/subscription`                        | Plan/credits page (links to external billing)    |
| `/privacy-policy`, `/terms-of-service` | Legal pages                                      |

### API

| Endpoint                       | Method   | Auth                | Purpose                                     |
| ------------------------------ | -------- | ------------------- | ------------------------------------------- |
| `/api/parametric-chat`         | POST     | Supabase JWT        | Streaming parametric chat                   |
| `/api/creative-chat`           | POST     | Supabase JWT        | Streaming creative chat                     |
| `/api/mesh`                    | POST     | Supabase JWT        | Start a creative mesh job                   |
| `/api/fal-webhook`             | POST     | Provider callback   | Upload finished mesh/preview, update status |
| `/api/billing-status`          | GET      | Supabase JWT        | Token/subscription status                   |
| `/api/billing-products`        | GET      | Supabase JWT        | Subscription and token-pack catalog         |
| `/api/billing-checkout`        | POST     | Supabase JWT        | Create a checkout session                   |
| `/api/title-generator`         | POST     | Supabase JWT        | Generate a conversation title (Anthropic)   |
| `/api/prompt-generator`        | POST     | Supabase JWT        | Generate/improve a prompt (Anthropic)       |
| `/api/delete-user`             | POST     | Supabase JWT        | User-initiated account deletion             |
| `/api/internal/account/delete` | POST     | Bearer purge secret | Server-to-server account purge              |
| `/api/jackson-pollock/*`       | GET/POST | Public              | PostHog reverse proxy                       |

The chat endpoints stream Server-Sent Events using the Vercel AI SDK UI message
protocol.

---

## Scripts

| Command             | What it does                                             |
| ------------------- | -------------------------------------------------------- |
| `npm run dev`       | Start the Vite dev server on port 3000                   |
| `npm run build`     | Type-check with `tsc -b` and build client/server bundles |
| `npm run preview`   | Preview the production build on port 4173                |
| `npm run typecheck` | `tsc -b --noEmit`                                        |
| `npm run lint`      | ESLint (ignores `supabase/**`)                           |
| `npm run format`    | Prettier write                                           |
| `npm run prepare`   | Husky install (runs automatically on install)            |
| `.\start-cadam.ps1` | Windows launcher with dependency and health checks       |
| `start-cadam.cmd`   | Double-click wrapper for the PowerShell launcher         |

Build output:

- client: `dist/cadam`
- server: `dist/server`

---

## Checks and testing

```powershell
npm run typecheck
npm run lint
npm run build
```

There are `node:test` test files (`src/server/*.test.ts`,
`shared/*.test.ts`), but the current `package.json` does not expose a `test`
script. They can be run with a TypeScript-aware Node runner if needed.

### Manual smoke test

1. Sign in with the test account.
2. Generate `Create a 10 mm cube.`
3. Confirm the 3D preview renders.
4. Change the `Cube Size` parameter and confirm the preview updates.
5. Export STL and confirm the file downloads.
6. Reload the editor and confirm the conversation and artifact persist.
7. Open `/history` and confirm the conversation appears.
8. Toggle the conversation public and open `/share/<id>` in a private window.

---

## Deployment

The app is a TanStack Start + Nitro application, not a purely static SPA. The
server routes must run on a Node-compatible host.

### Build

```powershell
npm run build
npm run preview   # local production preview on http://localhost:4173
```

### Deployment checklist

1. Provision a Supabase project and apply the migrations.
2. Create the `images`, `meshes`, and `previews` buckets.
3. Set every required environment variable on the host.
4. Set `ENVIRONMENT` to `production` (or anything other than `local`).
5. Configure `BILLING_SERVICE_URL` and `BILLING_SERVICE_KEY`.
6. Set `WEBHOOK_BASE_URL` to the public HTTPS origin so fal.ai can reach
   `/cadam/api/fal-webhook`.
7. Add the deployed URLs to Supabase **Authentication → URL Configuration**.
8. Keep `SUPABASE_SERVICE_ROLE_KEY` server-only.
9. Verify the app is served under the `/cadam` base path, or change
   `appBase` in `vite.config.ts`, the TanStack router basepath, and Nitro
   `baseURL` together.
10. Smoke-test login, chat, storage upload, and export.

> `vercel.json` is empty and no Nitro preset is pinned. Confirm your host's
> TanStack Start/Nitro support before deploying.

---

## Troubleshooting

### The app opens on the wrong port

Vite is configured for port 3000 but does not enforce it. If 3000 is occupied,
Vite chooses another port. Either stop the process using 3000 or run:

```powershell
npm run dev -- --port 3000 --strictPort
```

Find the listener:

```powershell
Get-NetTCPConnection -State Listen -LocalPort 3000
```

### `start-cadam.ps1` says the app is already running but the browser is blank

The launcher only probes `http://localhost:3000/cadam`. If a stale server is
listening there, it will not start a new one. Stop the stale process and rerun.

### Supabase project is paused

Free-tier projects pause after roughly one week of inactivity. Open the
Supabase dashboard and restore the project. No data is lost.

### Login fails or the app says `Unauthorized`

- Confirm the user exists and is email-confirmed.
- Check `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`.
- Check Supabase Auth URL configuration and redirect URLs.
- Clear stale Supabase auth tokens in the browser if the project URL changed.

### Google sign-in does nothing / errors

Google OAuth is not configured on the hosted project. Use email/password, or
configure a Google provider in Supabase and Google Cloud.

### `AI provider not configured on server`

The selected model's provider key is missing:

- `anthropic/*` → `ANTHROPIC_API_KEY`
- `google/*` → `GOOGLE_API_KEY`
- everything else → `OPENROUTER_API_KEY`

### `insufficient_tokens` / HTTP 402

- In local mode, confirm `ENVIRONMENT="local"` is present and restart the dev
  server after editing `.env.local`.
- Outside local mode, confirm the billing service is reachable and the account
  has a positive balance.

### OpenRouter returns 402 or rate-limit errors

The OpenRouter account has no credits. Use the free model, add credits, or wait
for the free-model daily limit to reset.

### Model replies but no CAD appears

- The selected model may not support tool calling.
- Check the browser console and the dev-server terminal for stream errors.
- Try the default free model or another tool-capable model.

### Creative mode never finishes

Creative mode needs `ANTHROPIC_API_KEY`, `OPENAI_API_KEY`, `GOOGLE_API_KEY`, and
`FAL_KEY`. It also needs a publicly reachable `WEBHOOK_BASE_URL`; `localhost`
will not receive fal.ai webhooks from the internet.

### `npm run build` warns or fails around Sentry

The Sentry Vite plugin is always registered. Set `SENTRY_AUTH_TOKEN` if you want
source-map uploads, or ignore the warning when no token is present.

### Ports 3001/3002 are occupied by another project

Port 3001 is used by a separate `cad-ai-workstation` app on this machine. Do not
stop it when cleaning up CADAM. Stop only the Node/Vite processes whose command
line points at this repository.

---

## Security notes

- **Never commit `.env.local`.** It is gitignored; keep it that way.
- **Never expose `SUPABASE_SERVICE_ROLE_KEY` to the browser.** It bypasses RLS.
- Only `VITE_`-prefixed variables are shipped to the client.
- All application tables have RLS enabled. Storage buckets are private.
- Public sharing is opt-in per conversation and is enforced by RLS/storage
  policies.
- `ENVIRONMENT="local"` disables real billing. Never use it in production.
- `/api/internal/account/delete` is disabled when `ACCOUNT_PURGE_SECRET` is
  unset and compares the bearer token in constant time when enabled.
- The fal webhook endpoint does not verify a provider signature; keep the URL
  unguessable and treat it as a hardening item for production.
- The test account uses a weak password. Rotate it or delete it before exposing
  the deployment publicly.
- Rotate any key that has been pasted into a chat, log, screenshot, or commit.

---

## Known limitations

- **Creative mode is not usable in the current local setup** until the paid
  Anthropic, OpenAI, Google, and fal.ai keys are supplied.
- **Paid OpenRouter models are blocked** because the account has zero credits.
- **Anthropic is required** for conversation titles, follow-up suggestions, and
  the prompt generator; these features are skipped or return errors without it.
- **Google sign-in is not configured** on the hosted project.
- **The local billing UI is cosmetic.** It always reports 3,000,000 tokens.
- **Free Supabase projects pause** after about a week of inactivity.
- **`temp-multiview` is legacy.** Policies reference it, but no bucket or active
  code path exists.
- **No `test` npm script** is defined, despite the presence of `node:test` files.
- **The base path `/cadam` is hardcoded** in Vite, TanStack Router, Nitro, and
  several URLs.
- **`supabase/seed.sql` is local-only** and contains a weak test password.
- **fal webhook authenticity is not verified.**
- **Sentry source-map upload** needs `SENTRY_AUTH_TOKEN`.

---

## Benchmarks

CADAM's `benchmarks/` directory contains prompts, OpenSCAD sources, and rendered
previews for complex assemblies and parametric fundamentals. A few highlights:

| Model                         | Prompt theme                                                              | Source                                                                                             |
| ----------------------------- | ------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| V8 engine                     | Complete 90° V8 with heads, intake, headers, crankshaft, pistons, oil pan | [`benchmarks/13-v8-engine.md`](benchmarks/13-v8-engine.md)                                         |
| Turbofan jet engine           | Fan, bypass cowl, compressor/turbine stages, exhaust plug                 | [`benchmarks/11-turbofan-jet-engine.md`](benchmarks/11-turbofan-jet-engine.md)                     |
| Herringbone planetary gearbox | Sun, three planets, ring gear, carrier                                    | [`benchmarks/09-herringbone-planetary-gearbox.md`](benchmarks/09-herringbone-planetary-gearbox.md) |
| NACA 2412 tapered wing        | Real airfoil, spar tubes, lightening holes                                | [`benchmarks/05-naca-airfoil-wing.md`](benchmarks/05-naca-airfoil-wing.md)                         |
| Threaded jar & lid            | External/internal threads, 2.5 mm walls                                   | [`benchmarks/06-threaded-jar-and-lid.md`](benchmarks/06-threaded-jar-and-lid.md)                   |
| Knurled control knob          | Diamond knurl, D-bore, set-screw hole                                     | [`benchmarks/02-knurled-control-knob.md`](benchmarks/02-knurled-control-knob.md)                   |

Each entry includes the original prompt, the generated `.scad` source, and an
orbiting GIF. See [`benchmarks/`](benchmarks/) for the full gallery.

<img src="./public/screenshot-2.jpeg" alt="CADAM screenshot" width="100%" />

---

## Creator documentation

Everything a maintainer needs beyond this README — request lifecycles, data
model, RLS policies, message-tree semantics, AI routing/pricing, billing
internals, storage paths, operational runbook, local modifications, and known
technical debt — is in [`CREATOR_GUIDE.md`](./CREATOR_GUIDE.md).

---

## Contributing

Suggestions and pull requests are welcome. See
[`CONTRIBUTING.md`](CONTRIBUTING.md) and
[`CODE_OF_CONDUCT.md`](CODE_OF_CONDUCT.md).

---

## Credits

This app would not be possible without:

- [OpenSCAD](https://github.com/openscad/openscad)
- [openscad-wasm](https://github.com/openscad/openscad-wasm)
- [openscad-playground](https://github.com/openscad/openscad-playground)
- [openscad-web-gui](https://github.com/seasick/openscad-web-gui)
- [dingcad](https://github.com/yacineMTB/dingcad)

---

## License

This distribution is licensed under the GNU General Public License v3.0
(GPLv3). See [`LICENSE`](LICENSE).

Components and attributions:

- Portions of this project are derived from `openscad-web-gui` (GPLv3).
- This distribution includes unmodified binaries from OpenSCAD WASM under
  GPL v2 or later, distributed here under GPLv3 as part of the combined work.
  See `src/vendor/openscad-wasm/SOURCE-OFFER.txt`.

---

<div align="center">

**⭐ If you find CADAM useful, consider giving the upstream project a star.**

Made with 💙 for the 3D printing and CAD community.

</div>
