# EduDrishti — System Architecture

EduDrishti is an institution-governed **Academic Vault & Student Collaboration Platform** built with a **React + TypeScript + Vite SPA** on **Vercel**, a **Node.js + Express v5 REST API (`/api/v1`)** on **Render**, **Neon Serverless PostgreSQL** (`pg` pool + transactional SQL migrations), **Amazon Cognito** (JWKS RS256 OIDC + portal-enforced RBAC), and optional Phase 3 **Amazon S3** presigned document storage.

Public self-registration is permanently disabled at both the identity and API layers (`AllowAdminCreateUserOnly` and `403 PUBLIC_REGISTRATION_DISABLED`). Every student and administrator account is provisioned by an authorized institution administrator or the Super Admin bootstrap CLI.

---

## 1. Architecture Overview

```mermaid
flowchart LR
    Browser["Student / Admin Browser"] -->|"HTTPS SPA"| Vercel["Vercel Hosting (Vite React SPA)"]
    Browser -->|"OIDC Auth Code + PKCE"| Cognito["Amazon Cognito User Pool"]
    Browser -->|"REST /api/v1 + Bearer JWT"| Render["Render Web Service (Express v5 API)"]
    Browser -.->|"Optional Phase 3 Presigned PUT/GET (300s)"| S3["Amazon S3 Private Bucket"]

    Render -->|"JWKS RS256 Verify"| Cognito
    Render -->|"Pooled SSL (pg.Pool)"| NeonPool["Neon PostgreSQL Pooled (DATABASE_URL)"]
    CLI["CLI Migrations & Bootstrap"] -->|"Direct SSL DDL"| NeonDirect["Neon PostgreSQL Direct (DATABASE_URL_UNPOOLED)"]
    Render -.->|"Optional Phase 3 Presign & DeleteObject"| S3
```

### Core Platform Layers

| Layer | Technology / Service | Responsibility & Security Controls |
|---|---|---|
| **Frontend SPA** | React 19 + TypeScript + Vite (`src/`, hosted on **Vercel**) | Portal-separated routes (`/login`, `/admin/login`, `/super-admin/login`), `vercel.json` SPA rewrites & strict security headers (`HSTS`, `X-Frame-Options: DENY`, `nosniff`), API client normalizing `VITE_API_BASE_URL` cleanly |
| **Backend API** | Node.js + Express v5 + TypeScript (`backend/src/app.ts`, `backend/src/server.ts`, hosted on **Render**) | Modular `/api/v1` REST routers, `helmet`, strict `FRONTEND_ORIGIN` CORS allowlist, Zod request validation (`backend/src/validators/`), structured logging, graceful SIGINT/SIGTERM pool shutdown, `/api/v1/health` readiness check |
| **Database** | **Neon Serverless PostgreSQL** (`pg` driver + `backend/src/db/`) | Runtime `pg.Pool` over pooled `DATABASE_URL` (`?sslmode=require`); transactional SQL migrations (`backend/src/db/migrations/`) executed against direct `DATABASE_URL_UNPOOLED` and tracked in `schema_migrations` |
| **Authentication & RBAC** | **Amazon Cognito** (JWKS RS256) + Local HS256 fallback (`backend/src/middleware/auth.ts`) | Verifies Cognito RS256 JWKS or `LOCAL_JWT_SECRET` HS256 JWTs, checks `revoked_tokens`, backfills `cognito_sub` on verified email match, and enforces DB-authoritative `role`, `permissions`, and `status = 'ACTIVE'` |
| **Document Storage (Phase 3)** | **Amazon S3** (`backend/src/services/s3Service.ts`) | Optional/deferred private document vault using 300-second presigned `PUT`/`GET` URLs under `pyqs/`, `study-resources/`, `notes-pool/`, and `group-attachments/`. Returns `503 S3_NOT_CONFIGURED` cleanly until configured |

---

## 2. Backend Module Structure (`backend/src/`)

- `backend/src/server.ts` — HTTP server entrypoint, port binding, graceful `SIGINT`/`SIGTERM` pool drain.
- `backend/src/app.ts` — Express v5 app setup (`helmet`, `cors`, JSON body parser `1mb`, request logger, `/health` root alias, `/api/v1` router mount, `notFoundHandler`, `errorHandler`).
- `backend/src/config/env.ts` — Loads `backend/.env` (without overriding hosted Render env vars), validates environment variables with Zod, and merges `FRONTEND_ORIGIN` + localhost dev origins into `ALLOWED_ORIGINS`.
- `backend/src/db/pool.ts` — Shared `pg.Pool` (`max: 10`), SSL auto-configuration for Neon, `withTransaction` helper, `checkDbHealth`, and `closePool`.
- `backend/src/db/migrate.ts` & `backend/src/db/seed.ts` — Checksum-verified transactional SQL migration runner (`schema_migrations`) and idempotent catalog seeder (`academic_years`, `branches`, `semesters`, `subjects`, starter `study_groups`, sample `documents`).
- `backend/src/middleware/auth.ts` — Dual-provider JWT verification (Cognito JWKS RS256 + local HS256), `revoked_tokens` rejection, `cognito_sub` backfill on email match, `requireAuth`, `requireRole`, `requirePermission`, and `blockPublicRegistration`.
- `backend/src/routes/` — Domain routers mounted under `/api/v1`:
  - `auth.ts` (`/auth/*` and `/users/me`)
  - `admin.ts` (`/admin/students`, `/admin/admins`, `/admin/audit-logs`)
  - `academics.ts` (`/academics/*` and `/subjects` alias)
  - `groups.ts` (`/groups/*` and `/study-groups` alias)
  - `peerLearning.ts` (`/tutors/*`, `/matching/*`)
  - `files.ts` (`/files/*`)
  - `pyqs.ts` (`/pyqs/*`), `resources.ts` (`/resources/*`), `notesPool.ts` (`/notes-pool/*`)
  - `notifications.ts` (`/notifications/*`), `dashboard.ts` (`/dashboard/*`)
- `backend/src/controllers/` & `backend/src/services/` — Business logic, SQL transactions (`SELECT ... FOR UPDATE` concurrency locks), and audit/notification side effects.

---

## 3. Neon PostgreSQL Schema & Migrations

Schema is managed via sequential SQL migrations in `backend/src/db/migrations/`:

1. **`001_initial_schema.sql`** — Core relational schema + triggers (`set_updated_at()`):
   - **Identity & Security:** `users`, `revoked_tokens`, `audit_logs`, `notifications`
   - **Academics:** `academic_years`, `branches`, `semesters`, `subjects`
   - **Collaboration:** `study_groups`, `group_memberships` (`UNIQUE (group_id, user_id)`, roles `CREATOR | MODERATOR | MEMBER`), `group_join_requests` (`UNIQUE (group_id, user_id)`, status `PENDING | APPROVED | REJECTED`), `peer_learning_profiles`, `tutoring_requests`, `matching_results`
   - **Vault Metadata (Neon + Phase 3 S3 keys):** `documents`, `pyq_metadata`, `study_resource_metadata`, `notes_pool_items`
2. **`002_phase2_subjects_groups.sql`** — Phase 2 constraints and group lifecycle:
   - Replaces global `subjects_code_key` uniqueness with branch+semester-scoped case-insensitive unique indexes:
     - `idx_subjects_branch_sem_code_lower` on `(branch_id, semester_number, LOWER(code))`
     - `idx_subjects_branch_sem_name_lower` on `(branch_id, semester_number, LOWER(name))`
   - Adds `status` (`'ACTIVE' | 'ARCHIVED'`, default `'ACTIVE'`) and `join_policy` (`'OPEN' | 'RESTRICTED'`, default `'OPEN'`) columns plus `idx_study_groups_status_policy` on `study_groups`.

---

## 4. Authentication, Portal Isolation & RBAC Flow

1. **No Public Registration:** `POST /api/v1/register`, `/signup`, `/auth/register`, and `/auth/signup` return `403 PUBLIC_REGISTRATION_DISABLED`.
2. **Initial Super Admin Provisioning:** Run `npm run bootstrap:neon` in `backend/` (or `npm run migrate:local-users` to migrate existing local JSON users idempotently into Neon `users`).
3. **Two Supported Sign-In Modes:**
   - **Amazon Cognito OIDC (Auth Code + PKCE):** Frontend uses `react-oidc-context` (`src/config/awsConfig.ts`). Backend fetches Cognito's public JWKS (`https://cognito-idp.<region>.amazonaws.com/<poolId>/.well-known/jwks.json`), validates RS256 signatures, and resolves the authoritative user in Neon `users` (backfilling `cognito_sub` when matching by `LOWER(email)`).
   - **Portal-Enforced Credential Login (`/api/v1/auth/local-login`):** Verifies password hash stored in Neon `users`, enforces `NEW_PASSWORD_REQUIRED` on first login (`/api/v1/auth/complete-new-password`), and signs session tokens with `LOCAL_JWT_SECRET`.
4. **Portal Enforcement:** `GET /api/v1/auth/me?portal=...` and `GET /api/v1/users/me?portal=...` verify that `SUPER_ADMIN` only enters `super_admin`, `ADMIN` only enters `admin`, and `STUDENT` only enters `student`, rejecting mismatches with `403 PORTAL_UNAUTHORIZED`.
5. **Last-Super-Admin Protection:** `PATCH /api/v1/admin/admins/:userId` rejects deactivating or demoting the last remaining `ACTIVE` `SUPER_ADMIN` with `409 LAST_SUPER_ADMIN_PROTECTED`.

---

## 5. Study Groups & Concurrency Model

- **Visibility & Lifecycle:** Groups carry `join_policy` (`OPEN` or `RESTRICTED`) and `status` (`ACTIVE` or `ARCHIVED`).
- **Atomic Capacity Enforcement:** `POST /groups/:groupId/join` (and `POST /study-groups/:groupId/join`) runs inside `withTransaction`, acquires a row lock (`SELECT ... FROM study_groups WHERE id = $1 FOR UPDATE`), checks `status = 'ACTIVE'` and `join_policy = 'OPEN'`, and verifies active member count < `max_members` before inserting into `group_memberships`.
- **Restricted Join Workflow:** `RESTRICTED` groups reject direct `/join` with `403 RESTRICTED_GROUP_JOIN_REQUEST_REQUIRED`. Students submit `POST .../join-requests`; group creators or admins review requests with `PUT`/`PATCH .../join-requests/:requestId`, which locks both the request row and group row `FOR UPDATE`, rejects non-`PENDING` transitions (`409 INVALID_STATUS_TRANSITION`), verifies capacity, and creates/reactivates `group_memberships` (`MEMBER`) + notifies the applicant.
- **Creator & Shrink Guards:** `PUT`/`PATCH` prevents reducing `maxMembers` below current active membership count (`400 VALIDATION_ERROR`). `POST .../leave` prevents the creator from leaving an active group while other active members remain (`400 CREATOR_CANNOT_LEAVE`). Creators or admins can archive (`POST .../archive` or `DELETE ...?archive=true`) or hard-delete (`DELETE`).

---

## 6. Frontend Integration (`src/`)

- **API Client (`src/services/apiClient.ts`, `src/config/awsConfig.ts`):**
  - Configure `VITE_API_BASE_URL=http://localhost:4000` locally or `https://<your-render-service>.onrender.com` in Vercel (without `/api/v1`; trailing `/api/v1` is also normalized cleanly).
  - When `VITE_API_BASE_URL` is omitted, the frontend falls back to Local Demo Sandbox Mode transparently (`awsStatus.backendMode === 'sandbox'`).
- **Browser Storage Policy:**
  - `localStorage` / `sessionStorage` are used **only** for UI theme preference (`edudrishti-theme`), active portal hint (`edudrishti-selected-portal`), and auth session tokens (`edudrishti_local_session`, `edudrishti_cognito_session`). Subjects, academics, and study groups are persisted exclusively in Neon PostgreSQL via `/api/v1`.

---

## 7. Phase 3 Roadmap (Optional S3 Document Vault & Extensions)

- **Amazon S3 Document Storage:** Configure `AWS_REGION`, `AWS_S3_BUCKET`, and least-privilege IAM credentials in Render to activate 300-second presigned `PUT`/`GET` workflows under `pyqs/`, `study-resources/`, `notes-pool/`, and `group-attachments/`.
- **Automated Content Indexing & Malware Scanning:** Add S3 `ObjectCreated` event triggers for PDF text extraction and GuardDuty Malware Protection before marking uploaded documents `APPROVED`.
