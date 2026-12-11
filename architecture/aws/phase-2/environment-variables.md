# Phase 2 Environment Variables & Parameter Matrix

> [!CAUTION]
> **Zero Secrets in Frontend Env Vars or Git:** All `VITE_*` variables are compiled directly into static browser JavaScript inside `dist/assets/*.js`. **NEVER** place `DATABASE_URL`, `LOCAL_JWT_SECRET`, `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`, or admin passwords in `.env`, `.env.production`, or any `VITE_*` variable. Never commit real credentials in `backend/.env`, `infrastructure/aws/samconfig.toml`, or `infrastructure/aws/parameters/*.json`.

---

## 1. Frontend Environment Variables (`Vite` / `src/config/awsConfig.ts`)

Reference template: [.env.example](../../../.env.example)

| Variable | Required? | Local Dev Value | Phase 2 AWS Dev / Prod Value | Code Usage ([awsConfig.ts](../../../src/config/awsConfig.ts)) |
| :--- | :--- | :--- | :--- | :--- |
| `VITE_API_BASE_URL` | **Yes** (for AWS/API mode; omit for sandbox) | `http://localhost:4000` | `https://<http-api-id>.execute-api.us-east-1.amazonaws.com` (`ApiBaseUrl` stack output; no `/api/v1` suffix needed) | Normalized via `normalizeApiBaseUrl()`; switches `getAwsIntegrationStatus()` from `sandbox` to `local-api` or `aws-api`. |
| `VITE_API_GATEWAY_URL` | Optional alias | `http://localhost:4000` | Same as `VITE_API_BASE_URL` | Fallback if `VITE_API_BASE_URL` is unset. |
| `VITE_COGNITO_REGION` | **Yes** | `us-east-1` | `us-east-1` | Preferred Cognito region (`cognitoRegion`); takes precedence over `VITE_AWS_REGION`. |
| `VITE_AWS_REGION` | Fallback | `us-east-1` | `us-east-1` | Fallback region when `VITE_COGNITO_REGION` is unset (defaults to `us-east-1`). |
| `VITE_COGNITO_USER_POOL_ID` | **Yes** | `us-east-1_blt6qzv6M` | `us-east-1_blt6qzv6M` | OIDC `authority` + direct IDP target (defaults to `us-east-1_blt6qzv6M`). |
| `VITE_COGNITO_CLIENT_ID` | **Yes** | `4cef2pvemeh3a2i8dfcibadum9` | `4cef2pvemeh3a2i8dfcibadum9` | OIDC `client_id` + `InitiateAuth` `ClientId` (defaults to `4cef2pvemeh3a2i8dfcibadum9`). |
| `VITE_COGNITO_REDIRECT_URI` | Recommended | `http://localhost:5173` | `https://<cloudfront-or-custom-domain>` (`FrontendUrl` stack output) | OIDC `redirect_uri` and `post_logout_redirect_uri` (defaults to `window.location.origin`). |
| `VITE_COGNITO_DOMAIN` | Optional (Hosted UI) | `https://<pool-domain>.auth.us-east-1.amazoncognito.com` | `https://<pool-domain>.auth.us-east-1.amazoncognito.com` | Used for Cognito Hosted UI OIDC logout / redirect flows. |
| `VITE_CLOUDFRONT_DOMAIN` | Recommended | *(empty)* | `<dist-id>.cloudfront.net` or `<custom-domain>` (no `https://`) | Normalized domain tracked by `getAwsIntegrationStatus()` and `buildCloudFrontUrl()`. |

---

## 2. Backend Runtime & Lambda Environment Variables (`backend/src/config/env.ts`)

Reference templates: [backend/.env.example](../../../backend/.env.example), [infrastructure/aws/functions/lambda-specs.json](../../../infrastructure/aws/functions/lambda-specs.json)

| Variable | Scope | Local Dev Value | Phase 2 AWS Dev (`AppEnv=development`) | Phase 2 AWS Prod (`AppEnv=production`) | Notes / Source |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `APP_ENV` | All 4 Lambdas | `development` | `development` | `production` (or `staging`) | Added in `env.ts`; controls SAM `EnvConfigMap` & resource naming. |
| `NODE_ENV` | All 4 Lambdas | `development` | `development` | `production` | Mapped by `EnvConfigMap` (`staging` & `production` -> `production`); suppresses `DEBUG` logs & error stack traces. |
| `PORT` | Local Express only | `4000` | *(unused on Lambda)* | *(unused on Lambda)* | Only used by `backend/src/server.ts`. |
| `DATABASE_URL` | All 4 Lambdas (**Secret**) | `postgresql://<user>@localhost:5432/edudrishti` (or Neon `-pooler`) | Injected via SAM `DatabaseUrl` (`NoEcho: true`) | Injected via SAM `DatabaseUrl` (`NoEcho: true`) | Validated as `postgres(ql)://` URI in `env.ts`; never commit in plaintext. |
| `DATABASE_URL_UNPOOLED` | Migrations / Scripts only | Direct non-pooler PostgreSQL URI | Used only by operator running `npm run db:migrate` | Used only by operator running `npm run db:migrate` | Not required on runtime Lambdas; defaults to `DATABASE_URL`. |
| `DB_POOL_MAX` | All 4 Lambdas | `10` (default outside Lambda) | `2` (set by `EnvConfigMap`) | `2` (set by `EnvConfigMap`) | `pool.ts` uses `env.DB_POOL_MAX ?? (env.IS_LAMBDA ? 2 : 10)`. |
| `AWS_LAMBDA_FUNCTION_NAME` | Lambda Reserved | *(unset)* | Auto-injected by AWS Lambda | Auto-injected by AWS Lambda | Drives `env.IS_LAMBDA = true` in `env.ts`. |
| `AWS_REGION` | Lambda Reserved | `us-east-1` | Auto-injected by AWS Lambda (`us-east-1`) | Auto-injected by AWS Lambda (`us-east-1`) | **Do not declare** in SAM `Environment.Variables` (reserved Lambda key). |
| `COGNITO_REGION` | All 4 Lambdas | `us-east-1` | `us-east-1` | `us-east-1` | Used to construct Cognito JWKS issuer URL. |
| `COGNITO_USER_POOL_ID` | All 4 Lambdas | `us-east-1_blt6qzv6M` | `us-east-1_blt6qzv6M` | `us-east-1_blt6qzv6M` | Verified in `auth.ts` (`iss` check) and `adminService.ts`. |
| `COGNITO_CLIENT_ID` | All 4 Lambdas | `4cef2pvemeh3a2i8dfcibadum9` | `4cef2pvemeh3a2i8dfcibadum9` | `4cef2pvemeh3a2i8dfcibadum9` | Verified in `auth.ts` (`aud` / `client_id` check). |
| `COGNITO_PROVISIONING_ENABLED` | `AuthIdentityFunction` only | `false` (or `true` when testing Cognito sync) | `true` (SAM parameter `CognitoProvisioningEnabled`) | `true` | Enables `AdminCreateUser` / group / status sync in `adminService.ts`. |
| `AWS_S3_BUCKET` | `AcademicsVaultFunction` only | `edudrishti-dev-documents` | `DocumentsBucketName` (`edudrishti-dev-documents`) | `DocumentsBucketName` (`edudrishti-prod-documents`) | Scoped to existing private vault bucket; `template.yaml` does not create/delete it. |
| `FRONTEND_ORIGIN` | All 4 Lambdas | `http://localhost:5173` | `https://<dev-cloudfront-domain>` | `https://<prod-domain-or-cloudfront>` | Computed in SAM `Globals` from `HasCustomDomain` (`CustomDomainName` or `FrontendDistribution.DomainName`). |
| `ALLOWED_ORIGINS` | All 4 Lambdas | `http://localhost:5173,http://localhost:4173` | `http://localhost:5173,http://localhost:4173,https://<dev-cf>` | `https://<prod-domain>` | Synchronized between `EduDrishtiHttpApi.CorsConfiguration` and Express `cors()`. |
| `LOCAL_JWT_SECRET` | Local Dev / Tests (**Secret**) | Dev random >=32 chars | *(omit in Cognito-only Lambda; ephemeral fallback if unset)* | *(retired in Phase 3)* | Only for local HS256 dev/test tokens; never store real secrets in git. |

> [!IMPORTANT]
> **No Static AWS Keys on Lambda:** Never set `AWS_ACCESS_KEY_ID` or `AWS_SECRET_ACCESS_KEY` on Lambda functions. `@aws-sdk/client-cognito-identity-provider`, `@aws-sdk/client-s3`, and `@aws-sdk/s3-request-presigner` automatically acquire short-lived STS credentials from each Lambda's least-privilege IAM execution role.

---

## 3. SAM CloudFormation Parameters (`infrastructure/aws/parameters/*.json`)

Reference files: [development.json](../../../infrastructure/aws/parameters/development.json), [production.json](../../../infrastructure/aws/parameters/production.json)

| SAM Parameter | Type | Default in `template.yaml` | `development.json` | `production.json` |
| :--- | :--- | :--- | :--- | :--- |
| `AppEnv` | `String` | `development` | `development` | `production` |
| `CognitoRegion` | `String` | `us-east-1` | `us-east-1` | `us-east-1` |
| `CognitoUserPoolId` | `String` | `us-east-1_blt6qzv6M` | `us-east-1_blt6qzv6M` | `us-east-1_blt6qzv6M` |
| `CognitoClientId` | `String` | `4cef2pvemeh3a2i8dfcibadum9` | `4cef2pvemeh3a2i8dfcibadum9` | `4cef2pvemeh3a2i8dfcibadum9` |
| `DatabaseUrl` | `String` (`NoEcho: true`) | *(required at deploy)* | `REPLACE_WITH_POOLED_POSTGRES_URI` | `REPLACE_WITH_POOLED_POSTGRES_URI` |
| `DocumentsBucketName` | `String` | `edudrishti-dev-documents` | `edudrishti-dev-documents` | `edudrishti-prod-documents` |
| `AllowedOrigins` | `CommaDelimitedList` | `http://localhost:5173,http://localhost:4173` | `http://localhost:5173,http://localhost:4173` | `https://app.edudrishti.example.com` |
| `CustomDomainName` | `String` | `""` | `""` | `""` (set before custom domain deploy) |
| `AcmCertificateArn` | `String` | `""` | `""` | `""` (must be `us-east-1` ACM ARN when set) |
| `CognitoProvisioningEnabled` | `String` | `'true'` | `'true'` | `'true'` |
