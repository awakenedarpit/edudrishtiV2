import { SESClient, SendEmailCommand, type SendEmailCommandInput } from '@aws-sdk/client-ses';
import { env } from '../config/env';
import { logger } from '../utils/logger';

export type NotificationEmailCategory =
  | 'peer_matching'
  | 'study_groups'
  | 'tutoring'
  | 'resources'
  | 'account_security'
  | 'admin_announcement';

export interface SendNotificationEmailInput {
  to: string;
  category: NotificationEmailCategory;
  subject: string;
  title: string;
  body: string;
  actionPath?: string;
}

export interface SendEmailResult {
  delivered: boolean;
  simulated: boolean;
  messageId?: string;
  attempts: number;
  reason?: string;
}

export interface SesClientLike {
  send(command: SendEmailCommand): Promise<{ MessageId?: string }>;
}

const MAX_RETRIES = 2;
const BASE_BACKOFF_MS = 100;

let defaultSesClient: SesClientLike | null = null;
let testSesClientOverride: SesClientLike | null = null;
let backoffOverrideMs: number | null = null;

/** Overrides the SES client instance for offline unit/integration tests. Pass `null` to reset. */
export function setSesClientForTests(client: SesClientLike | null): void {
  testSesClientOverride = client;
}

/** Overrides retry backoff delay (ms) for fast deterministic tests. Pass `null` to reset. */
export function setEmailBackoffMsForTests(ms: number | null): void {
  backoffOverrideMs = ms;
}

function getSesClient(): SesClientLike {
  if (testSesClientOverride) {
    return testSesClientOverride;
  }
  if (!defaultSesClient) {
    defaultSesClient = new SESClient({ region: env.AWS_REGION });
  }
  return defaultSesClient;
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function getCategoryLabel(category: NotificationEmailCategory): string {
  switch (category) {
    case 'peer_matching':
      return 'Peer Matching';
    case 'study_groups':
      return 'Study Groups';
    case 'tutoring':
      return 'Tutoring';
    case 'resources':
      return 'Academic Resources';
    case 'account_security':
      return 'Account & Security';
    case 'admin_announcement':
      return 'Important Announcement';
  }
}

function resolveActionUrl(actionPath?: string): string | undefined {
  if (!actionPath) return undefined;
  const trimmed = actionPath.trim();
  if (!trimmed) return undefined;
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  const base = env.FRONTEND_ORIGIN.split(',')[0]?.trim().replace(/\/+$/, '');
  if (!base) return undefined;
  return `${base}${trimmed.startsWith('/') ? '' : '/'}${trimmed}`;
}

export function renderNotificationEmailTemplate(input: {
  category: NotificationEmailCategory;
  title: string;
  body: string;
  actionPath?: string;
}): { html: string; text: string } {
  const categoryLabel = getCategoryLabel(input.category);
  const actionUrl = resolveActionUrl(input.actionPath);
  const safeCategory = escapeHtml(categoryLabel);
  const safeTitle = escapeHtml(input.title);
  const safeBody = escapeHtml(input.body).replace(/\r?\n/g, '<br />');
  const safeActionUrl = actionUrl ? escapeHtml(actionUrl) : undefined;

  const textParts = [
    `EduDrishti — ${categoryLabel}`,
    '',
    input.title,
    '',
    input.body,
  ];
  if (actionUrl) {
    textParts.push('', `Open in EduDrishti: ${actionUrl}`);
  }
  textParts.push('', '—', 'This is an automated message from EduDrishti.');

  const html = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width,initial-scale=1" />
    <title>${safeTitle}</title>
  </head>
  <body style="margin:0;padding:24px;background:#f4f6f9;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#111827;">
    <table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="max-width:560px;margin:0 auto;background:#ffffff;border-radius:12px;border:1px solid #e5e7eb;overflow:hidden;">
      <tr>
        <td style="padding:16px 24px;background:#0f172a;color:#ffffff;">
          <div style="font-size:12px;letter-spacing:0.06em;text-transform:uppercase;opacity:0.8;">${safeCategory}</div>
          <div style="font-size:18px;font-weight:600;margin-top:4px;">EduDrishti</div>
        </td>
      </tr>
      <tr>
        <td style="padding:24px;">
          <h1 style="margin:0 0 12px 0;font-size:18px;line-height:1.4;color:#111827;">${safeTitle}</h1>
          <p style="margin:0 0 20px 0;font-size:14px;line-height:1.6;color:#374151;">${safeBody}</p>
          ${
            safeActionUrl
              ? `<a href="${safeActionUrl}" style="display:inline-block;padding:10px 18px;border-radius:8px;background:#2563eb;color:#ffffff;text-decoration:none;font-size:14px;font-weight:600;">View in EduDrishti</a>`
              : ''
          }
        </td>
      </tr>
      <tr>
        <td style="padding:14px 24px;background:#f9fafb;border-top:1px solid #e5e7eb;font-size:12px;color:#6b7280;">
          Automated notification from EduDrishti. Manage optional notification preferences in your account settings.
        </td>
      </tr>
    </table>
  </body>
</html>`;

  return {
    html,
    text: textParts.join('\n'),
  };
}

function isTransientSesError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const candidate = err as {
    name?: string;
    code?: string;
    retryable?: boolean;
    $retryable?: { throttling?: boolean };
    $metadata?: { httpStatusCode?: number };
    message?: string;
  };

  if (candidate.retryable === true || candidate.$retryable) {
    return true;
  }

  const statusCode = candidate.$metadata?.httpStatusCode;
  if (typeof statusCode === 'number' && (statusCode === 429 || statusCode >= 500)) {
    return true;
  }

  const identifier = `${candidate.name ?? ''} ${candidate.code ?? ''} ${candidate.message ?? ''}`;
  return /Throttling|TooManyRequests|ServiceUnavailable|InternalFailure|RequestTimeout|ECONNRESET|ETIMEDOUT|EPIPE/i.test(
    identifier
  );
}

function sleep(ms: number): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function maskEmailForLog(email: string): string {
  const atIndex = email.indexOf('@');
  if (atIndex <= 1) return '***';
  return `${email[0]}***${email.slice(atIndex)}`;
}

/**
 * Sends a notification email through Amazon SES with bounded retries.
 * Safely simulates delivery when `SES_ENABLED` is false or `SES_SENDER_EMAIL` is unset.
 */
export async function sendNotificationEmail(
  input: SendNotificationEmailInput
): Promise<SendEmailResult> {
  const sesEnabled = env.SES_ENABLED && Boolean(env.SES_SENDER_EMAIL);
  if (!sesEnabled) {
    logger.debug('SES_EMAIL_SIMULATED', 'Skipped live SES send (disabled or unconfigured)', {
      meta: {
        category: input.category,
        recipient: maskEmailForLog(input.to),
      },
    });
    return {
      delivered: false,
      simulated: true,
      attempts: 0,
      reason: 'SES_DISABLED_OR_UNCONFIGURED',
    };
  }

  const { html, text } = renderNotificationEmailTemplate({
    category: input.category,
    title: input.title,
    body: input.body,
    actionPath: input.actionPath,
  });

  const commandInput: SendEmailCommandInput = {
    Source: env.SES_SENDER_EMAIL,
    Destination: {
      ToAddresses: [input.to],
    },
    Message: {
      Subject: { Data: input.subject, Charset: 'UTF-8' },
      Body: {
        Html: { Data: html, Charset: 'UTF-8' },
        Text: { Data: text, Charset: 'UTF-8' },
      },
    },
  };

  const client = getSesClient();
  let attempt = 0;

  while (true) {
    attempt += 1;
    try {
      const response = await client.send(new SendEmailCommand(commandInput));
      logger.info('SES_EMAIL_SENT', 'Notification email dispatched via SES', {
        meta: {
          category: input.category,
          attempts: attempt,
          messageId: response.MessageId,
        },
      });
      return {
        delivered: true,
        simulated: false,
        messageId: response.MessageId,
        attempts: attempt,
      };
    } catch (err) {
      const canRetry = attempt <= MAX_RETRIES && isTransientSesError(err);
      if (!canRetry) {
        logger.error('SES_EMAIL_FAILED', 'Failed to send notification email via SES', {
          meta: {
            category: input.category,
            attempts: attempt,
            error: err instanceof Error ? err.message : String(err),
          },
        });
        throw err;
      }

      const baseDelay = backoffOverrideMs ?? BASE_BACKOFF_MS;
      const delayMs = baseDelay * 2 ** (attempt - 1);
      logger.warn('SES_EMAIL_RETRY', 'Retrying SES send after transient error', {
        meta: {
          category: input.category,
          attempt,
          delayMs,
          error: err instanceof Error ? err.message : String(err),
        },
      });
      await sleep(delayMs);
    }
  }
}
