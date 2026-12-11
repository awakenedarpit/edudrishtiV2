import fs from 'node:fs';
import path from 'node:path';

export type LogLevel = 'INFO' | 'WARN' | 'ERROR' | 'SECURITY';

export interface LogEntry {
  timestamp: string;
  level: LogLevel;
  event: string;
  message: string;
  actorId?: string;
  actorRole?: string;
  method?: string;
  path?: string;
  statusCode?: number;
  ip?: string;
  meta?: Record<string, unknown>;
}

const SENSITIVE_KEY_PATTERN =
  /(password|passcode|secret|token|authorization|cookie|hash|credential)/i;

export function resolveBackendRoot(): string {
  let dir = __dirname;
  for (let i = 0; i < 8; i += 1) {
    if (fs.existsSync(path.join(dir, 'package.json'))) {
      return dir;
    }
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return process.cwd();
}

export function loadLocalEnvFile(customEnvPath?: string): void {
  const envPath = customEnvPath || path.join(resolveBackendRoot(), '.env');
  if (!fs.existsSync(envPath)) return;

  const content = fs.readFileSync(envPath, 'utf8');
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eqIndex = line.indexOf('=');
    if (eqIndex <= 0) continue;
    const key = line.slice(0, eqIndex).trim();
    if (!key || process.env[key] !== undefined) continue;
    let value = line.slice(eqIndex + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    process.env[key] = value;
  }
}

export function redactSensitiveValue(value: unknown, depth = 0): unknown {
  if (depth > 5 || value === null || value === undefined) return value;
  if (Array.isArray(value)) {
    return value.map((item) => redactSensitiveValue(item, depth + 1));
  }
  if (typeof value === 'object') {
    const output: Record<string, unknown> = {};
    for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
      if (SENSITIVE_KEY_PATTERN.test(key)) {
        output[key] = '[REDACTED]';
      } else {
        output[key] = redactSensitiveValue(val, depth + 1);
      }
    }
    return output;
  }
  return value;
}

export interface LocalLoggerOptions {
  logPath?: string;
  consoleOutput?: boolean;
}

export class LocalLogger {
  public readonly logPath: string;
  private readonly consoleOutput: boolean;

  constructor(options: LocalLoggerOptions = {}) {
    this.logPath =
      options.logPath ||
      process.env.LOCAL_LOG_PATH ||
      process.env.EDUDRISHTI_LOG_PATH ||
      path.join(resolveBackendRoot(), 'logs', 'edudrishti.log');
    this.consoleOutput =
      options.consoleOutput ?? process.env.LOCAL_LOG_CONSOLE !== 'false';
    fs.mkdirSync(path.dirname(this.logPath), { recursive: true });
  }

  public log(
    level: LogLevel,
    event: string,
    message: string,
    details: Omit<LogEntry, 'timestamp' | 'level' | 'event' | 'message'> = {}
  ): LogEntry {
    const sanitizedMeta = details.meta
      ? (redactSensitiveValue(details.meta) as Record<string, unknown>)
      : undefined;

    const entry: LogEntry = {
      timestamp: new Date().toISOString(),
      level,
      event,
      message,
      ...(details.actorId ? { actorId: details.actorId } : {}),
      ...(details.actorRole ? { actorRole: details.actorRole } : {}),
      ...(details.method ? { method: details.method } : {}),
      ...(details.path ? { path: details.path } : {}),
      ...(typeof details.statusCode === 'number' ? { statusCode: details.statusCode } : {}),
      ...(details.ip ? { ip: details.ip } : {}),
      ...(sanitizedMeta && Object.keys(sanitizedMeta).length > 0 ? { meta: sanitizedMeta } : {}),
    };

    const line = JSON.stringify(entry);
    try {
      fs.mkdirSync(path.dirname(this.logPath), { recursive: true });
      fs.appendFileSync(this.logPath, `${line}\n`, 'utf8');
    } catch (err) {
      console.error('[EduDrishti Logger] Failed to write log file:', err);
    }

    if (this.consoleOutput) {
      const prefix = `[${entry.timestamp}] [${level}] [${event}]`;
      const routeInfo =
        entry.method && entry.path
          ? ` ${entry.method} ${entry.path}${entry.statusCode ? ` -> ${entry.statusCode}` : ''}`
          : '';
      const msg = `${prefix}${routeInfo} ${message}`;
      if (level === 'ERROR') {
        console.error(msg);
      } else if (level === 'WARN' || level === 'SECURITY') {
        console.warn(msg);
      } else {
        console.log(msg);
      }
    }

    return entry;
  }

  public info(
    event: string,
    message: string,
    details?: Omit<LogEntry, 'timestamp' | 'level' | 'event' | 'message'>
  ): LogEntry {
    return this.log('INFO', event, message, details);
  }

  public warn(
    event: string,
    message: string,
    details?: Omit<LogEntry, 'timestamp' | 'level' | 'event' | 'message'>
  ): LogEntry {
    return this.log('WARN', event, message, details);
  }

  public error(
    event: string,
    message: string,
    details?: Omit<LogEntry, 'timestamp' | 'level' | 'event' | 'message'>
  ): LogEntry {
    return this.log('ERROR', event, message, details);
  }

  public security(
    event: string,
    message: string,
    details?: Omit<LogEntry, 'timestamp' | 'level' | 'event' | 'message'>
  ): LogEntry {
    return this.log('SECURITY', event, message, details);
  }
}

export function createLogger(options?: LocalLoggerOptions): LocalLogger {
  return new LocalLogger(options);
}
