import { DatabaseSync } from 'node:sqlite';

export class PursuitSqliteConnection {
  readonly db: DatabaseSync;
  readonly dbPath: string;
  private txDepth = 0;
  private savepointSeq = 0;

  constructor(dbPath: string) {
    this.dbPath = dbPath;
    this.db = new DatabaseSync(dbPath);
    this.db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
  }

  /**
   * Composable transaction boundary: outer call uses BEGIN IMMEDIATE,
   * nested calls safely isolate via SQLite SAVEPOINT / ROLLBACK TO SAVEPOINT.
   */
  transaction<T>(fn: () => T): T {
    if (this.txDepth === 0) {
      this.db.exec('BEGIN IMMEDIATE;');
      this.txDepth++;
      try {
        const result = fn();
        this.db.exec('COMMIT;');
        return result;
      } catch (err) {
        try {
          this.db.exec('ROLLBACK;');
        } catch {
          // Ignore rollback errors if connection already aborted
        }
        throw err;
      } finally {
        this.txDepth--;
      }
    }

    const sp = `sp_${++this.savepointSeq}`;
    this.db.exec(`SAVEPOINT ${sp};`);
    this.txDepth++;
    try {
      const result = fn();
      this.db.exec(`RELEASE SAVEPOINT ${sp};`);
      return result;
    } catch (err) {
      try {
        this.db.exec(`ROLLBACK TO SAVEPOINT ${sp}; RELEASE SAVEPOINT ${sp};`);
      } catch {
        // Ignore rollback errors if connection already aborted
      }
      throw err;
    } finally {
      this.txDepth--;
    }
  }

  integrityCheck(): string {
    const row = this.db.prepare('PRAGMA integrity_check;').get() as { integrity_check: string } | undefined;
    return row?.integrity_check ?? 'unknown';
  }

  close(): void {
    this.db.close();
  }
}
