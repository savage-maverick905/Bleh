const fs = require('fs');
const path = require('path');
const initSqlJs = require('sql.js');

class OblivionDatabase {
  constructor(userDataPath) {
    this.dbPath = path.join(userDataPath, 'oblivion.sqlite');
    this.db = null;
    this.saveTimer = null;
  }

  async init() {
    const SQL = await initSqlJs();
    if (fs.existsSync(this.dbPath)) {
      const fileBuffer = fs.readFileSync(this.dbPath);
      this.db = new SQL.Database(fileBuffer);
    } else {
      this.db = new SQL.Database();
    }

    this.db.run(`
      PRAGMA foreign_keys = ON;

      CREATE TABLE IF NOT EXISTS settings (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS drives (
        id TEXT PRIMARY KEY,
        label TEXT NOT NULL,
        last_mount_path TEXT,
        is_usb INTEGER DEFAULT 1,
        total_bytes INTEGER DEFAULT 0,
        free_bytes INTEGER DEFAULT 0,
        last_seen_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS watched_folders (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        drive_id TEXT NOT NULL,
        folder_name TEXT NOT NULL,
        relative_path TEXT NOT NULL,
        category_override TEXT DEFAULT 'auto',
        created_at INTEGER NOT NULL,
        UNIQUE(drive_id, relative_path)
      );

      CREATE TABLE IF NOT EXISTS collections (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        library_type TEXT NOT NULL,
        title TEXT NOT NULL,
        normalized_key TEXT NOT NULL UNIQUE,
        poster_url TEXT,
        backdrop_url TEXT,
        overview TEXT,
        year INTEGER,
        updated_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS media_items (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        drive_id TEXT NOT NULL,
        folder_id INTEGER,
        collection_id INTEGER,
        title TEXT NOT NULL,
        file_name TEXT NOT NULL,
        relative_path TEXT NOT NULL,
        file_fingerprint TEXT NOT NULL,
        file_size INTEGER NOT NULL DEFAULT 0,
        library_type TEXT NOT NULL,
        group_name TEXT,
        group_index INTEGER DEFAULT 1,
        item_index INTEGER DEFAULT 1,
        duration_sec REAL DEFAULT 0,
        poster_url TEXT,
        overview TEXT,
        year INTEGER,
        added_at INTEGER NOT NULL,
        is_new INTEGER NOT NULL DEFAULT 1,
        UNIQUE(drive_id, relative_path)
      );

      CREATE INDEX IF NOT EXISTS idx_media_fingerprint ON media_items(file_fingerprint);
      CREATE INDEX IF NOT EXISTS idx_media_collection ON media_items(collection_id);
      CREATE INDEX IF NOT EXISTS idx_media_type ON media_items(library_type);

      CREATE TABLE IF NOT EXISTS playback_progress (
        media_item_id INTEGER PRIMARY KEY,
        position_sec REAL NOT NULL DEFAULT 0,
        duration_sec REAL NOT NULL DEFAULT 0,
        completed INTEGER NOT NULL DEFAULT 0,
        hidden_from_continue INTEGER NOT NULL DEFAULT 0,
        last_watched_at INTEGER NOT NULL,
        FOREIGN KEY (media_item_id) REFERENCES media_items(id) ON DELETE CASCADE
      );
    `);

    this.saveImmediate();
    return this;
  }

  scheduleSave() {
    if (this.saveTimer) return;
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null;
      this.saveImmediate();
    }, 600);
  }

  saveImmediate() {
    if (!this.db) return;
    const data = this.db.export();
    const buffer = Buffer.from(data);
    const tmpPath = `${this.dbPath}.tmp`;
    fs.writeFileSync(tmpPath, buffer);
    fs.renameSync(tmpPath, this.dbPath);
  }

  all(sql, params = []) {
    const stmt = this.db.prepare(sql);
    stmt.bind(params);
    const rows = [];
    while (stmt.step()) {
      rows.push(stmt.getAsObject());
    }
    stmt.free();
    return rows;
  }

  get(sql, params = []) {
    const rows = this.all(sql, params);
    return rows.length > 0 ? rows[0] : null;
  }

  run(sql, params = []) {
    this.db.run(sql, params);
    const lastIdRow = this.get('SELECT last_insert_rowid() AS id');
    this.scheduleSave();
    return { lastInsertRowid: lastIdRow ? lastIdRow.id : null };
  }

  getSetting(key, fallback = null) {
    const row = this.get('SELECT value FROM settings WHERE key = ?', [key]);
    return row ? row.value : fallback;
  }

  setSetting(key, value) {
    this.run(
      'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
      [key, String(value)]
    );
  }
}

module.exports = { OblivionDatabase };
