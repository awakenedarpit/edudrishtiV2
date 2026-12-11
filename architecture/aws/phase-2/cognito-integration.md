# Phase 2 Amazon Cognito Integration Guide

## 1. Overview & Existing Pool Reuse

Phase 2 reuses EduDrishti's existing Amazon Cognito User Pool and App Client in **`us-east-1`** across development, staging, and production without creating a duplicate identity directory:

| Setting | Verified Value | Where Configured |
| :--- | :--- | :--- |
| **Region** | `us-east-1` | `VITE_COGNITO_REGION` / `VITE_AWS_REGION` ([awsConfig.ts](../../../src/config/awsConfig.ts)), `CognitoRegion` ([template.yaml](../../../infrastructure/aws/template.yaml)) |
| **User Pool ID** | `us-east-1_blt6qzv6M` | `VITE_COGNITO_USER_POOL_ID`, `COGNITO_USER_POOL_ID` ([env.ts](../../../backend/src/config/env.ts)) |
| **App Client ID** | `4cef2pvemeh3a2i8dfcibadum9` | `VITE_COGNITO_CLIENT_ID`, `COGNITO_CLIENT_ID` |
| **OIDC Authority / Issuer** | `https://cognito-idp.us-east-1.amazonaws.com/us-east-1_blt6qzv6M` | `cognitoAuthConfig.authority`, API Gateway `JwtConfiguration.issuer`, `auth.ts:getCognitoIssuer()` |
| **JWKS Endpoint** | `https://cognito-idp.us-east-1.amazonaws.com/us-east-1_blt6qzv6M/.well-known/jwks.json` | `backend/src/middleware/auth.ts:getCognitoJwksUrl()` |

See [authentication-architecture.md](../authentication-architecture.md) for the Phase 1 sequence diagram and architectural rationale.

---

## 2. Dual Authentication Flows (OIDC PKCE + Direct IDP)

### 2.1 OIDC Authorization Code + PKCE (`react-oidc-context`)

`src/main.tsx` wraps `<App />` in `<AuthProvider {...cognitoAuthConfig}>` configured in [src/config/awsConfig.ts](../../../src/config/awsConfig.ts):
- `authority`: `https://cognito-idp.${awsEnvConfig.cognitoRegion}.amazonaws.com/${awsEnvConfig.cognitoUserPoolId}`
- `client_id`: `awsEnvConfig.cognitoClientId` (`4cef2pvemeh3a2i8dfcibadum9`)
- `redirect_uri` & `post_logout_redirect_uri`: `VITE_COGNITO_REDIRECT_URI` (defaults dynamically to `window.location.origin`)
- `response_type`: `'code'`
- `scope`: `'phone openid email'`
- `onSigninCallback`: strips `code`, `state`, and `session_state` from the URL via `window.history.replaceState` so refreshing after login does not replay an expired authorization code.

### 2.2 Direct Cognito IDP Flows (`src/services/cognitoAuth.ts`)

For embedded portal logins and password lifecycle actions without leaving the SPA, [src/services/cognitoAuth.ts](../../../src/services/cognitoAuth.ts) invokes `https://cognito-idp.${region}.amazonaws.com/` (`AWSCognitoIdentityProviderService.<action>`):
- `signIn`: `InitiateAuth` (`AuthFlow: 'USER_PASSWORD_AUTH'`) returning `AUTHENTICATED` or `NEW_PASSWORD_REQUIRED` challenge.
- `completeNewPassword`: `RespondToAuthChallenge` (`ChallengeName: 'NEW_PASSWORD_REQUIRED'`) for administrator-provisioned first-time logins.
- `forgotPassword` / `confirmForgotPassword`: `ForgotPassword` and `ConfirmForgotPassword`.
- `changePassword`: `ChangePassword` using the user's Cognito `AccessToken`.
- `refreshSession`: `InitiateAuth` (`AuthFlow: 'REFRESH_TOKEN_AUTH'`, preserving existing `refreshToken` if Cognito does not rotate it).

### 2.3 Client Token Precedence (`getActiveAuthToken`)

`getActiveAuthToken()` resolves bearer tokens in order:
1. In-memory `oidcBearerToken` (OIDC PKCE `id_token` / `access_token`).
2. `getLocalAuthToken()` (`edudrishti_local_session` — local dev/transition bridge only).
3. `getStoredSession()?.idToken` (`edudrishti_cognito_session` in `sessionStorage` or `localStorage`, automatically rejecting tokens within a **30-second** clock-skew window: `Date.now() >= expiresAt - 30_000`).

---

## 3. CloudFront Callback & Console Checklist

Before cutting over to CloudFront or a custom domain, verify every item below in the **AWS Cognito Console** for User Pool `us-east-1_blt6qzv6M` / App Client `4cef2pvemeh3a2i8dfcibadum9`:

- [ ] **Allowed callback URLs** include:
  - `https://<FRONTEND_DISTRIBUTION_DOMAIN>` (and `https://<CUSTOM_DOMAIN>` if configured)
  - `http://localhost:5173` (for local Vite development)
- [ ] **Allowed sign-out URLs** include the exact same origins (`https://<FRONTEND_DISTRIBUTION_DOMAIN>`, optional `https://<CUSTOM_DOMAIN>`, `http://localhost:5173`).
- [ ] **OAuth 2.0 grant types**: `Authorization code grant` enabled (`response_type: 'code'`), `Implicit grant` disabled.
- [ ] **OpenID Connect scopes**: `openid`, `email`, `phone` enabled.
- [ ] **Authentication flows**: `ALLOW_USER_PASSWORD_AUTH`, `ALLOW_REFRESH_TOKEN_AUTH`, and `ALLOW_USER_SRP_AUTH` enabled on App Client `4cef2pvemeh3a2i8dfcibadum9`.
- [ ] **Hosted UI domain (`VITE_COGNITO_DOMAIN`)**: configured if using `signinRedirect()` / Hosted UI logout.
- [ ] **Self-registration disabled**: `AllowAdminCreateUserOnly: true` (closed portal; admins provision accounts via `AuthIdentityFunction` when `COGNITO_PROVISIONING_ENABLED=true`).
- [ ] **Groups & Custom Attributes**: Groups `STUDENT`, `ADMIN`, `SUPER_ADMIN` and custom attributes `custom:role`, `custom:memberId` exist.

---

## 4. Two-Layer Defense-in-Depth (Gateway + Lambda RBAC)

API Gateway's `CognitoJwtAuthorizer` is **only the first perimeter**. Every protected route in all 4 Lambdas continues to enforce `requireAuth` (`backend/src/middleware/auth.ts`):

1. **Layer 1 — API Gateway `CognitoJwtAuthorizer`**:
   - Validates RS256 signature via Cognito JWKS, `iss`, `aud`/`client_id`, and `exp` at the edge before invoking Lambda.
2. **Layer 2 — Lambda Middleware (`backend/src/middleware/auth.ts`)**:
   - **JWKS RS256 Verification (`verifyJwtToken`)**: Caches Cognito public keys from `/.well-known/jwks.json` (`JWKS_CACHE_TTL_MS = 10m`), enforces `token_use === 'id'` (`claims.aud === COGNITO_CLIENT_ID`) or `token_use === 'access'` (`claims.client_id === COGNITO_CLIENT_ID`), and rejects `'challenge'` tokens (`401 INVALID_TOKEN_USE`).
   - **Revocation Blacklist (`revoked_tokens`)**: Computes `jti:<jti>` or `sha256:<hash>` and rejects logged-out tokens (`401 TOKEN_REVOKED`) even before Cognito `exp` expires.
   - **Authoritative Directory & `cognito_sub` Backfill (`findAuthoritativeUser`)**: Resolves `users` by `cognito_sub = $1 OR id = $1`, falling back to `LOWER(email)` and backfilling `cognito_sub` on first Cognito sign-in. Missing rows return `403 USER_NOT_PROVISIONED`.
   - **Activation Gate (`status = 'ACTIVE'`)**: Deactivated accounts immediately receive `403 ACCOUNT_DEACTIVATED`.
   - **Zero-Trust DB RBAC**: `requireRole` and `requirePermission` evaluate only the PostgreSQL `users.role` (`STUDENT`, `ADMIN`, `SUPER_ADMIN`) and `users.permissions`, never trusting client claims.

> [!NOTE]
> **Phase 2 Transition Endpoints:** `POST /api/v1/auth/local-login` and `POST /api/v1/auth/complete-new-password` remain open in `template.yaml` during Phase 2 while `AppContext.tsx` transitions credential logins cleanly. In Phase 3 production hardening, guard `HS256` / `local-login` behind `!env.IS_PRODUCTION` and require Cognito RS256 exclusively.

---

## 5. Frontend `401` Silent Refresh, Logout & `403` Handling

Phase 2 wired production-ready `401`/`403` session resilience in [src/services/apiClient.ts](../../../src/services/apiClient.ts) and [src/context/AppContext.tsx](../../../src/context/AppContext.tsx):

1. **Deduplicated Silent Token Refresh (`attemptSilentTokenRefresh`)**:
   - When an authenticated API call (`!options.skipAuth`) has no active token (e.g., within the 30s expiry window) or receives **HTTP `401`**, `apiClient.ts` invokes the registered `setTokenRefreshHandler` once (`inFlightTokenRefresh` deduplicates concurrent requests).
   - `AppContext.tsx` first attempts `refreshStoredCognitoSession()` (`REFRESH_TOKEN_AUTH` via `cognitoAuth.refreshSession`), and if an OIDC PKCE session is active, falls back to `oidcSigninSilentRef.current()`.
   - On success, `apiClient.ts` retries the original HTTP request **once** (`_retriedAfterRefresh: true`) with the new Bearer token.
2. **Unrecoverable `401` -> Clean Session Expiry (`handleSessionExpired`)**:
   - If no refresh token is available or refresh fails, `apiClient.ts` invokes `registerUnauthorizedHandler` (`handleSessionExpired`), which clears local/Cognito/OIDC session state, shows clear expiry feedback, and lets `StudentRoute` / `AdminRoute` / `SuperAdminRoute` redirect to the appropriate login portal (`/login`, `/admin/login`, or `/super-admin/login`).
   - `logoutBackend` passes `suppressUnauthorizedHandler: true` so intentional sign-out does not trigger duplicate expiry warnings.
3. **Structured `403` Differentiation (`handleForbiddenError`)**:
   - `403 ACCOUNT_DEACTIVATED` -> transitions directly to `<AccountDeactivatedScreen />`.
   - `403 PORTAL_UNAUTHORIZED` -> transitions to `<UnauthorizedPortalScreen />`.
   - Feature-level `403` (e.g., missing permission or restricted action) -> surfaces a deduplicated error toast **without** logging the user out.
