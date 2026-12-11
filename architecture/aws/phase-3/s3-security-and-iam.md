# EduDrishti Phase 3: S3 Security and IAM

> **Database Architecture Note:** Authoritative identity, role/permission, study-group membership, and collaboration participant records live in **Neon PostgreSQL** (no Aurora, RDS, or RDS Proxy). S3 bucket security and IAM least-privilege policies protect the object layer, while Neon PostgreSQL enforces per-document RBAC before any presigned URL is minted.

---

## 1. Least-Privilege IAM Policies (`infrastructure/aws/policies/*.json`)

All Lambda execution roles in [`infrastructure/aws/template.yaml`](../../../infrastructure/aws/template.yaml) and [`infrastructure/aws/backend/api-gateway-lambdas.yaml`](../../../infrastructure/aws/backend/api-gateway-lambdas.yaml) correspond directly to the policy documents under `infrastructure/aws/policies/`. **Zero wildcard `*` resource permissions or managed admin policies (`AdministratorAccess`, `AmazonS3FullAccess`, `AmazonCognitoPowerUser`) are granted anywhere** — the only `*` suffixes are scoped CloudWatch log-stream paths (`/aws/lambda/<function-name>:log-stream:*`) and S3 key prefixes inside `<DOCUMENTS_BUCKET_NAME>`.

| Policy File | Lambda Role / Target | Allowed Actions | Exact Resource / Condition Scope | S3 Access? |
| :--- | :--- | :--- | :--- | :--- |
| [`academics-vault-iam.json`](../../../infrastructure/aws/policies/academics-vault-iam.json) | `AcademicsVaultRole` (`edudrishti-<APP_ENV>-academics-vault`) | `logs:CreateLogStream`, `logs:PutLogEvents`; `s3:ListBucket`; `s3:PutObject`, `s3:GetObject`, `s3:HeadObject`, `s3:DeleteObject`, `s3:AbortMultipartUpload`; optional `secretsmanager:GetSecretValue`, `kms:Decrypt` | Logs: specific function log group; `s3:ListBucket` on `arn:aws:s3:::<DOCUMENTS_BUCKET_NAME>` conditioned by `StringLike` `s3:prefix` (`pyqs/*`, `study-resources/*`, `notes-pool/*`, `group-attachments/*`, `collaborations/*`); object actions on those exact 5 prefix ARNs; optional Neon secret & KMS key ARNs | **Yes (5 prefixes only)** |
| [`auth-identity-iam.json`](../../../infrastructure/aws/policies/auth-identity-iam.json) | `AuthIdentityRole` (`edudrishti-<APP_ENV>-auth-identity`) | `logs:CreateLogStream`, `logs:PutLogEvents`; `cognito-idp:AdminCreateUser`, `AdminAddUserToGroup`, `AdminRemoveUserFromGroup`, `AdminEnableUser`, `AdminDisableUser`, `AdminGetUser`, `AdminUpdateUserAttributes`; optional `secretsmanager:GetSecretValue`, `kms:Decrypt` | Logs: specific function log group; Cognito actions scoped strictly to `arn:aws:cognito-idp:us-east-1:<AWS_ACCOUNT_ID>:userpool/us-east-1_blt6qzv6M`; optional Neon secret & KMS key ARNs | **No** |
| [`groups-collab-iam.json`](../../../infrastructure/aws/policies/groups-collab-iam.json) | `GroupsCollabRole` (`edudrishti-<APP_ENV>-groups-collab`) | `logs:CreateLogStream`, `logs:PutLogEvents`; optional `secretsmanager:GetSecretValue`, `kms:Decrypt` | Logs: specific function log group; optional Neon secret & KMS key ARNs | **No** |
| [`peer-matching-api-iam.json`](../../../infrastructure/aws/policies/peer-matching-api-iam.json) | `PeerMatchingApiRole` (`edudrishti-<APP_ENV>-peer-matching-api`) | `logs:CreateLogStream`, `logs:PutLogEvents`; optional `secretsmanager:GetSecretValue`, `kms:Decrypt` | Logs: specific function log group; optional Neon secret & KMS key ARNs | **No** |
| [`database-secrets-iam.json`](../../../infrastructure/aws/policies/database-secrets-iam.json) | Shared Secrets Manager + KMS policy template (`HasDatabaseSecretArn`, `HasKmsKeyArn`) | `secretsmanager:GetSecretValue`; `kms:Decrypt` | Exact `arn:aws:secretsmanager:us-east-1:<AWS_ACCOUNT_ID>:secret:edudrishti/<APP_ENV>/neon-database-url-<SECRET_ID>` and `arn:aws:kms:us-east-1:<AWS_ACCOUNT_ID>:key/<KMS_KEY_ID>` | **No** |
| [`frontend-oac-bucket-policy.json`](../../../infrastructure/aws/policies/frontend-oac-bucket-policy.json) | `FrontendBucketPolicy` (S3 Bucket Policy for `FrontendBucket`) | `s3:GetObject` (Principal: `cloudfront.amazonaws.com`) | `arn:aws:s3:::<FRONTEND_BUCKET_NAME>/*` conditioned by `StringEquals: AWS:SourceArn` matching `arn:aws:cloudfront::<AWS_ACCOUNT_ID>:distribution/<CLOUDFRONT_DISTRIBUTION_ID>` | **Read-only via CloudFront OAC** |

### 1.1 Exact S3 ARN Prefix Scoping (`academics-vault-iam.json`)

In `AcademicsVaultRole` (`infrastructure/aws/template.yaml` & `infrastructure/aws/policies/academics-vault-iam.json`), S3 permissions are split into two statements:
1. **`ListEduDrishtiDocumentPrefixesOnly`:** `s3:ListBucket` on `arn:aws:s3:::<DOCUMENTS_BUCKET_NAME>` with `Condition.StringLike["s3:prefix"]` restricted to `["pyqs/*", "study-resources/*", "notes-pool/*", "group-attachments/*", "collaborations/*"]`.
2. **`ObjectActionsInVaultPrefixesOnly`:** `s3:PutObject`, `s3:GetObject`, `s3:HeadObject`, `s3:DeleteObject`, `s3:AbortMultipartUpload` restricted to:
   - `arn:aws:s3:::<DOCUMENTS_BUCKET_NAME>/pyqs/*`
   - `arn:aws:s3:::<DOCUMENTS_BUCKET_NAME>/study-resources/*`
   - `arn:aws:s3:::<DOCUMENTS_BUCKET_NAME>/notes-pool/*`
   - `arn:aws:s3:::<DOCUMENTS_BUCKET_NAME>/group-attachments/*`
   - `arn:aws:s3:::<DOCUMENTS_BUCKET_NAME>/collaborations/*`

No bucket-level `s3:*`, no `s3:DeleteBucket`, no `s3:PutBucketPolicy`, and no root-level object access (`arn:aws:s3:::<DOCUMENTS_BUCKET_NAME>/*`) exist.

### 1.2 Runtime Credential Detection (`hasAwsCredentials` in `s3Service.ts`)

`hasAwsCredentials()` in [`backend/src/services/s3Service.ts`](../../../backend/src/services/s3Service.ts) recognizes IAM execution role environments (`AWS_EXECUTION_ENV`, `AWS_CONTAINER_CREDENTIALS_RELATIVE_URI`, `AWS_CONTAINER_CREDENTIALS_FULL_URI`, `AWS_WEB_IDENTITY_TOKEN_FILE`, `ECS_CONTAINER_METADATA_URI`, `ECS_CONTAINER_METADATA_URI_V4`) as well as non-placeholder static keys (`isRealEnvValue()` rejects `replace-with-*` placeholders). In AWS Lambda, `@aws-sdk/client-s3` uses ephemeral STS credentials from `AcademicsVaultRole` automatically with zero static IAM keys in environment variables.

---

## 2. Bucket Hardening: `BLOCK_PUBLIC_ACCESS` & `BucketOwnerEnforced`

- **Block Public Access (`PublicAccessBlockConfiguration`):**
  - `BlockPublicAcls: true`
  - `IgnorePublicAcls: true`
  - `BlockPublicPolicy: true`
  - `RestrictPublicBuckets: true`
  Configured in CloudFormation on `FrontendBucket` (`infrastructure/aws/template.yaml`, `infrastructure/aws/frontend/s3-cloudfront.yaml`) and required on the pre-existing private documents vault bucket (`edudrishti-dev-documents-267191325747-us-east-1-an` / `edudrishti-prod-documents`).
- **Object Ownership (`OwnershipControls`):**
  - `ObjectOwnership: BucketOwnerEnforced` disables S3 ACLs completely so bucket policies and IAM policies are the sole access-control mechanism.
- **Encryption Enforcement:**
  - `FrontendBucket` enforces `SSEAlgorithm: AES256`.
  - `s3Service.ts:createPresignedUploadUrl` binds `ServerSideEncryption: 'AES256'` into every presigned `PUT` URL (`x-amz-server-side-encryption: AES256`).

---

## 3. CORS Configuration (S3, API Gateway & Express)

Three coordinated CORS layers govern browser requests:

1. **S3 Bucket CORS (`docs/aws-s3-cors.example.json`):**
   - `AllowedMethods`: `["PUT", "GET", "HEAD"]` (supports browser XHR presigned `PUT` and direct download `GET`/`HEAD`; disallows `DELETE` or `POST` from browsers).
   - `AllowedHeaders`: `["*"]` in the dev template (for production, narrow to `Content-Type`, `x-amz-server-side-encryption`, `x-amz-checksum-sha256`, `Content-Length`).
   - `AllowedOrigins`: `http://localhost:5173`, `http://localhost:4173`, and the deployed frontend origin (replacing `https://<your-vercel-app>.vercel.app` with the CloudFront/custom domain in production).
   - `ExposeHeaders`: `["ETag", "x-amz-checksum-sha256"]`.
   - `MaxAgeSeconds`: `3600`.
2. **API Gateway HTTP API CORS (`EduDrishtiHttpApi` in `infrastructure/aws/template.yaml`):**
   - `AllowOrigins`: `!Ref AllowedOrigins` (default `http://localhost:5173,http://localhost:4173`; parameterized via `development.json` / `production.json`).
   - `AllowMethods`: `GET`, `POST`, `PUT`, `PATCH`, `DELETE`, `OPTIONS`.
   - `AllowHeaders`: `Authorization`, `Content-Type`.
   - `MaxAge`: `3600`.
3. **Express Backend CORS (`backend/src/app.ts` & `backend/src/config/env.ts`):**
   - Validates normalized `Origin` headers against `env.ALLOWED_ORIGINS` (`FRONTEND_ORIGIN`, `ALLOWED_ORIGINS`, `ALLOWED_ORIGIN`, plus local Vite origins), sets `credentials: true`, and restricts `allowedHeaders` to `['Content-Type', 'Authorization']`.

---

## 4. MIME Type, Extension & Size Validation

Validation is enforced on the frontend (`src/services/apiClient.ts`), on presign (`s3Service.ts` + `validators/files.ts`), and again against S3's actual `HeadObjectCommand` metadata during `confirmUpload` (`filesService.ts`):

- **Size Cap (`MAX_FILE_SIZE_BYTES`):** `25 * 1024 * 1024` (`26,214,400` bytes / `25 MB`). Both `validateFileUploadConstraints` (`s3Service.ts`) and `requestUploadUrlSchema` (`validators/files.ts`) require `1 <= fileSizeBytes <= 26214400`, and `confirmUpload` checks `0 < head.contentLength <= MAX_FILE_SIZE_BYTES`.
- **Category MIME Allowlists (`s3Service.ts`):**
  - `PYQ_ALLOWED_MIME_TYPES` (`pyqs`): `application/pdf` only.
  - `GENERAL_ALLOWED_MIME_TYPES` (`study-resources`, `notes-pool`, `group-attachments`, `collaborations`):
    - `application/pdf` (`.pdf`)
    - `application/msword` (`.doc`)
    - `application/vnd.openxmlformats-officedocument.wordprocessingml.document` (`.docx`)
    - `application/vnd.ms-powerpoint` (`.ppt`)
    - `application/vnd.openxmlformats-officedocument.presentationml.presentation` (`.pptx`)
    - `text/plain` (`.txt`)
    - `image/png` (`.png`)
    - `image/jpeg` (`.jpg`, `.jpeg`)
- **Extension-to-MIME Consistency (`validateFileExtensionAndMime` in `s3Service.ts`):**
  - Uses `path.posix.extname(safeName).toLowerCase()` and `EXTENSION_MIME_MAP` to reject disguised files (e.g., `.exe` or `.html` claimed as `application/pdf`, or `.png` claimed as `application/pdf`) with `400 EXTENSION_MIME_MISMATCH`.
  - `normalizeMimeType` strips `; charset=...` parameters before comparison.
- **Post-Upload `HeadObjectCommand` Verification (`filesService.ts:confirmUpload`):**
  - Re-checks `head.contentLength`, `head.contentType` against category allowlist and `intent.expected_mime_type`, and optional SHA-256 checksum (`head.checksumSha256`). Any mismatch immediately deletes the S3 object (`safeDeleteS3Object`) and marks the intent `'FAILED'`.

---

## 5. Path Traversal & Object Key Injection Defense

`backend/src/services/s3Service.ts` defends against path traversal and key overwriting at three layers:

1. **`assertSafeFileName(fileName)`:** Trims input, rejects empty filenames, and rejects any null byte, forward slash, backslash, or `..` sequence (`/\0|[\/\\]|\.\./`) with `400 INVALID_FILE_NAME`.
2. **`sanitizeFileName(fileName)`:** Strips any remaining characters outside `[a-zA-Z0-9._-]`, collapses repeated underscores, strips leading dots/underscores/hyphens (`^[._-]+`), caps length at `120` chars, and defaults to `'document.pdf'`. Used for both S3 key leaves and `ResponseContentDisposition` headers in `createPresignedDownloadUrl`.
3. **Server-Controlled Key Generation (`buildObjectKey`):**
   - `createPresignedUploadUrl` **ignores any client-supplied `objectKey`** and always generates `<prefix>/<scopedSegment>/<randomUUID()>-<safeName>`.
   - `groupId`, `collaborationId`, `academicYear`, and `branch` path segments are independently stripped via strict alphanumeric allowlists (`[^a-zA-Z0-9_-]+`) and length-capped.

---

## 6. Participant RBAC for `collaborations/`

Objects under `collaborations/<collaborationId>/<uuid>-<safeName>` (`category = 'COLLAB_FILE'`, `access_scope = 'COLLABORATION_ONLY'`, `visibility = 'COLLABORATION_ONLY'`) enforce strict participant-only authorization in [`backend/src/services/filesService.ts`](../../../backend/src/services/filesService.ts) and [`backend/src/services/collaborationService.ts`](../../../backend/src/services/collaborationService.ts):

| Operation | Function / Endpoint | Participant Rule | Status Rule |
| :--- | :--- | :--- | :--- |
| Request Upload URL | `POST /api/v1/files/upload-url` (`filesService.requestUploadUrl` -> `assertCollaborationAccess`) | `actor.id` must equal `peer_collaborations.requester_id` or `candidate_id` (`403 COLLABORATION_PARTICIPANT_REQUIRED`) | `peer_collaborations.status` must be `'Active'` or `'Paused'` (`409 COLLABORATION_NOT_ACTIVE` for `'Completed'`/`'Cancelled'`) |
| Confirm Upload | `POST /api/v1/files/confirm-upload` (`filesService.confirmUpload`) | `intent.uploaded_by === actor.id` (or `SUPER_ADMIN`) **and** `assertCollaborationAccess` participant check | `peer_collaborations.status` must still be `'Active'` or `'Paused'` |
| List Files | `GET /api/v1/files?category=collaborations&collaborationId=...` (`filesService.listFiles`) & `collaborationService.listCollaborationFiles` | Verified via `assertCollaborationAccess` and SQL `EXISTS` on `peer_collaborations` (`requester_id = actor.id OR candidate_id = actor.id`) — applies even to `ADMIN` and `SUPER_ADMIN` | `'Active'`, `'Paused'`, or `'Completed'` (`'Cancelled'` blocked with `403 COLLABORATION_CANCELLED`) |
| Get Metadata / Download URL | `GET /api/v1/files/:id`, `GET /api/v1/files/:id/download` (`assertCanViewFile`) | Must pass `upload_status = 'CONFIRMED'`, `approval_status`, **and** `assertCollaborationAccess` participant check | `'Active'`, `'Paused'`, or `'Completed'` (`'Cancelled'` blocked) |
| Delete Single File | `DELETE /api/v1/files/:id` (`filesService.deleteFileById`) | Either uploader (`uploaded_by === actor.id`), either participant in `peer_collaborations`, or `SUPER_ADMIN` | Any non-missing collaboration |
| Cancel / Delete Collaboration | `collaborationService.updateCollaborationStatus` (`'Cancelled'`), `deleteCollaboration` | Participant (or `SUPER_ADMIN` on `deleteCollaboration`) | Cancelling expires pending intents & deletes pending S3 objects; deleting removes all `COLLAB_FILE` DB rows & S3 objects |
