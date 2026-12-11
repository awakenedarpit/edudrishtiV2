# Phase 2 Rollback & Recovery Guide

## 1. Overview

This guide documents deterministic rollback procedures for Phase 2 AWS deployments across:
1. **Frontend (S3 + CloudFront OAC)**
2. **Backend & API Gateway (AWS SAM / Lambda)**
3. **Frontend / Backend Environment Mismatch Recovery**

Because `FrontendBucket` in [infrastructure/aws/template.yaml](../../../infrastructure/aws/template.yaml) intentionally omits S3 Versioning in Phase 2 to minimize storage/lifecycle overhead, frontend rollbacks rebuild or re-sync from a known-good git commit, while backend rollbacks use `sam deploy` from a known-good git commit or CloudFormation/Lambda version recovery.

---

## 2. Frontend Rollback (S3 + CloudFront)

### 2.1 Rebuild & Re-Sync Previous Known-Good Commit (Recommended)

```bash
# 1. Check out the last known-good commit in a clean detached worktree or branch
cd /Users/user/EduDrishti
git worktree add /tmp/edudrishti-rollback <LAST_GOOD_COMMIT_SHA>
cd /tmp/edudrishti-rollback

# 2. Load the exact production VITE_* env file used for that release, then build
npm ci
npm run build

# 3. Sync immutable /assets/* first (WITHOUT --delete initially if active clients
#    still hold the newer index.html in cache for a few seconds), then upload index.html
STACK_NAME=edudrishti-prod
REGION=us-east-1
FRONTEND_BUCKET=$(aws cloudformation describe-stacks --stack-name "$STACK_NAME" --region "$REGION" \
  --query "Stacks[0].Outputs[?OutputKey=='FrontendBucketName'].OutputValue" --output text)
CF_DIST_ID=$(aws cloudformation describe-stacks --stack-name "$STACK_NAME" --region "$REGION" \
  --query "Stacks[0].Outputs[?OutputKey=='FrontendDistributionId'].OutputValue" --output text)

aws s3 sync dist/assets "s3://${FRONTEND_BUCKET}/assets" \
  --region "$REGION" \
  --cache-control "public, max-age=31536000, immutable"

aws s3 sync dist "s3://${FRONTEND_BUCKET}" \
  --region "$REGION" \
  --exclude "assets/*" \
  --cache-control "no-cache, no-store, must-revalidate"

# 4. Invalidate CloudFront across /* so edge caches immediately serve the rolled-back index.html
aws cloudfront create-invalidation \
  --distribution-id "$CF_DIST_ID" \
  --paths "/*"

# 5. Clean up temporary worktree (and optionally run --delete sync after invalidation completes)
cd /Users/user/EduDrishti
git worktree remove /tmp/edudrishti-rollback
```

> [!TIP]
> **Preventing Mid-Rollback Chunk 404s:** Omitting `--delete` on the first `aws s3 sync dist/assets` step keeps both old and new content-hashed JS chunks briefly available while CloudFront edge caches drain. Once invalidation completes, you can run a clean `--delete` sync. If you later enable S3 Bucket Versioning on `FrontendBucket`, you can alternatively restore prior object versions in S3 (`aws s3api list-object-versions` / `copy-object` with `--version-id`) and invalidate `/*`.

---

## 3. Backend & API Gateway Rollback (SAM / Lambda)

### 3.1 Roll Back via `sam deploy` from Previous Git Commit (Preferred)

Re-deploying the previous commit keeps CloudFormation stack state, IAM policies, API Gateway routes, and Lambda code synchronized:

```bash
cd /Users/user/EduDrishti
git worktree add /tmp/edudrishti-rollback <LAST_GOOD_COMMIT_SHA>

# 1. Recompile backend TypeScript
cd /tmp/edudrishti-rollback/backend
npm ci --include=dev
npm run build

# 2. Rebuild and deploy SAM stack
cd /tmp/edudrishti-rollback/infrastructure/aws
sam build --template-file template.yaml --cached --parallel
sam deploy \
  --config-file samconfig.toml \
  --config-env production \
  --parameter-overrides "DatabaseUrl=${EDUDRISHTI_PROD_DATABASE_URL}"

# 3. Clean up worktree
cd /Users/user/EduDrishti
git worktree remove /tmp/edudrishti-rollback
```

### 3.2 Emergency Lambda Version / Alias Traffic Shift

If a single function (`AuthIdentityFunction`, `AcademicsVaultFunction`, `GroupsCollabFunction`, or `PeerMatchingApiFunction`) regresses and you previously published numbered Lambda versions with an alias (e.g., `live`):

```bash
# List published versions for the affected function
aws lambda list-versions-by-function \
  --function-name edudrishti-prod-auth-identity \
  --region us-east-1

# Shift alias traffic back to the prior healthy version N-1 immediately
aws lambda update-alias \
  --function-name edudrishti-prod-auth-identity \
  --name live \
  --function-version <PREVIOUS_HEALTHY_VERSION> \
  --region us-east-1
```

If an in-progress CloudFormation update fails mid-deploy, CloudFormation automatically rolls back to the previous stack state unless `--disable-rollback` was passed; if stuck in `UPDATE_ROLLBACK_FAILED`, inspect the failing resource event in CloudFormation and run `aws cloudformation continue-update-rollback --stack-name <STACK_NAME> --region us-east-1`.

---

## 4. Environment & Configuration Mismatch Recovery

Use this diagnostic matrix when the frontend and backend deploy independently and get out of sync:

| Symptom | Likely Mismatch | Recovery Action |
| :--- | :--- | :--- |
| **Browser shows Sandbox / Mock mode or calls `localhost:4000`** | `VITE_API_BASE_URL` missing or stale during `vite build` | Set `VITE_API_BASE_URL` to stack output `ApiBaseUrl`, run `npm run build`, sync `dist/` to `FrontendBucket`, and invalidate `/index.html`. |
| **Browser CORS errors (`Access-Control-Allow-Origin` missing) on `/api/v1/*`** | CloudFront/custom domain origin missing from SAM `AllowedOrigins` | Redeploy SAM with `AllowedOrigins` containing the exact `https://<domain>` (no trailing slash); `EduDrishtiHttpApi` and Express `ALLOWED_ORIGINS` update together. |
| **Cognito `redirect_mismatch` error on Hosted UI login/logout** | `VITE_COGNITO_REDIRECT_URI` or `FrontendUrl` not registered in App Client `4cef2pvemeh3a2i8dfcibadum9` | Add `https://<FrontendUrl>` to **Allowed callback URLs** and **Allowed sign-out URLs** in Cognito Console, or rebuild frontend with matching `VITE_COGNITO_REDIRECT_URI`. |
| **`401 Unauthorized` on all protected routes despite valid login** | `CognitoUserPoolId` / `CognitoClientId` mismatch between frontend `VITE_COGNITO_*` and SAM `CognitoUserPoolId` / `CognitoClientId`, or `VITE_COGNITO_REGION` mismatch | Verify both frontend and SAM use `us-east-1`, `us-east-1_blt6qzv6M`, and `4cef2pvemeh3a2i8dfcibadum9`. |
| **Repeated `401` after `local-login` in Phase 2** | Concurrent Lambdas signed HS256 token with ephemeral `randomBytes(32)` because `LOCAL_JWT_SECRET` was unset | Prefer Cognito RS256 login (`cognitoAuth.signIn` / OIDC PKCE) in deployed AWS environments; Phase 2 Lambda deployment is intended for Cognito tokens. |
| **`503 DATABASE_UNAVAILABLE` or PostgreSQL `too many clients` error** | Invalid `DatabaseUrl` parameter or `DB_POOL_MAX` set too high | Verify `DatabaseUrl` points to a pooled endpoint (`-pooler` + `?sslmode=require`) and `DB_POOL_MAX=2` is active on all 4 Lambdas; re-run `sam deploy` with corrected `DatabaseUrl`. |
| **Presigned S3 upload returns `403` / CORS error on `PUT` to S3** | `DocumentsBucketName` S3 CORS missing CloudFront origin, or `AcademicsVaultFunction` pointing at wrong bucket | Verify `AWS_S3_BUCKET` matches the live documents bucket and update the documents bucket CORS `AllowedOrigins` to include `https://<FrontendUrl>`. |
