# EduDrishti Phase 3: S3 Download Workflow

> **Database Architecture Note:** User identity resolution, JWT revocation (`revoked_tokens`), document metadata (`documents`), study group memberships (`group_memberships`), and collaboration participant records (`peer_collaborations`) are queried exclusively against **Neon PostgreSQL** (no Aurora, RDS, or RDS Proxy).

---

## 1. Overview

EduDrishti never proxies file bytes through API Gateway or AWS Lambda on download, and never exposes static S3 object URLs. Instead, every document download executes a two-layer authorization check (API Gateway Cognito JWT Authorizer + Express `requireAuth` and `filesService.assertCanViewFile` against Neon PostgreSQL) before `s3Service.createPresignedDownloadUrl` issues a `300`-second `GetObjectCommand` presigned URL for direct browser-to-S3 retrieval.

---

## 2. Mermaid Diagram #4: Secure S3 Download Workflow

```mermaid
sequenceDiagram
  autonumber
  participant Browser as Browser SPA - apiClient.ts
  participant APIGW as API Gateway HTTP API
  participant Vault as Lambda AcademicsVaultFunction
  participant Neon as Neon PostgreSQL Pool
  participant S3 as Private S3 Vault

  Browser->>APIGW: GET /api/v1/files/:id/download with Bearer JWT
  APIGW->>APIGW: Verify Cognito RS256 JWT signature, iss, exp, audience
  APIGW->>Vault: Invoke AcademicsVaultFunction
  Vault->>Vault: verifyJwtToken RS256 JWKS or local HS256 and time claims
  Vault->>Neon: Check revoked_tokens and load active users role and permissions
  Vault->>Neon: SELECT * FROM documents WHERE id = $1 LIMIT 1

  alt Document not found
    Vault-->>Browser: 404 NotFoundError
  else upload_status is not CONFIRMED
    Vault-->>Browser: 400 UPLOAD_NOT_VERIFIED
  else approval_status REJECTED or PENDING without owner or moderator rights
    Vault-->>Browser: 403 DOCUMENT_REJECTED or DOCUMENT_PENDING_APPROVAL
  else GROUP_FILE non-member or COLLAB_FILE non-participant or Cancelled
    Vault->>Neon: Verify group_memberships or peer_collaborations participant and status
    Vault-->>Browser: 403 GROUP_MEMBERSHIP_REQUIRED or COLLABORATION_PARTICIPANT_REQUIRED
  else All authorization checks pass
    Vault->>S3: Sign GetObjectCommand inline disposition expiresIn 300s
    Vault-->>Browser: 200 OK documentId, downloadUrl, objectKey, expiresInSeconds 300
    Browser->>S3: Direct GET downloadUrl via window.open noopener noreferrer
    S3-->>Browser: 200 OK object decrypted by SSE-S3 AES256
  end
```

---

## 3. Download Authorization & Presigning Pipeline

### 3.1 Endpoints Routing to `filesService.getFileDownloadUrl`

- **Generic files endpoint:** `GET /api/v1/files/:id/download` ([`backend/src/routes/files.ts`](../../../backend/src/routes/files.ts) -> `filesController.getFileDownload` -> `filesService.getFileDownloadUrl`).
- **Category convenience wrappers:** [`backend/src/services/vaultService.ts`](../../../backend/src/services/vaultService.ts) (`getPyqDownloadUrl`, `getResourceDownloadUrl`, `getNotesPoolDownloadUrl`) resolve the backing `document_id` and delegate directly to `filesService.getFileDownloadUrl(actor, documentId)`.
- **Frontend callers:** `apiClient.getFileDownloadUrl(id)` ([`src/services/apiClient.ts`](../../../src/services/apiClient.ts)), `AppContext.tsx:getCollaborationDocumentDownloadUrl`, `getGroupAttachmentAccessUrl`, and `CollaborationDetailModal.tsx:handleDownloadCollabDoc` (`window.open(url, '_blank', 'noopener,noreferrer')`).

### 3.2 Layer 1 & Layer 2 Identity Verification (`auth.ts`)

1. **API Gateway (`EduDrishtiHttpApi` in `infrastructure/aws/template.yaml`):** Validates the `Authorization` bearer token via `CognitoJwtAuthorizer` (`issuer: https://cognito-idp.us-east-1.amazonaws.com/us-east-1_blt6qzv6M`, `audience: 4cef2pvemeh3a2i8dfcibadum9`) before invoking Lambda.
2. **Express `requireAuth` (`backend/src/middleware/auth.ts`):**
   - Verifies JWT signature (`RS256` against Cognito JWKS cached for 10 minutes, or `HS256` `LOCAL_JWT_SECRET` in local dev) and `exp`/`nbf` claims.
   - Queries Neon `revoked_tokens` (`isTokenRevoked`) by `jti:` or `sha256:` key so logged-out tokens are rejected immediately even before Cognito `exp`.
   - Resolves the authoritative `users` row in Neon by `cognito_sub = $1 OR id = $1` (with `LOWER(email)` fallback and `cognito_sub` backfill), rejecting unprovisioned (`403 USER_NOT_PROVISIONED`) or inactive (`403 ACCOUNT_DEACTIVATED`) accounts and loading authoritative `role` and `permissions`.

### 3.3 Document-Level Access Control (`assertCanViewFile` in `filesService.ts`)

`getFileDownloadUrl` fetches the `documents` row (`404` if absent), verifies `doc.object_key` is non-empty, and enforces `assertCanViewFile(doc, actor)` in strict order:

1. **Upload Verification Gate:** Requires `doc.upload_status === 'CONFIRMED'` (rejects `'PENDING_UPLOAD'`, `'EXPIRED'`, or `'FAILED'` with `400 UPLOAD_NOT_VERIFIED`).
2. **Moderation Status Gate (`approval_status`):**
   - `'REJECTED'`: allowed **only** for `SUPER_ADMIN` or an `ADMIN` with matching category permission (`manage_pyqs` for `PYQ`; `manage_resources` for `STUDY_RESOURCE` or `NOTES_POOL`). Others receive `403 DOCUMENT_REJECTED`.
   - `'PENDING'`: allowed **only** for `SUPER_ADMIN`, category-permitted `ADMIN`, or the uploader (`doc.uploaded_by === actor.id`). Others receive `403 DOCUMENT_PENDING_APPROVAL`.
   - `'APPROVED'`: proceeds to scope-specific gates.
3. **Study Group Membership Gate (`category === 'GROUP_FILE'`):**
   - If `doc.group_id` is set and `actor.role === 'STUDENT'`, queries `group_memberships` for `(doc.group_id, actor.id)` (`403 GROUP_MEMBERSHIP_REQUIRED` if not a member).
4. **Collaboration Participant Gate (`category === 'COLLAB_FILE'`):**
   - Invokes `assertCollaborationAccess(actor, doc.collaboration_id, { requireUploadableStatus: false })`.
   - Requires `actor.id` to match either `requester_id` or `candidate_id` in `peer_collaborations` (`403 COLLABORATION_PARTICIPANT_REQUIRED` — enforced uniformly regardless of role, so non-participant admins cannot read private peer collaboration files).
   - Permits `collab.status` in `('Active', 'Paused', 'Completed')` (read-only downloads remain available after completion, matching `CollaborationDetailModal.tsx`), while blocking `'Cancelled'` collaborations (`403 COLLABORATION_CANCELLED`).

### 3.4 Presigned `GET` Generation (`createPresignedDownloadUrl` in `s3Service.ts`)

- Sanitizes `doc.original_filename` via `sanitizeFileName()` for the `Content-Disposition` header (`ResponseContentDisposition: inline; filename="<safeDispositionName>"`).
- Signs `GetObjectCommand` (`Bucket: doc.bucket_name || env.AWS_S3_BUCKET`, `Key: doc.object_key`) with `PRESIGN_EXPIRY_SECONDS = 300`.
- Returns `{ documentId, downloadUrl, objectKey, bucketName, fileName, expiresIn: 300, expiresInSeconds: 300 }`.

---

## 4. Authorized File Listing (`GET /api/v1/files`)

`filesService.ts:listFiles` applies equivalent RBAC and scope filters directly in SQL (`WHERE d.upload_status = 'CONFIRMED'`):
- If `filters.collaborationId` is passed, `assertCollaborationAccess(actor, filters.collaborationId, { requireUploadableStatus: false })` runs upfront.
- **`STUDENT`:** sees only `GROUP_FILE` rows where `EXISTS (SELECT 1 FROM group_memberships ...)` and `COLLAB_FILE` rows where `EXISTS (SELECT 1 FROM peer_collaborations ... status IN ('Active', 'Paused', 'Completed'))`, plus public vault items (`PYQ`, `STUDY_RESOURCE`, `NOTES_POOL`) that are `'APPROVED'` (or `'PENDING'` uploaded by the student in `NOTES_POOL`, `GROUP_FILE`, or `COLLAB_FILE`).
- **`ADMIN`:** sees `'APPROVED'` items, their own uploads, and categories matching `manage_pyqs` / `manage_resources`, while `COLLAB_FILE` rows still require participant membership in `peer_collaborations`.
- **`SUPER_ADMIN`:** sees all non-`COLLAB_FILE` documents, and `COLLAB_FILE` rows only for collaborations in which the user is `requester_id` or `candidate_id`.

---

## 5. Delete Ordering & Consistency Guarantees

EduDrishti uses two distinct delete ordering patterns depending on whether the operation deletes a **single file** or **cascades across a parent entity**:

### 5.1 Single-Document Delete (`DELETE /api/v1/files/:id` -> `filesService.deleteFileById`)

Executes **S3 deletion inside the Neon transaction right before `COMMIT`**:

1. `BEGIN` transaction via `withTransaction()`.
2. `SELECT * FROM documents WHERE id = $1 FOR UPDATE` (`404` if missing).
3. Authorization check:
   - `SUPER_ADMIN`: allowed.
   - Owner (`doc.uploaded_by === actor.id`) on `NOTES_POOL`, `GROUP_FILE`, or `COLLAB_FILE`: allowed.
   - Any participant (`requester_id` or `candidate_id`) in `peer_collaborations` for `COLLAB_FILE`: allowed.
   - Creator (`sg.creator_id === actor.id` or `gm.member_role === 'CREATOR'`) of an `'ACTIVE'` study group for `GROUP_FILE`: allowed.
   - `ADMIN` with `hasCategoryAdminPermission(actor, doc.category)`: allowed.
4. `DELETE FROM documents WHERE id = $1 RETURNING id` (cascading to `pyq_metadata`, `study_resource_metadata`, `notes_pool_items` via `ON DELETE CASCADE`).
5. `writeAuditLog(..., client)` inside the same transaction.
6. `await deleteS3Object({ objectKey: doc.object_key, bucketName: doc.bucket_name || env.AWS_S3_BUCKET })` **before returning from the transaction callback**:
   - If the DB `DELETE` or audit write fails, S3 is never touched.
   - If `deleteS3Object` throws (network/IAM failure), `withTransaction` issues `ROLLBACK`, keeping the Neon `documents` row intact so the user can retry without creating an orphaned S3 object or broken DB reference.

### 5.2 Parent-Entity Cascade Deletes (`deleteCollaboration`, `deleteGroup`)

In [`backend/src/services/collaborationService.ts`](../../../backend/src/services/collaborationService.ts) (`deleteCollaboration`) and [`backend/src/services/groupsService.ts`](../../../backend/src/services/groupsService.ts) (`deleteGroup`):

1. Inside `withTransaction()`, lock the parent row (`FOR UPDATE`), verify authorization, collect all `object_key, bucket_name` pairs from both `documents` and `pending_upload_intents`, delete the `documents` rows and parent row (which cascades `pending_upload_intents` via `ON DELETE CASCADE`), and write `audit_logs`.
2. After transaction `COMMIT`, group keys by `bucket_name` and call `deleteS3ObjectsBatch({ objectKeys, bucketName })` (chunked in batches of `1000` keys) on a best-effort basis, logging structured warnings (`COLLAB_S3_CLEANUP_FAILED` / `GROUP_DELETE_S3_CLEANUP_FAILED`) on error so DB cascade completion is never blocked by a transient S3 batch error.
