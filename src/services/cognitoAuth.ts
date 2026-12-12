import { awsEnvConfig, getAwsIntegrationStatus } from '../config/awsConfig';
import type { CognitoAuthSession } from '../types';

const COGNITO_SESSION_STORAGE_KEY = 'edudrishti_cognito_session';
const LOCAL_SESSION_STORAGE_KEY = 'edudrishti_local_session';

let oidcBearerToken: string | null = null;

interface StoredLocalAuthSession {
  token: string;
  expiresAt?: number;
  rememberSession: boolean;
}

export class CognitoAuthError extends Error {
  public readonly code: string;
  public readonly statusCode?: number;

  constructor(message: string, code = 'CognitoAuthError', statusCode?: number) {
    super(message);
    this.name = 'CognitoAuthError';
    this.code = code;
    this.statusCode = statusCode;
  }
}

export type SignInResult =
  | {
      status: 'AUTHENTICATED';
      session: CognitoAuthSession;
    }
  | {
      status: 'NEW_PASSWORD_REQUIRED';
      challengeSession: string;
      username: string;
      challengeParameters?: Record<string, string>;
    };

export interface CodeDeliveryDetails {
  AttributeName?: string;
  DeliveryMedium?: string;
  Destination?: string;
}

interface CognitoAuthenticationResult {
  AccessToken: string;
  ExpiresIn: number;
  IdToken: string;
  RefreshToken?: string;
  TokenType: string;
}

interface CognitoInitiateAuthResponse {
  AuthenticationResult?: CognitoAuthenticationResult;
  ChallengeName?: string;
  ChallengeParameters?: Record<string, string>;
  Session?: string;
}

interface CognitoErrorResponse {
  __type?: string;
  code?: string;
  message?: string;
}

function getCognitoEndpoint(): string {
  const status = getAwsIntegrationStatus();
  if (!status.cognitoConfigured) {
    throw new CognitoAuthError(
      `Amazon Cognito is not configured. Missing environment variables: ${status.missingVars.join(', ')}`,
      'CognitoNotConfigured'
    );
  }
  return `https://cognito-idp.${awsEnvConfig.region}.amazonaws.com/`;
}

function mapCognitoError(errorType: string, fallbackMessage: string): string {
  const cleanType = errorType.split('#').pop() ?? errorType;
  switch (cleanType) {
    case 'NotAuthorizedException':
      return fallbackMessage || 'Incorrect email/username or password.';
    case 'UserNotFoundException':
      return 'No account found with that email or member ID.';
    case 'UserNotConfirmedException':
      return 'Your account setup is incomplete. Contact your administrator.';
    case 'PasswordResetRequiredException':
      return 'A password reset is required before signing in.';
    case 'InvalidPasswordException':
      return fallbackMessage || 'Password does not meet Cognito complexity requirements.';
    case 'CodeMismatchException':
      return 'The verification code is invalid. Please check and try again.';
    case 'ExpiredCodeException':
      return 'The verification code has expired. Request a new code.';
    case 'LimitExceededException':
    case 'TooManyRequestsException':
      return 'Too many attempts. Please wait a moment and try again.';
    default:
      return fallbackMessage || 'Cognito authentication request failed.';
  }
}

const COGNITO_REQUEST_TIMEOUT_MS = 15_000;

async function callCognitoApi<TResponse>(
  action: string,
  payload: Record<string, unknown>
): Promise<TResponse> {
  const endpoint = getCognitoEndpoint();
  const controller = new AbortController();
  const timeoutId = globalThis.setTimeout(() => {
    controller.abort();
  }, COGNITO_REQUEST_TIMEOUT_MS);

  let response: Response;
  let text: string;
  try {
    response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-amz-json-1.1',
        'X-Amz-Target': `AWSCognitoIdentityProviderService.${action}`,
      },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
    text = await response.text();
  } catch (err) {
    if ((err as { name?: string })?.name === 'AbortError') {
      throw new CognitoAuthError(
        'Authentication service timed out. Please try again.',
        'RequestTimeout',
        408
      );
    }
    throw err;
  } finally {
    globalThis.clearTimeout(timeoutId);
  }
  let parsed: unknown = {};
  if (text) {
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = {};
    }
  }

  if (!response.ok) {
    const errObj = parsed as CognitoErrorResponse;
    const rawCode = errObj.__type ?? errObj.code ?? 'CognitoRequestError';
    const cleanCode = rawCode.split('#').pop() ?? rawCode;
    const friendly = mapCognitoError(cleanCode, errObj.message ?? '');
    throw new CognitoAuthError(friendly, cleanCode, response.status);
  }

  return parsed as TResponse;
}

export function decodeJwtPayload(token: string): Record<string, unknown> | null {
  try {
    const parts = token.split('.');
    if (parts.length < 2) return null;
    const base64Url = parts[1];
    const base64 = base64Url.replace(/-/g, '+').replace(/_/g, '/');
    const padded = base64.padEnd(base64.length + ((4 - (base64.length % 4)) % 4), '=');
    const json = atob(padded);
    return JSON.parse(json) as Record<string, unknown>;
  } catch {
    return null;
  }
}

function buildSession(
  auth: CognitoAuthenticationResult,
  username: string,
  rememberSession: boolean,
  existingRefreshToken?: string
): CognitoAuthSession {
  const payload = decodeJwtPayload(auth.IdToken);
  const expClaim = typeof payload?.exp === 'number' ? payload.exp * 1000 : null;
  const expiresAt = expClaim ?? Date.now() + (auth.ExpiresIn || 3600) * 1000;

  return {
    idToken: auth.IdToken,
    accessToken: auth.AccessToken,
    refreshToken: auth.RefreshToken ?? existingRefreshToken,
    expiresAt,
    username,
    rememberSession,
  };
}

export function setOidcAccessToken(token: string | null): void {
  const normalized = typeof token === 'string' ? token.trim() : '';
  oidcBearerToken = normalized || null;
}

export const setOidcBearerToken = setOidcAccessToken;

export function saveLocalAuthToken(
  token: string,
  rememberSession: boolean,
  expiresAt?: number
): void {
  const cleanToken = token.trim();
  if (!cleanToken) return;
  try {
    const payload: StoredLocalAuthSession = {
      token: cleanToken,
      expiresAt,
      rememberSession,
    };
    const serialized = JSON.stringify(payload);
    if (rememberSession) {
      window.localStorage.setItem(LOCAL_SESSION_STORAGE_KEY, serialized);
      window.sessionStorage.removeItem(LOCAL_SESSION_STORAGE_KEY);
    } else {
      window.sessionStorage.setItem(LOCAL_SESSION_STORAGE_KEY, serialized);
      window.localStorage.removeItem(LOCAL_SESSION_STORAGE_KEY);
    }
  } catch {
    // Ignore storage quota/access errors
  }
}

export function clearLocalAuthToken(): void {
  try {
    window.localStorage.removeItem(LOCAL_SESSION_STORAGE_KEY);
    window.sessionStorage.removeItem(LOCAL_SESSION_STORAGE_KEY);
  } catch {
    // Ignore storage access errors
  }
}

export function getLocalAuthToken(): string | null {
  try {
    const raw =
      window.sessionStorage.getItem(LOCAL_SESSION_STORAGE_KEY) ??
      window.localStorage.getItem(LOCAL_SESSION_STORAGE_KEY);
    if (!raw) return null;

    const parsed = JSON.parse(raw) as StoredLocalAuthSession;
    if (!parsed?.token || typeof parsed.token !== 'string') {
      clearLocalAuthToken();
      return null;
    }

    if (typeof parsed.expiresAt === 'number' && Date.now() >= parsed.expiresAt - 30_000) {
      clearLocalAuthToken();
      return null;
    }

    return parsed.token;
  } catch {
    clearLocalAuthToken();
    return null;
  }
}

export function getActiveAuthToken(): string | null {
  return oidcBearerToken || getLocalAuthToken() || getStoredSession()?.idToken || null;
}

export function saveSession(session: CognitoAuthSession): void {
  try {
    const serialized = JSON.stringify(session);
    if (session.rememberSession) {
      window.localStorage.setItem(COGNITO_SESSION_STORAGE_KEY, serialized);
      window.sessionStorage.removeItem(COGNITO_SESSION_STORAGE_KEY);
    } else {
      window.sessionStorage.setItem(COGNITO_SESSION_STORAGE_KEY, serialized);
      window.localStorage.removeItem(COGNITO_SESSION_STORAGE_KEY);
    }
  } catch {
    // Ignore storage quota/access errors
  }
}

export function clearSession(): void {
  oidcBearerToken = null;
  clearLocalAuthToken();
  try {
    window.localStorage.removeItem(COGNITO_SESSION_STORAGE_KEY);
    window.sessionStorage.removeItem(COGNITO_SESSION_STORAGE_KEY);
  } catch {
    // Ignore storage access errors
  }
}

export function getStoredSession(): CognitoAuthSession | null {
  try {
    const raw =
      window.sessionStorage.getItem(COGNITO_SESSION_STORAGE_KEY) ??
      window.localStorage.getItem(COGNITO_SESSION_STORAGE_KEY);
    if (!raw) return null;

    const parsed = JSON.parse(raw) as CognitoAuthSession;
    if (!parsed?.idToken || !parsed?.accessToken) {
      clearSession();
      return null;
    }

    // Reject expired tokens with a 30s clock-skew buffer
    if (typeof parsed.expiresAt === 'number' && Date.now() >= parsed.expiresAt - 30_000) {
      return null;
    }

    return parsed;
  } catch {
    clearSession();
    return null;
  }
}

export async function signIn(
  username: string,
  password: string,
  rememberSession = false
): Promise<SignInResult> {
  const trimmedUsername = username.trim();
  if (!trimmedUsername || !password) {
    throw new CognitoAuthError('Email/username and password are required.', 'ValidationError');
  }

  const response = await callCognitoApi<CognitoInitiateAuthResponse>('InitiateAuth', {
    AuthFlow: 'USER_PASSWORD_AUTH',
    ClientId: awsEnvConfig.cognitoClientId,
    AuthParameters: {
      USERNAME: trimmedUsername,
      PASSWORD: password,
    },
  });

  if (response.ChallengeName === 'NEW_PASSWORD_REQUIRED' && response.Session) {
    return {
      status: 'NEW_PASSWORD_REQUIRED',
      challengeSession: response.Session,
      username: response.ChallengeParameters?.USER_ID_FOR_SRP ?? trimmedUsername,
      challengeParameters: response.ChallengeParameters,
    };
  }

  if (response.ChallengeName) {
    throw new CognitoAuthError(
      `Unsupported authentication challenge: ${response.ChallengeName}`,
      response.ChallengeName
    );
  }

  if (!response.AuthenticationResult) {
    throw new CognitoAuthError(
      'Cognito sign-in did not return authentication tokens.',
      'MissingAuthResult'
    );
  }

  const session = buildSession(
    response.AuthenticationResult,
    trimmedUsername,
    rememberSession
  );
  saveSession(session);

  return {
    status: 'AUTHENTICATED',
    session,
  };
}

export async function completeNewPassword(
  session: string,
  username: string,
  newPassword: string,
  rememberSession = false
): Promise<CognitoAuthSession> {
  if (!session || !username.trim() || !newPassword) {
    throw new CognitoAuthError(
      'Session token, username, and new password are required.',
      'ValidationError'
    );
  }

  const response = await callCognitoApi<CognitoInitiateAuthResponse>(
    'RespondToAuthChallenge',
    {
      ClientId: awsEnvConfig.cognitoClientId,
      ChallengeName: 'NEW_PASSWORD_REQUIRED',
      Session: session,
      ChallengeResponses: {
        USERNAME: username.trim(),
        NEW_PASSWORD: newPassword,
      },
    }
  );

  if (!response.AuthenticationResult) {
    throw new CognitoAuthError(
      'Unable to complete first-login password setup.',
      'ChallengeFailed'
    );
  }

  const authSession = buildSession(
    response.AuthenticationResult,
    username.trim(),
    rememberSession
  );
  saveSession(authSession);
  return authSession;
}

export async function forgotPassword(
  username: string
): Promise<{ codeDeliveryDetails?: CodeDeliveryDetails }> {
  const trimmed = username.trim();
  if (!trimmed) {
    throw new CognitoAuthError('Please enter your registered email address.', 'ValidationError');
  }

  const response = await callCognitoApi<{ CodeDeliveryDetails?: CodeDeliveryDetails }>(
    'ForgotPassword',
    {
      ClientId: awsEnvConfig.cognitoClientId,
      Username: trimmed,
    }
  );

  return { codeDeliveryDetails: response.CodeDeliveryDetails };
}

export async function confirmForgotPassword(
  username: string,
  code: string,
  newPassword: string
): Promise<void> {
  if (!username.trim() || !code.trim() || !newPassword) {
    throw new CognitoAuthError(
      'Email, verification code, and new password are required.',
      'ValidationError'
    );
  }

  await callCognitoApi<Record<string, unknown>>('ConfirmForgotPassword', {
    ClientId: awsEnvConfig.cognitoClientId,
    Username: username.trim(),
    ConfirmationCode: code.trim(),
    Password: newPassword,
  });
}

export async function changePassword(
  accessToken: string,
  oldPw: string,
  newPw: string
): Promise<void> {
  if (!accessToken) {
    throw new CognitoAuthError('You must be signed in to change your password.', 'Unauthorized');
  }
  if (!oldPw || !newPw) {
    throw new CognitoAuthError('Current and new passwords are required.', 'ValidationError');
  }

  await callCognitoApi<Record<string, unknown>>('ChangePassword', {
    AccessToken: accessToken,
    PreviousPassword: oldPw,
    ProposedPassword: newPw,
  });
}

export async function refreshSession(
  refreshToken: string,
  username: string,
  rememberSession: boolean
): Promise<CognitoAuthSession> {
  const response = await callCognitoApi<CognitoInitiateAuthResponse>('InitiateAuth', {
    AuthFlow: 'REFRESH_TOKEN_AUTH',
    ClientId: awsEnvConfig.cognitoClientId,
    AuthParameters: {
      REFRESH_TOKEN: refreshToken,
    },
  });

  if (!response.AuthenticationResult) {
    throw new CognitoAuthError('Session refresh failed. Please sign in again.', 'RefreshFailed');
  }

  const authSession = buildSession(
    response.AuthenticationResult,
    username,
    rememberSession,
    refreshToken
  );
  saveSession(authSession);
  return authSession;
}
