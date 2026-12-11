# Phase 3 Deployment Considerations & Cutover Guide

> [!IMPORTANT]
> **Deployment Status & Permanent Architecture Boundaries:**
> 1. **AWS Production Is NOT Deployed Yet:** All Phase 3 SAM templates ([template.yaml](../../../infrastructure/aws/template.yaml)), parameter files, and IAM policies have been validated offline only. No live AWS stack has been deployed automatically.
> 2. **Neon PostgreSQL Is Permanent:** EduDrishti permanently uses external **Neon Serverless PostgreSQL** over TLS (`DATABASE_SSL=verify-full`). **Amazon Aurora, Amazon RDS, and RDS Proxy are not used.**
> 3. **Future-Phase Services Excluded:** Per [lambda-specs.json](../../../infrastructure/aws/functions/lambda-specs.json) (`excludedResources`) and [template.yaml](../../../infrastructure/aws/template.yaml), **EventBridge** (`edudrishti-bus`), **SQS** (`edudrishti-matching-queue` / `edudrishti-matching-dlq` + `peer-matching-worker-fn`), **EventBridge Scheduler** (`maintenance-expiry-fn`), and **SNS/SES** (`notification-dispatch-fn`) are **not** part of Phase 3 and remain deferred to future phases.

---

## 1. Platform Transition: Current Stack vs Proposed AWS Target

EduDrishti currently runs on a managed PaaS bridge documented in [DEPLOYMENT.md](../../../DEPLOYMENT.md), [render.yaml](../../../render.yaml), and [vercel.json](../../../vercel.json). Phase 3 prepares the AWS serverless target without breaking the active Render/Vercel deployment:

| Layer | Current Active Deployment | Proposed Phase 3 AWS Target ([template.yaml](../../../infrastructure/aws/template.yaml)) | Transition Notes |
| :--- | :--- | :--- | :--- |
| **Frontend SPA** | **Vercel** (`vercel.json`, Vite `dist/`, security headers, `/(.*) -> /index.html`) | **Private S3 (`FrontendBucket`) + CloudFront OAC** (`FrontendDistribution`, `FrontendResponseHeadersPolicy`, `403/404 -> /index.html`) | Both read the same `VITE_*` build-time variables in [src/config/awsConfig.ts](../../../src/config/awsConfig.ts). |
| **Backend API** | **Render** Web Service (`render.yaml`, `edudrishti-backend` in `oregon`, `PORT=10000`, single Express process) | **API Gateway HTTP API (`EduDrishtiHttpApi`) + 4 Modular ARM64 Node.js 22 Lambdas** (`AuthIdentityFunction`, `AcademicsVaultFunction`, `GroupsCollabFunction`, `PeerMatchingApiFunction`) | Zero-dependency [adapter.ts](../../../backend/src/lambda/adapter.ts) wraps the same Express 5 routers. |
| **Identity & JWT** | **Amazon Cognito** (`us-east-1_blt6qzv6M`, `4cef2pvemeh3a2i8dfcibadum9`) + Express JWKS verify | **API Gateway `CognitoJwtAuthorizer`** at the edge + Express JWKS & DB RBAC defense-in-depth | Reuses the exact same Cognito User Pool and App Client. |
| **Database** | **Neon Serverless PostgreSQL** (`us-east-1`, `DATABASE_URL` env var on Render) | **Neon Serverless PostgreSQL** (permanent, external, `DATABASE_SECRET_ARN` via AWS Secrets Manager) | Same schema (`001`–`008`); migrations run via `DATABASE_URL_UNPOOLED` from CI/operator workstation. |
| **Document Storage** | **Amazon S3 Private Vault** (`us-east-1`, optional static IAM keys on Render) | **Amazon S3 Private Vault** (`DocumentsBucketName`, 5 prefixes, IAM role STS credentials—no static keys) | Same 300-second presigned URL flow (`s3Service.ts` / `filesService.ts`). |

---

## 2. Region Co-Location (`us-east-1`)

Every AWS and external database component should remain co-located in **`us-east-1` (US East, N. Virginia)**:

- **Amazon Cognito User Pool** (`us-east-1_blt6qzv6M`), **Private S3 Document Vault** (`edudrishti-dev-documents-267191325747-us-east-1-an`), **Secrets Manager**, **API Gateway HTTP API**, and the **4 Lambda functions** all reside in `us-east-1`.
- **Neon PostgreSQL Project:** Must be provisioned in **AWS US East (N. Virginia) `us-east-1`** (`ep-xxxx-pooler.us-east-1.aws.neon.tech`).
  - *Latency benefit over current Render:* [render.yaml](../../../render.yaml) deploys Render in `region: oregon`, introducing cross-US network RTT between Render (`us-west`) and Neon (`us-east-1`). Moving compute to `us-east-1` Lambdas co-locates compute, Secrets Manager, S3, Cognito, and Neon in the same AWS region, minimizing TLS handshake (`DATABASE_SSL=verify-full`) and query round-trip latency.
  - *CloudFront ACM requirement:* Any custom domain TLS certificate (`AcmCertificateArn`) attached to `FrontendDistribution` **must** also be issued in **`us-east-1`**.

---

## 3. Lambda Concurrency & Neon Connection Math (`DB_POOL_MAX=2`)

In [infrastructure/aws/template.yaml](../../../infrastructure/aws/template.yaml), `EnvConfigMap` sets `DbPoolMax: '2'` for `development`, `staging`, and `production`, and [backend/src/db/pool.ts](../../../backend/src/db/pool.ts) enforces:

```ts
const maxConnections = env.DB_POOL_MAX ?? (env.IS_LAMBDA ? 2 : 10);
```

### 3.1 Connection Sizing Formula

- Each warm Lambda execution environment across the 4 functions opens **0 connections on import or non-DB routes** (`OPTIONS`, `/register`), and at most **`2` pooled connections** (`DB_POOL_MAX=2`) once a DB-backed route runs.
- Worst-case active client connections to Neon PgBouncer (`DATABASE_POOL_MODE=pooled`, `-pooler` endpoint):

  $$\text{Max Client Connections} = \text{Total Concurrent Warm Lambda Containers} \times 2$$

| Concurrent Warm Containers (Sum Across All 4 Lambdas) | Max `pg.Pool` Clients (`DB_POOL_MAX=2`) | vs Default `max=10` (Why `2` Matters) |
| :--- | :--- | :--- |
| **10** | `20` | `100` |
| **25** | `50` | `250` |
| **50** | `100` | `500` |
| **100** | `200` | `1,000` |

- **Why PgBouncer (`-pooler`) is required at runtime:** Neon's `-pooler` endpoint multiplexes short-lived Lambda transactions onto a bounded number of backend PostgreSQL worker processes, while `idleTimeoutMillis: 15000`, `statement_timeout: 15000`, and `connectionTimeoutMillis: 20000` prevent stalled connections from accumulating.
- **Migrations remain unpooled & out-of-band:** `npm run db:migrate` ([backend/src/db/migrate.ts](../../../backend/src/db/migrate.ts)) creates a temporary `createPool(connectionString, 2)` using `DATABASE_URL_UNPOOLED` during CI/operator deploys and closes it immediately in `finally`. Runtime Lambdas never execute DDL migrations.

---

## 4. Manual AWS Prerequisites (Before Human-Approved `sam deploy`)

Because `template.yaml` intentionally avoids creating stateful external resources (documents S3 bucket, Cognito User Pool, Secrets Manager secret, KMS keys, Route 53 DNS records), an operator must complete these manual checks in **`us-east-1`** before deploying:

1. **Create the AWS Secrets Manager Secret (Production / Staging)**:
   - Create a secret in `us-east-1` (for example, `edudrishti/production/neon-database-url`) storing the Neon **pooled** (`-pooler`) connection string in any of the 3 formats supported by [backend/src/db/secrets.ts](../../../backend/src/db/secrets.ts) (raw URI, JSON `{ "DATABASE_URL": "..." }`, or structured `{ host, port, username, password, database, sslmode }`).
   - Copy the full secret ARN into `DatabaseSecretArn` in [infrastructure/aws/parameters/production.json](../../../infrastructure/aws/parameters/production.json) (or pass via `--parameter-overrides`), and leave `DatabaseUrl` empty (`""`).
2. **Optional KMS Customer-Managed Key (CMK)**:
   - If the Secrets Manager secret (or S3 documents bucket) is encrypted with a customer-managed KMS key rather than the default AWS-managed key, record that key's `us-east-1` ARN in `KmsKeyArn`. Setting a non-empty `KmsKeyArn` activates the `HasKmsKeyArn` condition so all 4 Lambda roles receive `kms:Decrypt` scoped strictly to that key ARN.
3. **Verify the Existing Private S3 Documents Vault Bucket**:
   - **Development:** `development.json` and `template.yaml` default `DocumentsBucketName` to `edudrishti-dev-documents-267191325747-us-east-1-an`.
   - **Production:** `production.json` currently uses `edudrishti-prod-documents`—verify or create the target globally unique bucket in `us-east-1` and update `DocumentsBucketName` to its exact name.
   - Verify all bucket security and CORS settings (see [docs/DEPLOYMENT_AND_AWS_GUIDE.md](../../../docs/DEPLOYMENT_AND_AWS_GUIDE.md) and [docs/aws-s3-cors.example.json](../../../docs/aws-s3-cors.example.json)):
     - **Region:** `us-east-1`
     - **Block Public Access:** All 4 flags enabled (`BlockPublicAcls`, `IgnorePublicAcls`, `BlockPublicPolicy`, `RestrictPublicBuckets`)
     - **Object Ownership:** `BucketOwnerEnforced` (ACLs disabled)
     - **Default Encryption:** SSE-S3 (`AES256`, Bucket Key enabled) or optional SSE-KMS matching `KmsKeyArn`
     - **Lifecycle Rule:** `AbortIncompleteMultipartUpload` after `7` days
     - **Bucket CORS:** `AllowedMethods: ["PUT", "GET", "HEAD"]`, `AllowedHeaders: ["*"]`, `ExposeHeaders: ["ETag", "x-amz-checksum-sha256"]`, and `AllowedOrigins` containing exact frontend origins (`http://localhost:5173`, `http://localhost:4173`, Vercel URL if active, and the CloudFront / custom domain `https://...` URL—never `"*"` in production).
4. **Verify Cognito User Pool (`us-east-1_blt6qzv6M`) & Client (`4cef2pvemeh3a2i8dfcibadum9`)**:
   - Confirm `AllowAdminCreateUserOnly` is enabled and `SUPER_ADMIN`, `ADMIN`, `STUDENT` groups exist.
   - Update `production.json` placeholders (`AllowedOrigins`, `CustomDomainName`, `AcmCertificateArn`, `DocumentsBucketName`, `DatabaseSecretArn`).

---

## 5. Safe Cutover Sequence (When Approved for AWS Production)

1. **Apply Neon Schema Migration (`008`)**: Run `cd backend && npm run db:migrate` against `DATABASE_URL_UNPOOLED` (non-destructive forward-only DDL; safe while Render continues serving traffic).
2. **Build & Validate Backend Offline**: Run `npm ci --include=dev && npm run typecheck && npm run build`, then run `phase3-neon-s3.test.mjs`, `lambda-sam-compat.test.mjs`, `rbac-auth.test.mjs`, and `v1-neon-s3.test.mjs`.
3. **Deploy SAM Stack**: Run `sam build` and `sam deploy` with `DatabaseSecretArn` (and `KmsKeyArn` if applicable) and capture outputs `FrontendBucketName`, `FrontendDistributionId`, `FrontendUrl`, and `ApiBaseUrl`.
4. **Two-Pass CORS & Cognito Callback Wiring**:
   - If `CustomDomainName` is unset, add the newly generated `FrontendUrl` (`https://<dist>.cloudfront.net`) to `AllowedOrigins` in a follow-up `sam deploy`, to S3 vault CORS `AllowedOrigins`, and to Cognito App Client callback/sign-out URLs.
5. **Build & Sync Frontend to `FrontendBucket`**:
   - Set `VITE_API_BASE_URL=<ApiBaseUrl>`, `VITE_COGNITO_REDIRECT_URI=<FrontendUrl>`, `VITE_CLOUDFRONT_DOMAIN=<FrontendDistributionDomainName>`, run `npm run build`, sync `dist/assets/*` with long-lived `Cache-Control` and `dist/index.html` with `no-cache, no-store, must-revalidate`, and invalidate `/*` on `FrontendDistributionId`.
6. **Verify & Keep Rollback Ready**:
   - Smoke-test `/api/v1/health`, `/api/v1/register` (`403`), Cognito login, and `collaborations/` upload/download. Keep Render + Vercel intact during initial verification as an immediate DNS/URL rollback path if needed.
