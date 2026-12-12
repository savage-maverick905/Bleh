export function formatDuration(seconds) {
  if (!seconds || seconds <= 0) return '';
  const total = Math.floor(seconds);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) {
    return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function formatTimeLeft(positionSec, durationSec) {
  if (!durationSec || durationSec <= 0) return '';
  const remaining = Math.max(0, Math.floor(durationSec - (positionSec || 0)));
  const mins = Math.ceil(remaining / 60);
  if (mins >= 60) {
    const h = Math.floor(mins / 60);
    const m = mins % 60;
    return `${h}h ${m}m left`;
  }
  return `${mins}m left`;
}

export function formatBytes(bytes) {
  if (!bytes || bytes <= 0) return '';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let val = bytes;
  let idx = 0;
  while (val >= 1024 && idx < units.length - 1) {
    val /= 1024;
    idx++;
  }
  return `${val.toFixed(idx >= 3 ? 1 : 0)} ${units[idx]}`;
}

const GRADIENTS = [
  'from-red-950 via-zinc-900 to-slate-950',
  'from-indigo-950 via-slate-900 to-zinc-950',
  'from-emerald-950 via-teal-950 to-zinc-950',
  'from-amber-950 via-stone-900 to-zinc-950',
  'from-purple-950 via-slate-900 to-zinc-950',
  'from-cyan-950 via-slate-900 to-zinc-950',
];

export function getArtworkGradient(seed = '') {
  let hash = 0;
  for (let i = 0; i < seed.length; i++) {
    hash = (hash << 5) - hash + seed.charCodeAt(i);
    hash |= 0;
  }
  return GRADIENTS[Math.abs(hash) % GRADIENTS.length];
}
