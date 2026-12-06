import { createHash } from 'node:crypto';
import { DatabaseSync, StatementSync } from 'node:sqlite';
import { classify } from './classify';

/** A history row as shown in the list: content is cut to a short preview. */
export interface ClipRow {
  id: number;
  preview: string;
  length: number;
  category: string;
  pinned: number;
  favorite: number;
  copyCount: number;
  firstCopiedAt: number;
  lastCopiedAt: number;
}

export interface Counts {
  all: number;
  pinned: number;
  favorites: number;
  categories: Record<string, number>;
}

const ROW = `id, substr(content, 1, 300) AS preview, length(content) AS length, category, pinned,
  favorite, copy_count AS copyCount, first_copied_at AS firstCopiedAt, last_copied_at AS lastCopiedAt`;

const SCHEMA_VERSION = 2;
/** Unpinned, unstarred items beyond this many (oldest first) are dropped. */
const MAX_ITEMS = 20_000;
const PRUNE_EVERY = 200;

/** Local SQLite store. Everything stays in a single file on this machine. */
export class ClipStore {
  private readonly db: DatabaseSync;
  private readonly statements = new Map<string, StatementSync>();
  private addsSincePrune = 0;

  constructor(file: string) {
    this.db = new DatabaseSync(file);
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA synchronous = NORMAL;
      PRAGMA secure_delete = ON;
      CREATE TABLE IF NOT EXISTS clips (
        id              INTEGER PRIMARY KEY,
        hash            TEXT    NOT NULL UNIQUE,
        content         TEXT    NOT NULL,
        category        TEXT    NOT NULL DEFAULT 'text',
        pinned          INTEGER NOT NULL DEFAULT 0,
        favorite        INTEGER NOT NULL DEFAULT 0,
        copy_count      INTEGER NOT NULL DEFAULT 1,
        first_copied_at INTEGER NOT NULL,
        last_copied_at  INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_clips_last_copied ON clips(last_copied_at DESC);
      CREATE INDEX IF NOT EXISTS idx_clips_category ON clips(category, last_copied_at DESC);

      -- Substring search index (trigram), kept in step with clips by triggers.
      CREATE VIRTUAL TABLE IF NOT EXISTS clips_fts
        USING fts5(content, content='clips', content_rowid='id', tokenize='trigram');
      CREATE TRIGGER IF NOT EXISTS clips_ai AFTER INSERT ON clips BEGIN
        INSERT INTO clips_fts(rowid, content) VALUES (new.id, new.content);
      END;
      CREATE TRIGGER IF NOT EXISTS clips_ad AFTER DELETE ON clips BEGIN
        INSERT INTO clips_fts(clips_fts, rowid, content) VALUES ('delete', old.id, old.content);
      END;
    `);
    this.migrate();
    this.prune();
  }

  /** Stores copied text. Identical content is consolidated: the count is bumped instead. */
  add(content: string, now = Date.now()): void {
    const hash = createHash('sha256').update(content).digest('hex');
    this.stmt(`
      INSERT INTO clips (hash, content, category, first_copied_at, last_copied_at)
      VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(hash) DO UPDATE SET
        copy_count = copy_count + 1,
        last_copied_at = excluded.last_copied_at`).run(hash, content, classify(content), now, now);
    if (++this.addsSincePrune >= PRUNE_EVERY) this.prune();
  }

  /**
   * History rows, pinned first then newest first.
   * `filter` is 'all', 'pinned', 'favorites' or a category name; `search` matches substrings.
   */
  query(filter: string, search: string, limit: number, offset: number): ClipRow[] {
    const where: string[] = [];
    const params: (string | number)[] = [];

    if (filter === 'pinned') where.push('pinned = 1');
    else if (filter === 'favorites') where.push('favorite = 1');
    else if (filter !== 'all') {
      where.push('category = ?');
      params.push(filter);
    }

    const terms = search.trim().split(/\s+/).filter(Boolean).slice(0, 8);
    if (terms.length) {
      if (terms.every((t) => [...t].length >= 3)) {
        // The trigram index answers these without scanning every row.
        where.push('id IN (SELECT rowid FROM clips_fts WHERE clips_fts MATCH ?)');
        params.push(terms.map((t) => `"${t.replace(/"/g, '""')}"`).join(' AND '));
      } else {
        for (const t of terms) {
          where.push(`content LIKE ? ESCAPE '\\'`);
          params.push(`%${t.replace(/[\\%_]/g, '\\$&')}%`);
        }
      }
    }

    const sql = `SELECT ${ROW} FROM clips ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
      ORDER BY pinned DESC, last_copied_at DESC, id DESC LIMIT ? OFFSET ?`;
    return this.stmt(sql).all(...params, limit, offset) as unknown as ClipRow[];
  }

  counts(): Counts {
    const rows = this.stmt(
      `SELECT category, count(*) AS n, sum(pinned) AS pinned, sum(favorite) AS favorites
       FROM clips GROUP BY category`,
    ).all() as unknown as { category: string; n: number; pinned: number; favorites: number }[];
    const counts: Counts = { all: 0, pinned: 0, favorites: 0, categories: {} };
    for (const r of rows) {
      counts.all += r.n;
      counts.pinned += r.pinned;
      counts.favorites += r.favorites;
      counts.categories[r.category] = r.n;
    }
    return counts;
  }

  content(id: number): string | null {
    const row = this.stmt('SELECT content FROM clips WHERE id = ?').get(id) as
      | { content: string }
      | undefined;
    return row?.content ?? null;
  }

  setPinned(id: number, pinned: boolean): void {
    this.stmt('UPDATE clips SET pinned = ? WHERE id = ?').run(pinned ? 1 : 0, id);
  }

  setFavorite(id: number, favorite: boolean): void {
    this.stmt('UPDATE clips SET favorite = ? WHERE id = ?').run(favorite ? 1 : 0, id);
  }

  remove(id: number): void {
    this.stmt('DELETE FROM clips WHERE id = ?').run(id);
  }

  /** Permanently removes every stored item, pinned and starred included. */
  clearAll(): void {
    this.db.exec(`
      DELETE FROM clips;
      INSERT INTO clips_fts(clips_fts) VALUES ('delete-all');
    `);
    this.db.exec('VACUUM');
    this.db.exec('PRAGMA wal_checkpoint(TRUNCATE)');
  }

  close(): void {
    this.statements.clear();
    try {
      this.db.exec('PRAGMA optimize');
    } catch {
      // best effort
    }
    this.db.close();
  }

  private stmt(sql: string): StatementSync {
    let s = this.statements.get(sql);
    if (!s) {
      s = this.db.prepare(sql);
      this.statements.set(sql, s);
    }
    return s;
  }

  private migrate(): void {
    const { user_version: version } = this.db.prepare('PRAGMA user_version').get() as {
      user_version: number;
    };
    if (version >= SCHEMA_VERSION) return;
    // Items stored before categories and search existed: classify and index them.
    const rows = this.db.prepare('SELECT id, content FROM clips').all() as unknown as {
      id: number;
      content: string;
    }[];
    const update = this.db.prepare('UPDATE clips SET category = ? WHERE id = ?');
    this.db.exec('BEGIN');
    for (const r of rows) update.run(classify(r.content), r.id);
    this.db.exec(`INSERT INTO clips_fts(clips_fts) VALUES ('rebuild')`);
    this.db.exec(`PRAGMA user_version = ${SCHEMA_VERSION}`);
    this.db.exec('COMMIT');
  }

  /** Keeps the database from growing without bound. Pinned and starred items never expire. */
  private prune(): void {
    this.addsSincePrune = 0;
    this.stmt(`
      DELETE FROM clips WHERE id IN (
        SELECT id FROM clips WHERE pinned = 0 AND favorite = 0
        ORDER BY last_copied_at DESC, id DESC LIMIT -1 OFFSET ?
      )`).run(MAX_ITEMS);
  }
}
