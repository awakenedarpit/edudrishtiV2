# EduDrishti AWS Storage Architecture

## 1. Executive Summary

EduDrishti stores zero document binaries and zero presigned URLs in PostgreSQL. Instead, all academic files (PYQs, Study Resources, Notes Pool contributions, and Study Group attachments) flow directly between the student/admin browser and a **private Amazon S3 vault** (`edudrishti-prod-documents` in `us-east-1`; existing dev bucket `edudrishti-dev-documents-267191325747-us-east-1-an`) using short-lived (`300s`) presigned `PUT` and `GET` URLs issued by `academics-vault-fn` (`backend/src/services/s3Service.ts` and `filesService.ts`).

Server-side integrity is guaranteed by a two-phase upload contract: `pending_upload_intents` (`15m` TTL) tracks upload reservations before the S3 upload, and `confirmUpload` runs an S3 `HeadObjectCommand` check on size, MIME type, and SHA-256 checksum before atomically inserting the verified record into `documents` and its category metadata table.

---

## 2. Private S3 Bucket Organization & Security Baseline

### 2.1 Bucket Configuration (`edudrishti-prod-documents`)

- **Block All Public Access**: Enabled at the bucket level (`BlockPublicAcls: true`, `IgnorePublicAcls: true`, `BlockPublicPolicy: true`, `RestrictPublicBuckets: true`).
- **Object Ownership**: `BucketOwnerEnforced` (ACLs disabled; bucket policy and IAM roles govern access exclusively).
- **Encryption at Rest**: **SSE-S3 (`AES256`)** enforced on every `PutObjectCommand` (`ServerSideEncryption: 'AES256'` in `s3Service.ts`) and via default bucket encryption + bucket policy denying unencrypted `s3:PutObject` (`s3:x-amz-server-side-encryption != "AES256"`). *(Optional future upgrade: SSE-KMS with a customer-managed KMS key if key-usage audit trails are required.)*
- **IAM Prefix Scoping**: Following `docs/aws-s3-iam-policy.example.json`, `academics-vault-fn` and `maintenance-expiry-fn` are restricted via IAM condition `s3:prefix` on `s3:ListBucket` and object-level `s3:PutObject`, `s3:GetObject`, `s3:HeadObject`, `s3:DeleteObject`, and `s3:AbortMultipartUpload` strictly to the approved vault prefixes.

### 2.2 S3 Key Prefix Layout & Sanitization

`buildObjectKey()` in `backend/src/services/s3Service.ts` organizes objects under 4 active prefixes (plus 1 planned future prefix):

| Category (`FileCategory`) | DB Category (`DbDocumentCategory`) | S3 Object Key Pattern | RBAC / Membership Gate |
| --- | --- | --- | --- |
| `pyqs` | `PYQ` | `pyqs/<academicYear>/<BRANCH>/<uuid>-<sanitizedName>` | `SUPER_ADMIN` or `ADMIN` with `manage_pyqs` |
| `study-resources` | `STUDY_RESOURCE` | `study-resources/<academicYear>/<BRANCH>/<uuid>-<sanitizedName>` | `SUPER_ADMIN` or `ADMIN` with `manage_resources` |
| `notes-pool` | `NOTES_POOL` | `notes-pool/<academicYear>/<BRANCH>/<uuid>-<sanitizedName>` | Any `ACTIVE` user (`STUDENT`, `ADMIN`, `SUPER_ADMIN`) |
| `group-attachments` | `GROUP_FILE` | `group-attachments/<groupId>/<uuid>-<sanitizedName>` | Active study group (`status = 'ACTIVE'`) + active membership in `group_memberships` for `STUDENT` |
| *(Future optional)* | *(Planned)* | `collaboration-attachments/<collabId>/<uuid>-<sanitizedName>` | Reserved for future peer collaboration attachments (not yet in `s3Service.ts`) |

**Filename & Key Sanitization (`sanitizeFileName` & `buildObjectKey` in `s3Service.ts`)**:
- Strips unsafe path/control characters via `replace(/[^a-zA-Z0-9._-]+/g, '_')`, collapses repeated underscores, strips leading `[._-]+`, and clamps to `120` characters (defaulting to `document.pdf` if empty).
- Prepends `randomUUID()` (`node:crypto`) so colliding filenames never overwrite existing S3 objects, guaranteeing unique `object_key` values in `pending_upload_intents` and `documents`.
- `groupId` is sanitized to `[a-zA-Z0-9_-]` (`max 80`); `academicYear` and `branch` segments are similarly alphanumeric-sanitized.

---

## 3. Two-Phase Presigned Upload, Verification & Download Workflow

### 3.1 Upload & Verification (`requestUploadUrl` -> XHR PUT -> `confirmUpload`)

1. **Client Hashing**: In the browser (`src/services/apiClient.ts`), `computeFileSha256` computes the file's SHA-256 digest via WebCrypto before requesting upload authorization.
2. **Intent & Presigned PUT (`POST /api/v1/files/upload-url` or category endpoints)**:
   - `filesService.ts:requestUploadUrl` enforces RBAC/group membership (`assertUploadPermissionForCategory`, `assertGroupUploadAccess`).
   - `s3Service.ts:validateFileUploadConstraints` validates the `25 MB` limit (`MAX_FILE_SIZE_BYTES`) and category MIME whitelist.
   - `createPresignedUploadUrl` issues a `300`-second (`PRESIGN_EXPIRY_SECONDS = 300`) `PutObjectCommand` URL binding `ContentType` and `ServerSideEncryption: 'AES256'`.
   - Inserts a `PENDING` row in `pending_upload_intents` with a `15`-minute (`NOW() + INTERVAL '15 minutes'`) TTL. (No row is created in `documents` yet.)
   - Currently runs a lazy `cleanupAbandonedUploads({ maxRows: 25 })` inline; in AWS production, `maintenance-expiry-fn` (EventBridge Scheduler) owns periodic cleanup via `FOR UPDATE SKIP LOCKED` + `deleteS3ObjectsBatch`.
3. **Direct Browser-to-S3 PUT**:
   - `uploadFileToPresignedUrl` (`src/services/apiClient.ts`) executes an `XMLHttpRequest` `PUT` directly to S3 with progress events and forwards `uploadHeaders` (`Content-Type`, `x-amz-server-side-encryption: AES256`), bypassing API Gateway's `10 MB` payload limit and Lambda's `6 MB` payload limit.
4. **S3 `HeadObject` Verification & Atomic Confirmation (`POST /api/v1/files/confirm-upload`)**:
   - `filesService.ts:confirmUpload` verifies intent ownership (`uploaded_by === actor.id` or `SUPER_ADMIN`), `status === 'PENDING'`, and non-expiry (deleting the S3 object and marking `EXPIRED` if overdue).
   - Calls `headS3Object` (`HeadObjectCommand`) on S3 to verify the object exists (`S3_OBJECT_NOT_FOUND` -> `400 UPLOAD_NOT_FOUND` if missing), then checks:
     - `0 < contentLength <= MAX_FILE_SIZE_BYTES` (`25 MB`)
     - `ContentType` is in the category MIME whitelist and matches `expected_mime_type`
     - Optional SHA-256 checksum matches `head.checksumSha256` when returned by S3
   - **On Verification Failure**: Calls `safeDeleteS3Object` to purge the untrusted S3 object, marks the intent `FAILED`, and throws `ValidationError`.
   - **On Success**: Runs `withTransaction()` to atomically claim the intent (`UPDATE pending_upload_intents SET status = 'CONFIRMED' WHERE id = $1 AND status = 'PENDING' RETURNING id`), inserts the verified row into `documents` (`upload_status = 'CONFIRMED'`, `checksum_sha256`, `etag`, `verified_at = NOW()`), and inserts into `pyq_metadata`, `study_resource_metadata`, or `notes_pool_items`.

### 3.2 Authorized Download (`getFileDownloadUrl`)

- `filesService.ts:assertCanViewFile` enforces `upload_status === 'CONFIRMED'`, blocks `REJECTED` documents (except `SUPER_ADMIN` / permitted category `ADMIN`), restricts `PENDING` documents to owner/moderators, and verifies `group_memberships` for `GROUP_FILE` downloads by students.
- `createPresignedDownloadUrl` issues a `300`-second `GetObjectCommand` presigned URL with `ResponseContentDisposition: inline; filename="<safeName>"`.
- Note: `src/config/awsConfig.ts` defines a `buildCloudFrontUrl()` helper, which is currently unused for document downloads because private documents rely on IAM-signed `300s` S3 presigned URLs.

---

## 4. Validation, Metadata Storage, CORS & Lifecycle Policies

### 4.1 File Size & MIME Whitelist Validation (`backend/src/validators/files.ts`, `s3Service.ts`)

- **Maximum Size**: `MAX_FILE_SIZE_BYTES = 25 * 1024 * 1024` (`25 MB`).
- **PYQ Whitelist (`PYQ_ALLOWED_MIME_TYPES`)**: Strictly `application/pdf` only.
- **General Whitelist (`GENERAL_ALLOWED_MIME_TYPES` for `study-resources`, `notes-pool`, `group-attachments`)**:
  - `application/pdf`
  - `application/msword` (`.doc`)
  - `application/vnd.openxmlformats-officedocument.wordprocessingml.document` (`.docx`)
  - `application/vnd.ms-powerpoint` (`.ppt`)
  - `application/vnd.openxmlformats-officedocument.presentationml.presentation` (`.pptx`)
  - `text/plain` (`.txt`)
  - `image/png` (`.png`)
  - `image/jpeg` (`.jpg` / `.jpeg`)

### 4.2 PostgreSQL Metadata Discipline (Zero Binaries, Zero Presigned URLs)

- `documents` stores `id`, `original_filename`, `object_key` (unique), `bucket_name`, `file_size_bytes`, `mime_type`, `uploaded_by`, `category`, `approval_status`, `upload_status`, `checksum_sha256`, `etag`, `verified_at`, and academic tags (`academic_year`, `branch_id`, `semester_id`, `subject_id`, `group_id`).
- Category-specific attributes live in `pyq_metadata`, `study_resource_metadata`, and `notes_pool_items` (`ON DELETE CASCADE` to `documents`).
- Transient upload reservations live in `pending_upload_intents` (`15m` expiry).
- Neither raw binary `bytea` columns nor time-limited presigned URLs are ever persisted in PostgreSQL.

### 4.3 S3 CORS & Lifecycle Rules

- **CORS (`docs/aws-s3-cors.example.json`)**:
  - `AllowedMethods`: `PUT`, `GET`, `HEAD`
  - `AllowedHeaders`: `*` (production tightening recommended to `Content-Type`, `x-amz-server-side-encryption`, `x-amz-checksum-sha256`, `Content-Length`)
  - `AllowedOrigins`: Production CloudFront custom domain (replacing placeholder `https://<your-vercel-app>.vercel.app`), keeping `localhost` origins only in dev/staging
  - `ExposeHeaders`: `ETag`, `x-amz-checksum-sha256`
  - `MaxAgeSeconds`: `3600`
- **Lifecycle (`docs/aws-s3-lifecycle.example.json`)**:
  - Rule `abort-incomplete-multipart-uploads-7d` (`Status: Enabled`, `Prefix: ""`) aborts incomplete multipart uploads **7 days** after initiation to prevent orphaned storage charges.

---

## 5. Mermaid Diagram #4: Database and S3 Storage Architecture

```mermaid
flowchart TD
  browser["Student / Admin Browser (React 19 + WebCrypto SHA-256)"]
  apigw["API Gateway HTTP API (/api/v1)"]
  fnVault["Lambda: academics-vault-fn (filesService.ts + s3Service.ts)"]
  fnMaint["Lambda: maintenance-expiry-fn (EventBridge Scheduler)"]

  subgraph vpcPrivate["AWS VPC - Private Subnets (2 AZs)"]
    rdsProxy["Amazon RDS Proxy (TLS verify-full / RDS CA Bundle)"]
    secretsMgr["AWS Secrets Manager (DB Credentials & Auto-Rotation)"]
    aurora["Amazon Aurora PostgreSQL Serverless v2 (0.5-4 ACU, 001-007 Schema)"]
    secretsMgr -.-> rdsProxy
    rdsProxy --> aurora
  end

  s3Docs["Private S3 Vault (edudrishti-prod-documents, Block Public Access, SSE-S3 AES256)"]

  browser -->|"1. POST /files/upload-url (metadata + SHA-256)"| apigw
  apigw --> fnVault
  fnVault -->|"2. INSERT pending_upload_intents (15m TTL)"| rdsProxy
  fnVault -->|"3. Return 300s Presigned PUT URL"| browser
  browser -->|"4. Direct XHR PUT (AES256 + Content-Type)"| s3Docs
  browser -->|"5. POST /files/confirm-upload"| apigw
  fnVault -->|"6. HeadObjectCommand (Size, MIME, SHA-256)"| s3Docs
  fnVault -->|"7. Atomic CONFIRMED + INSERT documents & metadata"| rdsProxy
  browser -->|"8. GET /files/:id/download -> 300s Presigned GET"| apigw
  s3Docs -.->|"9. Inline File Stream (300s Presigned GET)"| browser

  fnMaint -->|"Sweep EXPIRED pending_upload_intents (SKIP LOCKED)"| rdsProxy
  fnMaint -->|"DeleteObjectsBatch (Orphaned Uploads)"| s3Docs
```
