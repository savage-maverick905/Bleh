import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Play,
  Pause,
  RotateCcw,
  RotateCw,
  Volume2,
  VolumeX,
  Maximize,
  SkipForward,
  ExternalLink,
  Subtitles,
} from 'lucide-react';
import { formatDuration } from '../utils/formatters';

const SPEEDS = [0.75, 1, 1.25, 1.5, 1.75, 2];

export default function CinemaPlayer({ mediaItemId, onClose, onPlayNext }) {
  const videoRef = useRef(null);
  const saveIntervalRef = useRef(null);
  const hideControlsTimer = useRef(null);

  const [streamData, setStreamData] = useState(null);
  const [isPlaying, setIsPlaying] = useState(true);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolume] = useState(1);
  const [isMuted, setIsMuted] = useState(false);
  const [playbackRate, setPlaybackRate] = useState(1);
  const [showControls, setShowControls] = useState(true);
  const [subtitlesEnabled, setSubtitlesEnabled] = useState(true);
  const [showUpNext, setShowUpNext] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    let active = true;
    setErrorMsg('');
    setShowUpNext(false);

    window.oblivion.getStreamInfo(mediaItemId).then((info) => {
      if (!active) return;
      if (!info || !info.isOnline) {
        setErrorMsg('External HDD is disconnected. Plug in the drive to resume playback.');
        return;
      }
      setStreamData(info);
    });

    return () => {
      active = false;
    };
  }, [mediaItemId]);

  const persistProgress = () => {
    const vid = videoRef.current;
    if (!vid || !vid.duration || Number.isNaN(vid.duration)) return;
    window.oblivion.saveProgress({
      mediaItemId,
      positionSec: vid.currentTime,
      durationSec: vid.duration,
    });
  };

  useEffect(() => {
    saveIntervalRef.current = setInterval(persistProgress, 4000);
    return () => {
      persistProgress();
      if (saveIntervalRef.current) clearInterval(saveIntervalRef.current);
    };
  }, [mediaItemId]);

  const handleLoadedMetadata = () => {
    const vid = videoRef.current;
    if (!vid || !streamData) return;
    setDuration(vid.duration || 0);
    if (streamData.resumeSec > 3 && streamData.resumeSec < vid.duration - 5) {
      vid.currentTime = streamData.resumeSec;
      setCurrentTime(streamData.resumeSec);
    }
    vid.play().catch(() => setIsPlaying(false));
  };

  const togglePlay = () => {
    const vid = videoRef.current;
    if (!vid) return;
    if (vid.paused) {
      vid.play();
      setIsPlaying(true);
    } else {
      vid.pause();
      setIsPlaying(false);
      persistProgress();
    }
  };

  const skip = (delta) => {
    const vid = videoRef.current;
    if (!vid) return;
    vid.currentTime = Math.max(0, Math.min(vid.duration || 0, vid.currentTime + delta));
    setCurrentTime(vid.currentTime);
  };

  const handleSeek = (e) => {
    const vid = videoRef.current;
    if (!vid || !duration) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    vid.currentTime = ratio * duration;
    setCurrentTime(vid.currentTime);
  };

  const cycleSpeed = () => {
    const idx = SPEEDS.indexOf(playbackRate);
    const next = SPEEDS[(idx + 1) % SPEEDS.length];
    setPlaybackRate(next);
    if (videoRef.current) videoRef.current.playbackRate = next;
  };

  const handleMouseMove = () => {
    setShowControls(true);
    if (hideControlsTimer.current) clearTimeout(hideControlsTimer.current);
    hideControlsTimer.current = setTimeout(() => {
      if (videoRef.current && !videoRef.current.paused) {
        setShowControls(false);
      }
    }, 3000);
  };

  useEffect(() => {
    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        persistProgress();
        onClose();
      } else if (e.key === ' ') {
        e.preventDefault();
        togglePlay();
      } else if (e.key === 'ArrowRight') {
        skip(10);
      } else if (e.key === 'ArrowLeft') {
        skip(-10);
      } else if (e.key.toLowerCase() === 'f') {
        window.oblivion.toggleFullscreen();
      } else if (e.key.toLowerCase() === 'm') {
        setIsMuted((m) => {
          if (videoRef.current) videoRef.current.muted = !m;
          return !m;
        });
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const launchMpv = async () => {
    persistProgress();
    const res = await window.oblivion.launchExternalPlayer(mediaItemId);
    if (!res.ok) {
      alert(res.error || 'Could not launch external MPV player.');
    }
  };

  const progressPct = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;

  return (
    <div
      className="fixed inset-0 z-50 bg-black flex flex-col justify-center items-center select-none"
      onMouseMove={handleMouseMove}
    >
      <div
        className={`absolute top-0 inset-x-0 z-20 flex items-center justify-between px-6 py-5 bg-gradient-to-b from-black/90 via-black/40 to-transparent transition-opacity duration-300 ${
          showControls ? 'opacity-100' : 'opacity-0 pointer-events-none'
        }`}
      >
        <button
          onClick={() => {
            persistProgress();
            onClose();
          }}
          className="flex items-center gap-2.5 text-zinc-200 hover:text-white bg-white/10 hover:bg-white/20 backdrop-blur-md px-4 py-2 rounded-full transition"
        >
          <ArrowLeft className="w-5 h-5" />
          <span className="font-medium text-sm">Back to Browse</span>
        </button>

        {streamData?.item && (
          <div className="text-center">
            <p className="text-xs uppercase tracking-widest text-[#e50914] font-semibold">
              {streamData.item.collection_title || streamData.item.library_type}
            </p>
            <h2 className="text-base md:text-lg font-semibold text-white truncate max-w-xl">
              {streamData.item.title}
            </h2>
          </div>
        )}

        <button
          onClick={launchMpv}
          title="Open in external MPV player (for HEVC/DTS MKV files)"
          className="flex items-center gap-2 text-xs text-zinc-300 hover:text-white bg-white/10 hover:bg-white/20 px-3.5 py-2 rounded-full transition"
        >
          <ExternalLink className="w-4 h-4" />
          <span>Open in MPV</span>
        </button>
      </div>

      {errorMsg ? (
        <div className="text-center max-w-md p-8 bg-[#11131a] border border-white/10 rounded-2xl">
          <p className="text-lg font-semibold text-white mb-2">Drive Disconnected</p>
          <p className="text-sm text-zinc-400 mb-6">{errorMsg}</p>
          <button
            onClick={onClose}
            className="bg-[#e50914] hover:bg-red-700 text-white font-semibold px-6 py-2.5 rounded-lg"
          >
            Return to Library
          </button>
        </div>
      ) : streamData ? (
        <video
          ref={videoRef}
          src={streamData.streamUrl}
          className="w-full h-full object-contain cursor-pointer"
          onClick={togglePlay}
          onLoadedMetadata={handleLoadedMetadata}
          onTimeUpdate={() => {
            if (!videoRef.current) return;
            const ct = videoRef.current.currentTime;
            const dur = videoRef.current.duration;
            setCurrentTime(ct);
            if (dur > 0 && ct / dur >= 0.94 && streamData.nextItem) {
              setShowUpNext(true);
            }
          }}
          onEnded={() => {
            persistProgress();
            setIsPlaying(false);
            if (streamData.nextItem) {
              setShowUpNext(true);
            }
          }}
          onError={() =>
            setErrorMsg(
              'This video codec could not be decoded natively by Chromium. Click "Open in MPV" at the top-right to play any .mkv/.avi codec seamlessly.'
            )
          }
        >
          {streamData.subtitleUrl && subtitlesEnabled && (
            <track
              kind="subtitles"
              src={streamData.subtitleUrl}
              srcLang="en"
              label="Subtitles"
              default
            />
          )}
        </video>
      ) : (
        <div className="text-zinc-400 text-sm animate-pulse">Loading stream from drive...</div>
      )}

      {showUpNext && streamData?.nextItem && (
        <div className="absolute bottom-28 right-8 z-30 bg-[#11131a]/95 border border-white/15 backdrop-blur-xl p-5 rounded-2xl shadow-2xl max-w-sm">
          <p className="text-xs uppercase tracking-wider text-zinc-400 mb-1">Up Next</p>
          <p className="text-sm font-semibold text-white mb-4 line-clamp-2">
            {streamData.nextItem.title}
          </p>
          <div className="flex items-center gap-3">
            <button
              onClick={() => {
                persistProgress();
                onPlayNext(streamData.nextItem.id);
              }}
              className="flex items-center gap-2 bg-[#e50914] hover:bg-red-700 text-white text-sm font-semibold px-4 py-2 rounded-lg transition"
            >
              <SkipForward className="w-4 h-4" />
              Play Next
            </button>
            <button
              onClick={() => setShowUpNext(false)}
              className="text-xs text-zinc-400 hover:text-white px-3 py-2"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      {streamData && !errorMsg && (
        <div
          className={`absolute bottom-0 inset-x-0 z-20 px-6 pb-6 pt-12 bg-gradient-to-t from-black/95 via-black/60 to-transparent transition-opacity duration-300 ${
            showControls ? 'opacity-100' : 'opacity-0 pointer-events-none'
          }`}
        >
          <div
            onClick={handleSeek}
            className="w-full h-2 bg-white/20 hover:h-3 rounded-full cursor-pointer mb-4 relative group transition-all"
          >
            <div
              className="h-full bg-[#e50914] rounded-full relative"
              style={{ width: `${progressPct}%` }}
            >
              <span className="w-4 h-4 bg-[#e50914] rounded-full absolute right-0 top-1/2 -translate-y-1/2 scale-0 group-hover:scale-100 transition-transform shadow-lg" />
            </div>
          </div>

          <div className="flex items-center justify-between">
            <div className="flex items-center gap-4">
              <button onClick={togglePlay} className="text-white hover:text-[#e50914] transition">
                {isPlaying ? <Pause className="w-7 h-7" /> : <Play className="w-7 h-7 fill-current" />}
              </button>

              <button onClick={() => skip(-10)} className="text-zinc-300 hover:text-white transition" title="-10s">
                <RotateCcw className="w-5 h-5" />
              </button>

              <button onClick={() => skip(10)} className="text-zinc-300 hover:text-white transition" title="+10s">
                <RotateCw className="w-5 h-5" />
              </button>

              <div className="flex items-center gap-2">
                <button
                  onClick={() => {
                    const next = !isMuted;
                    setIsMuted(next);
                    if (videoRef.current) videoRef.current.muted = next;
                  }}
                  className="text-zinc-300 hover:text-white"
                >
                  {isMuted || volume === 0 ? <VolumeX className="w-5 h-5" /> : <Volume2 className="w-5 h-5" />}
                </button>
                <input
                  type="range"
                  min="0"
                  max="1"
                  step="0.05"
                  value={isMuted ? 0 : volume}
                  onChange={(e) => {
                    const v = parseFloat(e.target.value);
                    setVolume(v);
                    setIsMuted(v === 0);
                    if (videoRef.current) {
                      videoRef.current.volume = v;
                      videoRef.current.muted = v === 0;
                    }
                  }}
                  className="w-20 accent-[#e50914] cursor-pointer"
                />
              </div>

              <span className="text-xs font-mono text-zinc-300">
                {formatDuration(currentTime)} / {formatDuration(duration)}
              </span>
            </div>

            <div className="flex items-center gap-3">
              {streamData.subtitleUrl && (
                <button
                  onClick={() => setSubtitlesEnabled((s) => !s)}
                  className={`px-2.5 py-1 rounded-md text-xs font-medium flex items-center gap-1.5 border transition ${
                    subtitlesEnabled
                      ? 'border-[#e50914] text-white bg-[#e50914]/20'
                      : 'border-white/15 text-zinc-400'
                  }`}
                >
                  <Subtitles className="w-4 h-4" />
                  CC
                </button>
              )}

              <button
                onClick={cycleSpeed}
                className="px-3 py-1 rounded-md text-xs font-semibold bg-white/10 hover:bg-white/20 text-white transition"
                title="Playback Speed (great for university lectures)"
              >
                {playbackRate}x
              </button>

              {streamData.nextItem && (
                <button
                  onClick={() => {
                    persistProgress();
                    onPlayNext(streamData.nextItem.id);
                  }}
                  className="flex items-center gap-1.5 px-3 py-1 rounded-md text-xs font-semibold bg-white/10 hover:bg-white/20 text-white transition"
                >
                  <SkipForward className="w-4 h-4" />
                  Next
                </button>
              )}

              <button
                onClick={() => window.oblivion.toggleFullscreen()}
                className="text-zinc-300 hover:text-white transition"
              >
                <Maximize className="w-5 h-5" />
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
