# EduDrishti Phase 3: S3 Upload Workflow

> **Database Architecture Note:** All upload intent reservations (`pending_upload_intents`), verified document metadata (`documents`), category tables (`pyq_metadata`, `study_resource_metadata`, `notes_pool_items`), and audit logs (`audit_logs`) are persisted in **Neon PostgreSQL** (no Aurora, RDS, or RDS Proxy).

---

## 1. Overview

EduDrishti implements a **3-step presigned `PUT` upload pipeline** so file binaries bypass API Gateway (`10 MB` payload cap) and AWS Lambda (`6 MB` synchronous payload cap) and stream directly from the browser to the private S3 documents bucket (`edudrishti-dev-documents-267191325747-us-east-1-an` in development; `DocumentsBucketName` in SAM).

Crucially, **no row is inserted into `documents` until Step 3 verifies the uploaded object directly in S3 via `HeadObjectCommand`**. Prior to confirmation, the upload reservation is tracked solely in `pending_upload_intents` with a `15`-minute expiry window and a `300`-second presigned `PUT` URL.

---

## 2. Mermaid Diagram #3: Secure S3 Upload Workflow

```mermaid
sequenceDiagram
  autonumber
  participant Browser as Browser SPA - apiClient.ts
  participant APIGW as API Gateway HTTP API
  participant Vault as Lambda AcademicsVaultFunction
  participant Neon as Neon PostgreSQL Pool
  participant S3 as Private S3 Vault

  Note over Browser: Preflight validateUploadFile and WebCrypto SHA-256
  Browser->>APIGW: POST /api/v1/files/upload-url with Bearer JWT and file metadata
  APIGW->>Vault: Forward validated JWT request
  Vault->>Neon: requireAuth checks revoked_tokens and active users row
  Vault->>Neon: Verify RBAC, group_memberships, or peer_collaborations access
  Vault->>Vault: validateFileUploadConstraints and buildObjectKey with UUID
  Vault->>S3: Sign PutObjectCommand with AES256 and 300s expiry
  Vault->>Neon: Lazy cleanupAbandonedUploads up to 25 rows via SKIP LOCKED
  Vault->>Neon: INSERT pending_upload_intents status PENDING expires 15m
  Vault-->>Browser: 201 Created intentId, uploadUrl, uploadHeaders, objectKey

  Browser->>S3: Direct XHR PUT uploadUrl with Content-Type and AES256 header
  S3-->>Browser: 200 OK with ETag

  Browser->>APIGW: POST /api/v1/files/confirm-upload with intentId and metadata
  APIGW->>Vault: Forward authenticated confirm request
  Vault->>Neon: Load pending_upload_intents and verify ownership and status
  Vault->>S3: HeadObjectCommand on bucket and objectKey
  alt S3 object missing 404 or NotFound or NoSuchKey
    Vault-->>Browser: 400 UPLOAD_NOT_FOUND
  else Size, MIME, expected_mime_type, or SHA-256 mismatch
    Vault->>S3: safeDeleteS3Object to purge untrusted object
    Vault->>Neon: UPDATE pending_upload_intents SET status = FAILED
    Vault-->>Browser: 400 VALIDATION_ERROR
  else Verification passed
    Vault->>Neon: BEGIN and claim intent status CONFIRMED WHERE status PENDING
    Vault->>Neon: INSERT documents upload_status CONFIRMED verified_at NOW
    Vault->>Neon: Upsert category metadata and audit_logs then COMMIT
    Vault-->>Browser: 200 OK document DTO and metadataId
  end
```

---

## 3. Step-by-Step Implementation Details

### 3.1 Frontend Preflight & Orchestration

Defined in [`src/services/apiClient.ts`](../../../src/services/apiClient.ts), [`src/context/AppContext.tsx`](../../../src/context/AppContext.tsx), and callers such as [`src/components/peer/CollaborationDetailModal.tsx`](../../../src/components/peer/CollaborationDetailModal.tsx):

1. **Client Validation (`validateUploadFile` in `src/services/apiClient.ts`):**
   - Rejects empty files (`file.size <= 0`) and files exceeding `MAX_UPLOAD_FILE_BYTES` (`25 MB`).
   - Enforces `.pdf` (`application/pdf`) for `'pyq'` mode and `ALLOWED_ACADEMIC_DOC_EXTENSIONS` / `ALLOWED_ACADEMIC_DOC_MIME_TYPES` for `'general'` mode (including collaboration documents in `CollaborationDetailModal.tsx:handleUploadCollabDoc`).
2. **SHA-256 Digest (`computeFileSha256`):**
   - Uses `crypto.subtle.digest('SHA-256', await file.arrayBuffer())` to compute a lowercase hex SHA-256 digest when WebCrypto is available.
3. **Shared 3-Step Orchestrator (`executeThreeStepS3Upload` in `src/context/AppContext.tsx`):**
   - Emits progress phases `'presigning'` -> `'uploading'` (0%–100% via `xhr.upload.onprogress`) -> `'confirming'`.
   - Calls `apiClient.requestFileUploadUrl(...)`, `uploadFileToPresignedUrl(...)`, and `apiClient.confirmFileUpload(...)`.

### 3.2 Step 1 — `POST /api/v1/files/upload-url`

Route & validation:
- [`backend/src/routes/files.ts`](../../../backend/src/routes/files.ts): `router.use(requireAuth)` -> `POST /upload-url` -> `validateBody(requestUploadUrlSchema)` ([`backend/src/validators/files.ts`](../../../backend/src/validators/files.ts)) -> `filesController.postUploadUrl` -> `filesService.requestUploadUrl`.
- Category upload-URL endpoints in [`backend/src/controllers/vaultController.ts`](../../../backend/src/controllers/vaultController.ts) (`postPyqUploadUrl`, `postResourceUploadUrl`, `postNoteUploadUrl`) also delegate directly to `filesService.requestUploadUrl` with fixed `category`.

Authorization & validation inside `filesService.ts:requestUploadUrl`:
1. **Category RBAC (`assertUploadPermissionForCategory`):**
   - `SUPER_ADMIN`: allowed for all categories.
   - `pyqs`: requires `ADMIN` with `manage_pyqs` permission (`403 FORBIDDEN_PERMISSION` otherwise).
   - `study-resources`: requires `ADMIN` with `manage_resources` permission.
   - `notes-pool`: open to any authenticated `ACTIVE` user (`STUDENT`, `ADMIN`, `SUPER_ADMIN`).
2. **Group Upload Gate (`assertGroupUploadAccess` for `group-attachments`):**
   - Requires non-empty `groupId`.
   - Queries `study_groups`: rejects missing group (`404`) or `status !== 'ACTIVE'` (`409 GROUP_ARCHIVED`).
   - If `actor.role === 'STUDENT'`, requires a row in `group_memberships` for `(groupId, actor.id)` (`403 GROUP_MEMBERSHIP_REQUIRED`).
3. **Collaboration Upload Gate (`assertCollaborationAccess(..., { requireUploadableStatus: true })` for `collaborations`):**
   - Requires non-empty `collaborationId`.
   - Queries `peer_collaborations`: rejects missing collaboration (`404 COLLABORATION_NOT_FOUND`).
   - Verifies `collab.requester_id === actor.id || collab.candidate_id === actor.id` (`403 COLLABORATION_PARTICIPANT_REQUIRED`).
   - Requires `collab.status === 'Active' || collab.status === 'Paused'` (`409 COLLABORATION_NOT_ACTIVE` for `'Completed'` or `'Cancelled'`).
4. **S3 Presigned PUT Generation (`createPresignedUploadUrl` in `s3Service.ts`):**
   - Verifies S3 bucket & credentials (`assertS3Configured()`, else `503 S3_NOT_CONFIGURED`).
   - Runs `validateFileUploadConstraints` (MIME allowlist, `assertSafeFileName`, `validateFileExtensionAndMime`, `0 < fileSizeBytes <= 26214400`).
   - Generates a server-controlled UUID key via `buildObjectKey()` (ignoring any client-supplied `objectKey`).
   - Signs a `PutObjectCommand` (`Bucket`, `Key`, `ContentType: normalizedContentType`, `ServerSideEncryption: 'AES256'`) with `PRESIGN_EXPIRY_SECONDS = 300`.
5. **Lazy Expired-Intent Sweep & Intent Insert:**
   - Runs non-blocking `cleanupAbandonedUploads({ maxRows: 25 })`.
   - Inserts into `pending_upload_intents` with `id = intent-<uuid>`, `status = 'PENDING'`, `expires_at = NOW() + INTERVAL '15 minutes'`, `access_scope = resolveAccessScopeForCategory(payload.category)`, and `expected_size_bytes = payload.fileSizeBytes || MAX_FILE_SIZE_BYTES`.
   - Returns HTTP `201` with `intentId`, `uploadUrl`, `uploadHeaders`, `objectKey`, `s3Key`, `bucketName`, `category`, `approvalStatus: 'APPROVED'`, `expiresIn: 300`, `expiresInSeconds: 300`, `maxFileSizeBytes: 26214400`.

### 3.3 Step 2 — Direct Browser-to-S3 `PUT`

`uploadFileToPresignedUrl()` (`src/services/apiClient.ts`) opens an `XMLHttpRequest` `PUT` directly to `presign.uploadUrl`:
- Sends `presign.uploadHeaders`:
  - `Content-Type`: exact normalized MIME type signed into the URL.
  - `x-amz-server-side-encryption: AES256`: required by the signed `PutObjectCommand`.
- Tracks byte upload progress via `xhr.upload.onprogress`.
- Maps non-2xx responses or CORS/network failures to `ApiClientError(..., 'S3UploadFailed')`.

### 3.4 Step 3 — `POST /api/v1/files/confirm-upload`

Handled by `validateBody(confirmUploadSchema)` -> `filesController.postConfirmUpload` -> `filesService.confirmUpload`:

1. **Intent Lookup & Ownership:**
   - Resolves `pending_upload_intents` by `intentId` / `documentId` or fallback `objectKey` (`404 UPLOAD_INTENT_NOT_FOUND` if missing).
   - Verifies `intent.uploaded_by === actor.id || actor.role === 'SUPER_ADMIN'` (`403 ForbiddenError`).
   - For `COLLAB_FILE`, re-runs `assertCollaborationAccess(..., { requireUploadableStatus: true })` so a collaboration that was completed or cancelled mid-upload cannot accept confirmation.
2. **State & Expiry Pre-Check:**
   - Rejects any intent whose `status !== 'PENDING'` (`400 VALIDATION_ERROR`).
   - If `intent.expires_at <= Date.now()`, invokes `safeDeleteS3Object`, updates `status = 'EXPIRED'`, and throws `400 VALIDATION_ERROR`.
3. **S3 Object Verification (`headS3Object`):**
   - Executes `HeadObjectCommand` on `(intent.bucket_name, intent.object_key)`.
   - If S3 returns `404` / `NotFound` / `NoSuchKey`, translates `S3_OBJECT_NOT_FOUND` to `400 UPLOAD_NOT_FOUND` (keeping the intent `'PENDING'` so the client can retry the `PUT` within the 15-minute window).
   - Validates S3's reported object properties:
     - `0 < head.contentLength <= MAX_FILE_SIZE_BYTES` (`25 MB`)
     - `headMime` is non-empty and allowed for `fileCategory`
     - `headMime === normalizeMimeType(intent.expected_mime_type)`
     - If both `expectedChecksum` and `head.checksumSha256` exist, `expectedChecksum === head.checksumSha256`
4. **Verification Failure Cleanup:**
   - Immediately calls `safeDeleteS3Object({ objectKey: intent.object_key, bucketName: intent.bucket_name })` to prevent untrusted or oversized files from lingering in S3.
   - Updates `pending_upload_intents SET status = 'FAILED'` and throws `ValidationError`.
5. **Transactional Confirmation & Metadata Insert (`withTransaction`):**
   - Atomically claims the intent (`UPDATE pending_upload_intents SET status = 'CONFIRMED' WHERE id = $1 AND status = 'PENDING' RETURNING id`), throwing `409 UPLOAD_INTENT_CONFLICT` if a concurrent request already claimed it.
   - Safely resolves optional foreign keys (`resolveBranchIdSafely`, `resolveSemesterIdSafely`, `resolveSubjectIdSafely`).
   - Inserts verified row into `documents` (`id = doc-<uuid>`, `file_size_bytes = head.contentLength`, `mime_type = headMime`, `upload_status = 'CONFIRMED'`, `verified_at = NOW()`, `checksum_sha256`, `etag`, `visibility = resolvedAccessScope`, `access_scope = resolvedAccessScope`, `group_id`, `collaboration_id`).
   - Upserts category-specific metadata (`pyq_metadata`, `study_resource_metadata`, or `notes_pool_items` with `ON CONFLICT (document_id) DO UPDATE`).
   - Writes an entry to `audit_logs` within the same transaction before `COMMIT`.

---

## 4. Orphan, Expired & Failed Upload Cleanup

| Failure / Abandonment Scenario | Detection Mechanism | Database Action | S3 Action |
| :--- | :--- | :--- | :--- |
| Browser abandons upload after Step 1 | `pending_upload_intents.expires_at <= NOW()` (15m TTL) | `cleanupAbandonedUploads()` claims rows via `FOR UPDATE SKIP LOCKED` and sets `status = 'EXPIRED'` | `deleteS3ObjectsBatch()` removes any partial/orphaned object under that `object_key` |
| Browser confirms after 15-minute TTL | `confirmUpload()` checks `intent.expires_at <= Date.now()` | Updates `status = 'EXPIRED'` | `safeDeleteS3Object()` removes any uploaded object |
| Browser confirms before uploading to S3 | `HeadObjectCommand` returns `404`/`NotFound`/`NoSuchKey` | Intent remains `'PENDING'` until confirmed or expired | None |
| Uploaded object fails size, MIME, or SHA-256 check | `confirmUpload()` verification branch | Updates `status = 'FAILED'` | `safeDeleteS3Object()` immediately purges the invalid object |
| Collaboration is cancelled while uploads are pending | `collaborationService.ts:updateCollaborationStatus` (`'Cancelled'`) | Updates `'PENDING'` intents for `collaboration_id` to `'EXPIRED'` | `cleanupS3ObjectsByBucket()` deletes S3 objects for expired intents |
| Stalled multipart upload in S3 | S3 Bucket Lifecycle Rule (`docs/aws-s3-lifecycle.example.json`) | N/A | S3 automatically aborts incomplete multipart uploads after `7` days |
| Admin manual sweep | `POST /api/v1/files/cleanup-abandoned` (`maxRows` 1..500) | Marks expired `'PENDING'` rows `'EXPIRED'` + writes `audit_logs` | `deleteS3ObjectsBatch()` deletes corresponding S3 keys |
