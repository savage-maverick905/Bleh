import React, { useEffect, useState } from 'react';
import { X, Play, CheckCircle2, GraduationCap, Tv, HardDrive } from 'lucide-react';
import { formatDuration, formatTimeLeft, getArtworkGradient } from '../utils/formatters';

export default function CollectionModal({ collection, onClose, onPlayItem }) {
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!collection) return;
    setLoading(true);
    window.oblivion.getCollectionItems(collection.id).then((rows) => {
      setItems(rows || []);
      setLoading(false);
    });
  }, [collection]);

  if (!collection) return null;

  const groups = items.reduce((acc, item) => {
    const key = item.group_name || 'Episodes';
    if (!acc[key]) acc[key] = [];
    acc[key].push(item);
    return acc;
  }, {});

  const resumeTarget =
    items.find((i) => i.position_sec > 5 && !i.completed) ||
    items.find((i) => !i.completed) ||
    items[0];

  return (
    <div className="fixed inset-0 z-40 bg-black/80 backdrop-blur-md flex items-center justify-center p-4 md:p-8">
      <div className="bg-[#11131a] border border-white/10 rounded-2xl w-full max-w-4xl max-h-[88vh] flex flex-col overflow-hidden shadow-2xl">
        <div
          className={`relative p-6 md:p-8 bg-gradient-to-r ${getArtworkGradient(
            collection.title
          )} border-b border-white/10`}
        >
          <button
            onClick={onClose}
            className="absolute top-5 right-5 w-9 h-9 rounded-full bg-black/50 hover:bg-black/80 flex items-center justify-center text-zinc-300 hover:text-white transition"
          >
            <X className="w-5 h-5" />
          </button>

          <div className="flex items-center gap-2 text-xs uppercase tracking-widest text-[#e50914] font-bold mb-2">
            {collection.library_type === 'course' ? (
              <>
                <GraduationCap className="w-4 h-4" />
                <span>University Course</span>
              </>
            ) : (
              <>
                <Tv className="w-4 h-4" />
                <span>Series</span>
              </>
            )}
            {!collection.isOnline && (
              <span className="ml-2 inline-flex items-center gap-1 bg-amber-500/20 text-amber-300 px-2 py-0.5 rounded">
                <HardDrive className="w-3 h-3" /> Drive Offline
              </span>
            )}
          </div>

          <h2 className="text-2xl md:text-3xl font-extrabold text-white mb-2">
            {collection.title}
          </h2>

          {collection.overview && (
            <p className="text-sm text-zinc-300 max-w-2xl line-clamp-2 mb-4">
              {collection.overview}
            </p>
          )}

          <div className="flex flex-wrap items-center gap-4 mt-4">
            {resumeTarget && (
              <button
                onClick={() => onPlayItem(resumeTarget.id)}
                className="flex items-center gap-2 bg-[#e50914] hover:bg-red-700 text-white font-semibold px-5 py-2.5 rounded-lg transition shadow-lg"
              >
                <Play className="w-4 h-4 fill-current" />
                <span>
                  {resumeTarget.position_sec > 5 && !resumeTarget.completed
                    ? `Resume: ${resumeTarget.title}`
                    : `Start: ${resumeTarget.title}`}
                </span>
              </button>
            )}

            <span className="text-xs text-zinc-300 bg-black/40 px-3 py-2 rounded-lg">
              {collection.completed_count || 0} of {items.length} completed
            </span>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          {loading ? (
            <p className="text-sm text-zinc-400">Loading syllabus...</p>
          ) : (
            Object.entries(groups).map(([groupName, groupItems]) => (
              <div key={groupName}>
                <h3 className="text-xs uppercase tracking-wider text-zinc-400 font-bold mb-3">
                  {groupName} ({groupItems.length})
                </h3>
                <div className="space-y-2">
                  {groupItems.map((item, idx) => (
                    <div
                      key={item.id}
                      onClick={() => onPlayItem(item.id)}
                      className="group flex items-center justify-between gap-4 p-3.5 rounded-xl bg-white/[0.03] hover:bg-white/[0.08] border border-white/5 cursor-pointer transition"
                    >
                      <div className="flex items-center gap-3.5 min-w-0">
                        <div className="w-9 h-9 rounded-lg bg-white/5 group-hover:bg-[#e50914] flex items-center justify-center text-xs font-bold text-zinc-300 group-hover:text-white shrink-0 transition">
                          {item.completed ? (
                            <CheckCircle2 className="w-4 h-4 text-emerald-400 group-hover:text-white" />
                          ) : (
                            <span>{item.item_index < 9999 ? item.item_index : idx + 1}</span>
                          )}
                        </div>

                        <div className="min-w-0">
                          <p className="text-sm font-medium text-white truncate group-hover:text-[#e50914] transition">
                            {item.title}
                          </p>
                          <div className="flex items-center gap-3 text-xs text-zinc-400 mt-0.5">
                            {item.effectiveDuration > 0 && (
                              <span>{formatDuration(item.effectiveDuration)}</span>
                            )}
                            {item.position_sec > 5 && !item.completed && (
                              <span className="text-amber-400">
                                {formatTimeLeft(item.position_sec, item.effectiveDuration)}
                              </span>
                            )}
                            {item.completed === 1 && (
                              <span className="text-emerald-400">Watched</span>
                            )}
                          </div>
                        </div>
                      </div>

                      <div className="w-28 shrink-0">
                        <div className="h-1.5 bg-white/10 rounded-full overflow-hidden">
                          <div
                            className={`h-full rounded-full ${
                              item.completed ? 'bg-emerald-500' : 'bg-[#e50914]'
                            }`}
                            style={{
                              width: `${item.completed ? 100 : item.progressPercent}%`,
                            }}
                          />
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
