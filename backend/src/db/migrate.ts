import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { env, resolveBackendRoot } from '../config/env';
import { logger } from '../utils/logger';
import { createPool } from './pool';

export interface MigrationSummary {
  applied: string[];
  skipped: string[];
  total: number;
}

export function resolveMigrationsDir(): string {
  const candidates = [
    path.join(__dirname, 'migrations'),
    path.join(resolveBackendRoot(), 'src', 'db', 'migrations'),
    path.join(process.cwd(), 'src', 'db', 'migrations'),
  ];
  for (const dir of candidates) {
    if (fs.existsSync(dir) && fs.statSync(dir).isDirectory()) {
      return dir;
    }
  }
  throw new Error('Unable to locate SQL migrations directory (src/db/migrations).');
}

export async function runMigrations(): Promise<MigrationSummary> {
  const connectionString = env.DATABASE_URL_UNPOOLED || env.DATABASE_URL;
  if (!connectionString) {
    throw new Error('DATABASE_URL_UNPOOLED or DATABASE_URL must be configured to run migrations.');
  }

  const migrationsDir = resolveMigrationsDir();
  const files = fs
    .readdirSync(migrationsDir)
    .filter((file) => file.endsWith('.sql'))
    .sort((a, b) => a.localeCompare(b));

  const directPool = createPool(connectionString, 2);
  const applied: string[] = [];
  const skipped: string[] = [];

  try {
    await directPool.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        version TEXT PRIMARY KEY,
        filename TEXT NOT NULL,
        checksum TEXT NOT NULL,
        applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);

    const existingResult = await directPool.query<{
      version: string;
      checksum: string;
    }>('SELECT version, checksum FROM schema_migrations ORDER BY version ASC');

    const appliedMap = new Map<string, string>(
      existingResult.rows.map((row) => [row.version, row.checksum])
    );

    for (const filename of files) {
      const version = filename.replace(/\.sql$/i, '');
      const fullPath = path.join(migrationsDir, filename);
      const sql = fs.readFileSync(fullPath, 'utf8');
      const checksum = createHash('sha256').update(sql, 'utf8').digest('hex');

      const existingChecksum = appliedMap.get(version);
      if (existingChecksum) {
        if (existingChecksum !== checksum) {
          logger.warn(
            'DB_MIGRATION_CHECKSUM_MISMATCH',
            `Migration ${filename} was already applied with a different checksum; skipping re-execution.`,
            { meta: { version } }
          );
        }
        skipped.push(filename);
        continue;
      }

      const client = await directPool.connect();
      try {
        await client.query('BEGIN');
        await client.query(sql);
        await client.query(
          'INSERT INTO schema_migrations (version, filename, checksum) VALUES ($1, $2, $3)',
          [version, filename, checksum]
        );
        await client.query('COMMIT');
        applied.push(filename);
        logger.info('DB_MIGRATION_APPLIED', `Applied migration ${filename}`, {
          meta: { version },
        });
      } catch (err) {
        try {
          await client.query('ROLLBACK');
        } catch {
          // Ignore rollback error if connection dropped
        }
        throw err;
      } finally {
        client.release();
      }
    }

    return {
      applied,
      skipped,
      total: files.length,
    };
  } finally {
    await directPool.end();
  }
}

async function main(): Promise<void> {
  const result = await runMigrations();
  console.log(
    JSON.stringify(
      {
        event: 'DB_MIGRATE_COMPLETE',
        totalFiles: result.total,
        appliedCount: result.applied.length,
        skippedCount: result.skipped.length,
        applied: result.applied,
        skipped: result.skipped,
      },
      null,
      2
    )
  );
}

if (require.main === module) {
  main()
    .then(() => process.exit(0))
    .catch((err) => {
      logger.error('DB_MIGRATE_FAILED', 'Database migration failed', {
        meta: { error: err instanceof Error ? err.message : String(err) },
      });
      process.exit(1);
    });
}
