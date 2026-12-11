# Phase 3 Environment Configuration & Parameter Matrix

> [!CAUTION]
> **Placeholders Only — Zero Real Secrets in Git or Frontend Bundles:** Never commit real `DATABASE_URL` credentials, `DATABASE_SECRET_ARN` values containing private account identifiers where restricted, `LOCAL_JWT_SECRET` values, `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`, or admin passwords. Never prefix any secret with `VITE_`—all `VITE_*` variables are embedded directly into public browser JavaScript (`dist/assets/*.js`).

> [!IMPORTANT]
> **Permanent Database Decision:** All backend environments (Local, Render, and proposed AWS Lambda) connect to **external Neon Serverless PostgreSQL** (NO Aurora, NO RDS, NO RDS Proxy).

---

## 1. Backend Environment Loader & Schema (`backend/src/config/env.ts`)

[backend/src/config/env.ts](../../../backend/src/config/env.ts) loads `backend/.env` via `loadEnvFile()` **without overwriting** existing `process.env` keys, so platform-injected variables (Render, AWS Lambda, CI) always take precedence. It then validates all configuration through `rawEnvSchema` (`zod`).

### 1.1 Phase 3 Database & Secrets Variables

| Variable | Type / Allowed Values | Default in `env.ts` | Validation & Runtime Behavior |
| :--- | :--- | :--- | :--- |
| `DATABASE_URL` | PostgreSQL URI or `""` | `""` | Empty string is **allowed at startup** so Lambda can start with `DATABASE_SECRET_ARN` only. When non-empty, must match `/^postgres(ql)?:\/\//i`. |
| `DATABASE_URL_UNPOOLED` | PostgreSQL URI or `""` | Falls back to `DATABASE_URL` | Direct (non-`-pooler`) Neon URI used only by CLI migrations (`npm run db:migrate`) and scripts. Validated as `postgres(ql)://` when non-empty. |
| `DATABASE_SECRET_ARN` | Secrets Manager ARN or `""` | `""` | Used by `resolveDatabaseUrlFromSecretsManager()` when `DATABASE_URL` is empty. |
| `DATABASE_SSL` | `verify-full` \| `require` \| `verify-ca` \| `disable` | `'disable'` only when `!IS_LAMBDA && !DATABASE_SECRET_ARN && isLocalDatabaseUrl(DATABASE_URL)`; otherwise `'verify-full'` | Sets `env.DATABASE_SSL_EXPLICIT = Boolean(raw.DATABASE_SSL)`. Honored by `resolveSslOption()` in `pool.ts`. |
| `DATABASE_POOL_MODE` | `pooled` \| `direct` | `'pooled'` | Documents intended Neon endpoint mode (`-pooler` vs direct). |
| `DATABASE_CONNECTION_TIMEOUT` | Integer (`1000`–`120000` ms) | `20000` | Passed to `pg.Pool({ connectionTimeoutMillis })`. |
| `DATABASE_STATEMENT_TIMEOUT` | Integer (`1000`–`120000` ms) | `15000` | Passed to `pg.Pool({ statement_timeout })`. |
| `DB_POOL_MAX` | Optional integer (`1`–`100`) | `undefined` (`pool.ts` uses `env.DB_POOL_MAX ?? (env.IS_LAMBDA ? 2 : 10)`) | Caps per-process/per-container `pg.Pool` connections. |

### 1.2 Core App, Cognito & S3 Variables

| Variable | Type / Allowed Values | Default in `env.ts` | Notes |
| :--- | :--- | :--- | :--- |
| `PORT` | Integer (`1`–`65535`) | `4000` | Used by standalone Express server (`server.ts`); ignored on Lambda. |
| `NODE_ENV` | `development` \| `test` \| `production` | `'development'` | Controls `IS_PRODUCTION` (`NODE_ENV === 'production'`), stack-trace suppression, and `DEBUG` log suppression. |
| `APP_ENV` | `development` \| `staging` \| `production` | `'production'` if `NODE_ENV === 'production'` else `'development'` | Environment tier identifier. |
| `IS_LAMBDA` | Derived boolean | `Boolean(process.env.AWS_LAMBDA_FUNCTION_NAME)` | Automatically `true` inside AWS Lambda runtimes. |
| `AWS_REGION` | Non-empty string | `'us-east-1'` | AWS SDK region for S3 and Secrets Manager clients (reserved in Lambda runtime). |
| `AWS_S3_BUCKET` | Non-empty string | `process.env.AWS_S3_BUCKET \|\| process.env.DOCUMENTS_BUCKET \|\| 'edudrishti-dev-documents'` | Private S3 document vault bucket name. |
| `COGNITO_REGION` | Non-empty string | `process.env.COGNITO_REGION \|\| process.env.AWS_REGION \|\| 'us-east-1'` | Cognito User Pool region. |
| `COGNITO_USER_POOL_ID` | Non-empty string | `process.env.COGNITO_USER_POOL_ID \|\| process.env.USER_POOL_ID \|\| 'us-east-1_blt6qzv6M'` | Cognito JWKS issuer pool ID. |
| `COGNITO_CLIENT_ID` | Non-empty string | `process.env.COGNITO_CLIENT_ID \|\| process.env.USER_POOL_CLIENT_ID \|\| '4cef2pvemeh3a2i8dfcibadum9'` | Cognito App Client audience ID. |
| `COGNITO_PROVISIONING_ENABLED` | `'true'` \| `'false'` | `false` (`=== 'true'`) | Enables Cognito admin user sync in `adminService.ts`. |
| `FRONTEND_ORIGIN` | Origin URL(s) | `'http://localhost:5173'` | Combined with `ALLOWED_ORIGINS`, `ALLOWED_ORIGIN`, and `DEFAULT_ALLOWED_ORIGINS` (`localhost:5173/4173`, `127.0.0.1:5173/4173`). |
| `LOCAL_JWT_SECRET` | String | Random `randomBytes(32).toString('hex')` if unset | HS256 secret for local/fallback auth tokens and tests. |

---

## 2. Backend Template (`backend/.env.example`)

[backend/.env.example](../../../backend/.env.example) provides the sanitized local development template (copy to `backend/.env`, which is gitignored):

```dotenv
# Server Configuration
PORT=4000
NODE_ENV=development
APP_ENV=development
# DB_POOL_MAX=10
FRONTEND_ORIGIN=http://localhost:5173,http://localhost:4173

# Neon Serverless PostgreSQL (placeholders only)
DATABASE_URL=postgresql://<user>@ep-xxxx-pooler.us-east-1.aws.neon.tech/neondb?sslmode=require
DATABASE_URL_UNPOOLED=postgresql://<user>@ep-xxxx.us-east-1.aws.neon.tech/neondb?sslmode=require
DATABASE_SSL=verify-full
DATABASE_POOL_MODE=pooled
DATABASE_CONNECTION_TIMEOUT=20000
DATABASE_STATEMENT_TIMEOUT=15000
DATABASE_SECRET_ARN=

# Amazon Cognito & Local Fallback JWT
COGNITO_REGION=us-east-1
COGNITO_USER_POOL_ID=us-east-1_XXXXXXXXX
COGNITO_CLIENT_ID=replace-with-cognito-app-client-id
COGNITO_PROVISIONING_ENABLED=false
LOCAL_JWT_SECRET=replace-with-a-long-random-dev-secret-at-least-32-chars

# Optional Phase 3: AWS S3 Private Document Vault (uncomment to enable in local dev)
# AWS_REGION=us-east-1
# AWS_S3_BUCKET=replace-with-your-s3-bucket-name
# AWS_ACCESS_KEY_ID=replace-with-iam-access-key-id
# AWS_SECRET_ACCESS_KEY=replace-with-iam-secret-access-key
```

*(Note: [backend/src/services/s3Service.ts](../../../backend/src/services/s3Service.ts) explicitly ignores placeholder strings starting with `replace-with-` when checking `hasAwsCredentials()`.)*

---

## 3. SAM Parameter Files (`development.json` vs `production.json`)

Reference files: [infrastructure/aws/parameters/development.json](../../../infrastructure/aws/parameters/development.json), [infrastructure/aws/parameters/production.json](../../../infrastructure/aws/parameters/production.json), and [infrastructure/aws/template.yaml](../../../infrastructure/aws/template.yaml).

| Parameter Key | `template.yaml` Default | `development.json` | `production.json` | Purpose |
| :--- | :--- | :--- | :--- | :--- |
| `AppEnv` | `development` | `development` | `production` | Controls `EnvConfigMap` (`NodeEnv`, `LogRetentionDays`, API Gateway throttling, `DbPoolMax: '2'`) and resource naming. |
| `CognitoRegion` | `us-east-1` | `us-east-1` | `us-east-1` | Cognito User Pool region. |
| `CognitoUserPoolId` | `us-east-1_blt6qzv6M` | `us-east-1_blt6qzv6M` | `us-east-1_blt6qzv6M` | Existing Cognito User Pool ID reused across environments. |
| `CognitoClientId` | `4cef2pvemeh3a2i8dfcibadum9` | `4cef2pvemeh3a2i8dfcibadum9` | `4cef2pvemeh3a2i8dfcibadum9` | Existing Cognito App Client ID. |
| `DatabaseUrl` | `""` (`NoEcho: true`) | `REPLACE_WITH_POOLED_POSTGRES_URI` | `""` | Dev fallback when `DatabaseSecretArn` is empty; omitted in prod because `DatabaseSecretArn` is used. |
| `DatabaseSecretArn` | `""` | `""` | `REPLACE_WITH_SECRETS_MANAGER_DATABASE_SECRET_ARN` | Secrets Manager ARN for external Neon URI; activates `HasDatabaseSecretArn` IAM & omits `DATABASE_URL` in Lambda env. |
| `DatabaseSsl` | `verify-full` | `verify-full` | `verify-full` | PostgreSQL TLS mode (`verify-full` verifies WebPKI cert + hostname). |
| `DatabasePoolMode` | `pooled` | `pooled` | `pooled` | External Neon `-pooler` mode. |
| `DatabaseConnectionTimeout` | `20000` | `20000` | `20000` | Connection timeout in ms. |
| `DatabaseStatementTimeout` | `15000` | `15000` | `15000` | Statement timeout in ms. |
| `KmsKeyArn` | `""` | `""` | `""` | Optional CMK ARN; activates `HasKmsKeyArn` (`kms:Decrypt`) on all 4 Lambda roles when non-empty. |
| `DocumentsBucketName` | `edudrishti-dev-documents-267191325747-us-east-1-an` | `edudrishti-dev-documents-267191325747-us-east-1-an` | `edudrishti-prod-documents` | Existing private S3 vault bucket (not created or deleted by SAM). |
| `AllowedOrigins` | `http://localhost:5173,http://localhost:4173` | `http://localhost:5173,http://localhost:4173` | `https://app.edudrishti.example.com` | Comma-delimited CORS origins for API Gateway and Express `cors()`. |
| `CustomDomainName` | `""` | `""` | `""` | Optional custom frontend domain; sets `FRONTEND_ORIGIN` when paired with `AcmCertificateArn`. |
| `AcmCertificateArn` | `""` | `""` | `""` | Optional `us-east-1` ACM certificate ARN for CloudFront custom domain. |
| `CognitoProvisioningEnabled` | `'true'` | `'true'` | `'true'` | Enables Cognito admin sync in `AuthIdentityFunction`. |

---

## 4. Environment Comparison: Render Dev/Current vs AWS Lambda Production

| Aspect | Current Render Backend ([render.yaml](../../../render.yaml)) | Proposed AWS Lambda Production ([template.yaml](../../../infrastructure/aws/template.yaml), [lambda-specs.json](../../../infrastructure/aws/functions/lambda-specs.json)) |
| :--- | :--- | :--- |
| **Compute & Runtime** | Long-lived Node web service (`edudrishti-backend`, `oregon`, `PORT=10000`, `NODE_ENV=production`) | 4 modular ARM64 `nodejs22.x` Lambda functions (`512 MB`, `29s` timeout, `AWS_LAMBDA_FUNCTION_NAME` set) |
| **DB Credentials** | `DATABASE_URL` (`sync: false`) and `DATABASE_URL_UNPOOLED` (`sync: false`) set in Render Dashboard | `DATABASE_SECRET_ARN` resolved lazily via IAM role (`secretsmanager:GetSecretValue`); `DATABASE_URL` omitted (`AWS::NoValue`); migrations run out-of-band via `DATABASE_URL_UNPOOLED` |
| **DB Pool Size (`DB_POOL_MAX`)** | `10` (default when `IS_LAMBDA` is `false` and `DB_POOL_MAX` is unset) | `2` (`EnvConfigMap.production.DbPoolMax = '2'`, enforced per container) |
| **DB TLS & Timeouts** | `DATABASE_SSL` defaults to `'verify-full'` on non-local hosts; `20000 ms` connect / `15000 ms` statement | `DATABASE_SSL=verify-full`, `DATABASE_POOL_MODE=pooled`, `20000 ms` connect / `15000 ms` statement |
| **AWS S3 Credentials** | Optional static `AWS_ACCESS_KEY_ID` + `AWS_SECRET_ACCESS_KEY` (`sync: false`) + `AWS_REGION` + `AWS_S3_BUCKET` | **Zero static IAM keys**—`AcademicsVaultFunction` uses STS credentials from `AcademicsVaultRole` + `AWS_S3_BUCKET` (`AWS_REGION` is reserved/auto-injected by Lambda) |
| **Cognito Provisioning** | `COGNITO_PROVISIONING_ENABLED="false"` by default (`render.yaml`) | `COGNITO_PROVISIONING_ENABLED="true"` on `AuthIdentityFunction` via `AuthIdentityCognitoAdminPolicy` |
| **JWT Fallback (`LOCAL_JWT_SECRET`)** | `generateValue: true` in `render.yaml` | Ephemeral random secret in `env.ts` if unset (Cognito RS256 JWKS + API Gateway `CognitoJwtAuthorizer` is primary) |
| **CORS Origins** | `FRONTEND_ORIGIN` (`sync: false`, e.g. `https://<app>.vercel.app`) | `ALLOWED_ORIGINS` + `FRONTEND_ORIGIN` (`https://<CustomDomainName>` or `https://${FrontendDistribution.DomainName}`) |

---

## 5. Frontend Environment: Vercel vs CloudFront (`src/config/awsConfig.ts`)

Reference files: [.env.example](../../../.env.example), [src/config/awsConfig.ts](../../../src/config/awsConfig.ts), [vercel.json](../../../vercel.json).

| Variable | Local Dev (`.env.local`) | Current Vercel Deployment | Proposed AWS S3 + CloudFront Deployment | Usage in `awsConfig.ts` |
| :--- | :--- | :--- | :--- | :--- |
| `VITE_API_BASE_URL` | `http://localhost:4000` | `https://<render-service>.onrender.com` | `https://<http-api-id>.execute-api.us-east-1.amazonaws.com` (`ApiBaseUrl` output) | Normalized by `normalizeApiBaseUrl()` (strips trailing `/api/v1`). Leaving empty switches app to `sandbox` mode. |
| `VITE_API_GATEWAY_URL` | `http://localhost:4000` | Optional alias | Same as `VITE_API_BASE_URL` | Fallback if `VITE_API_BASE_URL` is unset. |
| `VITE_COGNITO_REGION` | `us-east-1` | `us-east-1` | `us-east-1` | Primary region lookup (falls back to `VITE_AWS_REGION`, then `'us-east-1'`). |
| `VITE_AWS_REGION` | `us-east-1` | `us-east-1` | `us-east-1` | Fallback region when `VITE_COGNITO_REGION` is unset. |
| `VITE_COGNITO_USER_POOL_ID` | `us-east-1_blt6qzv6M` | `us-east-1_blt6qzv6M` | `us-east-1_blt6qzv6M` | Builds Cognito OIDC `authority`. |
| `VITE_COGNITO_CLIENT_ID` | `4cef2pvemeh3a2i8dfcibadum9` | `4cef2pvemeh3a2i8dfcibadum9` | `4cef2pvemeh3a2i8dfcibadum9` | Public SPA OIDC `client_id` (no client secret). |
| `VITE_COGNITO_REDIRECT_URI` | `http://localhost:5173` | `https://<your-app>.vercel.app` | `https://<cloudfront-or-custom-domain>` (`FrontendUrl` output) | OIDC `redirect_uri` & `post_logout_redirect_uri` (defaults to `window.location.origin`). |
| `VITE_COGNITO_DOMAIN` | *(optional)* | `https://<domain>.auth.us-east-1.amazoncognito.com` | `https://<domain>.auth.us-east-1.amazoncognito.com` | Cognito Hosted UI domain for OIDC sign-out redirect. |
| `VITE_CLOUDFRONT_DOMAIN` | *(empty)* | *(empty)* | `<dist-id>.cloudfront.net` or custom domain (no protocol) | Tracked by `getAwsIntegrationStatus()` and `buildCloudFrontUrl()`. |
