# EduDrishti

Institution-governed **Academic Vault & Student Collaboration Platform** built with React, TypeScript, Vite, Express v5 (`/api/v1`), Neon Serverless PostgreSQL, and Amazon Cognito.

Public self-registration is disabled: all student and administrator accounts are provisioned by authorized administrators or the Super Admin bootstrap CLI.

---

## Architecture & Stack

- **Frontend SPA (Vercel):** React 19, TypeScript, Tailwind CSS v4, Vite (`src/`, [`vercel.json`](vercel.json))
- **Backend REST API (Render):** Node.js, Express v5, TypeScript, Zod (`backend/src/`, [`render.yaml`](render.yaml))
- **Database (Neon PostgreSQL):** `pg` connection pool over pooled `DATABASE_URL`, transactional SQL migrations in `backend/src/db/migrations/` via direct `DATABASE_URL_UNPOOLED`
- **Authentication & RBAC:** Amazon Cognito (OIDC Auth Code + PKCE & JWKS RS256 verification) + portal-enforced HS256 JWT login (`super_admin`, `admin`, `student`), `revoked_tokens` revocation, and DB-authoritative permissions
- **Phase 3 Document Storage (Amazon S3):** 300-second presigned `PUT`/`GET` pipeline (`pyqs/`, `study-resources/`, `notes-pool/`, `group-attachments/`) with SSE-S3 `AES256`, `pending_upload_intents` verification, and real XHR upload progress — gracefully returns `503 S3_NOT_CONFIGURED` until AWS credentials are set

---

## Documentation Index

- [Quick Deployment Checklist](DEPLOYMENT.md) — Neon, Render, and Vercel setup steps
- [Deployment & AWS Security Guide](docs/DEPLOYMENT_AND_AWS_GUIDE.md) — Full Render, Vercel, Neon, Cognito, and Phase 3 S3 IAM/CORS/Lifecycle/Budget instructions
- [REST API v1 Reference](docs/API_V1.md) — Endpoints, RBAC matrix, `/api/v1/files` presigned flow, schemas, and error codes
- [System Architecture](docs/ARCHITECTURE.md) — Component topology, Neon schema, auth, and concurrency model
- AWS S3 Copy-Paste Templates: [`aws-s3-iam-policy.example.json`](docs/aws-s3-iam-policy.example.json) | [`aws-s3-cors.example.json`](docs/aws-s3-cors.example.json) | [`aws-s3-lifecycle.example.json`](docs/aws-s3-lifecycle.example.json)

---

## Local Development Setup

### 1. Frontend Environment (`.env.local`)
```bash
cp .env.example .env.local
```
Set `VITE_API_BASE_URL=http://localhost:4000` (without the `/api/v1` suffix; trailing `/api/v1` is also stripped cleanly by `src/config/awsConfig.ts`). Configure your public Cognito variables (`VITE_AWS_REGION`, `VITE_COGNITO_USER_POOL_ID`, `VITE_COGNITO_CLIENT_ID`, `VITE_COGNITO_REDIRECT_URI`). Never put database URLs or AWS secrets in `.env.local`.

### 2. Backend Environment (`backend/.env`)
```bash
cd backend
cp .env.example .env
```
Configure:
- `DATABASE_URL` — Neon **pooled** connection string (`-pooler` hostname with `?sslmode=require`) for Express runtime `pg.Pool`
- `DATABASE_URL_UNPOOLED` — Neon **direct** (unpooled) connection string (no `-pooler`, with `?sslmode=require`) for DDL migrations (`npm run db:migrate`)
- `COGNITO_REGION`, `COGNITO_USER_POOL_ID`, `COGNITO_CLIENT_ID`, `COGNITO_PROVISIONING_ENABLED`
- `FRONTEND_ORIGIN=http://localhost:5173,http://localhost:4173`
- `LOCAL_JWT_SECRET` (minimum 32 random characters)
- *(Optional Phase 3)* `AWS_REGION`, `AWS_S3_BUCKET`, `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`

### 3. Install, Migrate, Seed & Bootstrap
```bash
# Install frontend & backend dependencies
npm ci
cd backend && npm ci

# Run Neon SQL migrations (uses DATABASE_URL_UNPOOLED) and seed starter catalog
npm run db:migrate
npm run db:seed

# Provision initial Super Admin in Neon PostgreSQL
SUPER_ADMIN_EMAIL="superadmin@edudrishti.edu" \
SUPER_ADMIN_NAME="System Super Admin" \
SUPER_ADMIN_ID="ADM-SUPER-001" \
npm run bootstrap:neon -- --active

# Optional: idempotently migrate existing accounts from backend/data/edudrishti.db.json
npm run migrate:local-users
```

### 4. Start Backend & Frontend
```bash
# Terminal 1: Backend API on http://localhost:4000
cd backend
npm run dev
# Verify: curl http://localhost:4000/api/v1/health

# Terminal 2: Frontend Vite dev server on http://localhost:5173
npm run dev
```

---

## Verification & Tests

```bash
# Frontend lint, TypeScript check, and production build
npm run lint
npx tsc --noEmit
npm run build

# Backend typecheck, build, RBAC suite, and Neon integration tests
cd backend
npm run typecheck
npm run build
npm run test:rbac
node --test tests/v1-neon-s3.test.mjs
```

---

## Phase 3: AWS S3 Private Bucket, Cost Controls & Local Testing

1. **Manual S3 Bucket Setup (`us-east-1`):**
   - Create bucket `edudrishti-dev-documents` (or your unique `AWS_S3_BUCKET`) with **Block All Public Access ON**, **Object Ownership = ACLs disabled (Bucket owner enforced)**, **SSE-S3 (`AES256`)** default encryption, and **S3 Standard** storage class.
   - Apply CORS from [`docs/aws-s3-cors.example.json`](docs/aws-s3-cors.example.json) (`PUT`, `GET`, `HEAD` for `http://localhost:5173`, `http://localhost:4173`, and `https://<your-vercel-app>.vercel.app`, exposing `ETag` and `x-amz-checksum-sha256`).
   - Apply the lifecycle rule from [`docs/aws-s3-lifecycle.example.json`](docs/aws-s3-lifecycle.example.json) (`AbortIncompleteMultipartUpload` after 7 days; no unnecessary Glacier/IA transitions).
   - Create IAM user `edudrishti-render-s3-backend` with [`docs/aws-s3-iam-policy.example.json`](docs/aws-s3-iam-policy.example.json) scoped strictly to `pyqs/*`, `study-resources/*`, `notes-pool/*`, and `group-attachments/*`.
2. **Cost Optimization & AWS Budgets:**
   - Enable AWS Free Tier & CloudWatch billing alerts plus a `$0.01` Zero-Spend budget and a `$5.00/month` AWS Cost Budget (alerts at 50%, 80%, 100%).
   - Keep uploads in **S3 Standard** (`<= 25 MB` max, MIME allowlist, `POST /api/v1/files/cleanup-abandoned` for expired `pending_upload_intents`).
3. **Local S3 Testing:**
   - Set `AWS_REGION=us-east-1`, `AWS_S3_BUCKET=edudrishti-dev-documents`, `AWS_ACCESS_KEY_ID`, and `AWS_SECRET_ACCESS_KEY` in `backend/.env` (never `.env.local`).
   - Confirm `curl -s http://localhost:4000/api/v1/health` returns `"s3Configured": true`, then test uploading/downloading a PDF via **Manage PYQs** or **Study Group -> Group Attachments** (verify XHR progress bar and `x-amz-server-side-encryption: AES256`).

---

## Production Deployment Summary

1. **Neon:** Create a PostgreSQL database and copy both the pooled (`DATABASE_URL`) and direct unpooled (`DATABASE_URL_UNPOOLED`) SSL connection strings.
2. **Render:** Deploy via [`render.yaml`](render.yaml) (`rootDir: backend`, `buildCommand: npm ci --include=dev && npm run build`, `startCommand: npm run db:migrate && npm run start`, `healthCheckPath: /api/v1/health`). Configure `DATABASE_URL`, `DATABASE_URL_UNPOOLED`, `COGNITO_REGION`, `COGNITO_USER_POOL_ID`, `COGNITO_CLIENT_ID`, `FRONTEND_ORIGIN`, and Phase 3 S3 vars (`AWS_REGION`, `AWS_S3_BUCKET`, `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`) (`LOCAL_JWT_SECRET` is auto-generated).
3. **Vercel:** Import the repository root ([`vercel.json`](vercel.json)) and set `VITE_API_BASE_URL=https://<your-render-service>.onrender.com` (without `/api/v1` suffix) plus your `VITE_COGNITO_*` variables.

See [DEPLOYMENT.md](DEPLOYMENT.md) and [docs/DEPLOYMENT_AND_AWS_GUIDE.md](docs/DEPLOYMENT_AND_AWS_GUIDE.md) for the full walkthrough.
# edudrishtiV2
