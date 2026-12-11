# EduDrishti — REST API v1 Reference (`/api/v1`)

This document specifies the EduDrishti Express + Neon PostgreSQL + Amazon Cognito REST API v1 surface (with optional Phase 3 Amazon S3 private document storage).

- **Local Base URL:** `http://localhost:4000` (API routes mounted at `/api/v1`; root health check also available at `/health`)
- **Production Base URL:** `https://<your-render-service>.onrender.com` (API routes at `/api/v1`)
- **Frontend Config Note:** Set `VITE_API_BASE_URL=http://localhost:4000` (without `/api/v1`); the frontend URL normalizer (`src/config/awsConfig.ts`) also strips any trailing `/api/v1` suffix cleanly.
- **Content-Type:** `application/json` (except optional Phase 3 direct binary `PUT` uploads to Amazon S3 presigned URLs)

---

## 1. Conventions, Authentication & Security Invariants

### 1.1 Standard Response Envelopes

**Success (`2xx`):**
```json
{
  "success": true,
  "data": {},
  "meta": {
    "total": 42,
    "limit": 20,
    "offset": 0
  }
}
```
*(The `meta` object is included on paginated or collection responses when applicable.)*

**Error (`4xx` / `5xx`):**
```json
{
  "success": false,
  "code": "PORTAL_UNAUTHORIZED",
  "error": "Your account role (STUDENT) is not authorized for the super_admin portal.",
  "details": {
    "requiredPortal": "super_admin",
    "actualRole": "STUDENT"
  }
}
```

### 1.2 Authentication Header
Protected endpoints require a Bearer JWT in the `Authorization` header:
```http
Authorization: Bearer <Cognito-RS256-JWT-or-Local-HS256-JWT>
```
The backend verifies:
1. JWT signature (Amazon Cognito JWKS RS256 public key or `LOCAL_JWT_SECRET` HS256).
2. `iss`, `exp`, and `aud`/`client_id` claims.
3. Token is **not** present in the `revoked_tokens` table.
4. Authoritative user row in Neon `users` table exists and has `status = 'ACTIVE'`.

### 1.3 Roles, Portals & Permissions

| Role | Allowed Login Portal | Permissions |
|---|---|---|
| `SUPER_ADMIN` | `super_admin` (`/super-admin/login`) | Full governance (`manage_students`, `manage_admins`, `manage_pyqs`, `manage_resources`, `manage_academics`, `view_audit_logs`) |
| `ADMIN` | `admin` (`/admin/login`) | Scoped subset of: `manage_students`, `manage_pyqs`, `manage_resources`, `manage_academics`, `view_audit_logs` (never `manage_admins`) |
| `STUDENT` | `student` (`/login`) | Self-service profile, academic browsing, PYQ/resource/notes viewing, groups, peer tutoring, matching, notifications |

### 1.4 Common Error Codes

| HTTP | `code` | Meaning |
|---|---|---|
| `400` | `VALIDATION_ERROR` | Invalid request body, params, query, missing `groupId` for `group-attachments`, failed `HeadObject` verification, or invalid capacity shrink (`maxMembers` below active member count) |
| `400` | `UNSUPPORTED_FILE_TYPE` / `FILE_TOO_LARGE` | Disallowed MIME type for the file category or file exceeds `25 MB` (`26,214,400` bytes) |
| `400` | `UPLOAD_NOT_FOUND` / `S3_OBJECT_NOT_FOUND` / `UPLOAD_NOT_VERIFIED` | Pending upload intent expired/missing, S3 object not uploaded prior to confirm, or document `upload_status !== 'CONFIRMED'` |
| `400` | `CREATOR_CANNOT_LEAVE` | Group creator cannot leave an active group while other active members remain |
| `401` | `UNAUTHENTICATED` / `TOKEN_REVOKED` | Missing, expired, malformed, or revoked JWT |
| `403` | `PUBLIC_REGISTRATION_DISABLED` | Self-signup endpoints are permanently disabled |
| `403` | `PORTAL_UNAUTHORIZED` | Account role does not match the requested `portal` |
| `403` | `ACCOUNT_DEACTIVATED` | User account `status` is `INACTIVE` |
| `403` | `RBAC_PERMISSION_DENIED` | Missing required role or `AdminPermission` |
| `403` | `GROUP_MEMBERSHIP_REQUIRED` | Non-member student attempted to list, upload, inspect, or download private `group-attachments/` |
| `403` | `DOCUMENT_REJECTED` | Document `approvalStatus` is `REJECTED` and cannot be downloaded |
| `403` | `ROLE_ELEVATION_FORBIDDEN` | User attempted to mutate restricted fields (`role`, `permissions`, `status`, `branch`, `semester`, `memberId`) |
| `403` | `RESTRICTED_GROUP_JOIN_REQUEST_REQUIRED` | Direct `/join` attempted on a `RESTRICTED` study group; client must submit a `/join-requests` request instead |
| `404` | `NOT_FOUND` | Resource ID does not exist |
| `409` | `DUPLICATE_RESOURCE` / `CONFLICT` | Duplicate email/memberId, duplicate subject code/name within `(branchId, semesterNumber)`, or duplicate group membership/pending request |
| `409` | `INVALID_STATUS_TRANSITION` | Attempting to approve/reject a join request that is no longer `PENDING` |
| `409` | `LAST_SUPER_ADMIN_PROTECTED` | Attempt to deactivate or demote the last active `SUPER_ADMIN` |
| `503` | `DATABASE_UNAVAILABLE` | Neon PostgreSQL connectivity check failed |
| `503` | `S3_NOT_CONFIGURED` | Optional Phase 3 AWS S3 credentials/bucket are not configured |

---

## 2. Health

### `GET /api/v1/health` (and `GET /health`)
Unauthenticated readiness & database health check (used by Render `healthCheckPath: /api/v1/health`).

- **Auth:** Public
- **Response (`200 OK`):**
```json
{
  "success": true,
  "data": {
    "status": "ok",
    "service": "edudrishti-backend",
    "database": "connected",
    "dbLatencyMs": 12,
    "s3Configured": false,
    "s3Bucket": "edudrishti-dev-documents",
    "cognitoPoolId": "us-east-1_XXXXXXXXX"
  }
}
```
- **Degraded (`503 Service Unavailable`):** Returns `{ "success": false, "code": "DATABASE_UNAVAILABLE", "error": "...", "details": { "status": "degraded", "database": "disconnected", ... } }` if the Neon `SELECT 1` health check fails.

---

## 3. Auth & Current User (`/api/v1/auth`, `/api/v1/users/me`)

### `POST /api/v1/auth/register`, `POST /api/v1/auth/signup`, `POST /api/v1/register`, `POST /api/v1/signup`
Explicitly blocked in all environments.

- **Auth:** Public
- **Response (`403 Forbidden`):**
```json
{
  "success": false,
  "code": "PUBLIC_REGISTRATION_DISABLED",
  "error": "Public self-registration is disabled. Contact your institution administrator."
}
```

### `POST /api/v1/auth/local-login`
Portal-enforced credential login (for Neon PostgreSQL-backed accounts).

- **Auth:** Public
- **Body:**
```json
{
  "portal": "student",
  "identifier": "student@college.edu",
  "password": "TemporaryOrUserPassword"
}
```
*(Note: `identifier` accepts email or `memberId` such as `ED2026CSE001`.)*
- **Response (`200 OK` — Authenticated):**
```json
{
  "success": true,
  "data": {
    "status": "AUTHENTICATED",
    "token": "<jwt>",
    "expiresAt": 1765414800000,
    "user": { "id": "...", "name": "...", "email": "...", "role": "STUDENT", "status": "ACTIVE" }
  }
}
```
- **Response (`200 OK` — First Login Password Change Required):**
```json
{
  "success": true,
  "data": {
    "status": "NEW_PASSWORD_REQUIRED",
    "challengeName": "NEW_PASSWORD_REQUIRED",
    "challengeToken": "<single-use-challenge-jwt>",
    "username": "student@college.edu"
  }
}
```
- **Errors:** `401 INVALID_CREDENTIALS`, `403 ACCOUNT_DEACTIVATED`, `403 PORTAL_UNAUTHORIZED`.

### `POST /api/v1/auth/complete-new-password`
Completes `NEW_PASSWORD_REQUIRED` on first login and issues a session JWT.

- **Auth:** Public (requires valid `challengeToken`)
- **Body:**
```json
{
  "challengeToken": "<single-use-challenge-jwt>",
  "newPassword": "NewStrongPassword!9",
  "portal": "student"
}
```
- **Password Policy:** Minimum 8 characters, at least 1 uppercase, 1 lowercase, 1 digit.
- **Response (`200 OK`):** Same authenticated payload as `local-login`.

### `POST /api/v1/auth/change-password`
Changes password for the currently signed-in user.

- **Auth:** Any `ACTIVE` user
- **Body:** `{ "oldPassword": "...", "newPassword": "..." }`
- **Response (`200 OK`):** `{ "success": true, "data": { "changed": true } }`

### `POST /api/v1/auth/logout`
Revokes the active JWT in `revoked_tokens` and records an auth audit entry.

- **Auth:** Any `ACTIVE` user
- **Response (`200 OK`):** `{ "success": true, "data": { "loggedOut": true } }`

### `GET /api/v1/auth/me` & `GET /api/v1/users/me`
Verifies token, updates `last_login_at`, enforces optional `?portal=` check, and returns the authoritative user record from Neon. Both `/api/v1/auth/me` and `/api/v1/users/me` route to the same authenticated handler.

- **Auth:** Any `ACTIVE` user
- **Query Params:** `portal` (optional: `super_admin` | `admin` | `student`)
- **Response (`200 OK`):** `{ "success": true, "data": { "user": { ... } } }`
- **Errors:** `403 PORTAL_UNAUTHORIZED` if user's role does not match `portal`; `403 ACCOUNT_DEACTIVATED` if `status !== 'ACTIVE'`.

### `PATCH /api/v1/auth/profile` & `PUT /api/v1/auth/profile`
Self-service profile update for the signed-in user.

- **Auth:** Any `ACTIVE` user
- **Allowed Body Fields:** `bio`, `studyMode` (`Online` | `In-Person` | `Hybrid`), `availabilitySlots` (`string[]`), `subjects` (`string[]`), `skills` (`string[]`), `studyPreferences` (`string[]`), `isTutor` (`boolean`), `notificationsEnabled` (`boolean`), `emailDigestEnabled` (`boolean`).
- **Restricted Fields (`403 ROLE_ELEVATION_FORBIDDEN`):** `role`, `permissions`, `status`, `branch`, `semester`, `academicYear`, `memberId`, `studentId`, `adminId`, `userId`, `email`, `passwordHash`, `mustChangePassword`, `cognitoSub`.
- **Response (`200 OK`):** `{ "success": true, "data": { "user": { ... } } }`

---

## 4. Users, Admin Governance & Dashboards

### `GET /api/v1/admin/students`
Lists students with optional filtering.

- **Auth:** `SUPER_ADMIN` or `ADMIN` with `manage_students`
- **Query Params:** `branch`, `semester`, `status` (`ACTIVE` | `INACTIVE`), `search`
- **Response (`200 OK`):** `{ "success": true, "data": { "students": [ ... ] } }`

### `POST /api/v1/admin/students`
Provisions a new `STUDENT` account (optionally syncing to Amazon Cognito when `COGNITO_PROVISIONING_ENABLED=true`).

- **Auth:** `SUPER_ADMIN` or `ADMIN` with `manage_students`
- **Body:**
```json
{
  "name": "Aarav Sharma",
  "email": "aarav.sharma@college.edu",
  "memberId": "ED2026CSE101",
  "branch": "CSE",
  "semester": 4,
  "academicYear": "2025-26",
  "status": "ACTIVE",
  "tempPassword": "OptionalTempPass!9"
}
```
- **Security Rule:** Rejects any attempt to specify `role: "ADMIN"` or `"SUPER_ADMIN"` (`403`).
- **Response (`201 Created`):** `{ "success": true, "data": { "student": { ... }, "inviteSent": false, "message": "..." } }`

### `PATCH /api/v1/admin/students/:userId`
Updates student metadata (`name`, `branch`, `semester`, `academicYear`, `status`).

- **Auth:** `SUPER_ADMIN` or `ADMIN` with `manage_students`
- **Response (`200 OK`):** `{ "success": true, "data": { "student": { ... } } }`

### `GET /api/v1/admin/admins`
Lists all `ADMIN` and `SUPER_ADMIN` accounts.

- **Auth:** Strictly `SUPER_ADMIN` (`manage_admins`)
- **Response (`200 OK`):** `{ "success": true, "data": { "admins": [ ... ] } }`

### `POST /api/v1/admin/admins`
Creates a Portal Administrator (`ADMIN`) or `SUPER_ADMIN`.

- **Auth:** Strictly `SUPER_ADMIN`
- **Body:**
```json
{
  "name": "Academic Coordinator",
  "email": "coord@college.edu",
  "memberId": "ADM-2026-002",
  "role": "ADMIN",
  "permissions": ["manage_students", "manage_pyqs", "manage_resources", "manage_academics"],
  "status": "ACTIVE"
}
```
- **Response (`201 Created`):** `{ "success": true, "data": { "admin": { ... } } }`

### `PATCH /api/v1/admin/admins/:userId`
Updates an admin's `role`, `permissions`, `name`, or `status`.

- **Auth:** Strictly `SUPER_ADMIN`
- **Last-Super-Admin Protection (`409 LAST_SUPER_ADMIN_PROTECTED`):** Rejects deactivating or demoting the only remaining `ACTIVE` `SUPER_ADMIN`.
- **Response (`200 OK`):** `{ "success": true, "data": { "admin": { ... } } }`

### `GET /api/v1/admin/audit-logs`
Returns reverse-chronological operational and security audit logs.

- **Auth:** `SUPER_ADMIN` or `ADMIN` with `view_audit_logs`
- **Query Params:** `category`, `limit` (default `50`)
- **Response (`200 OK`):** `{ "success": true, "data": { "logs": [ ... ] } }`

### `GET /api/v1/dashboard/admin`
Aggregates platform metrics (total/active students, admins, branches, subjects, PYQs, resources, groups, recent activity).

- **Auth:** `SUPER_ADMIN` or `ADMIN`
- **Response (`200 OK`):** `{ "success": true, "data": { "counts": { ... }, "recentPyqs": [], "recentResources": [], "recentAuditLogs": [] } }`

### `GET /api/v1/dashboard/student`
Returns personalized dashboard summary scoped to the authenticated student's `branch` and `semester`.

- **Auth:** Any `ACTIVE` user
- **Response (`200 OK`):** `{ "success": true, "data": { "subjects": [], "recentPyqs": [], "recentResources": [], "groups": [], "unreadNotifications": 0 } }`

---

## 5. Academics (`/api/v1/academics`)

### Academic Years
| Method | Endpoint | Auth | Purpose |
|---|---|---|---|
| `GET` | `/api/v1/academics/years` | Any `ACTIVE` user | List academic years (`2024-25`, `2025-26`, etc.) |
| `POST` | `/api/v1/academics/years` | `SUPER_ADMIN` or `ADMIN` (`manage_academics`) | Create academic year (`{ label, isCurrent, isActive }`) |
| `PATCH` | `/api/v1/academics/years/:id` | `SUPER_ADMIN` or `ADMIN` (`manage_academics`) | Update academic year or toggle `isCurrent` / `isActive` |
| `DELETE` | `/api/v1/academics/years/:id` | `SUPER_ADMIN` or `ADMIN` (`manage_academics`) | Delete academic year |

### Branches
| Method | Endpoint | Auth | Purpose |
|---|---|---|---|
| `GET` | `/api/v1/academics/branches` | Any `ACTIVE` user | List engineering/academic branches (`CSE`, `AI & ML`, `ECE`, `IT`, `Data Science`, `Mechanical`) |
| `POST` | `/api/v1/academics/branches` | `SUPER_ADMIN` or `ADMIN` (`manage_academics`) | Create branch (`{ code, name, departmentHead?, isActive? }`) |
| `PATCH` | `/api/v1/academics/branches/:id` | `SUPER_ADMIN` or `ADMIN` (`manage_academics`) | Update branch metadata or active state |
| `DELETE` | `/api/v1/academics/branches/:id` | `SUPER_ADMIN` or `ADMIN` (`manage_academics`) | Delete branch |

### Semesters
| Method | Endpoint | Auth | Purpose |
|---|---|---|---|
| `GET` | `/api/v1/academics/semesters` | Any `ACTIVE` user | List semesters (`1`–`8`) |
| `POST` | `/api/v1/academics/semesters` | `SUPER_ADMIN` or `ADMIN` (`manage_academics`) | Create semester (`{ number, label, academicYear, isAvailable? }`) |
| `PATCH` | `/api/v1/academics/semesters/:id` | `SUPER_ADMIN` or `ADMIN` (`manage_academics`) | Update semester availability or label |
| `DELETE` | `/api/v1/academics/semesters/:id` | `SUPER_ADMIN` or `ADMIN` (`manage_academics`) | Delete semester |

---

## 6. Subjects (`/api/v1/subjects` & `/api/v1/academics/subjects`)

Both `/api/v1/subjects` and `/api/v1/academics/subjects` expose the same RBAC-enforced subject management handlers.

| Method | Endpoint | Auth | Purpose |
|---|---|---|---|
| `GET` | `/api/v1/subjects`<br>`/api/v1/academics/subjects` | Any `ACTIVE` user | List/filter subjects (`?branchId=&semesterNumber=&search=`) |
| `GET` | `/api/v1/subjects/:id`<br>`/api/v1/academics/subjects/:id` | Any `ACTIVE` user | Fetch single subject details + linked PYQ/resource counts |
| `POST` | `/api/v1/subjects`<br>`/api/v1/academics/subjects` | `SUPER_ADMIN` or `ADMIN` (`manage_academics`) | Create subject (`{ code, name, branchId, semesterId?, semesterNumber, credits?, description? }`) |
| `PUT` / `PATCH` | `/api/v1/subjects/:id`<br>`/api/v1/academics/subjects/:id` | `SUPER_ADMIN` or `ADMIN` (`manage_academics`) | Update subject inside a transaction (`409 DUPLICATE_RESOURCE` on scoped collision) |
| `DELETE` | `/api/v1/subjects/:id`<br>`/api/v1/academics/subjects/:id` | `SUPER_ADMIN` or `ADMIN` (`manage_academics`) | Delete subject |

**Subject Uniqueness & DTO Shape:**
- **Branch + Semester Scoped Uniqueness:** Subject `code` and `name` are unique case-insensitively **within** `(branchId, semesterNumber)` (`idx_subjects_branch_sem_code_lower` and `idx_subjects_branch_sem_name_lower`). Duplicate `code` or `name` in the same branch and semester returns `409 DUPLICATE_RESOURCE`, while the same subject code (e.g. `CS101` or `MA201`) is allowed across different branches or semesters.
- **DTO Fields:** `id`, `code`, `name`, `branchId`, `branchCode`, `branchName`, `semesterId`, `semesterNumber`, `credits`, `description`, `pyqCount`, `resourceCount`, `createdAt`, `updatedAt`.

---

## 7. Study Groups & Join Requests (`/api/v1/groups` & `/api/v1/study-groups`)

Both `/api/v1/groups` and `/api/v1/study-groups` expose identical endpoints.

### Group Properties & Enums
- **`joinPolicy`:** `OPEN` (default — any active user can join directly via `POST /:groupId/join`) | `RESTRICTED` (direct `/join` returns `403 RESTRICTED_GROUP_JOIN_REQUEST_REQUIRED`; users must submit a request via `POST /:groupId/join-requests`).
- **`status`:** `ACTIVE` (default) | `ARCHIVED` (read-only/archived; joining or submitting new join requests is blocked).
- **`membershipRole`:** `CREATOR` (assigned automatically to group creator in `group_memberships`) | `MEMBER` (assigned when joining or when a join request is approved).

### Endpoints
| Method | Endpoint | Auth | Purpose |
|---|---|---|---|
| `GET` | `/api/v1/groups`<br>`/api/v1/study-groups` | Any `ACTIVE` user | List/filter groups (`?scope=all\|created\|joined\|my`, `?status=ACTIVE\|ARCHIVED`, `?joinPolicy=OPEN\|RESTRICTED`, `?branch=`, `?semester=`, `?subject=`, `?studyMode=`, `?search=`) |
| `GET` | `/api/v1/groups/created`<br>`/api/v1/study-groups/created` | Any `ACTIVE` user | List groups created by the authenticated user |
| `GET` | `/api/v1/groups/joined` & `/my`<br>`/api/v1/study-groups/joined` & `/my` | Any `ACTIVE` user | List groups where the authenticated user has an `ACTIVE` membership |
| `GET` | `/api/v1/groups/:groupId`<br>`/api/v1/study-groups/:groupId` | Any `ACTIVE` user | Get group details including `members` array (`id`, `userId`, `name`, `memberId`, `email`, `avatarInitials`, `branch`, `semester`, `membershipRole`, `membershipStatus`, `joinedAt`) and `joinRequests` |
| `GET` | `/api/v1/groups/:groupId/members` & `/memberships`<br>`/api/v1/study-groups/:groupId/members` & `/memberships` | Any `ACTIVE` user | List active/historical memberships for the group |
| `POST` | `/api/v1/groups`<br>`/api/v1/study-groups` | Any `ACTIVE` user | Create group (`{ name, subject, subjectId?, branch?, semester?, description?, schedule?, studyMode?, locationOrLink?, maxMembers?, joinPolicy?, tags?, nextSession? }`) — creator added to `group_memberships` with role `CREATOR` |
| `PUT` / `PATCH` | `/api/v1/groups/:groupId`<br>`/api/v1/study-groups/:groupId` | Group creator or `ADMIN`/`SUPER_ADMIN` | Update group details, `joinPolicy`, `status`, or `maxMembers` (`400 VALIDATION_ERROR` if `maxMembers` < current active member count) |
| `POST` | `/api/v1/groups/:groupId/archive`<br>`/api/v1/study-groups/:groupId/archive` | Group creator or `ADMIN`/`SUPER_ADMIN` | Archive group (`status -> "ARCHIVED"`) |
| `DELETE` | `/api/v1/groups/:groupId`<br>`/api/v1/study-groups/:groupId` | Group creator or `ADMIN`/`SUPER_ADMIN` | Hard delete group, or archive when `?archive=true` |
| `POST` | `/api/v1/groups/:groupId/join`<br>`/api/v1/study-groups/:groupId/join` | Any `ACTIVE` user | Direct join for `ACTIVE` + `OPEN` groups (transactional `SELECT ... FOR UPDATE` capacity lock; rejects `RESTRICTED` with `403 RESTRICTED_GROUP_JOIN_REQUEST_REQUIRED`) |
| `POST` | `/api/v1/groups/:groupId/leave`<br>`/api/v1/study-groups/:groupId/leave` | Any `ACTIVE` user | Leave group (`400 CREATOR_CANNOT_LEAVE` if creator attempts to leave while other active members remain) |
| `GET` | `/api/v1/groups/:groupId/join-requests`<br>`/api/v1/study-groups/:groupId/join-requests` | Group creator or `ADMIN`/`SUPER_ADMIN` | List pending/reviewed join requests for group |
| `POST` | `/api/v1/groups/:groupId/join-requests`<br>`/api/v1/study-groups/:groupId/join-requests` | Any `ACTIVE` user | Submit join request (`{ message? }`) for an `ACTIVE` group (`409` if already a member or `PENDING` request exists) |
| `PUT` / `PATCH` | `/api/v1/groups/:groupId/join-requests/:requestId`<br>`/api/v1/study-groups/:groupId/join-requests/:requestId` | Group creator or `ADMIN`/`SUPER_ADMIN` | Approve or reject a `PENDING` request (`{ status: "APPROVED" \| "REJECTED" }`); locks request & group `FOR UPDATE`, rejects non-`PENDING` transitions (`409 INVALID_STATUS_TRANSITION`), verifies `ACTIVE` status & `maxMembers` capacity, and adds `MEMBER` row + notification |

---

## 8. Peer Learning & Matching (`/api/v1/tutors`, `/api/v1/matching`)

### Peer Tutoring Profiles & Requests
| Method | Endpoint | Auth | Purpose |
|---|---|---|---|
| `GET` | `/api/v1/tutors` | Any `ACTIVE` user | List available peer tutors (`?subject=&branch=&available=true`) and caller's tutoring requests |
| `POST` | `/api/v1/tutors` | Any `ACTIVE` user | Create or update caller's `peer_learning_profiles` record (`{ subjects, expertise, availability, hourlyNote, isAvailable }`) |
| `GET` | `/api/v1/tutors/requests` | Any `ACTIVE` user | List incoming (as tutor) and outgoing (as student) tutoring requests |
| `POST` | `/api/v1/tutors/requests` | Any `ACTIVE` user | Request a peer tutoring session (`{ tutorId, subject, topic, preferredTime, note? }`) |
| `PATCH` | `/api/v1/tutors/requests/:requestId` | Target tutor (or `ADMIN`) | Respond to request (`{ status: "Accepted" \| "Declined" \| "Completed" \| "Cancelled" }`) — notifies requesting student |

### Compatibility Matching
| Method | Endpoint | Auth | Purpose |
|---|---|---|---|
| `GET` | `/api/v1/matching/recommendations` | Any `ACTIVE` user | Compute/return peer compatibility matches (`compatibility_score`, `subject_overlap_score`, `availability_overlap_score`, `shared_subjects`, `matching_availability`, `match_reason`, `status`) |
| `POST` | `/api/v1/matching/:matchId/accept` | Any `ACTIVE` user | Accept/connect with recommended peer match (`status -> "Connected"`) |
| `POST` | `/api/v1/matching/:matchId/decline` | Any `ACTIVE` user | Decline recommendation (`status -> "Declined"`) |

---

## 9. Files & S3 Presigned Flow (`/api/v1/files`) — Phase 3 Cloud Storage

> [!NOTE]
> **Graceful Degradation When Unconfigured:** Core authentication, RBAC, academics/subjects, study groups, peer tutoring, matching, and catalog metadata all run without AWS S3. When `AWS_S3_BUCKET` and AWS IAM credentials are not set, `/api/v1/health` reports `s3Configured: false` and presigned upload/download endpoints return `503 S3_NOT_CONFIGURED`.

When S3 is enabled, EduDrishti never proxies binary files through the Node.js API server. All uploads and downloads use **300-second Amazon S3 presigned URLs** backed by `pending_upload_intents` so unverified uploads never pollute the `documents` table:

```text
1. Client  --POST /api/v1/files/upload-url---------------->  Backend (JWT + RBAC + group membership + MIME/size check; inserts pending_upload_intents row, NOT documents)
2. Backend --returns { intentId, uploadUrl, uploadHeaders, objectKey, bucketName, expiresInSeconds: 300 } --> Client
3. Client  --PUT <uploadUrl> (binary file + uploadHeaders: Content-Type & x-amz-server-side-encryption: AES256)--> Amazon S3
4. Client  --POST /api/v1/files/confirm-upload------------->  Backend (HeadObject verifies size/MIME/checksum, inserts CONFIRMED documents row + linked metadata)
5. Viewer  --GET /api/v1/files/:id/download---------------->  Backend (RBAC + approval + group membership check) -> { downloadUrl, expiresInSeconds: 300 } -> S3 GET
```

### Generic Document Endpoints

| Method | Endpoint | Auth | Purpose |
|---|---|---|---|
| `GET` | `/api/v1/files` | Any `ACTIVE` user | List confirmed documents with filtering (`category`, `groupId`, `uploadedBy`, `branch`, `semester`, `subject`, `academicYear`, `approvalStatus`, `search`) and pagination (`page`, `limit`) |
| `POST` | `/api/v1/files/upload-url` | Authorized uploader (per category) | Create a 15-minute `pending_upload_intents` row (running lazy cleanup of expired intents) and return a 300s S3 `PutObject` presigned URL + `uploadHeaders` (`Content-Type`, `x-amz-server-side-encryption: AES256`) |
| `POST` | `/api/v1/files/confirm-upload` | Intent owner or `SUPER_ADMIN` / `ADMIN` | Verify uploaded S3 object via `HeadObjectCommand` (non-empty size `<= 25 MB`, MIME match, optional SHA-256 checksum), create `CONFIRMED` `documents` row, and upsert linked metadata |
| `GET` | `/api/v1/files/:id` | Any `ACTIVE` user (subject to visibility & group membership) | Fetch verified document metadata from Neon |
| `GET` | `/api/v1/files/:id/download` | Any `ACTIVE` user (subject to approval & group membership) | Generate 300s S3 `GetObject` presigned URL with `inline` `Content-Disposition` |
| `PATCH` | `/api/v1/files/:id/approval` | `SUPER_ADMIN` or `ADMIN` (`manage_pyqs` / `manage_resources`) | Moderate document `approvalStatus` (`APPROVED` \| `REJECTED`) and record audit log |
| `POST` | `/api/v1/files/cleanup-abandoned` | `SUPER_ADMIN` or `ADMIN` | Delete orphaned S3 objects for expired `pending_upload_intents` and mark intents `EXPIRED` |
| `DELETE` | `/api/v1/files/:id` | Uploader, active group creator (`group-attachments`), permissioned `ADMIN`, or `SUPER_ADMIN` | Delete S3 object (when S3 is configured) and Neon `documents` row (cascades linked metadata) |

---

### `GET /api/v1/files`
Lists verified (`upload_status = 'CONFIRMED'`) documents with RBAC, approval-status, and study-group membership filtering.

- **Auth:** Any `ACTIVE` user
- **Query Params:**
  - `category`: `pyqs` | `study-resources` | `notes-pool` | `group-attachments`
  - `groupId`: filter attachments for a specific study group (`403 GROUP_MEMBERSHIP_REQUIRED` if a `STUDENT` is not an active member)
  - `uploadedBy`, `branch`, `semester`, `subject`, `academicYear`, `approvalStatus` (`PENDING` | `APPROVED` | `REJECTED`), `search`
  - `page` (default `1`), `limit` (default `20`, max `100`)
- **Visibility Rules:**
  - `STUDENT`: sees `APPROVED` PYQs/resources/notes, their own `PENDING`/`REJECTED` uploads, and `group-attachments` only for groups where they hold an `ACTIVE` membership.
  - `ADMIN`: sees `APPROVED` documents, their own uploads, and unapproved items within categories matching their `AdminPermission` (`manage_pyqs`, `manage_resources`).
  - `SUPER_ADMIN`: sees all confirmed documents across all categories and statuses.
- **Response (`200 OK`):**
```json
{
  "success": true,
  "data": {
    "items": [
      {
        "id": "doc-...",
        "originalFilename": "dsa-sprint-notes.pdf",
        "objectKey": "group-attachments/grp-123/uuid-dsa-sprint-notes.pdf",
        "s3Key": "group-attachments/grp-123/uuid-dsa-sprint-notes.pdf",
        "bucketName": "edudrishti-dev-documents",
        "fileSizeBytes": 248120,
        "fileSizeLabel": "242.3 KB",
        "mimeType": "application/pdf",
        "category": "GROUP_FILE",
        "approvalStatus": "APPROVED",
        "uploadStatus": "CONFIRMED",
        "checksumSha256": "...",
        "etag": "\"...\"",
        "groupId": "grp-123",
        "uploadedBy": "usr-...",
        "uploadedByName": "Aarav Sharma",
        "verifiedAt": "2026-12-11T10:15:00.000Z"
      }
    ],
    "pagination": {
      "page": 1,
      "limit": 20,
      "total": 1,
      "totalPages": 1
    }
  }
}
```

### `POST /api/v1/files/upload-url`
Validates category RBAC, MIME type, file size (`<= 25 MB`), and `group-attachments/` membership, runs lazy cleanup of expired `pending_upload_intents`, and issues a 300-second S3 `PutObject` presigned URL with SSE-S3 (`AES256`). Does **not** insert a `documents` row prior to S3 verification.

- **Auth:**
  - `pyqs`: `SUPER_ADMIN` or `ADMIN` with `manage_pyqs`
  - `study-resources`: `SUPER_ADMIN` or `ADMIN` with `manage_resources`
  - `notes-pool`: Any `ACTIVE` user
  - `group-attachments`: `SUPER_ADMIN`, `ADMIN`, or a `STUDENT` with an `ACTIVE` membership in the target `ACTIVE` study group (`groupId` is **required**; missing `groupId` returns `400 VALIDATION_ERROR`, non-members receive `403 GROUP_MEMBERSHIP_REQUIRED`)
- **Body:**
```json
{
  "category": "group-attachments",
  "fileName": "week3-trees-cheat-sheet.pdf",
  "contentType": "application/pdf",
  "fileSizeBytes": 248120,
  "groupId": "grp-123",
  "academicYear": "2025-26",
  "branch": "CSE",
  "semester": 4,
  "checksumSha256": "optional-64-char-hex-sha256"
}
```
- **Response (`201 Created`):**
```json
{
  "success": true,
  "data": {
    "intentId": "intent-...",
    "uploadUrl": "https://edudrishti-dev-documents.s3.us-east-1.amazonaws.com/...",
    "uploadHeaders": {
      "Content-Type": "application/pdf",
      "x-amz-server-side-encryption": "AES256"
    },
    "objectKey": "group-attachments/grp-123/<uuid>-week3-trees-cheat-sheet.pdf",
    "s3Key": "group-attachments/grp-123/<uuid>-week3-trees-cheat-sheet.pdf",
    "bucketName": "edudrishti-dev-documents",
    "category": "group-attachments",
    "approvalStatus": "APPROVED",
    "expiresIn": 300,
    "expiresInSeconds": 300,
    "maxFileSizeBytes": 26214400
  }
}
```
> [!IMPORTANT]
> The browser/client **must** send every header in `uploadHeaders` (including `Content-Type` and `x-amz-server-side-encryption: AES256`) on the direct `PUT` to `uploadUrl`, because both headers are signed into the SigV4 presigned URL.

### `POST /api/v1/files/confirm-upload`
Verifies that the file actually exists in S3 via `HeadObjectCommand`, checks `ContentLength` (`1` byte to `25 MB`), verifies `ContentType` matches the expected/allowed MIME type, and checks `checksumSha256` if supplied and present on S3. If any check fails, the backend deletes the S3 object best-effort, marks the intent `FAILED`, and returns `400` without inserting into `documents`.

- **Auth:** Intent creator (`uploaded_by`), `SUPER_ADMIN`, or authorized `ADMIN`
- **Body:**
```json
{
  "intentId": "intent-...",
  "title": "Week 3 Trees Cheat Sheet",
  "description": "Balanced BST and AVL rotations summary",
  "branch": "CSE",
  "semester": 4,
  "subject": "Data Structures & Algorithms",
  "subjectCode": "CS301",
  "groupId": "grp-123"
}
```
*(Supports `intentId` or `objectKey` to locate the `PENDING` intent.)*
- **Response (`200 OK`):** `{ "success": true, "data": { "document": { ... }, "metadataId": "note-..." } }`

### `GET /api/v1/files/:id` & `GET /api/v1/files/:id/download`
- **`GET /api/v1/files/:id`:** Returns `{ "success": true, "data": { "document": { ... } } }`. Enforces `upload_status = 'CONFIRMED'`, `approvalStatus` visibility, and `group_memberships` for `group-attachments/` (`GROUP_FILE`).
- **`GET /api/v1/files/:id/download`:** Enforces the same visibility, approval (`403 DOCUMENT_REJECTED` if `REJECTED`; `403` for non-owner `PENDING`), and `group-attachments/` membership checks, then returns a 300-second presigned `GET` URL (`inline` `Content-Disposition`):
```json
{
  "success": true,
  "data": {
    "documentId": "doc-...",
    "downloadUrl": "https://edudrishti-dev-documents.s3.us-east-1.amazonaws.com/...",
    "objectKey": "group-attachments/grp-123/<uuid>-week3-trees-cheat-sheet.pdf",
    "bucketName": "edudrishti-dev-documents",
    "fileName": "week3-trees-cheat-sheet.pdf",
    "expiresIn": 300,
    "expiresInSeconds": 300
  }
}
```

### `PATCH /api/v1/files/:id/approval`
Moderates a confirmed document's `approvalStatus` and records an audit log entry.

- **Auth:** `SUPER_ADMIN` or `ADMIN` with matching category permission (`manage_pyqs` for `PYQ`; `manage_resources` for `STUDY_RESOURCE` / `NOTES_POOL`)
- **Body:** `{ "approvalStatus": "APPROVED" | "REJECTED" }`
- **Approval Statuses:**
  - `PENDING` — awaiting moderator review; visible only to uploader, `SUPER_ADMIN`, or category-permissioned `ADMIN`
  - `APPROVED` — visible and downloadable by authorized users (and group members for `group-attachments/`)
  - `REJECTED` — hidden from student feeds and blocked from download (`403 DOCUMENT_REJECTED`)
- **Response (`200 OK`):** `{ "success": true, "data": { "document": { ... } } }`

### `POST /api/v1/files/cleanup-abandoned`
Purges expired `PENDING` rows in `pending_upload_intents`, deletes any orphaned S3 objects best-effort, and transitions expired intents to `EXPIRED`.

- **Auth:** `SUPER_ADMIN` or `ADMIN`
- **Response (`200 OK`):** `{ "success": true, "data": { "cleanedCount": 3, "s3DeletedCount": 2 } }`

### `DELETE /api/v1/files/:id`
Deletes the object from S3 (when configured) and removes the `documents` row from Neon (cascading `pyq_metadata`, `study_resource_metadata`, or `notes_pool_items`).

- **Auth:** `SUPER_ADMIN`, original uploader (for own `notes-pool` or `group-attachments`), active group creator (for `group-attachments` in their group), or `ADMIN` holding the matching category permission (`manage_pyqs` for `PYQ`, `manage_resources` for `STUDY_RESOURCE`/`NOTES_POOL`).
- **Response (`200 OK`):** `{ "success": true, "data": { "deleted": true, "id": "doc-...", "objectKey": "..." } }`

**Allowed Constraints & Key Prefixes:**
- **S3 key prefixes:**
  - `pyqs/<year>/<branch?>/<uuid>-<sanitizedFileName>`
  - `study-resources/<year>/<branch?>/<uuid>-<sanitizedFileName>`
  - `notes-pool/<year>/<branch?>/<uuid>-<sanitizedFileName>`
  - `group-attachments/<groupId>/<uuid>-<sanitizedFileName>`
- **Allowed MIME types:** `application/pdf` for `pyqs`; `application/pdf`, `application/msword`, `application/vnd.openxmlformats-officedocument.wordprocessingml.document`, `application/vnd.ms-powerpoint`, `application/vnd.openxmlformats-officedocument.presentationml.presentation`, `text/plain`, `image/png`, `image/jpeg` for `study-resources`, `notes-pool`, and `group-attachments`
- **Maximum file size:** `25 MB` (`26,214,400` bytes)

---

## 10. PYQs (`/api/v1/pyqs`)

| Method | Endpoint | Auth | Purpose |
|---|---|---|---|
| `GET` | `/api/v1/pyqs` | Any `ACTIVE` user | List/filter PYQs (`?year=&branch=&semester=&subject=&examType=&search=`) |
| `POST` | `/api/v1/pyqs/upload-url` | `SUPER_ADMIN` or `ADMIN` (`manage_pyqs`) | *(Optional Phase 3 S3)* Generate 300s S3 presigned `PUT` URL under `pyqs/` |
| `POST` | `/api/v1/pyqs` | `SUPER_ADMIN` or `ADMIN` (`manage_pyqs`) | Persist `documents` + `pyq_metadata` record (`{ title, academicYear, branch, branchId, semester, semesterId, subject, subjectId, subjectCode, examType, s3Key, fileName, fileSizeBytes }`) |
| `PATCH` | `/api/v1/pyqs/:id` | `SUPER_ADMIN` or `ADMIN` (`manage_pyqs`) | Update PYQ metadata or approval status |
| `DELETE` | `/api/v1/pyqs/:id` | `SUPER_ADMIN` or `ADMIN` (`manage_pyqs`) | Delete PYQ metadata + `documents` row (+ S3 object if present) |
| `GET` | `/api/v1/pyqs/:id/download-url` | Any `ACTIVE` user | *(Optional Phase 3 S3)* Generate 300s S3 presigned `GET` URL for inline PDF viewing/download |

---

## 11. Study Resources (`/api/v1/resources`)

| Method | Endpoint | Auth | Purpose |
|---|---|---|---|
| `GET` | `/api/v1/resources` | Any `ACTIVE` user | List/filter study resources (`?branch=&semester=&subject=&resourceType=&search=`) |
| `POST` | `/api/v1/resources/upload-url` | `SUPER_ADMIN` or `ADMIN` (`manage_resources`) | *(Optional Phase 3 S3)* Generate 300s S3 presigned `PUT` URL under `study-resources/` |
| `POST` | `/api/v1/resources` | `SUPER_ADMIN` or `ADMIN` (`manage_resources`) | Persist `documents` + `study_resource_metadata` (`{ title, description, resourceType, branch, branchId, semester, subject, subjectId, subjectCode, s3Key, fileName, fileSizeBytes }`) |
| `PATCH` | `/api/v1/resources/:id` | `SUPER_ADMIN` or `ADMIN` (`manage_resources`) | Update study resource metadata |
| `DELETE` | `/api/v1/resources/:id` | `SUPER_ADMIN` or `ADMIN` (`manage_resources`) | Delete resource (+ S3 object if present) |
| `GET` | `/api/v1/resources/:id/download-url` | Any `ACTIVE` user | *(Optional Phase 3 S3)* Generate 300s S3 presigned `GET` URL |

---

## 12. Notes Pool (`/api/v1/notes-pool`)

Community-contributed student & curated notes stored in `documents` + `notes_pool_items`.

| Method | Endpoint | Auth | Purpose |
|---|---|---|---|
| `GET` | `/api/v1/notes-pool` | Any `ACTIVE` user | List/filter notes (`?branch=&semester=&subject=&tag=&search=`) |
| `POST` | `/api/v1/notes-pool/upload-url` | Any `ACTIVE` user | *(Optional Phase 3 S3)* Generate 300s S3 presigned `PUT` URL under `notes-pool/` |
| `POST` | `/api/v1/notes-pool` | Any `ACTIVE` user | Publish notes metadata (`{ title, summary, branch, semester, subject, subjectCode, tags, s3Key, fileName, fileSizeBytes }`) |
| `POST` | `/api/v1/notes-pool/:id/upvote` | Any `ACTIVE` user | Increment upvote count on a notes pool item |
| `DELETE` | `/api/v1/notes-pool/:id` | Uploader or `ADMIN` (`manage_resources`) / `SUPER_ADMIN` | Delete notes pool item (+ S3 object if present) |
| `GET` | `/api/v1/notes-pool/:id/download-url` | Any `ACTIVE` user | *(Optional Phase 3 S3)* Generate 300s S3 presigned `GET` URL |

---

## 13. Notifications (`/api/v1/notifications`)

| Method | Endpoint | Auth | Purpose |
|---|---|---|---|
| `GET` | `/api/v1/notifications` | Any `ACTIVE` user | List notifications for authenticated user (`?unreadOnly=true&limit=30`) |
| `PATCH` | `/api/v1/notifications/:id/read` | Notification owner | Mark a single notification as read (`is_read = true`) |
| `POST` | `/api/v1/notifications/read-all` | Any `ACTIVE` user | Mark all unread notifications for the caller as read |
