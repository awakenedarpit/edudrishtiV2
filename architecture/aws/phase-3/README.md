# EduDrishti Phase 3 Architecture: Permanent Neon PostgreSQL & Private S3 Storage

## 1. Phase 3 Overview & Scope

Phase 3 finalizes EduDrishti's database and object-storage architecture across the Express 5 / Node.js 22 backend (`backend/`), React 19 + Vite frontend (`src/`), and AWS SAM infrastructure templates (`infrastructure/aws/`). It replaces earlier Phase 1 and Phase 2 draft assumptions around Amazon Aurora PostgreSQL, Amazon RDS, and Amazon RDS Proxy with **Neon Serverless PostgreSQL as the permanent relational database**, paired with a **private 5-prefix Amazon S3 document vault** (`pyqs/`, `study-resources/`, `notes-pool/`, `group-attachments/`, and `collaborations/`).

> [!IMPORTANT]
> **Permanent Database Decision — Neon PostgreSQL Only:** EduDrishti permanently uses **external Neon Serverless PostgreSQL** over TLS (`DATABASE_SSL=verify-full`) and Neon's built-in PgBouncer pooler (`-pooler` endpoint) for runtime traffic, plus Neon's direct unpooled endpoint for DDL migrations. **Amazon Aurora PostgreSQL, Amazon RDS, Amazon RDS Proxy, and Amazon DynamoDB are permanently excluded** from the runtime database architecture.

### Key Phase 3 Deliverables

1. **Hardened Lambda-to-Neon Connectivity & Pooling** ([pool.ts](../../../backend/src/db/pool.ts), [secrets.ts](../../../backend/src/db/secrets.ts), [env.ts](../../../backend/src/config/env.ts), [adapter.ts](../../../backend/src/lambda/adapter.ts)):
   - Lazy `ensurePoolInitialized()` resolution on cold start (avoiding DB connections during module import or health/OPTIONS routes without `DATABASE_SECRET_ARN` resolution overhead).
   - AWS Secrets Manager resolution (`DATABASE_SECRET_ARN`) with 5-minute in-memory TTL caching, concurrent request deduplication, `28P01` auth failure cache invalidation, and credential redaction.
   - `DATABASE_SSL=verify-full` (`{ rejectUnauthorized: true }`) verified against Neon WebPKI certificates, `DB_POOL_MAX=2` in AWS Lambda (`10` on long-lived Render/Node), `DATABASE_CONNECTION_TIMEOUT=20000`, `DATABASE_STATEMENT_TIMEOUT=15000`, and bounded 2-retry exponential backoff for transient errors.
2. **Migration `008` & Collaboration Document Vault** ([008_phase3_neon_s3_collaborations.sql](../../../backend/src/db/migrations/008_phase3_neon_s3_collaborations.sql), [s3Service.ts](../../../backend/src/services/s3Service.ts), [filesService.ts](../../../backend/src/services/filesService.ts), [CollaborationDetailModal.tsx](../../../src/components/peer/CollaborationDetailModal.tsx)):
   - Extends `documents` and `pending_upload_intents` with `collaboration_id`, `access_scope` (`PUBLIC`, `GROUP_ONLY`, `COLLABORATION_ONLY`, `PRIVATE`), `visibility` on `documents`, and `COLLAB_FILE` category support.
   - Enforces server-generated UUID object keys under `collaborations/<collaborationId>/<uuid>-<safeName>`, participant-only RBAC checks (`peer_collaborations`), `HeadObjectCommand` upload confirmation, and S3-before-`COMMIT` transactional delete safety (`deleteFileById`).
3. **Phase 3 AWS SAM & Least-Privilege IAM** ([template.yaml](../../../infrastructure/aws/template.yaml), [api-gateway-lambdas.yaml](../../../infrastructure/aws/backend/api-gateway-lambdas.yaml), [database-secrets-iam.json](../../../infrastructure/aws/policies/database-secrets-iam.json), [academics-vault-iam.json](../../../infrastructure/aws/policies/academics-vault-iam.json)):
   - Adds `DatabaseSecretArn`, `DatabaseSsl`, `DatabasePoolMode`, `DatabaseConnectionTimeout`, `DatabaseStatementTimeout`, and `KmsKeyArn` parameters, conditional `SecretsManagerAccess` / `KmsDecryptAccess` inline policies, and `collaborations/*` prefix scoping on `AcademicsVaultRole`.
   - Preserves the existing dev S3 documents bucket (`edudrishti-dev-documents-267191325747-us-east-1-an`) via parameter reference without creating or deleting it.

---

## 2. Permanent Architectural Shift from Phase 1 / Phase 2 Drafts

Early Phase 1 blueprint documents ([../README.md](../README.md), [../database-architecture.md](../database-architecture.md)) and Phase 2 transition notes ([../phase-2/README.md](../phase-2/README.md)) originally proposed migrating from Neon to Amazon Aurora PostgreSQL Serverless v2 + Amazon RDS Proxy inside a 2-AZ private VPC. Phase 3 formally supersedes that draft:

| Architecture Dimension | Earlier Phase 1 / Phase 2 Draft | Permanent Phase 3 Architecture |
| :--- | :--- | :--- |
| **Primary Relational Database** | Proposed Amazon Aurora PostgreSQL Serverless v2 (`0.5–4 ACU`) | **Neon Serverless PostgreSQL** (permanent external managed PostgreSQL) |
| **Connection Pooling** | Proposed Amazon RDS Proxy inside private VPC subnets | **Neon PgBouncer (`-pooler` endpoint)** + `pg.Pool` singleton (`DB_POOL_MAX=2` in Lambda, `10` in Node/Render) |
| **Lambda Networking** | Proposed VPC-attached Lambdas + private DB/proxy subnets + NAT/endpoints | **Non-VPC AWS Lambda** connecting over public internet with **TLS `verify-full`** (`rejectUnauthorized: true`) |
| **Legacy NoSQL / DynamoDB** | Legacy DynamoDB handlers in `backend/src/handlers/` (deprecated) | **No DynamoDB** in active `/api/v1` runtime (`pg` + Neon only) |
| **Database Credentials** | Proposed Secrets Manager + RDS Proxy rotation | **AWS Secrets Manager (`DATABASE_SECRET_ARN`)** in AWS Lambda prod (5-min cached, optional KMS CMK) or `DATABASE_URL` in Render/dev |
| **SQL Schema & Migrations** | `001`–`007` migrations | **`001`–`008` forward-only migrations** via [migrate.ts](../../../backend/src/db/migrate.ts) over `DATABASE_URL_UNPOOLED` |
| **S3 Document Vault** | 4 prefixes (`pyqs/`, `study-resources/`, `notes-pool/`, `group-attachments/`) | **5 prefixes** adding `collaborations/` with `COLLABORATION_ONLY` scope and participant RBAC |

---

## 3. Complete Phase 3 Documentation Index (15 Documents & 6 Diagrams)

### Group A: Core Database, Connectivity, Schema & Pooling (Documents 1–5)

| # | Document | Scope & Topics Covered | Diagrams |
| :--- | :--- | :--- | :--- |
| 1 | [README.md](./README.md) | Phase 3 overview, permanent Neon PostgreSQL decision, index of all 15 docs and 6 diagrams, status classification | — |
| 2 | [neon-database-architecture.md](./neon-database-architecture.md) | Permanent Neon PostgreSQL + S3 topology, PgBouncer vs direct compute, non-VPC Lambda TLS, dev vs proposed AWS prod | **Diagram #1**: Overall Neon and S3 architecture; **Diagram #6**: Development versus proposed AWS production architecture |
| 3 | [neon-lambda-connectivity.md](./neon-lambda-connectivity.md) | Lambda cold start vs warm reuse, `adapter.ts`, `ensurePoolInitialized()`, Secrets Manager resolution, TLS `verify-full`, IAM scoping | **Diagram #2**: Lambda-to-Neon database connectivity |
| 4 | [database-schema-and-migrations.md](./database-schema-and-migrations.md) | `migrate.ts` runner, `schema_migrations`, migrations `001`–`008`, 28 application tables, FKs, constraints, indexes, forward-only workflow | — |
| 5 | [database-connection-pooling.md](./database-connection-pooling.md) | Neon `-pooler` vs direct endpoints, `pool.ts` singleton on Render & Lambda, `DB_POOL_MAX=2`, timeouts, backoff retries, `28P01` invalidation | — |

### Group B: S3 Storage, Upload/Download Workflows & Metadata (Documents 6–10)

| # | Document | Scope & Topics Covered | Diagrams |
| :--- | :--- | :--- | :--- |
| 6 | [s3-storage-architecture.md](./s3-storage-architecture.md) | Frontend static bucket vs private documents bucket (`edudrishti-dev-documents-267191325747-us-east-1-an`), 5 prefixes, SSE-S3 AES256, OAC/Block Public Access, lifecycle | — |
| 7 | [s3-upload-workflow.md](./s3-upload-workflow.md) | 3-step presigned PUT (`upload-url` -> `pending_upload_intents` -> browser PUT -> `confirm-upload` -> `HeadObjectCommand` -> `documents`), orphan cleanup | **Diagram #3**: Secure S3 upload workflow |
| 8 | [s3-download-workflow.md](./s3-download-workflow.md) | `GET /api/v1/files/:id/download`, Cognito + Neon RBAC/group/collaboration participant checks, short-lived `GetObjectCommand` URL, delete ordering | **Diagram #4**: Secure S3 download workflow |
| 9 | [document-metadata-design.md](./document-metadata-design.md) | `documents` & `pending_upload_intents` schemas, `collaboration_id`, `group_id`, `visibility`, `access_scope`, `COLLAB_FILE`, FKs and indexes | **Diagram #5**: Database document metadata relationship (`erDiagram`) |
| 10 | [s3-security-and-iam.md](./s3-security-and-iam.md) | `infrastructure/aws/policies/*.json`, exact S3 ARN prefix scoping, zero `*` wildcards, `BucketOwnerEnforced`, CORS, MIME/extension/size & path traversal defense | — |

### Group C: Secrets, Configuration, Testing, Reliability & Deployment (Documents 11–15)

| # | Document | Scope & Topics Covered | Diagrams |
| :--- | :--- | :--- | :--- |
| 11 | [secrets-management.md](./secrets-management.md) | `backend/src/db/secrets.ts`, `DATABASE_SECRET_ARN`, lazy `SecretsManagerClient`, 5m TTL cache, `28P01` invalidation, IAM & KMS conditions, zero secret logging | — |
| 12 | [environment-configuration.md](./environment-configuration.md) | `backend/.env.example`, `backend/src/config/env.ts`, `parameters/development.json` & `production.json`, Render vs Lambda vs frontend env matrix (placeholders only) | — |
| 13 | [testing-guide.md](./testing-guide.md) | Running `phase3-neon-s3.test.mjs`, `v1-neon-s3.test.mjs`, `lambda-sam-compat.test.mjs`, `rbac-auth.test.mjs`, `db:migrate`, frontend build, offline SAM/IAM checks | — |
| 14 | [error-handling-and-reliability.md](./error-handling-and-reliability.md) | Connection/statement timeouts, bounded 2-retry backoff, transactional safety, `deleteFileById` S3-before-COMMIT, intent expiry, non-DB `/health` resilience | — |
| 15 | [deployment-considerations.md](./deployment-considerations.md) | Render+Vercel+Neon+S3 to proposed AWS CloudFront+API Gateway+Lambda+Neon+Secrets Manager+S3 transition, `us-east-1` co-location, `DB_POOL_MAX=2` math, prerequisites | — |

---

## 4. Status Classification Summary

| Component / Capability | Classification | Evidence in Repository |
| :--- | :--- | :--- |
| **Neon PostgreSQL (`001`–`008`) & `migrate.ts`** | **Implemented & Verified Live** | [migrate.ts](../../../backend/src/db/migrate.ts), `backend/src/db/migrations/001`–`008`, verified against live Neon in [phase3-neon-s3.test.mjs](../../../backend/tests/phase3-neon-s3.test.mjs) |
| **Pool Singleton, TLS `verify-full`, Retries & `28P01` Invalidation** | **Implemented & Verified** | [pool.ts](../../../backend/src/db/pool.ts), [env.ts](../../../backend/src/config/env.ts), verified in [phase3-neon-s3.test.mjs](../../../backend/tests/phase3-neon-s3.test.mjs) |
| **AWS Secrets Manager Resolver (`secrets.ts`) & Lambda Adapter Hook** | **Implemented & Verified (Mocked SDK)** | [secrets.ts](../../../backend/src/db/secrets.ts), [adapter.ts](../../../backend/src/lambda/adapter.ts), tested with mocked `GetSecretValueCommand` in [phase3-neon-s3.test.mjs](../../../backend/tests/phase3-neon-s3.test.mjs) |
| **5-Prefix S3 Vault (`collaborations/`) & Collaboration Documents UI** | **Implemented & Verified (Mocked S3 / Build)** | [s3Service.ts](../../../backend/src/services/s3Service.ts), [filesService.ts](../../../backend/src/services/filesService.ts), [CollaborationDetailModal.tsx](../../../src/components/peer/CollaborationDetailModal.tsx), [phase3-neon-s3.test.mjs](../../../backend/tests/phase3-neon-s3.test.mjs) |
| **Current Live Dev Hosting (Render + Vercel + Neon + Dev S3)** | **Active Development Footprint** | [render.yaml](../../../render.yaml), [vercel.json](../../../vercel.json), existing Cognito `us-east-1_blt6qzv6M` & bucket `edudrishti-dev-documents-267191325747-us-east-1-an` |
| **AWS SAM Stack (CloudFront, HTTP API, 4 Lambdas, Secrets Manager IAM)** | **Prepared IaC — Not Deployed Yet** | [template.yaml](../../../infrastructure/aws/template.yaml), [api-gateway-lambdas.yaml](../../../infrastructure/aws/backend/api-gateway-lambdas.yaml), offline validated only |
| **Aurora / RDS / RDS Proxy / DynamoDB** | **Permanently Excluded** | Replaced permanently by external Neon PostgreSQL |
| **EventBridge, SQS, Scheduled Maintenance Worker, SNS/SES** | **Deferred Beyond Phase 3** | Documented as `excludedResources` in [lambda-specs.json](../../../infrastructure/aws/functions/lambda-specs.json) |
