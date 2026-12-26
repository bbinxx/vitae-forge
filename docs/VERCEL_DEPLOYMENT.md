# Vercel Deployment

Vitae Forge can run entirely on Vercel as a **single Vercel Function**: the
FastAPI backend is the ASGI entrypoint, and the React SPA is built into the
function bundle during deployment and served by the same app. PDF compilation
is delegated to TexCompiler, and PostgreSQL runs on an external service
(Neon, Supabase, RDS, …).

- Entrypoint declaration: [`pyproject.toml`](../pyproject.toml)
  (`[tool.vercel] entrypoint = "backend.app:app"`)
- Frontend build step: `[tool.vercel.scripts] build` in the same file
- Deployment script: [`scripts/deploy/deploy-vercel.sh`](../scripts/deploy/deploy-vercel.sh)
- Official reference: [FastAPI on Vercel](https://vercel.com/docs/frameworks/backend/fastapi)

## Prerequisites

| Requirement | Notes |
| --- | --- |
| Vercel account | Hobby plan is sufficient for evaluation. |
| Vercel CLI ≥ 48.1.8 | `npm install -g vercel`, then `vercel login` (or set `VERCEL_TOKEN` in CI). |
| PostgreSQL URL | A managed database reachable from Vercel, with TLS (`?sslmode=require`). |
| TexCompiler | `TEXCOMPILER_URL` must be publicly reachable over HTTPS with `TEXCOMPILER_API_TOKEN`. |
| `JWT_SECRET` | Stable random value; required when `AUTH_REQUIRED=true`. |

## Deploy

```bash
# Production deployment (syncs env vars from ./.env first)
./scripts/deploy/deploy-vercel.sh

# Preview deployment
./scripts/deploy/deploy-vercel.sh --preview

# Skip env-var sync (e.g. variables are already managed in the dashboard)
./scripts/deploy/deploy-vercel.sh --skip-env
```

The script:

1. Verifies the repository layout and the `[tool.vercel]` entrypoint.
2. Checks the CLI version and authentication.
3. Copies known variables from `.env` into the Vercel **production** environment
   (`DATABASE_URL`, `JWT_SECRET`, `TEXCOMPILER_URL`, `TEXCOMPILER_API_TOKEN`,
   `AUTH_REQUIRED`, plus optional `R2_*` and `PASSCODE_*` values). Values are
   piped to the CLI and never printed or logged.
4. Runs `vercel deploy --prod --yes` (first run creates and links the project;
   pass `VERCEL_PROJECT_NAME` to choose its name).

Extra arguments are forwarded to `vercel deploy`, for example
`./scripts/deploy/deploy-vercel.sh --no-wait`.

### First run in the dashboard

If you import the Git repository instead of using the CLI:

- **Root Directory:** leave empty (repository root). The FastAPI entrypoint,
  `requirements.txt`, and `frontend/` must all be in scope.
- **Framework Preset:** FastAPI (auto-detected from `requirements.txt`).
- **Build Command:** leave empty so `[tool.vercel.scripts] build` in
  `pyproject.toml` builds the React SPA. A Build Command set in the project
  settings overrides the `pyproject.toml` script.
- Add the environment variables listed above before the first production run.

## How requests are routed

The project's [`vercel.json`](../vercel.json) declares two services — `app`
(FastAPI at the repository root) and `frontend` (Vite in `frontend/`) — plus a
catch-all rewrite (`/(.*)`) that sends requests to the `app` service. The `app`
service builds the SPA itself through `[tool.vercel.scripts] build`, so it
serves both the API and the UI even if the `frontend` service serves nothing.

1. Vercel runs the Python build, installs `requirements.txt`, then executes the
   build script (`npm ci && npm run build` in `frontend/`), producing
   `frontend/dist`.
2. Routed requests reach the FastAPI function. The app's top-level auth
   middleware runs for static files too (Vercel keeps mounted static
   directories inside the function when middleware is present), so CDN
   promotion cannot bypass authentication.
3. `/assets/*` serves the hashed Vite bundles, `/login` and `/workspace/*`
   serve the SPA shell, and all other paths hit the API routes.

## Platform limitations

Keep these in mind when running on Vercel; they do not apply to the
single-container (Docker/Render) deployment.

| Area | Behaviour on Vercel |
| --- | --- |
| Filesystem | Read-only except `/tmp`, and `/tmp` is wiped per instance. Exports written to workspace folders and locally stored uploads do **not** persist. Configure `R2_*` for cloud photo storage where supported. |
| Profile photo upload | The upload endpoint writes to `assets/` first, so it fails on Vercel's read-only filesystem. Other settings work; photos need the R2-backed flow. |
| Function duration | Default and maximum 300 s on Hobby (800 s on Pro) — enough for the 180 s PDF compile timeout. |
| Request/response body | 4.5 MB by default (20 MiB beta on Pro with configuration). Resume JSON payloads are far below this. |
| Region | Functions run in one region (default `iad1`); place the database nearby. |
| Concurrency/state | Instances are ephemeral — no local cache or session state may span requests. `JWT_SECRET` must be set, otherwise each cold start mints a new key and logs everyone out. |

## Troubleshooting

| Symptom | Cause / fix |
| --- | --- |
| `FASTAPI_ENTRYPOINT_NOT_FOUND` | `pyproject.toml` with `[tool.vercel] entrypoint = "backend.app:app"` is missing from the deployed commit, or the project Root Directory points somewhere other than the repository root. |
| Build fails in `tsc`/`vite build` | Frontend type or build error in the deployed commit — reproduce locally with `cd frontend && npm run build`. |
| `<h1>Frontend not built.</h1>` (503) | The SPA build step did not run. Clear any Build Command in project settings so `[tool.vercel.scripts] build` is used, and redeploy. |
| `503 database_error` | `DATABASE_URL` missing or unreachable from Vercel; check `vercel env ls production`. |
| Immediate logout after login | `JWT_SECRET` missing or rotated — set one stable value. |
| PDF compile fails | `TEXCOMPILER_URL`/`TEXCOMPILER_API_TOKEN` missing, or TexCompiler not reachable over public HTTPS. |

## Local development with the Vercel runtime

```bash
vercel link                 # link this checkout to the project
vercel env pull             # download variables into .env.local (keep out of Git)
vercel dev                  # run the app locally on the Vercel runtime (port 3000)
```

For day-to-day development, `./run.sh dev` (plain uvicorn + Vite) remains the
fastest option and does not require the Vercel CLI.
