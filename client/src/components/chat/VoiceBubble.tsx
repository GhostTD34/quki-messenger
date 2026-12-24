import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Pause, Play } from 'lucide-react';

export const VoiceBubble: React.FC<{ url: string; duration: number; isOut: boolean }> = ({
  url,
  duration,
  isOut,
}) => {
  const voiceId = useId();
  const audioRef = useRef<HTMLAudioElement>(null);
  const [playing, setPlaying] = useState(false);
  const [progress, setProgress] = useState(0);
  const [curTime, setCurTime] = useState(0);
  const [rate, setRate] = useState<1 | 1.5 | 2>(1);

  const bars = useMemo(() => {
    let seed = 0;
    for (let i = 0; i < url.length; i++) seed = (seed * 31 + url.charCodeAt(i)) | 0;
    return Array.from({ length: 18 }, (_, idx) => {
      seed = (seed * 1664525 + 1013904223 + idx) | 0;
      return 28 + (Math.abs(seed) % 68);
    });
  }, [url]);

  const cycleRate = (e: React.MouseEvent) => {
    e.stopPropagation();
    const next: 1 | 1.5 | 2 = rate === 1 ? 1.5 : rate === 1.5 ? 2 : 1;
    setRate(next);
    if (audioRef.current) audioRef.current.playbackRate = next;
  };

  useEffect(() => {
    const onOther = (e: Event) => {
      const detail = (e as CustomEvent<string>).detail;
      if (detail !== voiceId && audioRef.current && !audioRef.current.paused) {
        audioRef.current.pause();
        setPlaying(false);
      }
    };
    window.addEventListener('quki:voice-play', onOther);
    return () => window.removeEventListener('quki:voice-play', onOther);
  }, [voiceId]);

  const toggle = (e: React.MouseEvent) => {
    e.stopPropagation();
    const a = audioRef.current;
    if (!a) return;
    if (playing) {
      a.pause();
      setPlaying(false);
    } else {
      window.dispatchEvent(new CustomEvent('quki:voice-play', { detail: voiceId }));
      a.muted = false;
      a.play()
        .then(() => setPlaying(true))
        .catch(() => {
          a.load();
          a.play().then(() => setPlaying(true)).catch(() => {});
        });
    }
  };

  const seek = (e: React.MouseEvent<HTMLDivElement>) => {
    e.stopPropagation();
    const a = audioRef.current;
    if (!a || !Number.isFinite(a.duration) || a.duration <= 0) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    a.currentTime = ratio * a.duration;
    setProgress(ratio * 100);
  };

  const displaySec = playing ? Math.floor(curTime) : duration || 3;
  const fmt = `${Math.floor(displaySec / 60)}:${String(displaySec % 60).padStart(2, '0')}`;

  return (
    <div className="flex items-center gap-2.5 py-0.5 min-w-[205px] max-w-[240px]">
      <audio
        ref={audioRef}
        src={url}
        preload="metadata"
        playsInline
        onTimeUpdate={() => {
          const a = audioRef.current;
          if (!a || !Number.isFinite(a.duration) || a.duration <= 0) return;
          setCurTime(a.currentTime);
          setProgress((a.currentTime / a.duration) * 100);
        }}
        onEnded={() => {
          setPlaying(false);
          setProgress(0);
          setCurTime(0);
        }}
      />
      <button
        type="button"
        onClick={toggle}
        aria-label={playing ? 'Пауза' : 'Воспроизвести голосовое'}
        className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 transition-transform active:scale-95 ${
          isOut
            ? 'bg-black/15 text-[var(--tg-bubble-out-text)] dark:bg-white/20 dark:text-white'
            : 'bg-tg-accent text-white'
        }`}
      >
        {playing ? (
          <Pause className="w-4 h-4 fill-current" />
        ) : (
          <Play className="w-4 h-4 fill-current translate-x-[1px]" />
        )}
      </button>

      <div className="flex-1 min-w-0">
        <div
          onClick={seek}
          role="slider"
          aria-label="Перемотка голосового"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(progress)}
          tabIndex={0}
          className="flex items-center gap-[2.5px] h-6 cursor-pointer"
        >
          {bars.map((h, i) => {
            const pct = (i / bars.length) * 100;
            const active = pct <= progress;
            return (
              <span
                key={i}
                style={{
                  height: `${Math.round((h / 100) * 20)}px`,
                  backgroundColor: active && isOut ? 'var(--tg-quote-out-border)' : undefined,
                }}
                className={`w-[2.5px] rounded-full transition-colors ${
                  active
                    ? isOut
                      ? ''
                      : 'bg-tg-accent'
                    : isOut
                    ? 'bg-black/20 dark:bg-white/30'
                    : 'bg-tg-muted/40'
                }`}
              />
            );
          })}
        </div>
        <div className="flex items-center justify-between text-[11px] opacity-75 leading-none mt-0.5">
          <span>{fmt}</span>
          <button
            type="button"
            onClick={cycleRate}
            className="px-1.5 py-0.5 rounded bg-black/10 dark:bg-white/15 font-semibold hover:opacity-100"
          >
            {rate}×
          </button>
        </div>
      </div>
    </div>
  );
};

