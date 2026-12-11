# EduDrishti AWS Phase 2 Deployment Guide

## 1. Phase 2 Scope & Purpose

Phase 2 operationalizes the compute, API gateway, frontend edge hosting, and authentication layers of the [Phase 1 AWS Production Architecture Blueprint](../README.md) using **AWS SAM** (`infrastructure/aws/`), **4 modular Node.js 22 ARM64 Lambda functions** (`backend/src/lambda/`), and **Cognito/API Gateway readiness updates** in the React 19 + Vite SPA (`src/`).

> [!IMPORTANT]
> **No Automatic AWS Deployment:** All Infrastructure-as-Code templates, parameter files, and deployment scripts in this repository are prepared for offline validation and human-approved deployment. **No AWS resources have been provisioned or modified automatically.**

### What Phase 2 Delivers

| Layer | Phase 2 Artifacts | Key Implementation Details |
| :--- | :--- | :--- |
| **Frontend Edge & Hosting** | [template.yaml](../../../infrastructure/aws/template.yaml), [s3-cloudfront.yaml](../../../infrastructure/aws/frontend/s3-cloudfront.yaml), [frontend-oac-bucket-policy.json](../../../infrastructure/aws/policies/frontend-oac-bucket-policy.json) | Private `FrontendBucket` (`BlockPublicAccess` x4, `AES256`, `BucketOwnerEnforced`), CloudFront Origin Access Control (`sigv4`), `FrontendResponseHeadersPolicy`, SPA `403/404 -> /index.html (200)`, immutable `/assets/*` vs `CachingDisabled` HTML, conditional `us-east-1` ACM + custom domain. |
| **Frontend SPA Readiness** | [awsConfig.ts](../../../src/config/awsConfig.ts), [App.tsx](../../../src/App.tsx), [apiClient.ts](../../../src/services/apiClient.ts), [AppContext.tsx](../../../src/context/AppContext.tsx), [.env.example](../../../.env.example) | `VITE_COGNITO_REGION` fallback support, SPA route aliases (`/dashboard`, `/student/study-groups`, `/admin`), deduplicated single-retry `401` silent Cognito/OIDC token refresh, and structured `401`/`403` handling. |
| **API Gateway HTTP API** | [template.yaml](../../../infrastructure/aws/template.yaml), [api-gateway-lambdas.yaml](../../../infrastructure/aws/backend/api-gateway-lambdas.yaml) | `EduDrishtiHttpApi` (`$default` stage), `CognitoJwtAuthorizer` (`us-east-1_blt6qzv6M`, `4cef2pvemeh3a2i8dfcibadum9`), explicit open routes (`/health`, `/api/v1/health`, closed registration endpoints), stage throttling, CORS, and JSON access logs. |
| **Modular Lambda Compute** | [adapter.ts](../../../backend/src/lambda/adapter.ts), `backend/src/lambda/*Handler.ts`, [app.ts](../../../backend/src/app.ts), [routes/index.ts](../../../backend/src/routes/index.ts), [pool.ts](../../../backend/src/db/pool.ts), [logger.ts](../../../backend/src/utils/logger.ts) | Zero-dependency `APIGatewayProxyEventV2` <-> Express 5 adapter (`callbackWaitsForEmptyEventLoop = false`), 4 domain-isolated handlers (`authIdentityHandler`, `academicsVaultHandler`, `groupsCollabHandler`, `peerMatchingApiHandler`), lazy `pg.Pool` (`DB_POOL_MAX=2` on Lambda), and `requestId` structured logging. |
| **Least-Privilege IAM & Config** | `infrastructure/aws/policies/*.json`, [lambda-specs.json](../../../infrastructure/aws/functions/lambda-specs.json), [samconfig.toml.example](../../../infrastructure/aws/samconfig.toml.example), `infrastructure/aws/parameters/*.json` | Scoped per-function IAM roles (zero `*` wildcards; Cognito Admin scoped to Pool ARN on `AuthIdentityRole` only; 4-prefix S3 vault scoped on `AcademicsVaultRole` only). |

---

## 2. Phase 2 Deployment Documentation Index

| # | Guide | Audience / Purpose |
| :--- | :--- | :--- |
| 1 | [README.md](./README.md) | Phase 2 scope, prerequisite AWS Console checks, document index, and Phase 3 boundary reminder |
| 2 | [frontend-deployment.md](./frontend-deployment.md) | Vite build (`dist/`), two-tier S3 `Cache-Control` sync, CloudFront invalidation, OAC verification, Route 53 + `us-east-1` ACM setup |
| 3 | [backend-deployment.md](./backend-deployment.md) | TypeScript backend compile, `sam build` / `sam deploy`, 4 modular Lambda handlers, lazy `DB_POOL_MAX` tuning, CloudWatch log groups |
| 4 | [api-gateway-configuration.md](./api-gateway-configuration.md) | `/api/v1/*` route ownership, open vs `CognitoJwtAuthorizer` routes, CORS, throttling, error envelopes, access logging |
| 5 | [cognito-integration.md](./cognito-integration.md) | Reusing `us-east-1_blt6qzv6M` / `4cef2pvemeh3a2i8dfcibadum9`, OIDC PKCE + direct IDP flows, CloudFront callbacks, defense-in-depth RBAC, `401` refresh/logout |
| 6 | [environment-variables.md](./environment-variables.md) | Complete dev & prod variable matrix for Frontend (`VITE_*`) and Backend/SAM, secret-handling rules |
| 7 | [testing-guide.md](./testing-guide.md) | Offline build/unit/SAM/IAM validation commands and post-approval AWS live smoke-test checklist |
| 8 | [rollback-guide.md](./rollback-guide.md) | S3/CloudFront rollback, SAM/Lambda rollback, and frontend/backend environment mismatch recovery |

---

## 3. Prerequisite AWS Console & Account Checks (Before Deploying)

Before a human operator approves and runs `sam deploy`, verify these prerequisites in the target AWS account (`us-east-1`):

1. **Amazon Cognito User Pool (`us-east-1_blt6qzv6M`) & App Client (`4cef2pvemeh3a2i8dfcibadum9`)**:
   - Self-registration is disabled (`AllowAdminCreateUserOnly: true`).
   - App Client authentication flows include `ALLOW_USER_PASSWORD_AUTH`, `ALLOW_REFRESH_TOKEN_AUTH`, and `ALLOW_USER_SRP_AUTH` (see [cognito-integration.md](./cognito-integration.md)).
   - Groups `STUDENT`, `ADMIN`, and `SUPER_ADMIN` plus custom attributes `custom:role` and `custom:memberId` exist.
   - Placeholder/local callback URLs are present now, and the deployed CloudFront/custom domain HTTPS URL will be added to **Allowed callback URLs** and **Allowed sign-out URLs** right after stack output `FrontendUrl` is created.
2. **Existing Private S3 Documents Vault (`DocumentsBucketName`)**:
   - Confirm the target bucket (`edudrishti-dev-documents` or `edudrishti-prod-documents`, or account-suffixed equivalent) already exists in `us-east-1`.
   - Phase 2 SAM **references** `DocumentsBucketName` in `AcademicsVaultRole` and `AWS_S3_BUCKET` — it intentionally does **not** create or delete the documents bucket.
   - Verify `BlockAllPublicAccess`, `BucketOwnerEnforced`, SSE-S3 `AES256`, lifecycle multipart abort, and S3 CORS origins matching the CloudFront/custom frontend origin.
3. **External Pooled PostgreSQL Database (`DATABASE_URL`)**:
   - Confirm a valid pooled TLS PostgreSQL URI (e.g., Neon `-pooler` host with `?sslmode=require`) is ready to pass via `DatabaseUrl` (`NoEcho: true`) at deploy time, and that migrations `001`–`007` have already been applied via `DATABASE_URL_UNPOOLED`.
4. **Optional Custom Domain & TLS (`CustomDomainName`, `AcmCertificateArn`)**:
   - If using a custom domain, confirm an **ACM certificate in `us-east-1`** is in `Issued` status and you control the **Route 53 Hosted Zone** (DNS records are not mutated by `template.yaml`).
5. **IAM Permissions for the Deploying Operator / CI Role**:
   - Permissions to deploy CloudFormation/SAM stacks (`CAPABILITY_NAMED_IAM`), manage S3/CloudFront/API Gateway/Lambda/IAM/CloudWatch Logs, and upload frontend assets to `FrontendBucket`.

---

## 4. Phase 3 Boundary Reminder

Phase 2 deliberately preserves a lean, low-cost serverless bridge and **excludes** the following Phase 3+ capabilities (documented in the [Phase 1 Blueprint](../README.md) and `phase3Deferred` inside [lambda-specs.json](../../../infrastructure/aws/functions/lambda-specs.json)):

- **No Aurora PostgreSQL Serverless v2, RDS Proxy, VPC subnets/NAT, or Secrets Manager rotation yet**: Phase 2 Lambdas run outside a VPC and connect over TLS (`?sslmode=require`) to the external pooled PostgreSQL `DATABASE_URL` (`DB_POOL_MAX=2`).
- **No EventBridge (`edudrishti-bus`), SQS (`edudrishti-matching-queue` / `edudrishti-matching-dlq`), or `peer-matching-worker-fn` yet**: Peer matching scoring (`smart-peer-connect-v1`) continues to execute synchronously inside `PeerMatchingApiFunction`.
- **No EventBridge Scheduler or `maintenance-expiry-fn` yet**: Lazy expiration and abandoned upload sweeps remain inline in the existing service layer.
- **No Amazon SNS or Amazon SES dispatch (`notification-dispatch-fn`) yet**: In-app notifications continue using PostgreSQL `notifications` with 30-second frontend polling.
