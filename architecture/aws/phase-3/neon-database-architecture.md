# Neon Database Architecture (Phase 3)

## 1. Permanent Neon PostgreSQL Decision

EduDrishti uses **Neon Serverless PostgreSQL** as its **permanent primary relational database** across local development, Render staging/development hosting, and the proposed AWS Lambda production architecture.

- **No Amazon Aurora PostgreSQL**
- **No Amazon RDS or Amazon RDS Proxy**
- **No Amazon DynamoDB** in the active `/api/v1` application runtime (legacy files under `backend/src/handlers/` are not part of the Express/Lambda `/api/v1` runtime)

### Why Neon Remains Permanent

1. **Full Relational & Transactional Integrity (`001`–`008`)**: EduDrishti relies on 28 relational application tables (plus `schema_migrations`), foreign keys (`ON DELETE CASCADE`, `RESTRICT`, `SET NULL`), partial unique indexes, `CHECK` constraints, `TEXT[]` and `JSONB` columns, `set_updated_at()` triggers, and explicit `BEGIN`/`COMMIT`/`ROLLBACK` transactions with `FOR UPDATE` / `FOR UPDATE SKIP LOCKED` row locking.
2. **Built-In PgBouncer Pooling Without VPC/RDS Proxy Overhead**: Neon provides a managed `-pooler` endpoint (`DATABASE_URL` / `DATABASE_POOL_MODE=pooled`) alongside a direct unpooled endpoint (`DATABASE_URL_UNPOOLED`) for DDL migrations. Lambda functions run **outside a VPC** and connect directly to Neon over public TLS (`DATABASE_SSL=verify-full`), eliminating NAT Gateway, VPC Interface Endpoint, RDS Proxy, and 24/7 Aurora ACU idle charges.
3. **Co-Location in `us-east-1`**: Both EduDrishti's AWS workloads (Cognito `us-east-1_blt6qzv6M`, existing dev S3 bucket `edudrishti-dev-documents-267191325747-us-east-1-an`, and proposed SAM stack) and the Neon serverless project (`*.us-east-1.aws.neon.tech`) operate in `us-east-1`.

---

## 2. Diagram #1: Overall Neon and S3 Architecture

```mermaid
flowchart TD
  Client["Browser SPA (React 19 + Vite)"]

  subgraph EdgeAuth["Edge Delivery and Identity (AWS)"]
    CF["Amazon CloudFront + OAC"]
    FrontS3["Private Frontend S3 Bucket (AES256)"]
    Cognito["Amazon Cognito User Pool (us-east-1_blt6qzv6M)"]
    APIGW["API Gateway HTTP API ($default + CognitoJwtAuthorizer)"]
  end

  subgraph Compute["4 Modular AWS Lambda Functions (Node.js 22 arm64, Non-VPC)"]
    AuthFn["AuthIdentityFunction (authIdentityHandler)"]
    VaultFn["AcademicsVaultFunction (academicsVaultHandler)"]
    GroupsFn["GroupsCollabFunction (groupsCollabHandler)"]
    PeerFn["PeerMatchingApiFunction (peerMatchingApiHandler)"]
  end

  subgraph Secrets["AWS Secrets and Encryption"]
    SM["AWS Secrets Manager (DATABASE_SECRET_ARN)"]
    KMS["AWS KMS CMK (Optional KmsKeyArn)"]
  end

  subgraph Neon["Permanent External Database: Neon Serverless PostgreSQL (us-east-1)"]
    NeonPooler["Neon PgBouncer (-pooler Endpoint, TLS verify-full)"]
    NeonDirect["Neon Direct Compute Endpoint (Unpooled)"]
    NeonStorage["Neon Pageserver and WAL Storage (28 App Tables + schema_migrations)"]
  end

  subgraph S3Vault["Existing Private S3 Document Vault (us-east-1)"]
    DocBucket["DocumentsBucket (SSE-S3 AES256, BlockPublicAccess)"]
    PrefixPyq["pyqs/"]
    PrefixRes["study-resources/"]
    PrefixNotes["notes-pool/"]
    PrefixGroup["group-attachments/"]
    PrefixCollab["collaborations/"]
  end

  Client -->|"HTTPS SPA Assets"| CF
  CF -->|"SigV4 OAC GetObject"| FrontS3
  Client -->|"PKCE / SRP Auth"| Cognito
  Client -->|"HTTPS Bearer JWT (/api/v1/*)"| APIGW
  Client -->|"Direct 300s Presigned PUT / GET (TLS)"| DocBucket

  APIGW --> AuthFn
  APIGW --> VaultFn
  APIGW --> GroupsFn
  APIGW --> PeerFn

  AuthFn -->|"GetSecretValue (5m cache)"| SM
  VaultFn -->|"GetSecretValue (5m cache)"| SM
  GroupsFn -->|"GetSecretValue (5m cache)"| SM
  PeerFn -->|"GetSecretValue (5m cache)"| SM
  SM -.->|"Decrypt if CMK set"| KMS

  AuthFn -->|"pg.Pool max=2 (TLS verify-full)"| NeonPooler
  VaultFn -->|"pg.Pool max=2 (TLS verify-full)"| NeonPooler
  GroupsFn -->|"pg.Pool max=2 (TLS verify-full)"| NeonPooler
  PeerFn -->|"pg.Pool max=2 (TLS verify-full)"| NeonPooler

  NeonPooler --> NeonDirect
  NeonDirect --> NeonStorage

  VaultFn -->|"Presign PUT/GET, HeadObject, DeleteObject"| DocBucket
  DocBucket --- PrefixPyq
  DocBucket --- PrefixRes
  DocBucket --- PrefixNotes
  DocBucket --- PrefixGroup
  DocBucket --- PrefixCollab
```

---

## 3. Core Architectural Components

### 3.1 Dual-Endpoint Neon Topology

| Endpoint Type | Host Pattern | Configured Via | Consumers |
| :--- | :--- | :--- | :--- |
| **Pooled Endpoint (PgBouncer)** | `ep-<id>-pooler.us-east-1.aws.neon.tech` | `DATABASE_URL` (dev/Render) or `DATABASE_SECRET_ARN` (AWS prod) | Express runtime `pg.Pool` in [pool.ts](../../../backend/src/db/pool.ts) (`AuthIdentityFunction`, `AcademicsVaultFunction`, `GroupsCollabFunction`, `PeerMatchingApiFunction`, Render server) |
| **Direct Unpooled Endpoint** | `ep-<id>.us-east-1.aws.neon.tech` | `DATABASE_URL_UNPOOLED` (falls back to `DATABASE_URL` if unset) | [migrate.ts](../../../backend/src/db/migrate.ts) (`npm run db:migrate`, `max: 2`), [seed.ts](../../../backend/src/db/seed.ts), and `pg_dump` backups |

### 3.2 Separation of S3 Storage Tiers

EduDrishti strictly separates static SPA hosting from the private academic document vault:

1. **Frontend Static Bucket (`FrontendBucket` in [template.yaml](../../../infrastructure/aws/template.yaml))**:
   - Managed by SAM (`edudrishti-${AppEnv}-frontend-${AWS::AccountId}-${AWS::Region}`).
   - All 4 `PublicAccessBlockConfiguration` flags set to `true`, `BucketOwnerEnforced`, `AES256` encryption, and `s3:GetObject` restricted solely to `cloudfront.amazonaws.com` via `FrontendOriginAccessControl` (`sigv4`) conditioned on `AWS:SourceArn`.
2. **Existing Private Document Vault (`DocumentsBucketName` parameter)**:
   - Referenced (never created or deleted) by SAM (`edudrishti-dev-documents-267191325747-us-east-1-an` in [development.json](../../../infrastructure/aws/parameters/development.json); `edudrishti-prod-documents` placeholder in [production.json](../../../infrastructure/aws/parameters/production.json)).
   - Only `AcademicsVaultFunction` (`AcademicsVaultRole`) receives S3 IAM permissions, strictly scoped to the 5 prefixes: `pyqs/*`, `study-resources/*`, `notes-pool/*`, `group-attachments/*`, and `collaborations/*`.
   - Metadata, ownership, approval state, `upload_status`, `access_scope`, and `collaboration_id` live in Neon PostgreSQL (`documents` and `pending_upload_intents`), while binary objects live in private S3.

---

## 4. Diagram #6: Development Versus Proposed AWS Production Architecture

```mermaid
flowchart LR
  subgraph DevEnv["Current Active Development Footprint"]
    DevBrowser["Browser Client"]
    DevVercel["Vercel Static Hosting (vercel.json)"]
    DevRender["Render Web Service (render.yaml, Express server.ts, pg.Pool max=10)"]
    DevCognito["Amazon Cognito (us-east-1_blt6qzv6M)"]
    DevNeon["Neon PostgreSQL (DATABASE_URL -pooler)"]
    DevS3["Existing Private S3 Bucket (edudrishti-dev-documents-267191325747-us-east-1-an)"]

    DevBrowser -->|"HTTPS SPA"| DevVercel
    DevBrowser -->|"OIDC PKCE / IDP"| DevCognito
    DevBrowser -->|"HTTPS /api/v1/*"| DevRender
    DevBrowser -->|"Presigned PUT/GET"| DevS3
    DevRender -->|"TLS verify-full + IAM Access Keys"| DevS3
    DevRender -->|"TLS verify-full (Env DATABASE_URL)"| DevNeon
  end

  subgraph ProdEnv["Proposed AWS Production Architecture (SAM IaC - Not Deployed Yet)"]
    ProdBrowser["Browser Client"]
    ProdCF["CloudFront + OAC + Security Headers"]
    ProdFrontS3["Private Frontend S3 Bucket"]
    ProdCognito["Amazon Cognito (us-east-1_blt6qzv6M)"]
    ProdAPIGW["API Gateway HTTP API + CognitoJwtAuthorizer"]
    ProdLambdas["4 Modular Lambdas (DB_POOL_MAX=2, Non-VPC)"]
    ProdSM["AWS Secrets Manager (DATABASE_SECRET_ARN + Optional KMS)"]
    ProdNeon["Neon PostgreSQL (us-east-1 -pooler, TLS verify-full)"]
    ProdS3["Private Documents S3 Bucket (5-Prefix IAM Role)"]

    ProdBrowser -->|"HTTPS SPA"| ProdCF
    ProdCF --> ProdFrontS3
    ProdBrowser -->|"OIDC PKCE / IDP"| ProdCognito
    ProdBrowser -->|"HTTPS Bearer JWT"| ProdAPIGW
    ProdAPIGW --> ProdLambdas
    ProdLambdas -->|"GetSecretValue (5m TTL)"| ProdSM
    ProdLambdas -->|"TLS verify-full"| ProdNeon
    ProdLambdas -->|"IAM Role (AcademicsVaultRole)"| ProdS3
    ProdBrowser -->|"Presigned PUT/GET"| ProdS3
  end
```

### 4.1 Environment Comparison Matrix

| Layer | Current Development (Render + Vercel) | Proposed AWS Production (SAM Template) |
| :--- | :--- | :--- |
| **Frontend Hosting** | Vercel static build (`dist/`), headers/rewrites in [vercel.json](../../../vercel.json) | Private `FrontendBucket` + `FrontendDistribution` (CloudFront OAC + `FrontendResponseHeadersPolicy`) |
| **Backend Compute** | Long-lived Node HTTP server ([server.ts](../../../backend/src/server.ts)) on Render (`render.yaml`) | 4 modular Node.js 22 `arm64` Lambdas (`512 MB`, `29s` timeout) wrapped by [adapter.ts](../../../backend/src/lambda/adapter.ts) |
| **Database** | **Neon Serverless PostgreSQL** (`-pooler` runtime, direct for migrations) | **Neon Serverless PostgreSQL** (`-pooler` runtime, direct for CI/operator migrations) |
| **DB Credential Injection** | `DATABASE_URL` env var in Render dashboard | `DATABASE_SECRET_ARN` resolved via `SecretsManagerClient` in [secrets.ts](../../../backend/src/db/secrets.ts) (`DATABASE_URL` omitted via `!If [HasDatabaseSecretArn, !Ref AWS::NoValue, !Ref DatabaseUrl]`) |
| **Pool Size (`pg.Pool`)** | `max: 10` (default when `AWS_LAMBDA_FUNCTION_NAME` is unset) | `DB_POOL_MAX=2` per warm Lambda container (`EnvConfigMap`) |
| **S3 Authentication** | `AWS_ACCESS_KEY_ID` / `AWS_SECRET_ACCESS_KEY` env vars (optional in local/Render) | IAM Execution Role (`AcademicsVaultRole`) with zero static access keys |
| **Deployment Status** | **Active & Running** | **SAM IaC Prepared & Offline-Validated (Not Deployed to AWS Yet)** |
