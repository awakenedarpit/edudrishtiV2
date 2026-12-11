import type { AuthProviderNoUserManagerProps } from 'react-oidc-context';
import type { AwsIntegrationStatus } from '../types';

const DEFAULT_AWS_REGION = 'us-east-1';
const DEFAULT_COGNITO_USER_POOL_ID = 'us-east-1_blt6qzv6M';
const DEFAULT_COGNITO_CLIENT_ID = '4cef2pvemeh3a2i8dfcibadum9';
const DEFAULT_LOCAL_ORIGIN = 'http://localhost:5173';

function readEnv(key: string): string {
  const env = import.meta.env as Record<string, string | undefined>;
  const raw = env[key];
  return typeof raw === 'string' ? raw.trim() : '';
}

function normalizeUrl(url: string): string {
  return url.trim().replace(/\/+$/, '');
}

export function normalizeApiBaseUrl(url: string): string {
  return url
    .trim()
    .replace(/\/+$/, '')
    .replace(/\/api\/v1$/i, '')
    .replace(/\/+$/, '');
}

function normalizeDomain(domain: string): string {
  return domain
    .replace(/^https?:\/\//i, '')
    .replace(/\/+$/, '');
}

function getDynamicOrigin(): string {
  return typeof window !== 'undefined' ? window.location.origin : DEFAULT_LOCAL_ORIGIN;
}

export interface AwsEnvConfig {
  region: string;
  cognitoRegion: string;
  cognitoUserPoolId: string;
  cognitoClientId: string;
  cognitoRedirectUri: string;
  cognitoDomain: string;
  apiBaseUrl: string;
  apiGatewayUrl: string;
  cloudfrontDomain: string;
}

const resolvedRegion =
  readEnv('VITE_COGNITO_REGION') ||
  readEnv('VITE_AWS_REGION') ||
  DEFAULT_AWS_REGION;
const resolvedUserPoolId =
  readEnv('VITE_COGNITO_USER_POOL_ID') || DEFAULT_COGNITO_USER_POOL_ID;
const resolvedClientId =
  readEnv('VITE_COGNITO_CLIENT_ID') || DEFAULT_COGNITO_CLIENT_ID;
const resolvedRedirectUri =
  normalizeUrl(readEnv('VITE_COGNITO_REDIRECT_URI')) || getDynamicOrigin();
const resolvedApiBaseUrl = normalizeApiBaseUrl(
  readEnv('VITE_API_BASE_URL') || readEnv('VITE_API_GATEWAY_URL')
);
const resolvedApiGatewayUrl =
  normalizeApiBaseUrl(readEnv('VITE_API_GATEWAY_URL')) || resolvedApiBaseUrl;

export const awsEnvConfig: AwsEnvConfig = {
  region: resolvedRegion,
  cognitoRegion: resolvedRegion,
  cognitoUserPoolId: resolvedUserPoolId,
  cognitoClientId: resolvedClientId,
  cognitoRedirectUri: resolvedRedirectUri,
  cognitoDomain: normalizeUrl(readEnv('VITE_COGNITO_DOMAIN')),
  apiBaseUrl: resolvedApiBaseUrl,
  apiGatewayUrl: resolvedApiGatewayUrl,
  cloudfrontDomain: normalizeDomain(readEnv('VITE_CLOUDFRONT_DOMAIN')),
};

export const cognitoAuthConfig: AuthProviderNoUserManagerProps = {
  authority: `https://cognito-idp.${awsEnvConfig.cognitoRegion}.amazonaws.com/${awsEnvConfig.cognitoUserPoolId}`,
  client_id: awsEnvConfig.cognitoClientId,
  redirect_uri: resolvedRedirectUri,
  post_logout_redirect_uri: resolvedRedirectUri,
  response_type: 'code',
  scope: 'phone openid email',
  onSigninCallback: () => {
    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href);
      url.searchParams.delete('code');
      url.searchParams.delete('state');
      url.searchParams.delete('session_state');
      const cleanPath = `${url.pathname}${url.search}${url.hash}` || '/';
      window.history.replaceState({}, document.title, cleanPath);
    }
  },
};

export function isLocalApiEndpoint(url: string): boolean {
  const normalized = normalizeApiBaseUrl(url);
  return /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(normalized);
}

export function getAwsIntegrationStatus(): AwsIntegrationStatus {
  const missingVars: string[] = [];

  if (!awsEnvConfig.apiBaseUrl) missingVars.push('VITE_API_BASE_URL');
  if (!awsEnvConfig.cloudfrontDomain) missingVars.push('VITE_CLOUDFRONT_DOMAIN');

  const cognitoConfigured = Boolean(
    awsEnvConfig.region &&
      awsEnvConfig.cognitoUserPoolId &&
      awsEnvConfig.cognitoClientId
  );
  const apiConfigured = Boolean(awsEnvConfig.apiBaseUrl);
  const cloudfrontConfigured = Boolean(awsEnvConfig.cloudfrontDomain);
  const backendMode: AwsIntegrationStatus['backendMode'] = !apiConfigured
    ? 'sandbox'
    : isLocalApiEndpoint(awsEnvConfig.apiBaseUrl)
      ? 'local-api'
      : 'aws-api';

  return {
    mode: apiConfigured ? 'aws' : 'sandbox',
    backendMode,
    region: awsEnvConfig.region,
    cognitoConfigured,
    apiConfigured,
    cloudfrontConfigured,
    missingVars,
  };
}

export function buildCloudFrontUrl(s3Key: string): string | null {
  if (!awsEnvConfig.cloudfrontDomain || !s3Key) {
    return null;
  }
  const cleanKey = s3Key.replace(/^\/+/, '');
  return `https://${awsEnvConfig.cloudfrontDomain}/${cleanKey}`;
}
