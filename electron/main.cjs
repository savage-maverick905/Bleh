const { app, BrowserWindow, ipcMain, dialog, protocol } = require('electron');
const path = require('path');
const fs = require('fs');
const { spawn } = require('child_process');
const { Readable } = require('stream');
const { OblivionDatabase } = require('./db.cjs');
const { DriveManager } = require('./driveManager.cjs');
const { MediaScanner } = require('./scanner.cjs');

let mainWindow = null;
let db = null;
let driveManager = null;
let scanner = null;

const MIME_MAP = {
  '.mp4': 'video/mp4',
  '.m4v': 'video/mp4',
  '.webm': 'video/webm',
  '.mkv': 'video/x-matroska',
  '.mov': 'video/quicktime',
  '.avi': 'video/x-msvideo',
  '.ts': 'video/mp2t',
};

protocol.registerSchemesAsPrivileged([
  {
    scheme: 'oblivion-media',
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      stream: true,
      bypassCSP: true,
    },
  },
]);

function srtToVtt(srtText) {
  return (
    'WEBVTT\n\n' +
    srtText
      .replace(/\r+/g, '')
      .replace(/(\d{2}:\d{2}:\d{2}),(\d{3})/g, '$1.$2')
  );
}

function registerMediaProtocol() {
  protocol.handle('oblivion-media', async (request) => {
    try {
      const url = new URL(request.url);
      if (url.hostname === 'subtitle') {
        const mediaId = Number(url.pathname.replace(/\//g, ''));
        const item = db.get('SELECT * FROM media_items WHERE id = ?', [mediaId]);
        if (!item) return new Response('', { status: 404 });
        const absVideoPath = driveManager.resolveAbsolutePath(item.drive_id, item.relative_path);
        if (!absVideoPath) return new Response('', { status: 404 });

        const base = absVideoPath.replace(/\.[^/.]+$/, '');
        const vttPath = `${base}.vtt`;
        const srtPath = `${base}.srt`;

        if (fs.existsSync(vttPath)) {
          return new Response(fs.readFileSync(vttPath, 'utf8'), {
            headers: { 'Content-Type': 'text/vtt; charset=utf-8' },
          });
        }
        if (fs.existsSync(srtPath)) {
          const vtt = srtToVtt(fs.readFileSync(srtPath, 'utf8'));
          return new Response(vtt, {
            headers: { 'Content-Type': 'text/vtt; charset=utf-8' },
          });
        }
        return new Response('', { status: 404 });
      }

      const mediaId = Number(url.pathname.replace(/\//g, ''));
      const item = db.get('SELECT * FROM media_items WHERE id = ?', [mediaId]);
      if (!item) return new Response('Media not found', { status: 404 });

      const absPath = driveManager.resolveAbsolutePath(item.drive_id, item.relative_path);
      if (!absPath || !fs.existsSync(absPath)) {
        return new Response('External drive offline or file missing', { status: 404 });
      }

      const stat = fs.statSync(absPath);
      const fileSize = stat.size;
      const ext = path.extname(absPath).toLowerCase();
      const contentType = MIME_MAP[ext] || 'video/mp4';
      const rangeHeader = request.headers.get('range');

      if (rangeHeader) {
        const parts = rangeHeader.replace(/bytes=/, '').split('-');
        const start = parseInt(parts[0], 10);
        const end = parts[1] ? parseInt(parts[1], 10) : Math.min(start + 4 * 1024 * 1024, fileSize - 1);
        const chunkSize = end - start + 1;
        const nodeStream = fs.createReadStream(absPath, { start, end });

        return new Response(Readable.toWeb(nodeStream), {
          status: 206,
          headers: {
            'Content-Range': `bytes ${start}-${end}/${fileSize}`,
            'Accept-Ranges': 'bytes',
            'Content-Length': String(chunkSize),
            'Content-Type': contentType,
          },
        });
      }

      const nodeStream = fs.createReadStream(absPath);
      return new Response(Readable.toWeb(nodeStream), {
        status: 200,
        headers: {
          'Content-Length': String(fileSize),
          'Accept-Ranges': 'bytes',
          'Content-Type': contentType,
        },
      });
    } catch (err) {
      return new Response(String(err), { status: 500 });
    }
  });
}

function buildLibrarySnapshot() {
  const drives = driveManager.getAllKnownDrives();
  const onlineDriveIds = new Set(drives.filter((d) => d.isOnline).map((d) => d.id));

  const items = db.all(`
    SELECT
      m.*,
      c.title AS collection_title,
      c.poster_url AS collection_poster,
      c.backdrop_url AS collection_backdrop,
      c.overview AS collection_overview,
      p.position_sec,
      p.duration_sec AS saved_duration_sec,
      p.completed,
      p.hidden_from_continue,
      p.last_watched_at
    FROM media_items m
    LEFT JOIN collections c ON m.collection_id = c.id
    LEFT JOIN playback_progress p ON m.id = p.media_item_id
    ORDER BY m.added_at DESC
  `);

  const hydratedItems = items.map((row) => ({
    ...row,
    isOnline: onlineDriveIds.has(row.drive_id),
    effectiveDuration: row.saved_duration_sec || row.duration_sec || 0,
    progressPercent:
      (row.saved_duration_sec || row.duration_sec) > 0
        ? Math.min(100, Math.round(((row.position_sec || 0) / (row.saved_duration_sec || row.duration_sec)) * 100))
        : 0,
  }));

  const continueWatching = hydratedItems
    .filter(
      (i) =>
        i.position_sec > 5 &&
        !i.completed &&
        !i.hidden_from_continue
    )
    .sort((a, b) => (b.last_watched_at || 0) - (a.last_watched_at || 0));

  const newlyAdded = hydratedItems.filter((i) => i.is_new === 1).slice(0, 24);

  const collections = db.all(`
    SELECT
      c.*,
      COUNT(m.id) AS item_count,
      SUM(CASE WHEN p.completed = 1 THEN 1 ELSE 0 END) AS completed_count,
      MAX(m.drive_id) AS drive_id
    FROM collections c
    JOIN media_items m ON m.collection_id = c.id
    LEFT JOIN playback_progress p ON p.media_item_id = m.id
    GROUP BY c.id
    ORDER BY c.updated_at DESC
  `).map((c) => ({
    ...c,
    isOnline: onlineDriveIds.has(c.drive_id),
  }));

  return {
    drives,
    items: hydratedItems,
    continueWatching,
    newlyAdded,
    collections,
    stats: {
      totalVideos: hydratedItems.length,
      coursesCount: collections.filter((c) => c.library_type === 'course').length,
      moviesCount: hydratedItems.filter((i) => i.library_type === 'movie').length,
      showsCount: collections.filter((c) => c.library_type === 'tv').length,
      otherCount: hydratedItems.filter((i) => i.library_type === 'other').length,
    },
  };
}

function setupIpcHandlers() {
  ipcMain.handle('drives:list', () => driveManager.getAllKnownDrives());

  ipcMain.handle('drives:refresh', async () => {
    await driveManager.refreshDrives();
    await scanner.scanAllOnlineFolders(true);
    return driveManager.getAllKnownDrives();
  });

  ipcMain.handle('folders:pickAndAdd', async (_event, categoryOverride = 'auto') => {
    const result = await dialog.showOpenDialog(mainWindow, {
      title: 'Select External HDD or Media Folder',
      properties: ['openDirectory'],
    });
    if (result.canceled || !result.filePaths.length) {
      return { canceled: true };
    }
    const added = await scanner.addAndScanFolder(result.filePaths[0], categoryOverride);
    return { canceled: false, ...added };
  });

  ipcMain.handle('folders:list', () => {
    return db.all(`
      SELECT wf.*, d.label AS drive_label, d.last_mount_path
      FROM watched_folders wf
      LEFT JOIN drives d ON wf.drive_id = d.id
      ORDER BY wf.created_at DESC
    `);
  });

  ipcMain.handle('folders:remove', (_event, folderId) => {
    db.run('DELETE FROM media_items WHERE folder_id = ?', [folderId]);
    db.run('DELETE FROM watched_folders WHERE id = ?', [folderId]);
    db.run('DELETE FROM collections WHERE id NOT IN (SELECT DISTINCT collection_id FROM media_items WHERE collection_id IS NOT NULL)');
    return true;
  });

  ipcMain.handle('library:rescan', async () => {
    const count = await scanner.scanAllOnlineFolders(true);
    return { indexed: count };
  });

  ipcMain.handle('library:snapshot', () => buildLibrarySnapshot());

  ipcMain.handle('library:collectionItems', (_event, collectionId) => {
    const drives = driveManager.getAllKnownDrives();
    const onlineDriveIds = new Set(drives.filter((d) => d.isOnline).map((d) => d.id));

    return db
      .all(
        `SELECT m.*, p.position_sec, p.duration_sec AS saved_duration_sec, p.completed, p.last_watched_at
         FROM media_items m
         LEFT JOIN playback_progress p ON m.id = p.media_item_id
         WHERE m.collection_id = ?
         ORDER BY m.group_index ASC, m.item_index ASC, m.title ASC`,
        [collectionId]
      )
      .map((row) => ({
        ...row,
        isOnline: onlineDriveIds.has(row.drive_id),
        effectiveDuration: row.saved_duration_sec || row.duration_sec || 0,
        progressPercent:
          (row.saved_duration_sec || row.duration_sec) > 0
            ? Math.min(100, Math.round(((row.position_sec || 0) / (row.saved_duration_sec || row.duration_sec)) * 100))
            : 0,
      }));
  });

  ipcMain.handle('library:markAllSeen', () => {
    db.run('UPDATE media_items SET is_new = 0');
    return true;
  });

  ipcMain.handle('player:getStreamInfo', (_event, mediaItemId) => {
    const item = db.get(
      `SELECT m.*, c.title AS collection_title, p.position_sec, p.duration_sec AS saved_duration_sec, p.completed
       FROM media_items m
       LEFT JOIN collections c ON m.collection_id = c.id
       LEFT JOIN playback_progress p ON m.id = p.media_item_id
       WHERE m.id = ?`,
      [mediaItemId]
    );
    if (!item) return null;

    db.run('UPDATE media_items SET is_new = 0 WHERE id = ?', [mediaItemId]);

    const absPath = driveManager.resolveAbsolutePath(item.drive_id, item.relative_path);
    const isOnline = Boolean(absPath && fs.existsSync(absPath));
    const base = absPath ? absPath.replace(/\.[^/.]+$/, '') : '';
    const hasSubtitle = Boolean(base && (fs.existsSync(`${base}.vtt`) || fs.existsSync(`${base}.srt`)));

    let nextItem = null;
    if (item.collection_id) {
      const siblings = db.all(
        `SELECT id, title, group_name, group_index, item_index
         FROM media_items
         WHERE collection_id = ?
         ORDER BY group_index ASC, item_index ASC, title ASC`,
        [item.collection_id]
      );
      const idx = siblings.findIndex((s) => s.id === item.id);
      if (idx >= 0 && idx + 1 < siblings.length) {
        nextItem = siblings[idx + 1];
      }
    }

    return {
      item,
      isOnline,
      streamUrl: `oblivion-media://video/${item.id}`,
      subtitleUrl: hasSubtitle ? `oblivion-media://subtitle/${item.id}` : null,
      resumeSec: item.completed ? 0 : item.position_sec || 0,
      nextItem,
    };
  });

  ipcMain.handle('player:saveProgress', (_event, { mediaItemId, positionSec, durationSec }) => {
    if (!mediaItemId || durationSec <= 0) return;
    const completed = positionSec / durationSec >= 0.92 ? 1 : 0;

    db.run('UPDATE media_items SET duration_sec = ? WHERE id = ?', [durationSec, mediaItemId]);
    db.run(
      `INSERT INTO playback_progress (media_item_id, position_sec, duration_sec, completed, hidden_from_continue, last_watched_at)
       VALUES (?, ?, ?, ?, 0, ?)
       ON CONFLICT(media_item_id) DO UPDATE SET
         position_sec = excluded.position_sec,
         duration_sec = excluded.duration_sec,
         completed = excluded.completed,
         hidden_from_continue = 0,
         last_watched_at = excluded.last_watched_at`,
      [mediaItemId, positionSec, durationSec, completed, Date.now()]
    );
  });

  ipcMain.handle('player:removeFromContinue', (_event, mediaItemId) => {
    db.run('UPDATE playback_progress SET hidden_from_continue = 1 WHERE media_item_id = ?', [mediaItemId]);
    return true;
  });

  ipcMain.handle('player:launchExternal', (_event, mediaItemId) => {
    const item = db.get(
      `SELECT m.*, p.position_sec FROM media_items m
       LEFT JOIN playback_progress p ON m.id = p.media_item_id
       WHERE m.id = ?`,
      [mediaItemId]
    );
    if (!item) return { ok: false, error: 'Item not found' };
    const absPath = driveManager.resolveAbsolutePath(item.drive_id, item.relative_path);
    if (!absPath || !fs.existsSync(absPath)) return { ok: false, error: 'Drive offline' };

    const startArg = item.position_sec > 5 ? `--start=${Math.floor(item.position_sec)}` : '--start=0';
    try {
      const child = spawn('mpv', [startArg, absPath], { detached: true, stdio: 'ignore' });
      child.unref();
      return { ok: true, player: 'mpv' };
    } catch (err) {
      return { ok: false, error: 'mpv not found in PATH' };
    }
  });

  ipcMain.handle('settings:get', () => ({
    tmdbApiKey: db.getSetting('tmdb_api_key', ''),
    autoScanOnConnect: db.getSetting('auto_scan_on_connect', 'true') === 'true',
  }));

  ipcMain.handle('settings:save', (_event, { tmdbApiKey, autoScanOnConnect }) => {
    if (typeof tmdbApiKey === 'string') db.setSetting('tmdb_api_key', tmdbApiKey.trim());
    if (typeof autoScanOnConnect === 'boolean') {
      db.setSetting('auto_scan_on_connect', String(autoScanOnConnect));
    }
    return true;
  });

  ipcMain.handle('window:toggleFullscreen', () => {
    if (!mainWindow) return false;
    const next = !mainWindow.isFullScreen();
    mainWindow.setFullScreen(next);
    return next;
  });
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1380,
    height: 860,
    minWidth: 1024,
    minHeight: 680,
    backgroundColor: '#08090d',
    title: 'OBLIVION',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  const isDev = !app.isPackaged;
  if (isDev) {
    mainWindow.loadURL('http://localhost:5173');
  } else {
    mainWindow.loadFile(path.join(__dirname, '../dist/index.html'));
  }
}

app.whenReady().then(async () => {
  registerMediaProtocol();

  db = new OblivionDatabase(app.getPath('userData'));
  await db.init();

  driveManager = new DriveManager(db, async ({ drives, newlyConnected }) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('drives:updated', { drives, newlyConnected });
    }
    const autoScan = db.getSetting('auto_scan_on_connect', 'true') === 'true';
    if (autoScan && newlyConnected.length > 0 && scanner) {
      await scanner.scanAllOnlineFolders(true);
    }
  });

  scanner = new MediaScanner(db, driveManager, (payload) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('library:updated', payload);
    }
  });

  setupIpcHandlers();
  createWindow();

  await driveManager.refreshDrives();
  scanner.startAllWatchers();
  scanner.scanAllOnlineFolders(true);
});

app.on('window-all-closed', () => {
  if (driveManager) driveManager.stop();
  if (scanner) scanner.stopAllWatchers();
  if (db) db.saveImmediate();
  if (process.platform !== 'darwin') app.quit();
});
