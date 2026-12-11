# Phase 2 API Gateway HTTP API Configuration

## 1. Overview

EduDrishti's Phase 2 backend exposes a single **Amazon API Gateway HTTP API (`AWS::Serverless::HttpApi` — `EduDrishtiHttpApi`)** on the `$default` stage, routing `/api/v1/*` (and `/health`) to the 4 modular Lambda functions (`payloadFormatVersion: "2.0"`).

Reference sources:
- SAM resource definition: [infrastructure/aws/template.yaml](../../../infrastructure/aws/template.yaml)
- Modular backend reference: [infrastructure/aws/backend/api-gateway-lambdas.yaml](../../../infrastructure/aws/backend/api-gateway-lambdas.yaml)
- Function & route spec: [infrastructure/aws/functions/lambda-specs.json](../../../infrastructure/aws/functions/lambda-specs.json)
- Express route mounts: [backend/src/routes/index.ts](../../../backend/src/routes/index.ts)

---

## 2. Complete Route Ownership & Authorizer Matrix

`EduDrishtiHttpApi` sets `CognitoJwtAuthorizer` as the **DefaultAuthorizer** for all routes. Only explicitly exempted routes set `Auth.Authorizer: NONE`.

### 2.1 `AuthIdentityFunction` (`authIdentityHandler.handler`)

| Method | Path | Gateway Auth | Purpose / Backend Controller |
| :--- | :--- | :--- | :--- |
| `GET` | `/health` | **Open (`NONE`)** | Root health check (`healthController.getHealth` -> DB + S3/Cognito status) |
| `GET` | `/api/v1/health` | **Open (`NONE`)** | Versioned API health check (`healthController.getHealth`) |
| `POST` | `/api/v1/register` | **Open (`NONE`)** | Closed-portal guard (`blockPublicRegistration` -> `403 PUBLIC_REGISTRATION_DISABLED`) |
| `POST` | `/api/v1/signup` | **Open (`NONE`)** | Closed-portal guard (`blockPublicRegistration` -> `403 PUBLIC_REGISTRATION_DISABLED`) |
| `POST` | `/api/v1/auth/register` | **Open (`NONE`)** | Closed-portal guard (`blockPublicRegistration` -> `403 PUBLIC_REGISTRATION_DISABLED`) |
| `POST` | `/api/v1/auth/signup` | **Open (`NONE`)** | Closed-portal guard (`blockPublicRegistration` -> `403 PUBLIC_REGISTRATION_DISABLED`) |
| `POST` | `/api/v1/auth/local-login` | **Open (`NONE`)** | Phase 2 transition endpoint for local/email credential login (retired in Phase 3 Cognito-only cutover) |
| `POST` | `/api/v1/auth/complete-new-password` | **Open (`NONE`)** | Phase 2 transition endpoint for initial password challenge completion |
| `ANY` | `/api/v1/auth/{proxy+}` | **`CognitoJwtAuthorizer`** | `/auth/me`, `/auth/logout`, `/auth/change-password`, `/auth/profile` |
| `ANY` | `/api/v1/users/{proxy+}` | **`CognitoJwtAuthorizer`** | `/users/me` profile lookups/updates |
| `ANY` | `/api/v1/admin/{proxy+}` | **`CognitoJwtAuthorizer`** | `/admin/students*`, `/admin/admins*`, `/admin/audit-logs*` (RBAC enforced inside Express) |

> [!NOTE]
> **Why Closed Signup Routes Are `NONE` at the Gateway:** Keeping `/register` and `/signup` unauthenticated allows `AuthIdentityFunction` to return the structured `403 PUBLIC_REGISTRATION_DISABLED` JSON envelope and emit a `SECURITY` log event (`PUBLIC_REGISTRATION_BLOCKED`) rather than masking attempts as generic `401` gateway errors.

### 2.2 `AcademicsVaultFunction` (`academicsVaultHandler.handler`)

All routes use **`CognitoJwtAuthorizer`**:
- `ANY /api/v1/academics/{proxy+}` (academic years, branches, semesters)
- `ANY /api/v1/subjects` and `ANY /api/v1/subjects/{proxy+}`
- `ANY /api/v1/pyqs` and `ANY /api/v1/pyqs/{proxy+}`
- `ANY /api/v1/resources` and `ANY /api/v1/resources/{proxy+}`
- `ANY /api/v1/notes-pool` and `ANY /api/v1/notes-pool/{proxy+}`
- `ANY /api/v1/files` and `ANY /api/v1/files/{proxy+}` (presigned S3 PUT/GET + `confirm-upload`)

### 2.3 `GroupsCollabFunction` (`groupsCollabHandler.handler`)

All routes use **`CognitoJwtAuthorizer`**:
- `ANY /api/v1/groups` and `ANY /api/v1/groups/{proxy+}`
- `ANY /api/v1/study-groups` and `ANY /api/v1/study-groups/{proxy+}`
- `ANY /api/v1/dashboard/{proxy+}` (student & admin summary dashboards)

### 2.4 `PeerMatchingApiFunction` (`peerMatchingApiHandler.handler`)

All routes use **`CognitoJwtAuthorizer`**:
- `ANY /api/v1/learning-opportunities` and `ANY /api/v1/learning-opportunities/{proxy+}`
- `ANY /api/v1/peer/{proxy+}` (peer profiles, availability slots, match requests, blocks, collaborations, sessions, feedback)
- `ANY /api/v1/notifications` and `ANY /api/v1/notifications/{proxy+}`
- `ANY /api/v1/tutors` and `ANY /api/v1/tutors/{proxy+}` (`peerLearningRouter`)
- `ANY /api/v1/matching/{proxy+}` (`peerLearningRouter` recommendations & accept/decline)

---

## 3. `CognitoJwtAuthorizer` Configuration

Configured on `EduDrishtiHttpApi.Properties.Auth`:
- **DefaultAuthorizer**: `CognitoJwtAuthorizer`
- **IdentitySource**: `$request.header.Authorization`
- **JwtConfiguration.issuer**: `https://cognito-idp.${CognitoRegion}.amazonaws.com/${CognitoUserPoolId}` (default: `https://cognito-idp.us-east-1.amazonaws.com/us-east-1_blt6qzv6M`)
- **JwtConfiguration.audience**: `[${CognitoClientId}]` (default: `4cef2pvemeh3a2i8dfcibadum9`)

API Gateway validates the JWT signature against Cognito's JWKS, checks `iss`, `aud` (or `client_id` for access tokens; note both Cognito ID tokens with `aud` and Access tokens with `client_id` are evaluated by HTTP API JWT authorizers, and `backend/src/middleware/auth.ts` enforces `token_use` for `'id'` and `'access'`), and checks `exp` before invoking Lambda.

---

## 4. CORS Rules (API Gateway + Express)

CORS is enforced at **both** API Gateway (`EduDrishtiHttpApi.CorsConfiguration`) and Express ([backend/src/app.ts](../../../backend/src/app.ts)):

| Setting | API Gateway HTTP API (`template.yaml`) | Express `cors()` (`app.ts`) |
| :--- | :--- | :--- |
| **Origins** | `AllowOrigins: !Ref AllowedOrigins` (`CommaDelimitedList`) | `env.ALLOWED_ORIGINS` (merges `FRONTEND_ORIGIN`, `ALLOWED_ORIGINS`, `ALLOWED_ORIGIN` + localhost defaults) |
| **Methods** | `GET`, `POST`, `PUT`, `PATCH`, `DELETE`, `OPTIONS` | `GET`, `POST`, `PUT`, `PATCH`, `DELETE`, `OPTIONS` |
| **Headers** | `Authorization`, `Content-Type` | `Content-Type`, `Authorization` |
| **MaxAge / Credentials** | `MaxAge: 3600` | `credentials: true` |

> [!WARNING]
> **HTTP API CORS Preflight Behavior:** Because `EduDrishtiHttpApi` defines `CorsConfiguration`, API Gateway handles `OPTIONS` preflight requests automatically at the edge without triggering the `CognitoJwtAuthorizer`. Ensure `AllowedOrigins` strictly includes your exact CloudFront/custom domain origin (`https://<domain>` with no trailing slash) in production.

---

## 5. Throttling, Stages & Access Logging

### 5.1 Stages (`$default`) vs Stack Separation

Instead of embedding stage prefixes like `/dev/api/v1` or `/prod/api/v1` into the URL, `EduDrishtiHttpApi` uses **`StageName: $default`** and isolates environments via separate CloudFormation stacks (`edudrishti-dev` vs `edudrishti-prod`). This keeps frontend `buildV1Path()` URLs identical (`${VITE_API_BASE_URL}/api/v1/...`) across local, dev, staging, and production.

### 5.2 Throttling Settings (`Mappings.EnvConfigMap`)

| Environment (`AppEnv`) | `NODE_ENV` | `ThrottlingBurstLimit` | `ThrottlingRateLimit` (req/s) | `DetailedMetricsEnabled` |
| :--- | :--- | :--- | :--- | :--- |
| `development` | `development` | `50` | `25` | `true` |
| `staging` | `production` | `100` | `50` | `true` |
| `production` | `production` | `200` | `100` | `true` |

### 5.3 Structured JSON Access Logs

`AccessLogSettings` delivers JSON logs to `ApiGatewayAccessLogGroup` (`/aws/apigateway/edudrishti-${AppEnv}-http-api`, retention `14`/`30`/`90` days):

```json
{"requestId":"$context.requestId","ip":"$context.identity.sourceIp","requestTime":"$context.requestTime","httpMethod":"$context.httpMethod","routeKey":"$context.routeKey","status":"$context.status","protocol":"$context.protocol","responseLength":"$context.responseLength","integrationError":"$context.integrationErrorMessage"}
```

---

## 6. Standardized Error Responses

1. **API Gateway Edge Rejections**:
   - Missing, malformed, or expired JWT on a protected route -> `HTTP 401` (`{"message":"Unauthorized"}`) returned by API Gateway before Lambda invocation.
   - Throttling exceeded -> `HTTP 429` (`Too Many Requests`).
2. **Backend Express Envelopes (`backend/src/utils/response.ts` & `errorHandler.ts`)**:
   - All application errors emitted by Lambda return consistent JSON:
     ```json
     {
       "success": false,
       "code": "<ERROR_CODE>",
       "error": "<Human-readable message>",
       "details": {}
     }
     ```
   - Key codes handled by the frontend (`src/services/apiClient.ts` & `src/context/AppContext.tsx`):
     - `401` (`TOKEN_EXPIRED`, `TOKEN_REVOKED`, `INVALID_SIGNATURE`, `UNAUTHENTICATED`) -> triggers silent refresh or session-expired logout.
     - `403` (`PUBLIC_REGISTRATION_DISABLED`, `ACCOUNT_DEACTIVATED`, `PORTAL_UNAUTHORIZED`, `USER_NOT_PROVISIONED`, `FORBIDDEN`).
     - `404` (`NOT_FOUND` — including cross-domain routes sent directly to the wrong Lambda handler).
     - `503` (`DATABASE_UNAVAILABLE` from `/api/v1/health` if PostgreSQL cannot be reached).
