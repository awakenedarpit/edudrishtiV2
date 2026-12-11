# Phase 2 Frontend Deployment Guide (Vite SPA -> Private S3 + CloudFront OAC)

## 1. Overview

EduDrishti's frontend is a **React 19.3.1 + Vite 8.4.0 + React Router 7.18.7 + Tailwind CSS v4** single-page application. In Phase 2, the static `dist/` build is hosted in a private Amazon S3 bucket (`FrontendBucket`) and served globally over HTTPS by Amazon CloudFront (`FrontendDistribution`) using **Origin Access Control (OAC)**, security response headers (`FrontendResponseHeadersPolicy`), and `403/404 -> /index.html (200)` SPA routing fallback.

Related templates and source files:
- SAM template: [infrastructure/aws/template.yaml](../../../infrastructure/aws/template.yaml)
- Modular frontend reference: [infrastructure/aws/frontend/s3-cloudfront.yaml](../../../infrastructure/aws/frontend/s3-cloudfront.yaml)
- OAC bucket policy reference: [infrastructure/aws/policies/frontend-oac-bucket-policy.json](../../../infrastructure/aws/policies/frontend-oac-bucket-policy.json)
- Frontend AWS config & SPA routes: [src/config/awsConfig.ts](../../../src/config/awsConfig.ts), [src/App.tsx](../../../src/App.tsx)

---

## 2. Build the Production Vite Bundle

Because Vite bakes `VITE_*` variables into the static JavaScript bundle at build time, configure `.env.production.local` (or CI environment variables — **never commit secrets**) with the deployed API Gateway URL and CloudFront/custom domain **before** running `npm run build`.

```bash
cd /Users/user/EduDrishti

# 1. Install dependencies cleanly
npm ci

# 2. Verify lint, TypeScript, and Vite production build
npm run lint
npx tsc --noEmit
npm run build
```

> [!IMPORTANT]
> **Zero Secrets in Frontend Builds:** Only public `VITE_*` variables (`VITE_API_BASE_URL`, `VITE_COGNITO_REGION`, `VITE_COGNITO_USER_POOL_ID`, `VITE_COGNITO_CLIENT_ID`, `VITE_COGNITO_REDIRECT_URI`, optional `VITE_COGNITO_DOMAIN`, `VITE_CLOUDFRONT_DOMAIN`) may be present during `vite build`. See [environment-variables.md](./environment-variables.md).

### Expected `dist/` Structure

- `dist/index.html` — Entry HTML document referencing content-hashed JS/CSS bundles (must **never** be cached long-term).
- `dist/assets/*` — Content-hashed JavaScript, CSS, and static assets (immutable across builds).

---

## 3. Sync `dist/` to Private `FrontendBucket` (Two-Tier Cache Strategy)

Retrieve the provisioned bucket name and CloudFront distribution ID from the SAM stack outputs (`edudrishti-dev` or `edudrishti-prod`):

```bash
STACK_NAME=edudrishti-prod   # or edudrishti-dev
REGION=us-east-1

FRONTEND_BUCKET=$(aws cloudformation describe-stacks \
  --stack-name "$STACK_NAME" --region "$REGION" \
  --query "Stacks[0].Outputs[?OutputKey=='FrontendBucketName'].OutputValue" \
  --output text)

CF_DIST_ID=$(aws cloudformation describe-stacks \
  --stack-name "$STACK_NAME" --region "$REGION" \
  --query "Stacks[0].Outputs[?OutputKey=='FrontendDistributionId'].OutputValue" \
  --output text)
```

Deploy in **two passes** so hashed assets are cached for 1 year (`immutable`) while `index.html` and root files are always revalidated (`no-cache`):

```bash
# Pass 1: Upload content-hashed immutable assets (/assets/*)
aws s3 sync dist/assets "s3://${FRONTEND_BUCKET}/assets" \
  --region "$REGION" \
  --delete \
  --cache-control "public, max-age=31536000, immutable"

# Pass 2: Upload index.html and any non-asset root files with no-cache headers
aws s3 sync dist "s3://${FRONTEND_BUCKET}" \
  --region "$REGION" \
  --exclude "assets/*" \
  --delete \
  --cache-control "no-cache, no-store, must-revalidate"
```

### CloudFront Cache Behavior Alignment

In [infrastructure/aws/template.yaml](../../../infrastructure/aws/template.yaml):
- **`/assets/*` (`CacheBehaviors`)**: Uses AWS Managed `CachingOptimized` (`658327ea-f89d-4fab-a63d-7e88639e58f6`) with `Compress: true` and `ViewerProtocolPolicy: redirect-to-https`.
- **Default (`index.html` and SPA deep links)**: Uses AWS Managed `CachingDisabled` (`4135ea2d-6df8-44a3-9df3-4b5a84be39ad`) so updated chunk hashes in `index.html` take effect immediately after invalidation.

---

## 4. CloudFront Invalidation

Invalidate `/index.html` (and `/` for root requests) after every frontend deployment, or `/*` when performing a full cache clear or rollback:

```bash
# Standard deployment invalidation
aws cloudfront create-invalidation \
  --distribution-id "$CF_DIST_ID" \
  --paths "/index.html" "/"

# Full invalidation (use during rollbacks or root metadata changes)
aws cloudfront create-invalidation \
  --distribution-id "$CF_DIST_ID" \
  --paths "/*"
```

Check invalidation completion:

```bash
aws cloudfront wait invalidation-completed \
  --distribution-id "$CF_DIST_ID" \
  --id "<INVALIDATION_ID>"
```

---

## 5. OAC Privacy, Security Headers & SPA Fallback Verification

### 5.1 Verify S3 Origin Privacy (Zero Public Access)

`FrontendBucket` in `template.yaml` enforces:
- `PublicAccessBlockConfiguration`: `BlockPublicAcls: true`, `IgnorePublicAcls: true`, `BlockPublicPolicy: true`, `RestrictPublicBuckets: true`.
- `OwnershipControls`: `BucketOwnerEnforced`.
- `BucketEncryption`: `SSEAlgorithm: AES256`.
- `FrontendOriginAccessControl`: `OriginAccessControlOriginType: s3`, `SigningBehavior: always`, `SigningProtocol: sigv4`.
- `FrontendBucketPolicy`: Grants `s3:GetObject` **only** to `cloudfront.amazonaws.com` conditioned on `AWS:SourceArn = arn:${AWS::Partition}:cloudfront::${AWS::AccountId}:distribution/${FrontendDistribution}`.

Verify via AWS CLI / HTTP that direct S3 object access is blocked (`403 Forbidden`) while CloudFront succeeds (`200 OK`):

```bash
# Direct S3 REST URL must return HTTP 403
curl -I "https://${FRONTEND_BUCKET}.s3.${REGION}.amazonaws.com/index.html"

# CloudFront HTTPS URL must return HTTP 200
CF_DOMAIN=$(aws cloudformation describe-stacks \
  --stack-name "$STACK_NAME" --region "$REGION" \
  --query "Stacks[0].Outputs[?OutputKey=='FrontendDistributionDomainName'].OutputValue" \
  --output text)
curl -I "https://${CF_DOMAIN}/"
```

### 5.2 Verify `FrontendResponseHeadersPolicy`

Confirm CloudFront returns all configured security headers on HTML and asset responses:
- `Strict-Transport-Security: max-age=31536000; includeSubDomains; preload`
- `X-Content-Type-Options: nosniff`
- `X-Frame-Options: DENY`
- `Referrer-Policy: strict-origin-when-cross-origin`
- `Permissions-Policy: camera=(), microphone=(), geolocation=()`

### 5.3 Verify SPA Deep-Link Routing (`403/404 -> /index.html 200`)

Because OAC only grants `s3:GetObject` (not `s3:ListBucket`), requesting an SPA route such as `/dashboard`, `/student/peer-connect`, `/student/study-groups`, or `/admin` returns `403` from S3, which `FrontendDistribution.CustomErrorResponses` maps to `/index.html` with `ResponseCode: 200` (`ErrorCachingMinTTL: 0`). React Router (`src/App.tsx`) then resolves:
- `/dashboard` -> `<RootRedirect />` (`/student/dashboard`, `/admin/dashboard`, or `/login`)
- `/student/study-groups` -> `<Navigate to="/student/groups" replace />`
- `/admin` -> `<Navigate to="/admin/dashboard" replace />`

---

## 6. Custom Domain Setup (Route 53 Alias + `us-east-1` ACM)

`template.yaml` supports an optional custom domain via the `HasCustomDomain` condition (`CustomDomainName` AND `AcmCertificateArn` both non-empty).

1. **Request/Verify ACM Certificate in `us-east-1` (Required by CloudFront)**:
   - CloudFront only accepts ACM certificates issued in **`us-east-1`**.
   - Validate ownership via DNS (CNAME validation record in Route 53) until the certificate status is `ISSUED`.
2. **Deploy Stack with Custom Domain Parameters**:
   - Set `CustomDomainName` (e.g., `app.edudrishti.example.com`) and `AcmCertificateArn` (`arn:aws:acm:us-east-1:<ACCOUNT_ID>:certificate/<CERT_ID>`).
   - `FrontendDistribution` attaches `Aliases: [CustomDomainName]` and `ViewerCertificate` with `SslSupportMethod: sni-only` and `MinimumProtocolVersion: TLSv1.2_2021`.
   - SAM automatically sets Lambda `FRONTEND_ORIGIN` to `https://${CustomDomainName}` (remember to also include `https://${CustomDomainName}` in `AllowedOrigins`).
3. **Create Route 53 Alias Record (Manual / Isolated DNS Stack)**:
   - `template.yaml` intentionally comments out DNS mutations so deployments never modify live Route 53 zones automatically.
   - In your Route 53 Hosted Zone, create an **A** (and optionally **AAAA**) **Alias** record:
     - **Record name**: `<CustomDomainName>`
     - **Alias target**: `<FrontendDistribution.DomainName>` (e.g., `d111111abcdef8.cloudfront.net`)
     - **CloudFront Hosted Zone ID**: `Z2FDTNDATAQYW2` (global CloudFront alias hosted zone ID)
4. **Update Cognito & S3 CORS Origins**:
   - Add `https://<CustomDomainName>` to Cognito App Client `4cef2pvemeh3a2i8dfcibadum9` callback/sign-out URLs and to the existing `DocumentsBucketName` S3 CORS rules, then rebuild the frontend with `VITE_COGNITO_REDIRECT_URI=https://<CustomDomainName>`.
