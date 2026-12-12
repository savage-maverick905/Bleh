import React, { useEffect, useState } from 'react';
import {
  X,
  HardDrive,
  FolderPlus,
  RefreshCw,
  Trash2,
  CheckCircle2,
  KeyRound,
} from 'lucide-react';
import { formatBytes } from '../utils/formatters';

export default function DrivesModal({ drives, onClose, onRefresh }) {
  const [folders, setFolders] = useState([]);
  const [categoryChoice, setCategoryChoice] = useState('auto');
  const [tmdbApiKey, setTmdbApiKey] = useState('');
  const [autoScan, setAutoScan] = useState(true);
  const [busy, setBusy] = useState(false);
  const [savedToast, setSavedToast] = useState(false);

  const loadDetails = async () => {
    const [fList, settings] = await Promise.all([
      window.oblivion.getWatchedFolders(),
      window.oblivion.getSettings(),
    ]);
    setFolders(fList || []);
    setTmdbApiKey(settings?.tmdbApiKey || '');
    setAutoScan(settings?.autoScanOnConnect ?? true);
  };

  useEffect(() => {
    loadDetails();
  }, []);

  const handleAddFolder = async () => {
    setBusy(true);
    try {
      const res = await window.oblivion.pickAndAddFolder(categoryChoice);
      if (!res.canceled) {
        await loadDetails();
        await onRefresh();
      }
    } finally {
      setBusy(false);
    }
  };

  const handleRemoveFolder = async (id) => {
    await window.oblivion.removeWatchedFolder(id);
    await loadDetails();
    await onRefresh();
  };

  const handleSaveSettings = async (e) => {
    e.preventDefault();
    await window.oblivion.saveSettings({
      tmdbApiKey,
      autoScanOnConnect: autoScan,
    });
    setSavedToast(true);
    setTimeout(() => setSavedToast(false), 2500);
  };

  return (
    <div className="fixed inset-0 z-40 bg-black/80 backdrop-blur-md flex items-center justify-center p-4 md:p-8">
      <div className="bg-[#11131a] border border-white/10 rounded-2xl w-full max-w-3xl max-h-[88vh] flex flex-col overflow-hidden shadow-2xl">
        <div className="flex items-center justify-between px-6 py-5 border-b border-white/10">
          <div className="flex items-center gap-2.5">
            <HardDrive className="w-5 h-5 text-[#e50914]" />
            <h2 className="text-lg font-bold text-white">External Drives & Library Folders</h2>
          </div>
          <button
            onClick={onClose}
            className="w-8 h-8 rounded-full bg-white/5 hover:bg-white/15 flex items-center justify-center text-zinc-300"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-6 space-y-8">
          <div>
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-xs uppercase tracking-wider text-zinc-400 font-bold">
                Detected Storage Volumes
              </h3>
              <button
                onClick={async () => {
                  setBusy(true);
                  await window.oblivion.refreshDrives();
                  await onRefresh();
                  setBusy(false);
                }}
                className="flex items-center gap-1.5 text-xs text-zinc-300 hover:text-white bg-white/5 hover:bg-white/10 px-3 py-1.5 rounded-lg transition"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${busy ? 'animate-spin' : ''}`} />
                Detect Drives
              </button>
            </div>

            {drives.length === 0 ? (
              <p className="text-sm text-zinc-400 bg-white/[0.02] border border-white/5 rounded-xl p-4">
                No external drives detected yet. Plug in your USB HDD or add a folder below.
              </p>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {drives.map((d) => (
                  <div
                    key={d.id}
                    className="p-4 rounded-xl bg-white/[0.03] border border-white/10 flex items-center justify-between"
                  >
                    <div>
                      <div className="flex items-center gap-2">
                        <span
                          className={`w-2.5 h-2.5 rounded-full ${
                            d.isOnline ? 'bg-emerald-400' : 'bg-zinc-600'
                          }`}
                        />
                        <p className="text-sm font-semibold text-white">{d.label}</p>
                        {d.is_usb === 1 && (
                          <span className="text-[10px] uppercase bg-sky-500/20 text-sky-300 px-1.5 py-0.5 rounded font-semibold">
                            USB
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-zinc-400 mt-1 font-mono">
                        {d.mountPath} • {d.isOnline ? 'Connected' : 'Offline'}
                        {d.totalBytes > 0 ? ` • ${formatBytes(d.totalBytes)}` : ''}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="p-5 rounded-2xl bg-white/[0.03] border border-white/10">
            <h3 className="text-sm font-bold text-white mb-1">Add Folder from External HDD</h3>
            <p className="text-xs text-zinc-400 mb-4">
              OBLIVION watches added folders in real time for newly dropped videos and saves your watch history even when the drive is unplugged.
            </p>

            <div className="flex flex-wrap items-center gap-3">
              <select
                value={categoryChoice}
                onChange={(e) => setCategoryChoice(e.target.value)}
                className="bg-[#08090d] border border-white/15 text-sm text-white rounded-lg px-3.5 py-2.5 focus:outline-none focus:border-[#e50914]"
              >
                <option value="auto">Auto-Detect (Courses, Movies, Shows)</option>
                <option value="course">Force: University Courses</option>
                <option value="movie">Force: Movies</option>
                <option value="tv">Force: TV Shows</option>
                <option value="other">Force: Other Videos</option>
              </select>

              <button
                onClick={handleAddFolder}
                disabled={busy}
                className="flex items-center gap-2 bg-[#e50914] hover:bg-red-700 disabled:opacity-50 text-white text-sm font-semibold px-4 py-2.5 rounded-lg transition"
              >
                <FolderPlus className="w-4 h-4" />
                <span>{busy ? 'Scanning Folder...' : 'Select HDD Folder'}</span>
              </button>
            </div>

            {folders.length > 0 && (
              <div className="mt-5 space-y-2">
                {folders.map((f) => (
                  <div
                    key={f.id}
                    className="flex items-center justify-between px-3.5 py-2.5 rounded-xl bg-[#08090d] border border-white/5 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="font-semibold text-white truncate">
                        {f.drive_label}: {f.relative_path === '.' ? '(Drive Root)' : f.relative_path}
                      </p>
                      <p className="text-zinc-400 uppercase mt-0.5">
                        Type: {f.category_override}
                      </p>
                    </div>
                    <button
                      onClick={() => handleRemoveFolder(f.id)}
                      className="text-zinc-400 hover:text-red-400 p-1.5 transition"
                      title="Remove folder from OBLIVION"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          <form onSubmit={handleSaveSettings} className="space-y-4 border-t border-white/10 pt-6">
            <h3 className="text-xs uppercase tracking-wider text-zinc-400 font-bold flex items-center gap-1.5">
              <KeyRound className="w-3.5 h-3.5" />
              Optional TMDB Movie/Show Posters
            </h3>
            <p className="text-xs text-zinc-400">
              OBLIVION works 100% offline out of the box. If you also want official movie & show posters fetched automatically when online, paste a free TMDB v3 API key below.
            </p>
            <input
              type="text"
              placeholder="Optional TMDB API Key (e.g. a1b2c3d4...)"
              value={tmdbApiKey}
              onChange={(e) => setTmdbApiKey(e.target.value)}
              className="w-full bg-[#08090d] border border-white/15 rounded-lg px-3.5 py-2.5 text-sm text-white placeholder-zinc-500 focus:outline-none focus:border-[#e50914]"
            />

            <label className="flex items-center gap-2.5 text-sm text-zinc-300 cursor-pointer">
              <input
                type="checkbox"
                checked={autoScan}
                onChange={(e) => setAutoScan(e.target.checked)}
                className="accent-[#e50914] w-4 h-4"
              />
              <span>Automatically scan for newly added videos when external HDD reconnects</span>
            </label>

            <div className="flex items-center gap-3">
              <button
                type="submit"
                className="bg-white text-black hover:bg-zinc-200 font-semibold text-sm px-4 py-2 rounded-lg transition"
              >
                Save Preferences
              </button>
              {savedToast && (
                <span className="flex items-center gap-1 text-xs text-emerald-400">
                  <CheckCircle2 className="w-4 h-4" /> Saved
                </span>
              )}
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}
