# Authentication & Authorization Architecture

## 1. Overview & Security Posture

EduDrishti's authentication and authorization design enforces **zero public self-registration**, **stateless cryptographic token verification**, **authoritative PostgreSQL directory resolution**, and **server-side Role-Based Access Control (RBAC)** across three isolated portals (`STUDENT`, `ADMIN`, and `SUPER_ADMIN`).

In the AWS production architecture, **Amazon Cognito** serves as the sole external Identity Provider (IdP) in `us-east-1`, **Amazon API Gateway (HTTP API)** enforces edge JWT validation via a Cognito JWT Authorizer, and **AWS Lambda** (`auth-identity-fn` and sibling domain Lambdas running `backend/src/middleware/auth.ts`) performs defense-in-depth verification against **Amazon Aurora PostgreSQL** (`users`, `revoked_tokens`, `audit_logs`).

> [!IMPORTANT]
> Frontend route guards and decoded JWT role claims are treated strictly as UI hints. Authorization decisions on the backend rely exclusively on the verified token subject/email resolved against the authoritative `users` table in PostgreSQL (`status = 'ACTIVE'`, `role`, and `permissions`).

---

## 2. Existing Amazon Cognito Configuration

The repository already integrates with a provisioned Amazon Cognito User Pool in `us-east-1`, configured across both the React SPA (`src/config/awsConfig.ts`, `src/main.tsx`, `src/services/cognitoAuth.ts`) and the Express backend (`backend/src/config/env.ts`, `backend/src/middleware/auth.ts`, `backend/src/services/adminService.ts`):

| Parameter | Value / Implementation | Source in Repository |
| :--- | :--- | :--- |
| **AWS Region** | `us-east-1` (`VITE_AWS_REGION`, `COGNITO_REGION`) | [awsConfig.ts](../../src/config/awsConfig.ts#L4-L50), [env.ts](../../backend/src/config/env.ts#L63-L65) |
| **User Pool ID** | `us-east-1_blt6qzv6M` (`VITE_COGNITO_USER_POOL_ID`, `COGNITO_USER_POOL_ID`) | [awsConfig.ts](../../src/config/awsConfig.ts#L5-L50), [env.ts](../../backend/src/config/env.ts#L66) |
| **App Client ID** | `4cef2pvemeh3a2i8dfcibadum9` (`VITE_COGNITO_CLIENT_ID`, `COGNITO_CLIENT_ID`) | [awsConfig.ts](../../src/config/awsConfig.ts#L6-L52), [env.ts](../../backend/src/config/env.ts#L67) |
| **OIDC Authority / Issuer** | `https://cognito-idp.us-east-1.amazonaws.com/us-east-1_blt6qzv6M` | [awsConfig.ts](../../src/config/awsConfig.ts#L73), [auth.ts](../../backend/src/middleware/auth.ts#L134-L136) |
| **JWKS Endpoint** | `https://cognito-idp.us-east-1.amazonaws.com/us-east-1_blt6qzv6M/.well-known/jwks.json` | [auth.ts](../../backend/src/middleware/auth.ts#L138-L140) |
| **OIDC PKCE Integration** | `react-oidc-context` `3.3.1` + `oidc-client-ts` `3.5.0` (`response_type: 'code'`, `scope: 'phone openid email'`) | [main.tsx](../../src/main.tsx), [awsConfig.ts](../../src/config/awsConfig.ts#L72-L89) |
| **Direct Cognito IDP API** | `POST https://cognito-idp.<region>.amazonaws.com/` (`AWSCognitoIdentityProviderService.<action>`) | [cognitoAuth.ts](../../src/services/cognitoAuth.ts#L66-L136) |

### 2.1 Dual Client Sign-In Mechanisms

1. **OIDC Authorization Code + PKCE (`react-oidc-context`)**:
   - `src/main.tsx` wraps `<App />` in `<AuthProvider {...cognitoAuthConfig}>`.
   - `AppContext.tsx` (`startCognitoLogin`) triggers `signinRedirect()` against the Cognito Hosted UI (`VITE_COGNITO_DOMAIN`).
   - `onSigninCallback` in [awsConfig.ts](../../src/config/awsConfig.ts#L79-L88) strips `code`, `state`, and `session_state` query parameters via `window.history.replaceState`.
   - The in-memory OIDC `id_token`/`access_token` is registered via `setOidcAccessToken()` in [cognitoAuth.ts](../../src/services/cognitoAuth.ts#L172-L177).

2. **Direct Cognito IDP Actions (`src/services/cognitoAuth.ts`)**:
   - `signIn`: calls `InitiateAuth` with `AuthFlow: 'USER_PASSWORD_AUTH'`, handling both `AUTHENTICATED` and `NEW_PASSWORD_REQUIRED` challenge responses.
   - `completeNewPassword`: calls `RespondToAuthChallenge` (`ChallengeName: 'NEW_PASSWORD_REQUIRED'`) for administrator-provisioned first-time logins.
   - `forgotPassword` / `confirmForgotPassword`: invokes Cognito `ForgotPassword` and `ConfirmForgotPassword` flows.
   - `changePassword`: invokes Cognito `ChangePassword` using the user's `AccessToken`.
   - `refreshSession`: invokes `InitiateAuth` with `AuthFlow: 'REFRESH_TOKEN_AUTH'`.

3. **Bearer Token Resolution Precedence (`getActiveAuthToken`)**:
   - `apiClient.ts` attaches `Authorization: Bearer <token>` resolved by `getActiveAuthToken()` in [cognitoAuth.ts](../../src/services/cognitoAuth.ts#L239-L241):
     1. In-memory `oidcBearerToken` (OIDC PKCE session)
     2. `getLocalAuthToken()` (`edudrishti_local_session` in `sessionStorage` / `localStorage`)
     3. `getStoredSession()?.idToken` (`edudrishti_cognito_session` in `sessionStorage` / `localStorage`, rejecting tokens within 30 seconds of `expiresAt`)

### 2.2 Unverified AWS Console Assumptions

The following Cognito User Pool settings live in the AWS Console and cannot be verified solely from repository files:
- Configured Hosted UI callback URLs and sign-out URLs for the production CloudFront domain (`VITE_COGNITO_REDIRECT_URI`).
- Whether `ALLOW_USER_PASSWORD_AUTH` and `ALLOW_REFRESH_TOKEN_AUTH` are enabled on App Client `4cef2pvemeh3a2i8dfcibadum9`.
- Whether Cognito Groups (`STUDENT`, `ADMIN`, `SUPER_ADMIN`) and custom attributes (`custom:role`, `custom:memberId`) are pre-created in `us-east-1_blt6qzv6M`.

---

## 3. End-to-End Authentication & Defense-in-Depth Flow

In production on AWS, authentication verification operates as a **two-layer defense-in-depth pipeline**:

### Layer 1: API Gateway HTTP API Cognito JWT Authorizer (Edge Gate)
- **API Gateway HTTP API** (`/api/v1/*`) validates incoming `Authorization: Bearer <jwt>` headers before invoking backend Lambdas (`auth-identity-fn`, `academics-vault-fn`, `groups-collab-fn`, `peer-matching-api-fn`):
  - **Issuer**: `https://cognito-idp.us-east-1.amazonaws.com/us-east-1_blt6qzv6M`
  - **Audience**: `4cef2pvemeh3a2i8dfcibadum9`
  - Unauthenticated or malformed/expired tokens are rejected at the API Gateway edge with `401` without incurring Lambda cold starts, RDS Proxy queries, or compute cost.
  - Publicly reachable endpoints (`/api/v1/health`, `/api/v1/register`, `/api/v1/signup`, `/api/v1/auth/register`, `/api/v1/auth/signup`) remain unattached to the JWT authorizer so health checks succeed and disabled signup routes explicitly return `403 PUBLIC_REGISTRATION_DISABLED` with security logging.

### Layer 2: Lambda Middleware Verification (`backend/src/middleware/auth.ts`)
Even after API Gateway accepts a JWT, every protected route runs `requireAuth` inside the Lambda execution path, enforcing checks that API Gateway cannot perform natively:

1. **JWKS RS256 Signature & Claim Verification (`verifyJwtToken`)**:
   - Fetches and caches Cognito public keys from `/.well-known/jwks.json` (`JWKS_CACHE_TTL_MS = 10 minutes`, `JWKS_MIN_REFRESH_INTERVAL_MS = 30 seconds`).
   - Verifies `RSA-SHA256` signature matching `header.kid`, validates `iss === getCognitoIssuer()`, and checks `exp` / `nbf`.
   - Enforces `token_use`:
     - `token_use === 'id'` requires `claims.aud === COGNITO_CLIENT_ID`.
     - `token_use === 'access'` requires `claims.client_id === COGNITO_CLIENT_ID`.
     - Any other `token_use` (including `'challenge'`) is rejected with `401 INVALID_TOKEN_USE`.
2. **Token Revocation Check (`revoked_tokens`)**:
   - Computes `tokenKey` (`jti:<jti>` when `jti` is present, otherwise `sha256:<hex>`).
   - Queries Aurora PostgreSQL (`isTokenRevoked`): `SELECT token_key FROM revoked_tokens WHERE token_key = $1 AND expires_at_ms > $2 LIMIT 1`.
   - Revoked tokens fail with `401 TOKEN_REVOKED`, closing the stateless JWT logout gap.
3. **Authoritative User Lookup & `cognito_sub` Backfill (`findAuthoritativeUser`)**:
   - Queries `users` by `WHERE cognito_sub = $1 OR id = $1`.
   - If not matched by `sub`, falls back to `WHERE LOWER(email) = LOWER($1)`. When `provider === 'cognito'` and `matchedRow.cognito_sub IS NULL`, automatically backfills `users.cognito_sub` for seamless Cognito migration.
   - Users missing from the PostgreSQL directory are blocked with `403 USER_NOT_PROVISIONED`.
4. **Account Activation Gate**:
   - Enforces `user.status === 'ACTIVE'`; deactivated accounts receive `403 ACCOUNT_DEACTIVATED`.
5. **Zero Trust in Frontend Role Claims**:
   - `req.auth.user.role` and `req.auth.user.permissions` are loaded exclusively from the Aurora `users` row—never from client-supplied claims, headers, or request payloads.
   - `updateMyProfile` (`backend/src/services/authService.ts`) explicitly rejects attempts to modify `RESTRICTED_PROFILE_FIELDS` (`403 ROLE_ELEVATION_FORBIDDEN`), and `createStudent` rejects non-`STUDENT` role assignments (`403 ROLE_ELEVATION_FORBIDDEN`).

---

## 4. Mermaid Diagram #5: Authentication and Authorization Flow

```mermaid
sequenceDiagram
    autonumber
    actor User as "Student / Admin / Super Admin"
    participant SPA as "React SPA (CloudFront + S3)"
    participant Cognito as "Amazon Cognito (us-east-1_blt6qzv6M)"
    participant APIGW as "API Gateway HTTP API (JWT Authorizer)"
    participant Lambda as "Lambda (auth-identity-fn / API Fns)"
    participant DB as "Aurora PostgreSQL (users, revoked_tokens)"

    User->>SPA: "Open portal (/login, /admin/login, /super-admin/login)"
    alt "OIDC PKCE Flow (react-oidc-context)"
        SPA->>Cognito: "Redirect /authorize (response_type=code, PKCE)"
        Cognito-->>SPA: "Authorization code callback"
        SPA->>Cognito: "POST /oauth2/token (code + code_verifier)"
        Cognito-->>SPA: "ID Token + Access Token + Refresh Token"
    else "Direct Cognito IDP (cognitoAuth.ts)"
        SPA->>Cognito: "InitiateAuth (USER_PASSWORD_AUTH)"
        alt "First-login temp password"
            Cognito-->>SPA: "Challenge NEW_PASSWORD_REQUIRED"
            SPA->>Cognito: "RespondToAuthChallenge (NEW_PASSWORD)"
        end
        Cognito-->>SPA: "ID Token + Access Token + Refresh Token"
    end

    SPA->>APIGW: "GET /api/v1/auth/me (Authorization: Bearer JWT)"
    APIGW->>APIGW: "Validate RS256 signature, iss, aud, exp via Cognito JWKS"
    alt "Invalid or expired JWT at edge"
        APIGW-->>SPA: "401 Unauthorized"
    else "Edge check passes"
        APIGW->>Lambda: "Invoke Lambda with Bearer JWT"
        Lambda->>Lambda: "verifyJwtToken: RS256 JWKS + token_use (id/access)"
        Lambda->>DB: "SELECT FROM revoked_tokens WHERE token_key = $1"
        DB-->>Lambda: "Not revoked"
        Lambda->>DB: "SELECT FROM users WHERE cognito_sub = $1 OR LOWER(email) = LOWER($2)"
        DB-->>Lambda: "Authoritative row (id, role, permissions, status)"
        alt "Not provisioned or status != ACTIVE"
            Lambda-->>SPA: "403 USER_NOT_PROVISIONED / ACCOUNT_DEACTIVATED"
        else "Active user authorized"
            Lambda->>Lambda: "requireRole / requirePermission using DB role only"
            Lambda-->>SPA: "200 OK (User + Portal Hydration)"
        end
    end
```

---

## 5. `LOCAL_JWT_SECRET` Decision & Production Migration Path

### 5.1 Current Implementation in Repository

Currently, [backend/src/middleware/auth.ts](../../backend/src/middleware/auth.ts#L457-L481) supports two JWT verification paths:
- **Cognito RS256** (`header.alg === 'RS256'`) verified via Cognito JWKS.
- **Local HS256** (`header.alg === 'HS256'`, `iss = 'edudrishti-local'`, `aud = COGNITO_CLIENT_ID`), issued by `POST /api/v1/auth/local-login` (`authService.localLogin`) and `POST /api/v1/auth/complete-new-password` (`authService.completeNewPassword`) using `scrypt` hashes in `users.password_hash` and signed with `env.LOCAL_JWT_SECRET`.

In [backend/src/config/env.ts](../../backend/src/config/env.ts#L139-L140), if `LOCAL_JWT_SECRET` is omitted, it falls back to `randomBytes(32).toString('hex')` at process startup. In `AppContext.tsx`, `loginWithCredentials` currently calls `/api/v1/auth/local-login`.

### 5.2 Production AWS Decision

**Decision**: **Retire `LOCAL_JWT_SECRET` and `/api/v1/auth/local-login` in AWS Production (Cognito-Only RS256)**; retain the HS256 path strictly for local development and automated test suites when `NODE_ENV !== 'production'`.

**Rationale**:
1. **API Gateway Compatibility**: API Gateway's native Cognito JWT Authorizer only trusts RS256 tokens issued by `us-east-1_blt6qzv6M`; HS256 `edudrishti-local` tokens would be rejected at the edge unless the JWT Authorizer were removed.
2. **Stateless Lambda Safety**: An ephemeral `randomBytes(32)` fallback secret breaks token validation across concurrent Lambda execution environments.
3. **Unified Credential Lifecycle**: Cognito natively handles `NEW_PASSWORD_REQUIRED`, `ForgotPassword`, `ConfirmForgotPassword`, `ChangePassword`, account disablement, and refresh tokens without maintaining parallel password verification in Lambda.

### 5.3 Migration Path (Local Dev Fallback -> Cognito-Only Production)

1. **Phase A (Pre-Cutover)**: Verify `ALLOW_USER_PASSWORD_AUTH` (or Hosted UI OIDC PKCE) in Cognito User Pool `us-east-1_blt6qzv6M`, and provision all existing DB users into Cognito with `COGNITO_PROVISIONING_ENABLED=true` (or bootstrap script).
2. **Phase B (Frontend Switch)**: Update `AppContext.tsx` (`loginWithCredentials`) to authenticate via `src/services/cognitoAuth.ts` (`signIn` / `completeNewPassword`) or Hosted UI PKCE instead of calling `/api/v1/auth/local-login`, keeping `cognito_sub` backfill active in `findAuthoritativeUser` for any pre-existing email-matched rows.
3. **Phase C (Backend Hardening)**: Guard `/api/v1/auth/local-login` and `/api/v1/auth/complete-new-password` behind `NODE_ENV !== 'production'` (returning `410 GONE` or `404` in production), reject `HS256` tokens in `verifyJwtToken` when `env.IS_PRODUCTION === true`, and enable the API Gateway Cognito JWT Authorizer.

---

## 6. Account Types, RBAC Matrix, Provisioning & Token Lifecycle

### 6.1 Three Account Types & RBAC Matrix

| Account Type (`users.role`) | Frontend Route Guard | Portal Access | Backend Enforcement (`auth.ts`) | Permitted Capabilities |
| :--- | :--- | :--- | :--- | :--- |
| **`STUDENT`** | `StudentRoute` ([App.tsx](../../src/App.tsx#L80-L111)) | `/student/*` (`/student/dashboard`, `/student/pyqs`, `/student/resources`, `/student/notes-pool`, `/student/peer-connect`, `/student/tutoring`, `/student/groups/*`) | `requireAuth` + `requireRole('STUDENT')` on student-only mutations | View academic catalog, download/upload approved resources & notes pool, join/manage study groups, publish learning opportunities, send/respond to peer matches, schedule/rate collaborations, manage own profile & notifications. |
| **`ADMIN`** (Portal Administrator) | `AdminRoute` ([App.tsx](../../src/App.tsx#L113-L146)) | `/admin/*` (`/admin/dashboard`, `/admin/students`, `/admin/academics`, `/admin/pyqs`, `/admin/resources`, `/admin/account`) | `requireAuth` + `requirePermission(...)` | Scoped by `users.permissions` (`DEFAULT_ADMIN_PERMISSIONS`: `manage_students`, `manage_pyqs`, `manage_resources`, `manage_academics`, `view_audit_logs`). Cannot access `/admin/admins*` or `SuperAdminRoute`. |
| **`SUPER_ADMIN`** | `AdminRoute` + `SuperAdminRoute` ([App.tsx](../../src/App.tsx#L148-L179)) | `/admin/*` + `/admin/admins` (`SuperAdminRoute`) | `requireAuth` + `requireRole('SUPER_ADMIN')`; bypasses `requirePermission` | Full administrative access (`ALL_ADMIN_PERMISSIONS` including `manage_admins`), exclusive management of `ADMIN` and `SUPER_ADMIN` accounts (`GET/POST/PATCH /api/v1/admin/admins*`), protected against demoting/deactivating the last active `SUPER_ADMIN` (`LAST_SUPER_ADMIN_PROTECTED`). |

### 6.2 Zero Public Registration & Admin-Only Provisioning

- **No Public Signup UI**: [src/App.tsx](../../src/App.tsx) defines no `/register` or `/signup` routes; unauthenticated visitors are redirected to `/login` (`RootRedirect`).
- **Blocked Backend Registration Endpoints**: Both [routes/index.ts](../../backend/src/routes/index.ts#L23-L24) and [routes/auth.ts](../../backend/src/routes/auth.ts#L15-L16) bind `POST /register` and `POST /signup` (`/api/v1/register`, `/api/v1/signup`, `/api/v1/auth/register`, `/api/v1/auth/signup`) to `blockPublicRegistration`, returning `403 PUBLIC_REGISTRATION_DISABLED` and emitting a `PUBLIC_REGISTRATION_BLOCKED` security log.
- **Cognito Admin-Only User Creation & Sync (`adminService.ts`)**:
  - When `COGNITO_PROVISIONING_ENABLED === true`, `createStudent` and `createAdmin` execute `syncCognitoUserCreate`:
    - `AdminCreateUserCommand` (`MessageAction: 'SUPPRESS'`, `email_verified: 'true'`, `name`, `custom:role`, `custom:memberId`, temporary password).
    - `AdminAddUserToGroupCommand` adding the user to the matching Cognito group (`STUDENT`, `ADMIN`, or `SUPER_ADMIN`).
  - Role or status updates (`updateStudent`, `updateAdmin`) invoke `syncCognitoStatusAndRole`:
    - Role changes execute `AdminRemoveUserFromGroupCommand` + `AdminAddUserToGroupCommand`.
    - Status transitions execute `AdminDisableUserCommand` (`INACTIVE`) or `AdminEnableUserCommand` (`ACTIVE`).
  - Initial bootstrap is performed via `backend/scripts/bootstrap-neon-super-admin.ts` (adapted for Aurora PostgreSQL during migration).

### 6.3 Token Expiration, Refresh & Revocation

| Lifecycle Stage | Mechanism | Repository Details |
| :--- | :--- | :--- |
| **Token Expiration** | `exp` claim validated on both client and backend | `getStoredSession()` in `cognitoAuth.ts` applies a **30-second clock-skew buffer** (`Date.now() >= expiresAt - 30_000`); `assertTimeClaims()` in `auth.ts` rejects expired (`nowSec >= claims.exp`) or not-yet-active (`nbf`) tokens with `401 TOKEN_EXPIRED`. |
| **Token Refresh** | Cognito `REFRESH_TOKEN_AUTH` / OIDC silent renew | `refreshSession()` in `cognitoAuth.ts` calls `InitiateAuth` with `AuthFlow: 'REFRESH_TOKEN_AUTH'` and `REFRESH_TOKEN`, preserving the existing refresh token if Cognito does not rotate it. |
| **Logout & Revocation** | PostgreSQL `revoked_tokens` blacklist + `audit_logs` | `POST /api/v1/auth/logout` (`authService.logoutSession`) extracts `tokenKey` (`jti:<jti>` or `sha256:<hash>`) and `expires_at_ms`, upserts into `revoked_tokens`, and logs an `auth` audit event. `maintenance-expiry-fn` periodically prunes expired rows using `idx_revoked_tokens_expires_at`. |
| **Account Deactivation** | Immediate enforcement in Cognito & Aurora | Setting `status = 'INACTIVE'` in `users` blocks API calls on the very next request (`403 ACCOUNT_DEACTIVATED`) even before JWT `exp` is reached, while `AdminDisableUserCommand` blocks new Cognito token issuance. |
