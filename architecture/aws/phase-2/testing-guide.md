# Phase 2 Testing & Validation Guide

## 1. Offline Validation Commands (Run Before AWS Approval)

All offline checks run locally without AWS credentials, SAM deployments, or live database mutations.

### 1.1 Frontend Build, Lint, Typecheck & SPA Route Verification

```bash
cd /Users/user/EduDrishti

# 1. Lint & TypeScript strict check
npm run lint
npx tsc --noEmit

# 2. Production Vite bundle -> dist/
npm run build
```

Verify the compiled output & SPA route definitions:
- Confirm `dist/index.html` and `dist/assets/*.js` / `dist/assets/*.css` exist after `npm run build`.
- Confirm [src/App.tsx](../../../src/App.tsx) includes:
  - `/dashboard` (`<RootRedirect />`)
  - `/student/study-groups` (`<Navigate to="/student/groups" replace />` inside `<StudentRoute />`)
  - `/admin` (`<Navigate to="/admin/dashboard" replace />` inside `<AdminRoute />`)
  - Wildcard `*` fallback (`<RootRedirect />`) and zero `/register` or `/signup` public routes.
- Confirm [src/config/awsConfig.ts](../../../src/config/awsConfig.ts) resolves `VITE_COGNITO_REGION || VITE_AWS_REGION || 'us-east-1'`.

### 1.2 Backend Typecheck, Build & Offline Lambda/RBAC Tests

```bash
cd /Users/user/EduDrishti/backend

# 1. Typecheck & compile TypeScript -> dist/
npm run typecheck
npm run build

# 2. Run Phase 2 offline Lambda & RBAC compatibility suites (18 tests total)
node --test tests/lambda-sam-compat.test.mjs tests/rbac-auth.test.mjs
```

What [backend/tests/lambda-sam-compat.test.mjs](../../../backend/tests/lambda-sam-compat.test.mjs) verifies offline against compiled `dist/src/lambda/*.js` handlers using synthetic `APIGatewayProxyEventV2` events and a mocked `pg.Pool`:
1. **Zero DB connection on import & non-DB routes**: Importing all 4 handlers and hitting `POST /api/v1/register`, `OPTIONS` CORS preflight, and unauthenticated `401` routes leaves `pg.Pool` uninstantiated.
2. **Lazy pool `DB_POOL_MAX=2` on Lambda**: `getPool()` only opens when a DB-backed route runs, using `max: 2` under `AWS_LAMBDA_FUNCTION_NAME`.
3. **Health & closed registration**: `GET /api/v1/health` returns `200`; `POST /api/v1/register` returns `403 PUBLIC_REGISTRATION_DISABLED`.
4. **CORS & `401`/`403` RBAC**: `OPTIONS /api/v1/subjects` returns allowed-origin CORS headers; unauthenticated `/api/v1/auth/me` returns `401`; signed JWT checks block `STUDENT` from `/api/v1/admin/students` (`403`) and `ADMIN` from `/api/v1/admin/admins` (`403`).
5. **Domain route isolation**: `authIdentityHandler` returns `404` on `/api/v1/pyqs`, while `academicsVaultHandler`, `groupsCollabHandler`, and `peerMatchingApiHandler` each route their own `/api/v1/*` domain paths cleanly.
6. **Adapter fidelity**: Binary/base64 encoding, `cookies`/`multiValueHeaders`, and `requestId` structured log correlation.

### 1.3 SAM Template, YAML & JSON Validation

```bash
cd /Users/user/EduDrishti

# Validate all JSON configs, parameter files, and IAM policies
node -e '
  const fs = require("fs");
  for (const f of [
    "infrastructure/aws/functions/lambda-specs.json",
    "infrastructure/aws/parameters/development.json",
    "infrastructure/aws/parameters/production.json",
    "infrastructure/aws/policies/auth-identity-iam.json",
    "infrastructure/aws/policies/academics-vault-iam.json",
    "infrastructure/aws/policies/groups-collab-iam.json",
    "infrastructure/aws/policies/peer-matching-api-iam.json",
    "infrastructure/aws/policies/frontend-oac-bucket-policy.json"
  ]) { JSON.parse(fs.readFileSync(f, "utf8")); console.log("OK:", f); }
'

# Parse CloudFormation/SAM YAML templates (supports !Ref, !Sub, !GetAtt, !If, !FindInMap)
ruby -ryaml -e '
  %w[
    infrastructure/aws/template.yaml
    infrastructure/aws/frontend/s3-cloudfront.yaml
    infrastructure/aws/backend/api-gateway-lambdas.yaml
  ].each { |f| YAML.unsafe_load(File.read(f)); puts "OK: #{f}" }
'

# Parse TOML config
python3 -c 'import tomllib; tomllib.load(open("infrastructure/aws/samconfig.toml.example","rb")); print("OK: samconfig.toml.example")'

# If AWS SAM CLI is installed in CI/operator machine:
# sam validate --template-file infrastructure/aws/template.yaml --lint --region us-east-1
```

### 1.4 IAM, CloudFront & Secret Hygiene Checklist

- [ ] **Zero wildcard IAM resources**: Search `infrastructure/aws/` for `"Resource": "*"` or `Resource: '*'`; confirm only scoped log-group streams, `userpool/${CognitoUserPoolId}`, and the 4 `${DocumentsBucketName}` prefixes exist.
- [ ] **No cross-function privilege creep**: Only `AuthIdentityRole` has `cognito-idp:Admin*`; only `AcademicsVaultRole` has S3 vault permissions.
- [ ] **Private S3 origin**: `FrontendBucket` has all 4 `PublicAccessBlockConfiguration` flags `true`, `BucketOwnerEnforced`, `AES256`, and `FrontendBucketPolicy` conditioned on `AWS:SourceArn` of `FrontendDistribution`.
- [ ] **Zero leaked secrets**: Verify no real `postgresql://` passwords, `AKIA...` keys, AWS account IDs, or real `LOCAL_JWT_SECRET` values appear in `infrastructure/` or `architecture/`.

---

## 2. Post-Approval AWS Live Smoke-Test Checklist

Run these checks **only after** a human operator deploys the SAM stack, uploads `dist/` to `FrontendBucket`, invalidates CloudFront, and updates Cognito callback URLs:

1. **API Gateway & Health Check (`NONE` auth)**:
   - `GET https://<api-base-url>/health` and `GET https://<api-base-url>/api/v1/health` return `200` with `"database":"connected"` and `"cognitoPoolId":"us-east-1_blt6qzv6M"`.
2. **Closed-Portal Registration Guard**:
   - `POST https://<api-base-url>/api/v1/register` and `POST /api/v1/signup` return `403` with `"code":"PUBLIC_REGISTRATION_DISABLED"` and log `PUBLIC_REGISTRATION_BLOCKED` in `/aws/lambda/edudrishti-<env>-auth-identity`.
3. **Edge JWT Authorizer (`401`)**:
   - `GET https://<api-base-url>/api/v1/auth/me` without `Authorization` header returns `401` directly from API Gateway (verify no Lambda invocation occurred in CloudWatch Logs).
4. **CloudFront OAC & Security Headers**:
   - Direct S3 URL `https://<FrontendBucket>.s3.us-east-1.amazonaws.com/index.html` returns `403`.
   - CloudFront URL `https://<FrontendUrl>/` returns `200` with `Strict-Transport-Security`, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, and `Referrer-Policy: strict-origin-when-cross-origin`.
5. **SPA Deep-Link Refresh**:
   - Open `https://<FrontendUrl>/dashboard`, `/student/study-groups`, and `/admin` directly in a browser (hard refresh) and confirm HTTP `200` and proper React Router redirects without S3 XML errors.
6. **Cognito Authentication & Role-Gated API Hydration**:
   - Sign in as a `STUDENT` via Cognito -> verify `GET /api/v1/auth/me` returns `200`, `GET /api/v1/admin/students` returns `403`, and `GET /api/v1/subjects` + `GET /api/v1/learning-opportunities` succeed.
   - Sign in as `ADMIN` / `SUPER_ADMIN` -> verify admin portal hydration succeeds and `ADMIN` cannot access `/api/v1/admin/admins`.
7. **Direct S3 Presigned Upload (`AcademicsVaultFunction`)**:
   - Upload a test PDF resource (`POST /api/v1/files/presign-upload` -> browser `PUT` with `x-amz-server-side-encryption: AES256` -> `POST /api/v1/files/confirm-upload`) and verify presigned download URL works.
8. **CloudWatch Logs & Correlation Check**:
   - Inspect `/aws/apigateway/edudrishti-<env>-http-api` and all 4 `/aws/lambda/edudrishti-<env>-*` log groups; verify `requestId` is present and zero Bearer tokens or `DATABASE_URL` strings appear in log output.
