# Phase 4 — Backend API & AWS Integration Documentation

This document is the grounded technical reference for **EduDrishti Phase 4: Backend API & AWS Integration**. Every route, middleware rule, Lambda handler, environment variable, and test command below is derived directly from the current repository implementation (`backend/`, `src/config/awsConfig.ts`, `amplify.yml`, and `infrastructure/aws/template.yaml`).

> [!IMPORTANT]
> **Architecture Boundary:** The proposed AWS production architecture uses **AWS Amplify Hosting**, **Amazon Cognito**, **Amazon API Gateway HTTP API**, **4 modular AWS Lambda (Node.js 22, arm64) functions**, **external Neon PostgreSQL** (via **AWS Secrets Manager** / optional KMS), **Amazon S3** (private 5-prefix document vault), and **Amazon CloudWatch**. Aurora, RDS, RDS Proxy, DynamoDB, SQS, SNS/SES, and EventBridge workers are intentionally excluded.

---

## 1. Architecture Overview

The React + TypeScript frontend is built with Vite and deployed to **AWS Amplify Hosting** (`amplify.yml` with security response headers and cache-control rules). Authenticated API calls carry an Amazon Cognito JWT (`Authorization: Bearer <token>`) to **Amazon API Gateway HTTP API** (`$default` stage), which performs edge JWT validation via `CognitoJwtAuthorizer` and routes traffic to 4 least-privilege **AWS Lambda** functions wrapping Express 5 (`backend/src/app.ts`). Each Lambda re-validates tokens against Cognito RS256 JWKS and queries **external Neon PostgreSQL** (with TLS `verify-full` and pooled connections, resolved from **AWS Secrets Manager** when `DATABASE_SECRET_ARN` is set). File uploads and downloads use short-lived presigned **Amazon S3** URLs scoped to 5 private vault prefixes. All API Gateway access logs and structured JSON application/security logs flow to **Amazon CloudWatch**.

```mermaid
flowchart TD
    User["Student / Admin / Super Admin Browser"]
    Amplify["AWS Amplify Hosting (React + TypeScript + Vite)"]
    Cognito["Amazon Cognito User Pool (us-east-1_blt6qzv6M)"]
    APIGW["API Gateway HTTP API ($default + CognitoJwtAuthorizer)"]

    subgraph Compute["AWS Lambda (Node.js 22, arm64, 512 MB, 29 s)"]
        L1["AuthIdentityFunction (authIdentityHandler)"]
        L2["AcademicsVaultFunction (academicsVaultHandler)"]
        L3["GroupsCollabFunction (groupsCollabHandler)"]
        L4["PeerMatchingApiFunction (peerMatchingApiHandler)"]
    end

    Secrets["AWS Secrets Manager (Optional KMS CMK)"]
    Neon["External Neon PostgreSQL (TLS verify-full, pooled)"]
    S3["Private Amazon S3 Vault (5 Prefixes, Presigned URLs)"]
    CW["Amazon CloudWatch Logs (14 / 30 / 90 day retention)"]

    User -->|"HTTPS SPA load"| Amplify
    User -->|"OIDC Authorization Code + PKCE"| Cognito
    User -->|"HTTPS + Bearer JWT"| APIGW

    APIGW -->|"/health, /api/v1/auth, /users, /admin"| L1
    APIGW -->|"/api/v1/academics, /subjects, /pyqs, /resources, /notes-pool, /notes, /files"| L2
    APIGW -->|"/api/v1/groups, /study-groups, /dashboard"| L3
    APIGW -->|"/api/v1/learning-opportunities, /peer, /peer-matches, /notifications, /tutors, /matching"| L4

    L1 -->|"Admin user sync (optional)"| Cognito
    L2 -->|"Presign PUT/GET/HEAD/DELETE"| S3
    User -->|"Direct presigned upload/download"| S3

    L1 -->|"GetSecretValue"| Secrets
    L2 -->|"GetSecretValue"| Secrets
    L3 -->|"GetSecretValue"| Secrets
    L4 -->|"GetSecretValue"| Secrets

    L1 -->|"pg.Pool (max 2)"| Neon
    L2 -->|"pg.Pool (max 2)"| Neon
    L3 -->|"pg.Pool (max 2)"| Neon
    L4 -->|"pg.Pool (max 2)"| Neon

    APIGW -->|"HTTP access logs"| CW
    L1 -->|"Structured JSON logs"| CW
    L2 -->|"Structured JSON logs"| CW
    L3 -->|"Structured JSON logs"| CW
    L4 -->|"Structured JSON logs"| CW
```

### Lambda Module Mapping (`infrastructure/aws/template.yaml`)

| Lambda Function | Handler Entrypoint | API Gateway Route Prefixes (Route Count) | Extra IAM Permissions |
| --- | --- | --- | --- |
| `AuthIdentityFunction` | `dist/src/lambda/authIdentityHandler.handler` | `/health`, `/api/v1/health`, `/api/v1/register`, `/api/v1/signup`, `/api/v1/auth/*`, `/api/v1/users`, `/api/v1/users/*`, `/api/v1/admin/*` (8 open, 5 auth, 13 total) | Scoped `cognito-idp:Admin*` on User Pool, optional Secrets Manager/KMS |
| `AcademicsVaultFunction` | `dist/src/lambda/academicsVaultHandler.handler` | `/api/v1/academics/*`, `/api/v1/subjects*`, `/api/v1/pyqs*`, `/api/v1/resources*`, `/api/v1/notes-pool*`, `/api/v1/notes`, `/api/v1/notes/*`, `/api/v1/files*` (0 open, 14 auth, 14 total) | 5-prefix S3 vault (`pyqs/*`, `study-resources/*`, `notes-pool/*`, `group-attachments/*`, `collaborations/*`), optional Secrets Manager/KMS |
| `GroupsCollabFunction` | `dist/src/lambda/groupsCollabHandler.handler` | `/api/v1/groups*`, `/api/v1/study-groups*`, `/api/v1/dashboard/*` (0 open, 5 auth, 5 total) | CloudWatch Logs, optional Secrets Manager/KMS |
| `PeerMatchingApiFunction` | `dist/src/lambda/peerMatchingApiHandler.handler` | `/api/v1/learning-opportunities*`, `/api/v1/peer/*`, `/api/v1/peer-matches`, `/api/v1/peer-matches/*`, `/api/v1/notifications*`, `/api/v1/tutors*`, `/api/v1/matching/*` (0 open, 11 auth, 11 total) | CloudWatch Logs, optional Secrets Manager/KMS |

---

## 2. Backend Folder Structure

The modular backend lives under `backend/src/` and is compiled to `backend/dist/` via `tsc`.

```text
backend/src/
├── app.ts                          # Express 5 app factory (Helmet, CORS, 1 MB JSON limit, logger, /health, /api/v1)
├── server.ts                       # Local HTTP server entrypoint (PORT=4000 default)
├── types.ts                        # Shared domain TypeScript interfaces and role/permission unions
├── config/
│   └── env.ts                      # Zod-validated env loader (Neon TLS/pool, Cognito, S3, CORS, Lambda detection)
├── controllers/
│   ├── academicsController.ts      # Academic years, branches, semesters, subjects
│   ├── adminController.ts          # Student/admin management and audit log retrieval
│   ├── authController.ts           # Local login, challenge completion, password change, logout, me, profile
│   ├── collaborationController.ts  # Peer collaborations, sessions, and feedback
│   ├── dashboardController.ts      # Admin and student dashboard aggregations
│   ├── filesController.ts          # Generic S3 presigned upload/confirm/download/approval/cleanup APIs
│   ├── groupsController.ts         # Study groups, memberships, and join-request workflows
│   ├── healthController.ts         # Service health probe
│   ├── learningOpportunitiesController.ts # Unified learning opportunities & subject topics
│   ├── notificationsController.ts  # In-app notifications and read-state management
│   ├── peerConnectController.ts    # Peer profile, blocks, requests, recommendations, matches
│   ├── peerLearningController.ts   # Peer tutors, tutor requests, compatibility matching
│   └── vaultController.ts          # PYQs, study resources, and notes-pool vault controllers
├── db/
│   ├── migrate.ts                  # Ordered SQL migration runner (uses unpooled URL)
│   ├── pool.ts                     # Neon pg.Pool singleton (max 2 on Lambda, 10 locally)
│   ├── secrets.ts                  # AWS Secrets Manager loader for DATABASE_URL
│   ├── seed.ts                     # Development seed script
│   └── migrations/
│       ├── 001_initial_schema.sql
│       ├── 002_phase2_subjects_groups.sql
│       ├── 003_phase3_s3_documents.sql
│       ├── 004_smart_peer_connect.sql
│       ├── 005_match_lifecycle_notifications_sessions.sql
│       ├── 006_unified_learning_opportunities.sql
│       ├── 007_fix_matching_results_legacy_index.sql
│       └── 008_phase3_neon_s3_collaborations.sql
├── lambda/
│   ├── adapter.ts                  # API Gateway HTTP API v2 <-> Express adapter
│   ├── authIdentityHandler.ts      # Auth/users/admin Lambda entrypoint
│   ├── academicsVaultHandler.ts    # Academics/PYQs/resources/notes-pool/files Lambda entrypoint
│   ├── groupsCollabHandler.ts      # Groups/study-groups/dashboard Lambda entrypoint
│   ├── peerMatchingApiHandler.ts   # Peer connect/learning opportunities/notifications Lambda entrypoint
│   └── fullApiHandler.ts           # Monolithic Express Lambda wrapper (local/compat testing)
├── middleware/
│   ├── auth.ts                     # RS256 Cognito JWKS + HS256 local verifier, revocation, requireRole, requirePermission
│   ├── errorHandler.ts             # Central 404 & JSON error handler
│   └── validate.ts                 # Zod request body/query/params validation middleware
├── routes/
│   ├── index.ts                    # Modular route mounters (4 Lambda groups + full v1 router)
│   ├── academics.ts                # /api/v1/academics/*
│   ├── admin.ts                    # /api/v1/admin/*
│   ├── auth.ts                     # /api/v1/auth/*
│   ├── dashboard.ts                # /api/v1/dashboard/*
│   ├── files.ts                    # /api/v1/files/*
│   ├── groups.ts                   # /api/v1/groups/* & /api/v1/study-groups/* alias
│   ├── learningOpportunities.ts    # /api/v1/learning-opportunities/*
│   ├── notesPool.ts                # /api/v1/notes-pool/* & /api/v1/notes/* alias
│   ├── notifications.ts            # /api/v1/notifications/*
│   ├── peer.ts                     # /api/v1/peer/*
│   ├── peerLearning.ts             # /api/v1/tutors/* & /api/v1/matching/*
│   ├── peerMatches.ts              # /api/v1/peer-matches/* alias
│   ├── pyqs.ts                     # /api/v1/pyqs/*
│   ├── resources.ts                # /api/v1/resources/*
│   ├── subjects.ts                 # /api/v1/subjects/*
│   └── users.ts                    # /api/v1/users/*
├── services/                       # Domain business logic (academics, admin, auth, collaboration, dashboard, files, groups, learningOpportunities, matchingEngine, notifications, peerConnect, peerLearning, s3Service, vaultService, common)
├── utils/
│   ├── errors.ts                   # Typed AppError classes
│   ├── logger.ts                   # Structured JSON logger with secret/token/URI redaction
│   └── response.ts                 # Standardized JSON success/error response helpers
└── validators/                     # Zod schemas (academics, admin, auth, collaboration, collaborationLifecycle, files, groups, learningOpportunities, peerConnect)
```

> [!NOTE]
> Legacy directories `backend/src/handlers/`, `backend/src/lib/`, and `backend/src/local/` remain in the repo for earlier compatibility/bootstrap scripts (`legacy:dev`), but the active Phase 4 runtime is the Express 5 modular architecture listed above.

---

## 3. Complete Phase 4 API Endpoint Matrix

All canonical routes are mounted under `/api/v1` in `backend/src/routes/index.ts`. Unless marked **Open**, every route enforces `requireAuth` (valid Bearer JWT, non-revoked token, provisioned directory user, and `status === 'ACTIVE'`).

**Role & Permission Legend:**
- `Open`: No JWT authorizer required (public health check or closed-portal block).
- `Any Active`: Any authenticated active user (`SUPER_ADMIN`, `ADMIN`, or `STUDENT`).
- `STUDENT`: `requireRole('STUDENT')`.
- `ADMIN+`: `requireRole('SUPER_ADMIN', 'ADMIN')`.
- `SUPER_ADMIN`: `requireRole('SUPER_ADMIN')`.
- `Perm(<name>)`: `requirePermission('<name>')` — always allowed for `SUPER_ADMIN`; requires the specific permission string for `ADMIN`; denied for `STUDENT`.

### 3.1 Health, Closed-Portal Guards & Auth (`/health`, `/api/v1/auth`, `/api/v1/users`)

| Method | Path | Auth / RBAC | Purpose |
| --- | --- | --- | --- |
| `GET` | `/health`, `/api/v1/health` | Open | Health check endpoint |
| `POST` | `/api/v1/register`, `/api/v1/signup`, `/api/v1/auth/register`, `/api/v1/auth/signup` | Open (returns `403`) | Closed-portal guard (`PUBLIC_REGISTRATION_DISABLED`) |
| `POST` | `/api/v1/auth/local-login` | Open | Local fallback HS256 login (returns token or challenge) |
| `POST` | `/api/v1/auth/complete-new-password` | Open (challenge JWT) | Completes `NEW_PASSWORD_REQUIRED` challenge |
| `POST` | `/api/v1/auth/change-password` | Any Active | Change authenticated user's password |
| `POST` | `/api/v1/auth/logout` | Any Active | Revokes current JWT in `revoked_tokens` |
| `GET` | `/api/v1/auth/me` | Any Active | Current authoritative user profile from PostgreSQL |
| `PATCH` / `PUT` | `/api/v1/auth/profile` | Any Active | Update editable profile fields |
| `GET` | `/api/v1/users/me` | Any Active | Alias to `authController.getMe` |
| `GET` | `/api/v1/users` | `ADMIN+` (`SUPER_ADMIN` all, `ADMIN` students only) | List users (no password hashes) |
| `POST` | `/api/v1/users` | `ADMIN+` (`ADMIN` students only; `SUPER_ADMIN` any role) | Provision user account |
| `GET` | `/api/v1/users/:id` | Self / `ADMIN` (students) / `SUPER_ADMIN` (any) | Get single user (`403`/`404`, no password hashes) |
| `PATCH` | `/api/v1/users/:id/status` | `ADMIN+` (Last-Super-Admin `409`; blocks `ADMIN` altering admins `403`) | Activate/deactivate user (`ACTIVE` / `INACTIVE`) |

### 3.2 Administration (`/api/v1/admin`)

| Method | Path | Auth / RBAC | Purpose |
| --- | --- | --- | --- |
| `GET` | `/api/v1/admin/students` | `Perm(manage_students)` | List provisioned students |
| `POST` | `/api/v1/admin/students` | `Perm(manage_students)` | Provision student account (optional Cognito sync) |
| `PATCH` | `/api/v1/admin/students/:userId` | `Perm(manage_students)` | Update/deactivate student account |
| `GET` | `/api/v1/admin/admins` | `SUPER_ADMIN` | List administrator accounts |
| `POST` | `/api/v1/admin/admins` | `SUPER_ADMIN` | Create administrator account with permissions |
| `PATCH` | `/api/v1/admin/admins/:userId` | `SUPER_ADMIN` | Update administrator role/permissions/status |
| `GET` | `/api/v1/admin/audit-logs` | `Perm(view_audit_logs)` | Query audit log entries |

### 3.3 Academics & Subjects (`/api/v1/academics`, `/api/v1/subjects`)

| Method | Path | Auth / RBAC | Purpose |
| --- | --- | --- | --- |
| `GET` | `/api/v1/academics/years` | Any Active | List academic years |
| `POST` / `PATCH` / `DELETE` | `/api/v1/academics/years`, `/api/v1/academics/years/:id` | `Perm(manage_academics)` | Create/update/delete academic year |
| `GET` | `/api/v1/academics/branches` | Any Active | List branches |
| `POST` / `PATCH` / `DELETE` | `/api/v1/academics/branches`, `/api/v1/academics/branches/:id` | `Perm(manage_academics)` | Create/update/delete branch |
| `GET` | `/api/v1/academics/semesters` | Any Active | List semesters |
| `POST` / `PATCH` / `DELETE` | `/api/v1/academics/semesters`, `/api/v1/academics/semesters/:id` | `Perm(manage_academics)` | Create/update/delete semester |
| `GET` | `/api/v1/academics/subjects`, `/api/v1/subjects` | Any Active | List subjects (filtered) |
| `GET` | `/api/v1/academics/subjects/:id`, `/api/v1/subjects/:id` | Any Active | Get single subject |
| `POST` | `/api/v1/academics/subjects`, `/api/v1/subjects` | `Perm(manage_academics)` | Create subject |
| `PUT` / `PATCH` | `/api/v1/academics/subjects/:id`, `/api/v1/subjects/:id` | `Perm(manage_academics)` | Update subject |
| `DELETE` | `/api/v1/academics/subjects/:id`, `/api/v1/subjects/:id` | `Perm(manage_academics)` | Delete subject |

### 3.4 Document Vault & S3 Presigned URLs (`/api/v1/pyqs`, `/api/v1/resources`, `/api/v1/notes-pool`, `/api/v1/files`)

| Method | Path | Auth / RBAC | Purpose |
| --- | --- | --- | --- |
| `GET` | `/api/v1/pyqs` | Any Active | List PYQs |
| `POST` | `/api/v1/pyqs/upload-url` | `Perm(manage_pyqs)` | Generate presigned S3 PUT URL (`pyqs/*`) |
| `POST` | `/api/v1/pyqs` | `Perm(manage_pyqs)` | Persist PYQ metadata record |
| `PATCH` / `DELETE` | `/api/v1/pyqs/:id` | `Perm(manage_pyqs)` | Update/delete PYQ |
| `GET` | `/api/v1/pyqs/:id/download-url` | Any Active | Generate presigned S3 GET URL |
| `GET` | `/api/v1/resources` | Any Active | List study resources |
| `GET` | `/api/v1/resources/:id` | Any Active | Get single study resource metadata + linked `document` summary (`200`/`404`) |
| `POST` | `/api/v1/resources/upload-url` | `Perm(manage_resources)` | Generate presigned S3 PUT URL (`study-resources/*`) |
| `POST` | `/api/v1/resources` | `Perm(manage_resources)` | Persist study resource metadata |
| `PATCH` / `DELETE` | `/api/v1/resources/:id` | `Perm(manage_resources)` | Update/delete study resource |
| `GET` | `/api/v1/resources/:id/download-url` | Any Active | Generate presigned S3 GET URL |
| `GET` | `/api/v1/notes-pool`, `/api/v1/notes` | Any Active | List shared notes pool items (`notes` alias) |
| `POST` | `/api/v1/notes-pool/upload-url`, `/api/v1/notes/upload-url` | Any Active | Generate presigned S3 PUT URL (`notes-pool/*`) |
| `POST` | `/api/v1/notes-pool`, `/api/v1/notes` | Any Active | Create notes pool item |
| `POST` | `/api/v1/notes-pool/:id/upvote`, `/api/v1/notes/:id/upvote` | Any Active | Upvote a note |
| `DELETE` | `/api/v1/notes-pool/:id`, `/api/v1/notes/:id` | Any Active (owner/admin check in service) | Delete note pool item |
| `GET` | `/api/v1/notes-pool/:id/download-url`, `/api/v1/notes/:id/download-url` | Any Active | Generate presigned S3 GET URL |
| `GET` | `/api/v1/files` | Any Active | List file metadata records |
| `POST` | `/api/v1/files/upload-url` | Any Active | Request generic presigned S3 PUT URL |
| `POST` | `/api/v1/files/confirm-upload` | Any Active | Confirm S3 object upload in database |
| `POST` | `/api/v1/files/cleanup-abandoned` | `ADMIN+` | Clean up abandoned upload records |
| `GET` | `/api/v1/files/:id` | Any Active | Get file metadata |
| `GET` | `/api/v1/files/:id/download` | Any Active | Generate presigned S3 GET URL |
| `PATCH` | `/api/v1/files/:id/approval` | Any Active (service-level authorization) | Update file approval status |
| `DELETE` | `/api/v1/files/:id` | Any Active (service-level authorization) | Delete file metadata and S3 object |

### 3.5 Groups, Study Groups & Dashboards (`/api/v1/groups`, `/api/v1/study-groups`, `/api/v1/dashboard`)

`study-groups` is mounted directly onto the same `groupsRouter` in `backend/src/routes/index.ts`.

| Method | Path | Auth / RBAC | Purpose |
| --- | --- | --- | --- |
| `GET` | `/api/v1/groups`, `/api/v1/study-groups` | Any Active | List study groups |
| `GET` | `/api/v1/groups/created`, `/api/v1/study-groups/created` | Any Active | List groups created by caller |
| `GET` | `/api/v1/groups/joined`, `/api/v1/groups/my` (+ `/study-groups/*`) | Any Active | List joined groups |
| `GET` | `/api/v1/groups/:groupId` (+ `/study-groups/:groupId`) | Any Active | Get single study group |
| `GET` | `/api/v1/groups/:groupId/members`, `/:groupId/memberships` (+ `/study-groups/*`) | Any Active | List group members |
| `POST` | `/api/v1/groups`, `/api/v1/study-groups` | Any Active | Create study group |
| `PUT` / `PATCH` | `/api/v1/groups/:groupId` (+ `/study-groups/:groupId`) | Any Active (service owner/admin check) | Update study group |
| `POST` | `/api/v1/groups/:groupId/archive` (+ `/study-groups/:groupId/archive`) | Any Active (service owner/admin check) | Archive study group |
| `DELETE` | `/api/v1/groups/:groupId` (+ `/study-groups/:groupId`) | Any Active (service owner/admin check) | Delete study group |
| `DELETE` | `/api/v1/groups/:groupId/members/:userId`, `/api/v1/study-groups/:groupId/members/:userId` | Creator / `ADMIN+` (blocks creator removal `400`, missing `404`, audit log) | Remove member from study group |
| `POST` | `/api/v1/groups/:groupId/join`, `/:groupId/leave` (+ `/study-groups/*`) | Any Active | Join or leave study group |
| `GET` / `POST` | `/api/v1/groups/:groupId/join-requests` (+ `/study-groups/*`) | Any Active | List or create join requests |
| `PUT` / `PATCH` | `/api/v1/groups/:groupId/join-requests/:requestId` (+ `/study-groups/*`) | Any Active (service owner/admin check) | Approve or reject join request |
| `GET` | `/api/v1/dashboard/admin` | `ADMIN+` | Admin dashboard summary |
| `GET` | `/api/v1/dashboard/student` | Any Active | Student dashboard summary |

### 3.6 Peer Connect, Learning Opportunities, Tutors, Matching & Notifications

| Method | Path | Auth / RBAC | Purpose |
| --- | --- | --- | --- |
| `GET` | `/api/v1/learning-opportunities/topics` | Any Active | List subject topics |
| `GET` | `/api/v1/learning-opportunities` | Any Active | List learning opportunities |
| `POST` | `/api/v1/learning-opportunities` | `STUDENT` | Create learning opportunity |
| `GET` | `/api/v1/learning-opportunities/:id` | Any Active | Get opportunity details |
| `PUT` | `/api/v1/learning-opportunities/:id` | `STUDENT` | Update learning opportunity |
| `PATCH` | `/api/v1/learning-opportunities/:id/status` | `STUDENT` | Update opportunity status |
| `GET` | `/api/v1/learning-opportunities/:id/recommendations` | Any Active | Match recommendations for opportunity |
| `GET` / `PUT` | `/api/v1/peer/profile` | Any Active (`PUT`: `STUDENT`) | Get or upsert peer connect profile |
| `POST` / `DELETE` | `/api/v1/peer/blocks`, `/api/v1/peer/blocks/:blockedUserId` | `STUDENT` | Block or unblock a peer |
| `GET` / `POST` / `PATCH` | `/api/v1/peer/requests`, `/api/v1/peer/requests/:requestId` | `GET`: Any Active; write: `STUDENT` | Manage peer learning requests |
| `GET` | `/api/v1/peer/recommendations/:requestId` | Any Active | Recommendations for a peer request |
| `GET` | `/api/v1/peer/teaching-opportunities` | Any Active | List teaching opportunities |
| `GET` / `POST` / `PATCH` | `/api/v1/peer/matches`, `/api/v1/peer/matches/:id`, `/api/v1/peer/matches/:id/status` | `GET`: Any Active; write: `STUDENT` | List, create, view, or respond to peer matches |
| `GET` | `/api/v1/peer/matches/:id`, `/api/v1/peer-matches/:id` | Requester / Candidate / `SUPER_ADMIN` (`403`/`404`) | Get single peer match |
| `GET` / `POST` / `PATCH` | `/api/v1/peer-matches`, `/api/v1/peer-matches/:id/status` | `GET`: Any Active; write: `STUDENT` | Alias router (`backend/src/routes/peerMatches.ts`) for peer matches |
| `GET` / `PATCH` | `/api/v1/peer/collaborations`, `/api/v1/peer/collaborations/:id` | `GET`: Any Active; `PATCH`: `STUDENT` | List, view, or update collaboration status |
| `POST` | `/api/v1/peer/collaborations/:id/sessions` | `STUDENT` | Propose collaboration session |
| `POST` | `/api/v1/peer/collaborations/:id/feedback` | `STUDENT` | Submit collaboration feedback |
| `PATCH` | `/api/v1/peer/sessions/:sessionId` | `STUDENT` | Respond to session invitation |
| `GET` | `/api/v1/peer/:studentId` | Any Active | Public peer profile (registered last) |
| `GET` / `POST` | `/api/v1/tutors`, `/api/v1/tutors/requests` | Any Active | List/upsert tutors and tutor requests |
| `PATCH` | `/api/v1/tutors/requests/:requestId` | Any Active | Respond to tutor request |
| `GET` | `/api/v1/matching/recommendations` | Any Active | Smart compatibility matching recommendations |
| `POST` | `/api/v1/matching/:matchId/accept`, `/:matchId/decline` | Any Active | Accept or decline compatibility match |
| `GET` | `/api/v1/notifications`, `/api/v1/notifications/unread-count` | Any Active | List notifications and unread count |
| `PATCH` / `POST` | `/api/v1/notifications/read-all` | Any Active | Mark all notifications read |
| `PATCH` | `/api/v1/notifications/:id/read` | Any Active | Mark single notification read |
| `DELETE` | `/api/v1/notifications/:id` | Any Active | Delete notification |

### 3.7 Phase 4 Frontend API Client (`src/services/apiClient.ts`)

Typed Phase 4 client methods are implemented in `src/services/apiClient.ts` using existing `request<T>`, `buildQuery`, and mapper conventions (with zero UI changes and no secrets in `VITE_*`):
- `listUsers(query?, idToken?)` -> `GET /api/v1/users`
- `createUser(payload, idToken?)` -> `POST /api/v1/users`
- `getUserById(userId, idToken?)` -> `GET /api/v1/users/:userId`
- `updateUserStatus(userId, status, idToken?)` -> `PATCH /api/v1/users/:userId/status`
- `removeStudyGroupMember(groupId, userId, idToken?)` -> `DELETE /api/v1/study-groups/:groupId/members/:userId`
- `getResourceById(resourceId, idToken?)` -> `GET /api/v1/resources/:resourceId`
- `listPeerMatches(queryOrIdToken?, idToken?)` -> `GET /api/v1/peer-matches` (or backward-compatible `GET /api/v1/peer/matches` with no query object)
- `createPeerMatch(payload, idToken?)` -> `POST /api/v1/peer-matches`
- `getPeerMatchById(matchId, idToken?)` -> `GET /api/v1/peer-matches/:matchId`
- `updatePeerMatchStatus(matchId, payload, idToken?)` -> `PATCH /api/v1/peer-matches/:matchId/status`

---

## 4. Cognito Authentication & RBAC Enforcement

- **Amazon Cognito Configuration:** Region `us-east-1`, User Pool ID `us-east-1_blt6qzv6M`, App Client ID `4cef2pvemeh3a2i8dfcibadum9`.
- **Frontend OIDC Flow (`src/config/awsConfig.ts`):** Uses `react-oidc-context` with Authorization Code + PKCE (`response_type: 'code'`, `scope: 'phone openid email'`). Strips `code`, `state`, and `session_state` from the browser URL on callback.
- **Edge Validation (API Gateway HTTP API):** `CognitoJwtAuthorizer` validates incoming `Authorization` header tokens against the Cognito issuer (`https://cognito-idp.us-east-1.amazonaws.com/us-east-1_blt6qzv6M`) and audience (`4cef2pvemeh3a2i8dfcibadum9`) before invoking protected Lambda functions.
- **Backend Verification (`backend/src/middleware/auth.ts`):**
  1. Extracts Bearer token (`extractBearerToken`). Missing tokens return `401 UNAUTHORIZED`.
  2. For `RS256` tokens: requires `kid`, fetches and caches Cognito JWKS (`/.well-known/jwks.json`, 10-minute TTL, 30-second minimum refresh interval), and verifies RSA-SHA256 signature.
  3. Checks `iss` equals exact Cognito issuer URL.
  4. Checks `token_use`:
     - `id`: verifies `aud === COGNITO_CLIENT_ID`.
     - `access`: verifies `client_id === COGNITO_CLIENT_ID`.
     - Any other value (including `challenge`): rejected with `401 INVALID_TOKEN_USE`.
  5. Validates `exp` (required, finite, not expired) and `nbf` (if present).
  6. Checks revocation table `revoked_tokens` by `jti:<jti>` (or `sha256:<tokenHash>` when `jti` is absent) with `expires_at_ms > Date.now()`.
  7. Looks up the authoritative user in Neon PostgreSQL (`users` table by `cognito_sub` / `id`, falling back to case-insensitive `email` with automatic `cognito_sub` backfill when previously null).
  8. Rejects unprovisioned users (`403 USER_NOT_PROVISIONED`) and deactivated users (`403 ACCOUNT_DEACTIVATED`).
  9. **Zero frontend role trust:** Role (`SUPER_ADMIN`, `ADMIN`, `STUDENT`) and fine-grained `permissions[]` are always read from the PostgreSQL `users` row—never from request bodies, headers, or frontend state. `requireRole` and `requirePermission` enforce authorization server-side.
- **Local Fallback (`HS256`):** Accepted only for local/fallback login flows signed with `LOCAL_JWT_SECRET`, issuer `edudrishti-local`, and matching `aud`. Challenge tokens (`token_use: 'challenge'`) are strictly blocked from API access.

---

## 5. Security, Validation, CORS & Rate-Limiting Recommendations

- **HTTP Hardening (`backend/src/app.ts`):** `app.disable('x-powered-by')`, `helmet()` middleware, and `express.json({ limit: '1mb' })`.
- **Input Validation:** Every mutating route and query/param filter uses Zod schemas via `backend/src/middleware/validate.ts`.
- **CORS:** Enforced at both API Gateway HTTP API (`CorsConfiguration`) and Express (`cors()` middleware) using the `ALLOWED_ORIGINS` allowlist (`GET`, `POST`, `PUT`, `PATCH`, `DELETE`, `OPTIONS`; headers `Authorization`, `Content-Type`; `MaxAge: 3600`).
- **Amplify Security Headers (`amplify.yml`):** Sets `Strict-Transport-Security: max-age=31536000; includeSubDomains`, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`, `no-cache` for `/index.html`, and immutable 1-year caching for `/assets/*`.
- **API Gateway Stage Throttling Defaults (`infrastructure/aws/template.yaml`):**
  - `development`: Burst `50`, Rate `25` req/sec, CloudWatch log retention `14` days.
  - `staging`: Burst `100`, Rate `50` req/sec, CloudWatch log retention `30` days.
  - `production`: Burst `200`, Rate `100` req/sec, CloudWatch log retention `90` days.
- **Recommended Production Hardening (Not Yet Provisioned in SAM):**
  - Attach **AWS WAF** with managed rule groups (`AWSManagedRulesCommonRuleSet`, `AWSManagedRulesKnownBadInputsRuleSet`) and IP-based rate-limiting rules in front of CloudFront/API Gateway (note: HTTP API WAF requires REST API or CloudFront distribution fronting the API).
  - Add per-user/per-route rate limiting for sensitive endpoints (`/auth/local-login`, `/auth/complete-new-password`, `/files/upload-url`).
  - Configure CloudWatch Metric Filters and Alarms on `4xx`, `5xx`, Lambda errors, and `SECURITY` log events (`AUTH_TOKEN_REJECTED`, `RBAC_ROLE_DENIED`, `RBAC_PERMISSION_DENIED`).
- **Structured Non-Leaking Logs (`backend/src/utils/logger.ts`):** Emits single-line JSON entries (`timestamp`, `level`, `event`, `message`, `requestId`, `actorId`, `actorRole`, `method`, `path`, `statusCode`, `durationMs`, `ip`). Automatically redacts keys matching `password|passcode|secret|token|authorization|cookie|hash|credential|database_url|connectionstring|private_key|access_key`, strips JWT values from `Bearer ...`, and masks PostgreSQL URI credentials.

---

## 6. Environment Variables Matrix

> [!CAUTION]
> Never commit real passwords, `DATABASE_URL` credentials, IAM secret keys, or private ARNs to git. All values below are placeholders or public non-secret Cognito identifiers.

### 6.1 Frontend (Vite / AWS Amplify Hosting)

| Variable | Example / Placeholder | Required | Notes |
| --- | --- | --- | --- |
| `VITE_API_BASE_URL` | `https://<api-id>.execute-api.us-east-1.amazonaws.com` | Yes (AWS mode) | Root origin; `/api/v1` is appended automatically by `normalizeApiBaseUrl`. |
| `VITE_API_GATEWAY_URL` | `https://<api-id>.execute-api.us-east-1.amazonaws.com` | Optional | Fallback/alias for `VITE_API_BASE_URL`. |
| `VITE_COGNITO_REGION` | `us-east-1` | Yes | Falls back to `VITE_AWS_REGION` or `us-east-1`. |
| `VITE_AWS_REGION` | `us-east-1` | Optional | Secondary region variable. |
| `VITE_COGNITO_USER_POOL_ID` | `us-east-1_blt6qzv6M` | Yes | Existing Cognito User Pool ID. |
| `VITE_COGNITO_CLIENT_ID` | `4cef2pvemeh3a2i8dfcibadum9` | Yes | Public OIDC App Client ID. |
| `VITE_COGNITO_REDIRECT_URI` | `https://<app-domain>` | Recommended | Defaults to `window.location.origin`. |
| `VITE_COGNITO_DOMAIN` | `https://<prefix>.auth.us-east-1.amazoncognito.com` | Optional | Required for Hosted UI OIDC logout redirect. |
| `VITE_CLOUDFRONT_DOMAIN` | `<dist-id>.cloudfront.net` | Optional | No protocol prefix. |

### 6.2 Backend (AWS Lambda / Local `backend/.env`)

| Variable | Example / Placeholder | Required | Notes |
| --- | --- | --- | --- |
| `PORT` | `4000` | Local only | Express HTTP listen port. |
| `NODE_ENV` | `production` / `development` | Yes | Controls debug logging & production mode. |
| `APP_ENV` | `development` / `staging` / `production` | Yes | Maps to SAM `EnvConfigMap`. |
| `DATABASE_URL` | `postgresql://<user>@ep-xxxx-pooler.us-east-1.aws.neon.tech/neondb?sslmode=require` | When `DATABASE_SECRET_ARN` unset | Pooled Neon URI; omitted on Lambda when Secrets Manager is used. |
| `DATABASE_URL_UNPOOLED` | `postgresql://<user>@ep-xxxx.us-east-1.aws.neon.tech/neondb?sslmode=require` | Migrations only | Direct Neon URI for `npm run db:migrate`. |
| `DATABASE_SECRET_ARN` | `arn:aws:secretsmanager:us-east-1:<account-id>:secret:<name>` | Production recommended | Overrides `DATABASE_URL` via `GetSecretValue`. |
| `DATABASE_SSL` | `verify-full` | Yes (prod) | `verify-full` \| `require` \| `verify-ca` \| `disable`. |
| `DATABASE_POOL_MODE` | `pooled` | Yes | `pooled` \| `direct`. |
| `DATABASE_CONNECTION_TIMEOUT` | `20000` | Optional | Connection timeout in ms. |
| `DATABASE_STATEMENT_TIMEOUT` | `15000` | Optional | Statement timeout in ms. |
| `DB_POOL_MAX` | `2` (Lambda) / `10` (local) | Optional | Overrides `pg.Pool` max connections. |
| `COGNITO_REGION` | `us-east-1` | Yes | Cognito region. |
| `COGNITO_USER_POOL_ID` | `us-east-1_blt6qzv6M` | Yes | Used for JWKS URL and `iss` validation. |
| `COGNITO_CLIENT_ID` | `4cef2pvemeh3a2i8dfcibadum9` | Yes | Used for `aud` / `client_id` validation. |
| `COGNITO_PROVISIONING_ENABLED` | `true` / `false` | Optional | Enables Cognito Admin API sync in `AuthIdentityFunction`. |
| `AWS_REGION` | `us-east-1` | Yes | AWS SDK region. |
| `AWS_S3_BUCKET` | `<your-s3-documents-bucket>` | Yes (vault) | Existing private 5-prefix S3 bucket. |
| `FRONTEND_ORIGIN` | `https://<app-domain>` | Yes | Primary allowed origin. |
| `ALLOWED_ORIGINS` | `https://<app-domain>,http://localhost:5173` | Yes | Comma-separated CORS allowlist. |
| `LOCAL_JWT_SECRET` | `<32+-char-random-secret>` | Local fallback | Auto-generated ephemeral key if unset (use explicit secret for multi-instance). |

---

## 7. Status Classification Table

| Component / Capability | Classification | Evidence / Notes |
| --- | --- | --- |
| Express 5 modular routes (including `/users`, `/notes`, `/peer-matches`, `/peer/matches/:id`, `/resources/:id`, `DELETE /study-groups/:id/members/:userId`), Zod validators, RBAC (`SUPER_ADMIN`, `ADMIN`, `STUDENT`), and JWT/JWKS verifier | **Implemented and tested** | `26/26` passing across `phase4-api-integration.test.mjs`, `lambda-sam-compat.test.mjs`, and `rbac-auth.test.mjs`. |
| Typed frontend Phase 4 API client methods (`src/services/apiClient.ts`) | **Implemented and tested** | `oxlint` (0 errors), `tsc --noEmit`, and `vite build` pass. |
| Lambda adapter (`adapter.ts`), 4 modular Lambda handlers, and SAM template/spec route parity (`template.yaml`, `backend/api-gateway-lambdas.yaml`, `functions/lambda-specs.json`) | **Implemented and tested** | Offline YAML/JSON validation and `lambda-sam-compat.test.mjs` pass. |
| Neon PostgreSQL schema migrations (`001`–`008`), pooled/TLS config, and Secrets Manager loader | **Implemented and tested** | Covered by `backend/tests/phase3-neon-s3.test.mjs` and `v1-neon-s3.test.mjs`. |
| S3 presigned URL service (5 prefixes) and vault/files controllers | **Implemented but not tested against live AWS** | Presigning and IAM conditions implemented in `s3Service.ts` and `template.yaml`; requires live production S3 bucket verification. |
| Live API Gateway HTTP API + `CognitoJwtAuthorizer` + 4 deployed Lambda functions | **Implemented but not tested against live AWS** | Defined in `infrastructure/aws/template.yaml`; must be deployed and smoke-tested via `sam deploy`. |
| Amplify Hosting build & custom headers (`amplify.yml`) | **Requires AWS configuration** | `amplify.yml` exists in repo; Amplify app connection, branch settings, and env vars must be configured in AWS Console. |
| Production Cognito Hosted UI callback/logout URLs | **Requires AWS configuration** | Amplify/production origin URLs must be added to Cognito App Client `4cef2pvemeh3a2i8dfcibadum9`. |
| Production S3 bucket CORS policy & bucket policy | **Requires AWS configuration** | `DocumentsBucketName` is referenced externally by SAM and not created/modified by the template. |
| AWS Secrets Manager secret containing production Neon `DATABASE_URL` | **Requires credentials or external setup** | Requires real Neon production credentials stored securely in Secrets Manager (and optional KMS CMK ARN). |
| Optional custom domain + Route 53 Alias + ACM certificate (`us-east-1`) | **Requires credentials or external setup** | Requires domain ownership and validated ACM cert. |

---

## 8. Remaining Manual AWS Configuration Steps

1. **Create Secrets Manager Secret for Neon PostgreSQL:**
   Store the pooled production Neon connection string in AWS Secrets Manager (`us-east-1`) and note the resulting `DatabaseSecretArn` (plus optional `KmsKeyArn` if using SSE-KMS).
2. **Verify Production S3 Vault Bucket & CORS:**
   Confirm the target private S3 bucket blocks all public access, enables SSE-S3 (or SSE-KMS), and has a CORS policy allowing `PUT`, `GET`, and `HEAD` from the production Amplify origin (and `localhost:5173` for dev).
3. **Deploy Backend Stack with AWS SAM:**
   Build the backend TypeScript output (`cd backend && npm run build`) and run `sam build` + `sam deploy --guided` against `infrastructure/aws/template.yaml`, supplying `AppEnv=production`, `DatabaseSecretArn`, `DocumentsBucketName`, and `AllowedOrigins`.
4. **Configure AWS Amplify Hosting:**
   Connect the repository in AWS Amplify Hosting (it will detect `amplify.yml`). Set frontend environment variables (`VITE_API_BASE_URL` from SAM `ApiBaseUrl` output, `VITE_COGNITO_*`, and optional `VITE_CLOUDFRONT_DOMAIN`).
5. **Update Amazon Cognito Callback & Logout URLs:**
   In Cognito User Pool `us-east-1_blt6qzv6M` -> App Client `4cef2pvemeh3a2i8dfcibadum9`, add the deployed Amplify HTTPS origin to both **Allowed callback URLs** and **Allowed sign-out URLs**.
6. **Run Post-Deploy Smoke Tests:**
   Verify `GET <ApiBaseUrl>/health` returns `200`, confirm unauthenticated `GET <ApiBaseUrl>/api/v1/auth/me` returns `401`, and verify an authenticated Cognito login + S3 presigned upload/download end-to-end.

---

## 9. Exact Testing & Git Commands

### 9.1 Verification & Test Commands

```bash
# Frontend typecheck, build, and lint
npm run build
npm run lint

# Backend build, typecheck, and Phase 4 integration test suites (26/26 pass)
cd backend
npm run typecheck
npm run build
node --test tests/phase4-api-integration.test.mjs tests/lambda-sam-compat.test.mjs tests/rbac-auth.test.mjs

# Additional domain test suites
node --test tests/phase3-neon-s3.test.mjs
node --test tests/smart-peer-connect.test.mjs
node --test tests/peer-lifecycle-notifications-sessions.test.mjs
node --test tests/unified-peer-teach.test.mjs
node --test tests/v1-neon-s3.test.mjs
```

### 9.2 AWS SAM Validation (Requires AWS SAM CLI)

```bash
cd infrastructure/aws
sam validate --template-file template.yaml --lint
```

### 9.3 Git Commit & Push Commands for Phase 4

```bash
git status
git add architecture/aws/phase-4/README.md
git commit -m "docs(phase-4): add backend API and AWS integration documentation"
git push
```
