# EduDrishti Phase 3: S3 Storage Architecture

> **Database Architecture Note:** EduDrishti permanently uses external **Neon PostgreSQL** (via pooled/direct TLS connections) for all relational metadata (`documents`, `pending_upload_intents`, `pyq_metadata`, `study_resource_metadata`, `notes_pool_items`, `peer_collaborations`, `study_groups`). Amazon Aurora, Amazon RDS, and RDS Proxy are **not** used.

---

## 1. Executive Summary

EduDrishti's Phase 3 storage architecture enforces a strict separation between **binary object storage in Amazon S3** and **relational metadata in Neon PostgreSQL**:

- **Zero binaries or presigned URLs in PostgreSQL:** No `bytea` file payloads and no time-limited presigned URLs are persisted in Neon. Only verified S3 object locators (`bucket_name`, `object_key`), integrity attributes (`file_size_bytes`, `mime_type`, `checksum_sha256`, `etag`), and authorization metadata (`category`, `approval_status`, `upload_status`, `visibility`, `access_scope`, `group_id`, `collaboration_id`) are stored.
- **Strict bucket separation:** Static frontend SPA assets live in a dedicated private S3 bucket fronted by Amazon CloudFront with Origin Access Control (OAC), while all user/admin academic and collaboration documents live in an existing private documents vault bucket (`edudrishti-dev-documents-267191325747-us-east-1-an` in development) accessed exclusively through short-lived (`300` seconds) IAM-signed presigned URLs.
- **Preservation of existing S3 vault bucket:** Both [`infrastructure/aws/template.yaml`](../../../infrastructure/aws/template.yaml) and [`infrastructure/aws/backend/api-gateway-lambdas.yaml`](../../../infrastructure/aws/backend/api-gateway-lambdas.yaml) reference `DocumentsBucketName` as an external parameter (`Default: edudrishti-dev-documents-267191325747-us-east-1-an`) and **never create or delete** the documents bucket during SAM stack operations.

---

## 2. Bucket Topology & Environment Separation

| Bucket Role | Logical / Parameter Name | Development Value | Production Target Value | Managed By SAM? | Public Access | Delivery Mechanism |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **Frontend Static SPA Bucket** | `FrontendBucket` (`infrastructure/aws/template.yaml`, `infrastructure/aws/frontend/s3-cloudfront.yaml`) | `edudrishti-development-<AWS_ACCOUNT_ID>-<AWS_REGION>` pattern (`edudrishti-${AppEnv}-frontend-${AWS::AccountId}-${AWS::Region}`) | `edudrishti-production-frontend-<AWS_ACCOUNT_ID>-us-east-1` | Yes (`AWS::S3::Bucket`) | Blocked (`PublicAccessBlockConfiguration` all `true`) | CloudFront Distribution (`FrontendDistribution`) via SigV4 OAC (`FrontendOriginAccessControl`) |
| **Private Documents Vault Bucket** | `DocumentsBucketName` (`AWS_S3_BUCKET` in `backend/src/config/env.ts`) | `edudrishti-dev-documents-267191325747-us-east-1-an` (`infrastructure/aws/parameters/development.json`) | `edudrishti-prod-documents` (`infrastructure/aws/parameters/production.json`) | **No** (pre-existing external bucket; preserved across deploys) | Blocked (`BlockPublicAccess` all `true`, `BucketOwnerEnforced`) | Direct browser-to-S3 via 300s IAM-signed presigned `PUT` / `GET` URLs issued by `AcademicsVaultFunction` |

### 2.1 Why Frontend and Document Buckets Are Separated

1. **Blast-Radius Isolation:** `FrontendBucketPolicy` ([`infrastructure/aws/policies/frontend-oac-bucket-policy.json`](../../../infrastructure/aws/policies/frontend-oac-bucket-policy.json)) grants `cloudfront.amazonaws.com` read access (`s3:GetObject`) to the entire frontend bundle (`arn:aws:s3:::<FRONTEND_BUCKET_NAME>/*`). Placing private `group-attachments/` or `collaborations/` objects in that bucket would expose them to CDN edge distribution.
2. **Independent IAM Boundaries:** Only `AcademicsVaultFunction` (`edudrishti-${AppEnv}-academics-vault`) holds S3 IAM permissions, and those permissions are scoped strictly to the 5 document prefixes inside `DocumentsBucketName` — `AcademicsVaultRole` has zero permissions on `FrontendBucket`. `AuthIdentityFunction`, `GroupsCollabFunction`, and `PeerMatchingApiFunction` have zero S3 permissions on either bucket.
3. **Distinct Caching & Header Profiles:** Static Vite assets under `/assets/*` use CloudFront's `CachingOptimized` policy (`658327ea-f89d-4fab-a63d-7e88639e58f6`) while `index.html` uses `CachingDisabled` (`4135ea2d-6df8-44a3-9df3-4b5a84be39ad`), both fronted by `FrontendResponseHeadersPolicy`. Private documents are never cached at CloudFront and instead use presigned S3 URLs with `ResponseContentDisposition: inline; filename="<safeName>"` and `expiresIn: 300`.

### 2.2 Environment Configuration Resolution

In [`backend/src/config/env.ts`](../../../backend/src/config/env.ts):
- `AWS_REGION` defaults to `us-east-1`.
- `AWS_S3_BUCKET` reads `process.env.AWS_S3_BUCKET || process.env.DOCUMENTS_BUCKET || 'edudrishti-dev-documents'`.
- In SAM (`infrastructure/aws/template.yaml` and `infrastructure/aws/backend/api-gateway-lambdas.yaml`), `AcademicsVaultFunction` receives `AWS_S3_BUCKET: !Ref DocumentsBucketName`, populated from [`infrastructure/aws/parameters/development.json`](../../../infrastructure/aws/parameters/development.json) (`edudrishti-dev-documents-267191325747-us-east-1-an`) or [`infrastructure/aws/parameters/production.json`](../../../infrastructure/aws/parameters/production.json) (`edudrishti-prod-documents`).

---

## 3. Five-Prefix Private Vault Layout

All object keys in the documents vault are generated server-side by `buildObjectKey()` in [`backend/src/services/s3Service.ts`](../../../backend/src/services/s3Service.ts). Client-supplied raw `objectKey` values are never trusted during upload presigning (`createPresignedUploadUrl`).

`CATEGORY_PREFIX_MAP` and `CATEGORY_DB_MAP` in `backend/src/services/s3Service.ts` map the 5 active categories as follows:

| `FileCategory` (API) | S3 Prefix (`CATEGORY_PREFIX_MAP`) | `DbDocumentCategory` (`documents.category`) | `IntentCategory` (`pending_upload_intents.category`) | `AccessScope` (`resolveAccessScopeForCategory`) | Generated S3 Key Structure |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `pyqs` | `pyqs/` | `PYQ` | `PYQ` | `PUBLIC` | `pyqs/<yearSegment>/<BRANCH>/<uuid>-<safeName>` (or without `<BRANCH>` if omitted) |
| `study-resources` | `study-resources/` | `STUDY_RESOURCE` | `RESOURCE` | `PUBLIC` | `study-resources/<yearSegment>/<BRANCH>/<uuid>-<safeName>` |
| `notes-pool` | `notes-pool/` | `NOTES_POOL` | `NOTES_POOL` | `PUBLIC` | `notes-pool/<yearSegment>/<BRANCH>/<uuid>-<safeName>` |
| `group-attachments` | `group-attachments/` | `GROUP_FILE` | `GROUP_FILE` | `GROUP_ONLY` | `group-attachments/<safeGroupId>/<uuid>-<safeName>` |
| `collaborations` | `collaborations/` | `COLLAB_FILE` | `COLLAB_FILE` | `COLLABORATION_ONLY` | `collaborations/<safeCollabId>/<uuid>-<safeName>` |

### 3.1 Key Segment Construction Rules (`buildObjectKey`)

- **UUID Prefixing:** Every leaf filename is prefixed with `randomUUID()` (`node:crypto`) so concurrent or repeated uploads with identical filenames never collide or overwrite existing S3 objects (`documents.object_key` and `pending_upload_intents.object_key` both carry `UNIQUE` constraints).
- **Filename Sanitization (`sanitizeFileName`):** Trims whitespace, replaces non-`[a-zA-Z0-9._-]` runs with `_`, collapses consecutive underscores, strips leading `[._-]+`, truncates to `120` characters, and falls back to `'document.pdf'` if empty.
- **Path-Segment Sanitization:**
  - `yearSegment`: defaults to current UTC year if `academicYear` is omitted, stripped of non-`[a-zA-Z0-9_-]` characters, capped at `20` chars.
  - `branchSegment`: uppercased, stripped of non-`[A-Z0-9_-]` characters, capped at `24` chars.
  - `safeGroupId`: required for `group-attachments`, stripped of non-`[a-zA-Z0-9_-]` characters, capped at `80` chars.
  - `safeCollabId`: required for `collaborations`, stripped of non-`[a-zA-Z0-9_-]` characters, capped at `80` chars.

---

## 4. Encryption at Rest, OAC & Block Public Access

### 4.1 Server-Side Encryption (SSE-S3 `AES256`)

- **Documents Vault Upload Enforcement:** `createPresignedUploadUrl()` in `backend/src/services/s3Service.ts` constructs `PutObjectCommand` with `ServerSideEncryption: 'AES256'` and returns `uploadHeaders: { 'Content-Type': normalizedContentType, 'x-amz-server-side-encryption': 'AES256' }`. Because `ServerSideEncryption` is signed into the presigned `PUT` URL, the browser's `XMLHttpRequest` (`uploadFileToPresignedUrl` in [`src/services/apiClient.ts`](../../../src/services/apiClient.ts)) must transmit `x-amz-server-side-encryption: AES256` or S3 rejects the upload with `403 SignatureDoesNotMatch`.
- **Verification Metadata:** `headS3Object()` reads `res.ServerSideEncryption`, `res.ETag`, `res.ContentLength`, `res.ContentType`, and `ChecksumSHA256` via `HeadObjectCommand`.
- **Frontend Bucket Encryption:** `FrontendBucket` in `infrastructure/aws/template.yaml` and `infrastructure/aws/frontend/s3-cloudfront.yaml` configures `BucketEncryption` with `SSEAlgorithm: AES256`.
- **Optional KMS CMK Support:** `infrastructure/aws/template.yaml` defines parameter `KmsKeyArn` and condition `HasKmsKeyArn` to conditionally attach `kms:Decrypt` on Lambda roles (`AcademicsVaultRole`, etc.) if a customer-managed KMS key is used for Secrets Manager or optional SSE-KMS on the documents bucket.

### 4.2 Block Public Access, Object Ownership & CloudFront OAC

- **Frontend Bucket Controls (`FrontendBucket`):**
  - `PublicAccessBlockConfiguration`: `BlockPublicAcls: true`, `IgnorePublicAcls: true`, `BlockPublicPolicy: true`, `RestrictPublicBuckets: true`.
  - `OwnershipControls`: `ObjectOwnership: BucketOwnerEnforced` (ACLs disabled).
  - **Origin Access Control (`FrontendOriginAccessControl`):** `OriginAccessControlOriginType: s3`, `SigningBehavior: always`, `SigningProtocol: sigv4`. `FrontendDistribution` sets `S3OriginConfig.OriginAccessIdentity: ''` (legacy OAI disabled) and attaches `OriginAccessControlId`.
  - **Bucket Policy (`FrontendBucketPolicy` / `infrastructure/aws/policies/frontend-oac-bucket-policy.json`):** Allows `s3:GetObject` on `${FrontendBucket.Arn}/*` solely for principal `Service: cloudfront.amazonaws.com` with `Condition: StringEquals: AWS:SourceArn` matching the specific CloudFront distribution ARN.
  - **SPA Routing Fallback:** `CustomErrorResponses` maps S3 `403` and `404` responses to `/index.html` with HTTP `200` (`ErrorCachingMinTTL: 0`) so client-side React Router routes resolve cleanly without leaking bucket structure.
- **Private Documents Bucket Controls (`edudrishti-dev-documents-267191325747-us-east-1-an` / `edudrishti-prod-documents`):**
  - Configured with full `BLOCK_PUBLIC_ACCESS` (all 4 public-access block flags enabled), `BucketOwnerEnforced`, and **no** CloudFront OAC or public bucket policy.
  - Although [`src/config/awsConfig.ts`](../../../src/config/awsConfig.ts) exists for frontend configuration, document downloads never traverse a public CloudFront URL; every download calls `GET /api/v1/files/:id/download` (or category download wrappers) to obtain a `300`-second `GetObjectCommand` presigned S3 URL.

---

## 5. Lifecycle Management & Orphan Cleanup

Storage hygiene combines S3 bucket lifecycle rules with PostgreSQL-driven orphan sweep routines:

1. **S3 Incomplete Multipart Upload Lifecycle (`docs/aws-s3-lifecycle.example.json`):**
   - Rule ID: `abort-incomplete-multipart-uploads-7d` (`Status: Enabled`, `Filter: { Prefix: "" }`).
   - Action: `AbortIncompleteMultipartUpload` with `DaysAfterInitiation: 7`, automatically purging stalled multipart uploads after 7 days.
2. **15-Minute Intent TTL & Lazy Cleanup (`filesService.ts`):**
   - `requestUploadUrl` creates a `pending_upload_intents` row with `expires_at = NOW() + INTERVAL '15 minutes'` and triggers non-blocking `cleanupAbandonedUploads({ maxRows: 25 })`.
   - `cleanupAbandonedUploads` atomically claims up to `maxRows` (clamped `1..500`) expired `'PENDING'` rows via `FOR UPDATE SKIP LOCKED`, marks them `'EXPIRED'`, groups keys by `bucket_name`, and invokes `deleteS3ObjectsBatch()` (chunked up to `1000` keys per `DeleteObjectsCommand` call, or `DeleteObjectCommand` for a single key).
3. **Admin On-Demand Sweep Endpoint:**
   - `POST /api/v1/files/cleanup-abandoned` (`SUPER_ADMIN` or `ADMIN`, default `maxRows: 100`, max `500`) invokes `cleanupAbandonedUploads` and writes an entry to `audit_logs`.
4. **Cascade Entity Cleanup (`collaborationService.ts`, `groupsService.ts`):**
   - Cancelling a collaboration (`updateCollaborationStatus` -> `'Cancelled'`) expires any `'PENDING'` `pending_upload_intents` for that `collaboration_id` and deletes their S3 objects via `cleanupS3ObjectsByBucket`.
   - Deleting a collaboration (`deleteCollaboration`) or study group (`deleteGroup`) deletes associated `documents` and `pending_upload_intents` inside a transaction and calls `deleteS3ObjectsBatch` to remove the backing S3 objects.
   - EventBridge/SQS scheduled workers for automated background sweeps are intentionally deferred to future phases (`infrastructure/aws/template.yaml`).

---

## 6. Related Phase 3 Documents

- [S3 Upload Workflow](s3-upload-workflow.md) — 3-step presigned `PUT` flow, `HeadObjectCommand` verification, and Mermaid Diagram #3.
- [S3 Download Workflow](s3-download-workflow.md) — Cognito + Neon RBAC checks, 300s presigned `GET`, delete ordering, and Mermaid Diagram #4.
- [Document Metadata Design](document-metadata-design.md) — `documents` & `pending_upload_intents` schemas, FKs, indexes, and Mermaid Diagram #5 (`erDiagram`).
- [S3 Security and IAM](s3-security-and-iam.md) — Least-privilege IAM policies, CORS, MIME/extension/size checks, path traversal defense, and collaboration participant RBAC.
