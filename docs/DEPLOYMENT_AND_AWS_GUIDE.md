# EduDrishti — Deployment, Cloud & AWS Security Guide

This guide provides step-by-step instructions to provision, configure, secure, and deploy **EduDrishti** across **Vercel** (React + Vite SPA), **Render** (Node.js/Express REST API), **Neon** (Serverless PostgreSQL), **Amazon Cognito** (OIDC Identity Provider), and optional Phase 3 **Amazon S3** (Private Document Vault for PYQs, Study Resources, Notes Pool, and Group Attachments).

---

## Table of Contents

1. [Production Architecture Overview](#1-production-architecture-overview)
2. [Neon Serverless PostgreSQL Setup & Migrations](#2-neon-serverless-postgresql-setup--migrations)
3. [Render Backend Deployment (`edudrishti-backend`)](#3-render-backend-deployment-edudrishti-backend)
4. [Vercel Frontend Deployment (Vite SPA)](#4-vercel-frontend-deployment-vite-spa)
5. [Amazon Cognito Callback & Sign-Out URLs](#5-amazon-cognito-callback--sign-out-urls)
6. [Optional Phase 3: AWS S3 Private Document Vault & Least-Privilege IAM](#6-optional-phase-3-aws-s3-private-document-vault--least-privilege-iam)
7. [Free-Tier Limits, Cost Estimate & AWS Billing Alerts / Budgets](#7-free-tier-limits-cost-estimate--aws-billing-alerts--budgets)
8. [Local Development Workflow](#8-local-development-workflow)

---

## 1. Production Architecture Overview

```mermaid
flowchart LR
    Browser["Student / Admin Browser"] -->|"HTTPS SPA (dist/)"| Vercel["Vercel Hosting (vercel.json + Security Headers)"]
    Browser -->|"OIDC Auth Code + PKCE"| Cognito["Amazon Cognito User Pool"]
    Browser -->|"REST /api/v1 + Bearer JWT"| Render["Render Web Service (edudrishti-backend)"]
    Browser -.->|"Optional Phase 3 Presigned PUT/GET (300s)"| S3["Amazon S3 Private Bucket"]

    Render -->|"JWKS RS256 Verify"| Cognito
    Render -->|"Pooled SSL (pg.Pool)"| Neon["Neon PostgreSQL (DATABASE_URL)"]
    Render -.->|"Optional Phase 3 Presign & DeleteObject"| S3
```

### Security Invariants
- **No public self-registration:** Cognito is configured with `AllowAdminCreateUserOnly`, and `/api/v1/auth/register`, `/api/v1/auth/signup`, `/api/v1/register`, and `/api/v1/signup` return `403 PUBLIC_REGISTRATION_DISABLED`.
- **Zero AWS credentials in the browser:** `AWS_ACCESS_KEY_ID` and `AWS_SECRET_ACCESS_KEY` exist **only** in `backend/.env` (local) or Render Environment Variables (production). Never prefix secrets with `VITE_`.
- **Database-authoritative RBAC:** Even after Cognito or local JWT signature verification, the backend loads the user's authoritative `role`, `permissions`, and `status = 'ACTIVE'` from Neon PostgreSQL on every request.
- **Optional Phase 3 S3 Vault:** Core auth, academics/subjects, study groups, peer tutoring, compatibility matching, and catalog metadata run immediately on Render + Neon without AWS S3. When Phase 3 S3 storage is enabled, uploads and downloads use 300-second presigned URLs under `pyqs/`, `study-resources/`, `notes-pool/`, and `group-attachments/`.

---

## 2. Neon Serverless PostgreSQL Setup & Migrations

### Step 2.1 Create a Neon Project
1. Sign in to the [Neon Console](https://console.neon.tech) and click **New Project**.
2. Choose:
   - **Project Name:** `edudrishti`
   - **PostgreSQL Version:** `16` (or `17`)
   - **Cloud Region:** **AWS US East (N. Virginia) `us-east-1`** (matches Cognito and S3 for lowest latency).
3. After creation, open **Connection Details** and copy **both** connection strings:
   - **Pooled connection** (hostname contains `-pooler`, e.g. `ep-xxxx-pooler.us-east-1.aws.neon.tech`) -> maps to `DATABASE_URL`.
   - **Direct (Unpooled) connection** (hostname has **no** `-pooler`, e.g. `ep-xxxx.us-east-1.aws.neon.tech`) -> maps to `DATABASE_URL_UNPOOLED`.

> [!IMPORTANT]
> Always keep `?sslmode=require` on both Neon URLs. Use `DATABASE_URL` (pooled via PgBouncer) for the runtime Express `pg.Pool` so container/serverless connections stay bounded, and use `DATABASE_URL_UNPOOLED` for transactional DDL migrations (`npm run db:migrate`).

### Step 2.2 Run Schema Migrations & Seed Data
From `/Users/user/EduDrishti/backend`:

```bash
# 1. Install backend dependencies
npm ci

# 2. Configure backend/.env from template and paste DATABASE_URL + DATABASE_URL_UNPOOLED
cp .env.example .env

# 3. Verify TypeScript compilation
npm run typecheck

# 4. Run transactional SQL migrations against DATABASE_URL_UNPOOLED
npm run db:migrate

# 5. Idempotently seed academic years, branches, semesters, subjects, and starter catalog
npm run db:seed
```

### Step 2.3 Bootstrap Super Admin (or Migrate Local Users)
Public registration is disabled, so provision the first `SUPER_ADMIN` via CLI (never via a public HTTP endpoint):

```bash
cd /Users/user/EduDrishti/backend
SUPER_ADMIN_EMAIL="superadmin@yourcollege.edu" \
SUPER_ADMIN_NAME="Institution Super Admin" \
SUPER_ADMIN_ID="ADM-SUPER-001" \
npm run bootstrap:neon -- --active
```

*(If `TEMP_PASSWORD` is omitted in an interactive terminal, the CLI prompts securely without echoing characters or exposing `!` to shell history expansion.)*

If migrating existing accounts from a legacy local JSON store (`backend/data/edudrishti.db.json`) into Neon idempotently (skipping any user whose `id`, email, `memberId`, or `cognito_sub` already exists):

```bash
cd /Users/user/EduDrishti/backend
npm run migrate:local-users
```

---

## 3. Render Backend Deployment (`edudrishti-backend`)

The repository includes a ready-to-use Render Blueprint in [`render.yaml`](../render.yaml).

### Step 3.1 Deploy via Render Blueprint
1. Push your repository to GitHub/GitLab.
2. In the [Render Dashboard](https://dashboard.render.com), click **New + -> Blueprint** and select the `EduDrishti` repository.
3. Render automatically reads `render.yaml`:
   - **Service Name:** `edudrishti-backend`
   - **Root Directory:** `backend`
   - **Build Command:** `npm ci --include=dev && npm run build` (`--include=dev` installs TypeScript even with `NODE_ENV=production`)
   - **Start Command:** `npm run db:migrate && npm run start` (applies any pending SQL migrations idempotently before booting Express)
   - **Health Check Path:** `/api/v1/health`
4. Fill in the environment variables in **Render -> Environment** (pre-declared in `render.yaml`):
   | Variable | Value / Source | Required |
   |---|---|---|
   | `DATABASE_URL` | Neon **pooled** (`-pooler`) connection string with `?sslmode=require` | Yes |
   | `DATABASE_URL_UNPOOLED` | Neon **direct** (unpooled) connection string with `?sslmode=require` (used by `npm run db:migrate`) | Yes |
   | `COGNITO_REGION` | `us-east-1` (pre-filled in `render.yaml`) | Yes |
   | `COGNITO_USER_POOL_ID` | Amazon Cognito User Pool ID (e.g. `us-east-1_XXXXXXXXX`) | Yes |
   | `COGNITO_CLIENT_ID` | Amazon Cognito App Client ID | Yes |
   | `COGNITO_PROVISIONING_ENABLED` | `"false"` (or `"true"` with Cognito IAM permissions) | Optional |
   | `FRONTEND_ORIGIN` | Comma-separated allowed CORS origins, e.g. `https://<your-vercel-app>.vercel.app,http://localhost:5173` | Yes |
   | `LOCAL_JWT_SECRET` | Auto-generated by Render (`generateValue: true` in `render.yaml`) | Auto |
   | `AWS_REGION` | `us-east-1` (must match your S3 bucket region) | Phase 3 S3 |
   | `AWS_S3_BUCKET` | Private S3 bucket name (e.g. `edudrishti-dev-documents`) | Phase 3 S3 |
   | `AWS_ACCESS_KEY_ID` | IAM access key ID for `edudrishti-render-s3-backend` | Phase 3 S3 |
   | `AWS_SECRET_ACCESS_KEY` | IAM secret access key for `edudrishti-render-s3-backend` | Phase 3 S3 |
5. Deploy and verify the health endpoint:
   ```bash
   curl -i https://<your-render-service>.onrender.com/api/v1/health
   ```
   Expected response: `200 OK` with `{ "success": true, "data": { "status": "ok", "database": "connected", ... } }`.

> [!NOTE]
> On the Render Free plan, services spin down after **15 minutes of inactivity** and take ~20–50 seconds on the first cold-start request.

---

## 4. Vercel Frontend Deployment (Vite SPA)

The repository includes [`vercel.json`](../vercel.json), which configures:
- Build command `npm run build` and output directory `dist`
- SPA history fallback rewrite: `/(.*) -> /index.html`
- Strict HTTP security headers (`Strict-Transport-Security`, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy`, `Permissions-Policy`)
- Cache headers (`no-cache` for `/index.html`, `immutable` 1-year cache for `/assets/*`)

### Step 4.1 Deploy to Vercel
1. Open the [Vercel Dashboard](https://vercel.com/new) and import the `EduDrishti` repository.
2. Confirm settings:
   - **Framework Preset:** `Vite`
   - **Root Directory:** `.` (repository root)
   - **Build Command:** `npm run build`
   - **Output Directory:** `dist`
3. Add **Environment Variables** (Production & Preview):
   - `VITE_API_BASE_URL` = `https://<your-render-service>.onrender.com` *(recommended without the `/api/v1` suffix; trailing `/api/v1` is also stripped cleanly by `src/config/awsConfig.ts`)*
   - `VITE_AWS_REGION` = `us-east-1`
   - `VITE_COGNITO_USER_POOL_ID` = `<your-cognito-user-pool-id>`
   - `VITE_COGNITO_CLIENT_ID` = `<your-cognito-app-client-id>`
   - `VITE_COGNITO_REDIRECT_URI` = `https://<your-vercel-app>.vercel.app`
   - `VITE_COGNITO_DOMAIN` = `https://<your-cognito-domain>.auth.us-east-1.amazoncognito.com` *(optional, for Hosted UI OIDC sign-out)*
4. Click **Deploy**.
5. **Post-Deploy Cross-Wiring:** Once Vercel assigns your live URL (`https://<your-vercel-app>.vercel.app`):
   - Add it to `FRONTEND_ORIGIN` in **Render -> Environment** (and redeploy Render if needed).
   - Add it to **Cognito Allowed callback URLs** and **Allowed sign-out URLs**.
   - If Phase 3 S3 is enabled, add it to **S3 CORS `AllowedOrigins`**.

---

## 5. Amazon Cognito Callback & Sign-Out URLs

EduDrishti uses Amazon Cognito with `react-oidc-context` (OAuth 2.0 Authorization Code + PKCE flow) and verifies Cognito RS256 JWTs on the backend via JWKS.

1. Open **Amazon Cognito Console -> User Pools -> `<your-pool-id>`**.
2. Go to **App integration -> App clients -> `<your-client-id>` -> Hosted UI -> Edit**.
3. Verify/set the following configuration:
   - **Client secret:** None (public SPA client).
   - **OAuth 2.0 grant types:** `Authorization code grant` checked (`Implicit grant` unchecked).
   - **OpenID Connect scopes:** `openid`, `email`, `phone` (matches `scope: 'phone openid email'` in `src/config/awsConfig.ts`).
   - **Allowed callback URLs:**
     ```text
     http://localhost:5173
     http://localhost:4173
     https://<your-vercel-app>.vercel.app
     ```
     *(If using a custom domain such as `https://edudrishti.edu`, add it here as well. `awsConfig.ts` uses `window.location.origin` when `VITE_COGNITO_REDIRECT_URI` is omitted.)*
   - **Allowed sign-out URLs:**
     ```text
     http://localhost:5173
     http://localhost:4173
     https://<your-vercel-app>.vercel.app
     ```
4. Verify **Sign-up experience**:
   - **Self-service sign-up:** Disabled (`AllowAdminCreateUserOnly`).
   - **User Pool Groups:** Ensure `SUPER_ADMIN`, `ADMIN`, and `STUDENT` groups exist.
5. Copy the **Cognito domain** (under **App integration -> Domain**, e.g. `https://<domain-prefix>.auth.us-east-1.amazoncognito.com`) into `VITE_COGNITO_DOMAIN` in Vercel and `.env.local`.

---

## 6. Optional Phase 3: AWS S3 Private Document Vault & Least-Privilege IAM

> [!NOTE]
> Skip this section until you are ready to activate Phase 3 binary PDF/document uploads. Without AWS S3 credentials, `/api/v1/health` reports `s3Configured: false` and presigned upload/download endpoints return `503 S3_NOT_CONFIGURED` while all other APIs continue functioning normally.

Ready-to-paste JSON templates are included in the repository:
- [`docs/aws-s3-iam-policy.example.json`](./aws-s3-iam-policy.example.json)
- [`docs/aws-s3-cors.example.json`](./aws-s3-cors.example.json)
- [`docs/aws-s3-lifecycle.example.json`](./aws-s3-lifecycle.example.json)

### Step 6.1 Create the Private S3 Bucket (`edudrishti-dev-documents`)
1. Open the **Amazon S3 Console** in region **`us-east-1` (US East, N. Virginia)**.
2. Click **Create bucket** and configure every setting below:
   - **Bucket name:** `edudrishti-dev-documents` *(S3 bucket names are globally unique across all AWS accounts; if already taken in another account, choose a unique name such as `edudrishti-dev-documents-<suffix>` and update `AWS_S3_BUCKET` and the policy ARNs accordingly).*
   - **AWS Region:** `US East (N. Virginia) us-east-1`.
   - **Object Ownership:** **ACLs disabled (recommended)** — **Bucket owner enforced**.
   - **Block Public Access settings for this bucket:** Keep **Block *all* public access** checked (`true` for all 4 flags). Never make this bucket public; all student/admin access uses 300-second presigned URLs.
   - **Bucket Versioning:** **Disable** for dev/MVP cost hygiene (avoids paying for hidden old versions unless compliance requires versioning).
   - **Default encryption:** **Server-side encryption with Amazon S3 managed keys (SSE-S3)** (`AES256`) with **Bucket Key** enabled (`$0.00` extra cost). The backend also explicitly signs `ServerSideEncryption: 'AES256'` (`x-amz-server-side-encryption: AES256`) on presigned `PUT` URLs.
   - **Storage class:** Keep objects in **S3 Standard** (best for small, frequently accessed academic PDFs without minimum-duration or retrieval fees).

#### Optional AWS CLI Equivalent
```bash
BUCKET_NAME="edudrishti-dev-documents"

aws s3api create-bucket \
  --bucket "$BUCKET_NAME" \
  --region us-east-1

aws s3api put-public-access-block \
  --bucket "$BUCKET_NAME" \
  --public-access-block-configuration \
    BlockPublicAcls=true,IgnorePublicAcls=true,BlockPublicPolicy=true,RestrictPublicBuckets=true

aws s3api put-bucket-ownership-controls \
  --bucket "$BUCKET_NAME" \
  --ownership-controls '{"Rules":[{"ObjectOwnership":"BucketOwnerEnforced"}]}'

aws s3api put-bucket-encryption \
  --bucket "$BUCKET_NAME" \
  --server-side-encryption-configuration \
    '{"Rules":[{"ApplyServerSideEncryptionByDefault":{"SSEAlgorithm":"AES256"},"BucketKeyEnabled":true}]}'
```

### Step 6.2 Configure S3 CORS for Direct Browser Presigned Uploads & PDF Viewing
In **S3 Console -> `edudrishti-dev-documents` -> Permissions -> Cross-origin resource sharing (CORS) -> Edit**, paste [`docs/aws-s3-cors.example.json`](./aws-s3-cors.example.json):

```json
[
  {
    "AllowedHeaders": [
      "*"
    ],
    "AllowedMethods": [
      "PUT",
      "GET",
      "HEAD"
    ],
    "AllowedOrigins": [
      "http://localhost:5173",
      "http://localhost:4173",
      "https://<your-vercel-app>.vercel.app"
    ],
    "ExposeHeaders": [
      "ETag",
      "x-amz-checksum-sha256"
    ],
    "MaxAgeSeconds": 3600
  }
]
```

- `AllowedHeaders: ["*"]` allows browser XHR `PUT` uploads to send `Content-Type` and `x-amz-server-side-encryption: AES256`.
- `ExposeHeaders` exposes `ETag` and `x-amz-checksum-sha256` to the browser after `PUT`.
- Do **not** use `"*"` in `AllowedOrigins` in production; replace `<your-vercel-app>` with your exact Vercel domain.
- *(If applying via AWS CLI instead of the S3 Console, wrap the array in `{"CORSRules": [...]}` for `aws s3api put-bucket-cors`.)*

### Step 6.3 Configure S3 Lifecycle Rule & Cost Optimization
Under **S3 Console -> `edudrishti-dev-documents` -> Management -> Create lifecycle rule** (or apply [`docs/aws-s3-lifecycle.example.json`](./aws-s3-lifecycle.example.json) via CLI):

```json
{
  "Rules": [
    {
      "ID": "abort-incomplete-multipart-uploads-7d",
      "Status": "Enabled",
      "Filter": {
        "Prefix": ""
      },
      "AbortIncompleteMultipartUpload": {
        "DaysAfterInitiation": 7
      }
    }
  ]
}
```

```bash
aws s3api put-bucket-lifecycle-configuration \
  --bucket "$BUCKET_NAME" \
  --lifecycle-configuration file://docs/aws-s3-lifecycle.example.json
```

**Why this rule saves money without hurting performance:**
- **Abort incomplete multipart uploads (1–7 days):** Automatically cleans up orphaned multipart parts from interrupted browser uploads so you are never billed indefinitely.
- **No unnecessary storage-class transitions:** Small academic PDFs/notes (`<= 25 MB`) cost more in S3 Standard-IA or Glacier Instant Retrieval if accessed frequently or deleted early (due to 30–90 day minimum storage durations, per-object transition fees, and retrieval fees). Keeping objects in **S3 Standard** is cheapest for EduDrishti's workload.
- **Application-level hygiene:** The backend enforces a `25 MB` max upload size, strict MIME allowlists, `pending_upload_intents` lazy + admin cleanup (`POST /api/v1/files/cleanup-abandoned`), and immediate `DeleteObject` cleanup when files or study groups are deleted.

### Step 6.4 Create Least-Privilege IAM Policy & Service User for Render
Never use your AWS root account or `AdministratorAccess` keys in `backend/.env` or Render.

1. Go to **IAM Console -> Policies -> Create policy -> JSON**.
2. Paste [`docs/aws-s3-iam-policy.example.json`](./aws-s3-iam-policy.example.json) (replacing `edudrishti-dev-documents` only if you chose a different bucket name) and save it as **`EduDrishtiS3VaultBackendPolicy`**:

```json
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Sid": "ListEduDrishtiDocumentPrefixesOnly",
      "Effect": "Allow",
      "Action": [
        "s3:ListBucket"
      ],
      "Resource": "arn:aws:s3:::edudrishti-dev-documents",
      "Condition": {
        "StringLike": {
          "s3:prefix": [
            "pyqs/*",
            "study-resources/*",
            "notes-pool/*",
            "group-attachments/*"
          ]
        }
      }
    },
    {
      "Sid": "ObjectReadWriteDeleteInVaultPrefixes",
      "Effect": "Allow",
      "Action": [
        "s3:PutObject",
        "s3:GetObject",
        "s3:HeadObject",
        "s3:DeleteObject",
        "s3:AbortMultipartUpload"
      ],
      "Resource": [
        "arn:aws:s3:::edudrishti-dev-documents/pyqs/*",
        "arn:aws:s3:::edudrishti-dev-documents/study-resources/*",
        "arn:aws:s3:::edudrishti-dev-documents/notes-pool/*",
        "arn:aws:s3:::edudrishti-dev-documents/group-attachments/*"
      ]
    }
  ]
}
```

> [!NOTE]
> In AWS IAM, `HeadObject` API calls are authorized by `s3:GetObject`. Some IAM Console validators display an informational warning on `s3:HeadObject` because it is covered by `s3:GetObject`; you may keep both or rely on `s3:GetObject`.
> If you set `COGNITO_PROVISIONING_ENABLED=true` on the backend so admin user creation syncs directly to Cognito, attach a separate IAM policy scoped to `arn:aws:cognito-idp:us-east-1:<ACCOUNT_ID>:userpool/<USER_POOL_ID>` allowing `cognito-idp:AdminCreateUser`, `AdminAddUserToGroup`, `AdminRemoveUserFromGroup`, `AdminEnableUser`, `AdminDisableUser`, and `AdminUpdateUserAttributes`.

3. Go to **IAM Console -> Users -> Create user**:
   - **User name:** `edudrishti-render-s3-backend`
   - Do **not** enable AWS Management Console access.
   - Choose **Attach policies directly** and select **`EduDrishtiS3VaultBackendPolicy`**.
4. Open the created user -> **Security credentials -> Create access key** (use case: **Application running outside AWS**).
5. Copy the generated `Access key ID` and `Secret access key` into:
   - **Render Dashboard -> `edudrishti-backend` -> Environment:** `AWS_REGION=us-east-1`, `AWS_S3_BUCKET=edudrishti-dev-documents`, `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY` (alongside `DATABASE_URL`, `DATABASE_URL_UNPOOLED`, `COGNITO_REGION`, `COGNITO_USER_POOL_ID`, `COGNITO_CLIENT_ID`, `FRONTEND_ORIGIN`).
   - **Local `backend/.env`:** uncomment the `AWS_*` keys in `backend/.env` (never commit `backend/.env` or place credentials in `.env.local`).

### Step 6.5 Local Testing Steps (Phase 3 S3 Verification)
1. Ensure `backend/.env` contains `DATABASE_URL`, `DATABASE_URL_UNPOOLED`, `AWS_REGION=us-east-1`, `AWS_S3_BUCKET=edudrishti-dev-documents`, `AWS_ACCESS_KEY_ID`, and `AWS_SECRET_ACCESS_KEY`.
2. Apply Phase 3 SQL migration and start the backend:
   ```bash
   cd /Users/user/EduDrishti/backend
   npm run db:migrate
   npm run dev
   ```
3. Verify S3 configuration in `/api/v1/health`:
   ```bash
   curl -s http://localhost:4000/api/v1/health | jq '.data | {status, database, s3Configured, s3Bucket}'
   ```
   Confirm `"s3Configured": true` and `"s3Bucket": "edudrishti-dev-documents"`.
4. Run the automated RBAC and Neon/S3 integration tests (uses mocked S3 clients so no AWS charges are incurred):
   ```bash
   cd /Users/user/EduDrishti/backend
   npm run typecheck
   npm run build
   npm run test:rbac
   node --test tests/v1-neon-s3.test.mjs
   ```
5. Test a live browser upload & download via the frontend (`http://localhost:5173`):
   - Sign in as `ADMIN`/`SUPER_ADMIN` and upload a PDF in **Manage PYQs** or **Manage Resources**, or sign in as a `STUDENT` and upload an attachment inside **Study Groups -> Group Detail -> Group Attachments**.
   - Confirm the live percentage progress bar (`0% -> 100%`), `200 OK` on `PUT` to S3 with `x-amz-server-side-encryption: AES256`, `POST /api/v1/files/confirm-upload` persistence in Neon, inline preview via `GET /api/v1/files/:id/download`, and cleanup via `DELETE /api/v1/files/:id`.

---

## 7. Free-Tier Limits, Cost Estimate & AWS Billing Alerts / Budgets

### 7.1 Service Free-Tier Limits Summary

| Service | Plan | Free-Tier Allowance | Key Over-Limit / Caveat |
|---|---|---|---|
| **Vercel** | Hobby (Free) | 100 GB bandwidth/month, 100 builds/day, unlimited static SPA deploys | Commercial/team features require Pro ($20/mo) |
| **Render** | Free Web Service | 750 free instance hours/month, 512 MB RAM, 0.1 CPU | Spins down after 15 min idle (~30s cold start); 100 GB egress/mo |
| **Neon** | Free Tier | 0.5 GB storage, 191.9 compute hours/month (0.25–2 CU autoscale), 10 branches | Scales to zero after 5 min idle; upgrade if storage > 512 MB |
| **Amazon Cognito** | Lite Tier | 10,000 Monthly Active Users (MAUs) free | ~$0.015/MAU above 10,000 MAUs; avoid Advanced Security add-on unless needed |
| **Amazon S3** | AWS Free Tier (12 mo) / Pay-as-you-go | First 12 mo: 5 GB Standard storage, 20,000 `GET`, 2,000 `PUT/LIST`, 100 GB data transfer out | After 12 mo: ~$0.023/GB-month storage; $0.005/1,000 PUT; $0.0004/1,000 GET |

### 7.2 Set Up AWS Billing Alerts & AWS Budgets
1. Sign in as the AWS **root user** -> **Account Settings -> IAM User and Role Access to Billing Information -> Activate IAM Access**.
2. Go to **Billing and Cost Management -> Billing Preferences** and enable **Receive AWS Free Tier alerts** and **Receive CloudWatch billing alerts**.
3. Go to **Billing and Cost Management -> Budgets -> Create a budget**:
   - Create a **Zero spend budget** (`$0.01` threshold) and a **`$5.00 / month` Cost budget** with alerts at 50%, 80%, and 100% forecasted spend.
4. Keep backend file size limits (`<= 25 MB` max in `backend/src/validators/files.ts`) and allowed MIME type checks enforced.

---

## 8. Local Development Workflow

### Step 8.1 Initial Setup
```bash
# 1. Install frontend dependencies and configure .env.local
cd /Users/user/EduDrishti
npm ci
cp .env.example .env.local
# In .env.local, set:
#   VITE_API_BASE_URL=http://localhost:4000
# (No /api/v1 suffix needed; trailing /api/v1 is also normalized cleanly.)

# 2. Install backend dependencies & configure backend/.env
cd /Users/user/EduDrishti/backend
npm ci
cp .env.example .env
# Edit backend/.env with your Neon DATABASE_URL (pooled) & DATABASE_URL_UNPOOLED (direct),
# Cognito settings, and LOCAL_JWT_SECRET.
```

### Step 8.2 Database Migration, Seed & Account Bootstrap
```bash
cd /Users/user/EduDrishti/backend
npm run db:migrate
npm run db:seed

# Option A: Bootstrap a new Super Admin in Neon PostgreSQL:
SUPER_ADMIN_EMAIL="superadmin@edudrishti.edu" \
SUPER_ADMIN_NAME="System Super Admin" \
SUPER_ADMIN_ID="ADM-SUPER-001" \
npm run bootstrap:neon -- --active

# Option B: Idempotently migrate existing accounts from backend/data/edudrishti.db.json:
npm run migrate:local-users
```

### Step 8.3 Run Backend & Frontend Concurrently
Terminal 1 (Backend on `http://localhost:4000`):
```bash
cd /Users/user/EduDrishti/backend
npm run dev
# Health check: curl http://localhost:4000/api/v1/health
```

Terminal 2 (Frontend Vite dev server on `http://localhost:5173`):
```bash
cd /Users/user/EduDrishti
npm run dev
```

### Step 8.4 Verification Commands Before Pushing
```bash
# Frontend lint, typecheck, and production build
cd /Users/user/EduDrishti
npm run lint
npx tsc --noEmit
npm run build

# Backend typecheck, build, and test suites
cd /Users/user/EduDrishti/backend
npm run typecheck
npm run build
npm run test:rbac
node --test tests/v1-neon-s3.test.mjs
```
