const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const chokidar = require('chokidar');
const { isVideoFile, classifyMediaFile } = require('./classifier.cjs');

function computeFastFingerprint(filePath) {
  try {
    const stat = fs.statSync(filePath);
    const size = stat.size;
    const chunkSize = Math.min(65536, size);
    const fd = fs.openSync(filePath, 'r');
    const hash = crypto.createHash('sha256');
    hash.update(String(size));

    if (chunkSize > 0) {
      const head = Buffer.alloc(chunkSize);
      fs.readSync(fd, head, 0, chunkSize, 0);
      hash.update(head);

      if (size > chunkSize) {
        const tail = Buffer.alloc(chunkSize);
        fs.readSync(fd, tail, 0, chunkSize, Math.max(0, size - chunkSize));
        hash.update(tail);
      }
    }
    fs.closeSync(fd);
    return { fingerprint: hash.digest('hex').slice(0, 32), size };
  } catch {
    return { fingerprint: crypto.randomUUID().replace(/-/g, ''), size: 0 };
  }
}

class MediaScanner {
  constructor(db, driveManager, onLibraryUpdated) {
    this.db = db;
    this.driveManager = driveManager;
    this.onLibraryUpdated = onLibraryUpdated;
    this.watchers = new Map();
    this.isScanning = false;
  }

  startAllWatchers() {
    const folders = this.db.all('SELECT * FROM watched_folders');
    for (const folder of folders) {
      this.watchFolder(folder);
    }
  }

  stopAllWatchers() {
    for (const watcher of this.watchers.values()) {
      watcher.close();
    }
    this.watchers.clear();
  }

  watchFolder(folderRow) {
    if (this.watchers.has(folderRow.id)) {
      this.watchers.get(folderRow.id).close();
      this.watchers.delete(folderRow.id);
    }

    const absPath = this.driveManager.resolveAbsolutePath(folderRow.drive_id, folderRow.relative_path);
    if (!absPath || !fs.existsSync(absPath)) return;

    const watcher = chokidar.watch(absPath, {
      ignored: /(^|[\/\\])\../,
      persistent: true,
      ignoreInitial: true,
      depth: 8,
      awaitWriteFinish: {
        stabilityThreshold: 2000,
        pollInterval: 500,
      },
    });

    watcher.on('add', (addedFilePath) => {
      if (!isVideoFile(addedFilePath)) return;
      this.indexSingleFile(folderRow, addedFilePath, true);
      if (this.onLibraryUpdated) {
        this.onLibraryUpdated({ reason: 'file-added', filePath: addedFilePath });
      }
    });

    this.watchers.set(folderRow.id, watcher);
  }

  async addAndScanFolder(targetPath, categoryOverride = 'auto') {
    const { drive, relativePath } = this.driveManager.matchDriveForPath(targetPath);
    const folderName = path.basename(targetPath) || drive.label;

    this.db.run(
      `INSERT INTO watched_folders (drive_id, folder_name, relative_path, category_override, created_at)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(drive_id, relative_path) DO UPDATE SET
         category_override = excluded.category_override`,
      [drive.id, folderName, relativePath, categoryOverride, Date.now()]
    );

    const folderRow = this.db.get(
      'SELECT * FROM watched_folders WHERE drive_id = ? AND relative_path = ?',
      [drive.id, relativePath]
    );

    const count = await this.scanFolder(folderRow, false);
    this.watchFolder(folderRow);
    if (this.onLibraryUpdated) {
      this.onLibraryUpdated({ reason: 'folder-added', count });
    }
    return { folder: folderRow, indexedCount: count };
  }

  async scanAllOnlineFolders(markNew = true) {
    if (this.isScanning) return 0;
    this.isScanning = true;
    let totalIndexed = 0;

    try {
      const folders = this.db.all('SELECT * FROM watched_folders');
      for (const folder of folders) {
        const absPath = this.driveManager.resolveAbsolutePath(folder.drive_id, folder.relative_path);
        if (absPath && fs.existsSync(absPath)) {
          totalIndexed += await this.scanFolder(folder, markNew);
          if (!this.watchers.has(folder.id)) {
            this.watchFolder(folder);
          }
        }
      }
    } finally {
      this.isScanning = false;
    }

    if (this.onLibraryUpdated) {
      this.onLibraryUpdated({ reason: 'scan-complete', count: totalIndexed });
    }
    return totalIndexed;
  }

  async scanFolder(folderRow, markNewAsFlag = true) {
    const absRoot = this.driveManager.resolveAbsolutePath(folderRow.drive_id, folderRow.relative_path);
    if (!absRoot || !fs.existsSync(absRoot)) return 0;

    let count = 0;
    const walk = (dir, depth = 0) => {
      if (depth > 8) return;
      let entries;
      try {
        entries = fs.readdirSync(dir, { withFileTypes: true });
      } catch {
        return;
      }

      for (const entry of entries) {
        if (entry.name.startsWith('.') || entry.name === '$RECYCLE.BIN' || entry.name === 'System Volume Information') {
          continue;
        }
        const fullPath = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          walk(fullPath, depth + 1);
        } else if (entry.isFile() && isVideoFile(fullPath)) {
          const added = this.indexSingleFile(folderRow, fullPath, markNewAsFlag);
          if (added) count++;
        }
      }
    };

    walk(absRoot);
    this.db.saveImmediate();
    return count;
  }

  indexSingleFile(folderRow, fullFilePath, markNew = true) {
    const driveMount = this.driveManager.resolveMountPath(folderRow.drive_id);
    if (!driveMount) return false;

    const relToDrive = path.relative(driveMount, fullFilePath);
    const relToWatchedFolder = path.relative(
      path.join(driveMount, folderRow.relative_path),
      fullFilePath
    );

    const existing = this.db.get(
      'SELECT id FROM media_items WHERE drive_id = ? AND relative_path = ?',
      [folderRow.drive_id, relToDrive]
    );

    const { fingerprint, size } = computeFastFingerprint(fullFilePath);
    const classified = classifyMediaFile(
      relToWatchedFolder || path.basename(fullFilePath),
      folderRow.folder_name,
      folderRow.category_override
    );

    this.db.run(
      `INSERT INTO collections (library_type, title, normalized_key, year, updated_at)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(normalized_key) DO UPDATE SET updated_at = excluded.updated_at`,
      [
        classified.libraryType,
        classified.collectionTitle,
        classified.normalizedKey,
        classified.year || null,
        Date.now(),
      ]
    );

    const collection = this.db.get('SELECT id FROM collections WHERE normalized_key = ?', [
      classified.normalizedKey,
    ]);

    if (existing) {
      this.db.run(
        `UPDATE media_items SET
          collection_id = ?,
          library_type = ?,
          group_name = ?,
          group_index = ?,
          item_index = ?,
          file_size = ?
         WHERE id = ?`,
        [
          collection ? collection.id : null,
          classified.libraryType,
          classified.groupName,
          classified.groupIndex,
          classified.itemIndex,
          size,
          existing.id,
        ]
      );
      return false;
    }

    const movedTwin = this.db.get(
      'SELECT id FROM media_items WHERE file_fingerprint = ? LIMIT 1',
      [fingerprint]
    );
    let oldProgress = null;
    if (movedTwin) {
      oldProgress = this.db.get('SELECT * FROM playback_progress WHERE media_item_id = ?', [
        movedTwin.id,
      ]);
    }

    const res = this.db.run(
      `INSERT INTO media_items (
        drive_id, folder_id, collection_id, title, file_name, relative_path,
        file_fingerprint, file_size, library_type, group_name, group_index, item_index,
        year, added_at, is_new
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        folderRow.drive_id,
        folderRow.id,
        collection ? collection.id : null,
        classified.title,
        path.basename(fullFilePath),
        relToDrive,
        fingerprint,
        size,
        classified.libraryType,
        classified.groupName,
        classified.groupIndex,
        classified.itemIndex,
        classified.year || null,
        Date.now(),
        markNew ? 1 : 0,
      ]
    );

    if (oldProgress && res.lastInsertRowid) {
      this.db.run(
        `INSERT OR REPLACE INTO playback_progress
         (media_item_id, position_sec, duration_sec, completed, hidden_from_continue, last_watched_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [
          res.lastInsertRowid,
          oldProgress.position_sec,
          oldProgress.duration_sec,
          oldProgress.completed,
          oldProgress.hidden_from_continue,
          oldProgress.last_watched_at,
        ]
      );
    }

    if (collection && (classified.libraryType === 'movie' || classified.libraryType === 'tv')) {
      this.enrichCollectionWithTMDB(collection.id, classified.collectionTitle, classified.libraryType, classified.year);
    }

    return true;
  }

  async enrichCollectionWithTMDB(collectionId, title, libraryType, year) {
    const apiKey = this.db.getSetting('tmdb_api_key', '');
    if (!apiKey) return;

    const existing = this.db.get('SELECT poster_url FROM collections WHERE id = ?', [collectionId]);
    if (existing && existing.poster_url) return;

    try {
      const endpoint = libraryType === 'tv' ? 'search/tv' : 'search/movie';
      const url = new URL(`https://api.themoviedb.org/3/${endpoint}`);
      url.searchParams.set('api_key', apiKey);
      url.searchParams.set('query', title);
      if (year) {
        url.searchParams.set(libraryType === 'tv' ? 'first_air_date_year' : 'year', String(year));
      }

      const resp = await fetch(url.toString());
      if (!resp.ok) return;
      const data = await resp.json();
      const top = data.results && data.results[0];
      if (!top) return;

      const posterUrl = top.poster_path ? `https://image.tmdb.org/t/p/w500${top.poster_path}` : null;
      const backdropUrl = top.backdrop_path ? `https://image.tmdb.org/t/p/w1280${top.backdrop_path}` : null;

      this.db.run(
        `UPDATE collections SET
          poster_url = COALESCE(?, poster_url),
          backdrop_url = COALESCE(?, backdrop_url),
          overview = COALESCE(?, overview)
         WHERE id = ?`,
        [posterUrl, backdropUrl, top.overview || null, collectionId]
      );

      this.db.run(
        `UPDATE media_items SET
          poster_url = COALESCE(?, poster_url),
          overview = COALESCE(?, overview)
         WHERE collection_id = ?`,
        [posterUrl, top.overview || null, collectionId]
      );
    } catch {
      // Offline mode works seamlessly
    }
  }
}

module.exports = { MediaScanner };
