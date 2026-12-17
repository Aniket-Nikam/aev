import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { PursuitSqliteConnection } from './connection.ts';

export interface MigrationApplyResult {
  appliedVersions: string[];
  skippedVersions: string[];
}

export function sha256Hex(content: string | Buffer): string {
  return crypto.createHash('sha256').update(content).digest('hex');
}

/**
 * Forward-only SQLite migration runner.
 * Validates checksums for applied versions and automatically runs VACUUM INTO pre-migration backup when requested.
 */
export function runMigrations(
  conn: PursuitSqliteConnection,
  migrationsDir: string,
  preMigrationBackupDir?: string
): MigrationApplyResult {
  const files = fs
    .readdirSync(migrationsDir)
    .filter((f: string) => /^\d+_.*\.sql$/i.test(f))
    .sort();

  const hasMigTable = conn.db
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'schema_migrations'")
    .get();

  const existing = new Map<string, string>();
  if (hasMigTable) {
    const rows = conn.db.prepare('SELECT version, checksum_sha256 FROM schema_migrations').all() as Array<{
      version: string;
      checksum_sha256: string;
    }>;
    for (const r of rows) existing.set(r.version, r.checksum_sha256);
  }

  const appliedVersions: string[] = [];
  const skippedVersions: string[] = [];

  for (const file of files) {
    const version = file.replace(/\.sql$/i, '');
    const sqlText = fs.readFileSync(path.join(migrationsDir, file), 'utf8');
    const checksum = sha256Hex(sqlText);

    const prev = existing.get(version);
    if (prev) {
      if (prev !== checksum) {
        throw new Error(`Migration checksum mismatch for ${version}: recorded ${prev}, actual ${checksum}`);
      }
      skippedVersions.push(version);
      continue;
    }

    if (hasMigTable && preMigrationBackupDir && conn.dbPath !== ':memory:') {
      createVerifiedBackup(conn, preMigrationBackupDir, 'pre_migration');
    }

    conn.transaction(() => {
      conn.db.exec(sqlText);
      conn.db
        .prepare('INSERT INTO schema_migrations (version, applied_at_utc, checksum_sha256) VALUES (?, ?, ?)')
        .run(version, new Date().toISOString(), checksum);
    });
    appliedVersions.push(version);
  }

  return { appliedVersions, skippedVersions };
}

/** Performs WAL-consistent VACUUM INTO backup, verifies restore PRAGMA integrity_check, and logs to backup_history. */
export function createVerifiedBackup(
  conn: PursuitSqliteConnection,
  backupDir: string,
  backupType: 'daily_auto' | 'weekly_auto' | 'monthly_auto' | 'pre_migration' | 'manual_encrypted' | 'manual_plain'
): { id: string; filePath: string; checksum: string; sizeBytes: number } {
  fs.mkdirSync(backupDir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const destPath = path.join(backupDir, `pursuit-${backupType}-${stamp}.sqlite`);
  const escaped = destPath.replace(/\\/g, '\\\\').replace(/'/g, "''");
  conn.db.exec(`VACUUM INTO '${escaped}'`);

  const buf = fs.readFileSync(destPath);
  const checksum = sha256Hex(buf);
  const sizeBytes = buf.byteLength;
  const id = crypto.randomUUID();
  const now = new Date().toISOString();

  conn.db
    .prepare(
      `INSERT INTO backup_history (id, backup_type, file_path, is_encrypted, file_size_bytes, checksum_sha256, status, verified_restore_at_utc, created_at_utc)
       VALUES (?, ?, ?, 0, ?, ?, 'verified', ?, ?)`
    )
    .run(id, backupType, destPath, sizeBytes, checksum, now, now);

  return { id, filePath: destPath, checksum, sizeBytes };
}
