import React, { useEffect, useId, useRef, useState } from 'react';
import { Check, CheckCheck, Play, Volume2, VolumeX } from 'lucide-react';
import { formatTime } from '../../lib/format';

export const VideoCircleBubble: React.FC<{
  url: string;
  duration: number;
  createdAt: number;
  isOut: boolean;
  isRead: boolean;
}> = ({ url, duration, createdAt, isOut, isRead }) => {
  const circleId = useId();
  const wrapRef = useRef<HTMLDivElement>(null);
  const vidRef = useRef<HTMLVideoElement>(null);
  const [muted, setMuted] = useState(true);
  const [progress, setProgress] = useState(0);

  useEffect(() => {
    const onOther = (e: Event) => {
      const detail = (e as CustomEvent<string>).detail;
      if (detail !== circleId && vidRef.current && !vidRef.current.muted) {
        vidRef.current.muted = true;
        setMuted(true);
      }
    };
    window.addEventListener('quki:voice-play', onOther);
    return () => window.removeEventListener('quki:voice-play', onOther);
  }, [circleId]);

  useEffect(() => {
    const el = wrapRef.current;
    const vid = vidRef.current;
    if (!el || !vid || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          vid.play().catch(() => {});
        } else {
          vid.pause();
          if (!vid.muted) {
            vid.muted = true;
            setMuted(true);
          }
        }
      },
      { threshold: 0.25 }
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);

  const toggleSound = (e: React.MouseEvent) => {
    e.stopPropagation();
    const v = vidRef.current;
    if (!v) return;
    if (muted) {
      window.dispatchEvent(new CustomEvent('quki:voice-play', { detail: circleId }));
      v.muted = false;
      v.currentTime = 0;
      v.play().catch(() => {});
      setMuted(false);
    } else {
      v.muted = true;
      setMuted(true);
    }
  };

  const radius = 102;
  const circ = 2 * Math.PI * radius;
  const safeDur = Math.max(1, duration || 5);
  const durFmt = `${Math.floor(safeDur / 60)}:${String(safeDur % 60).padStart(2, '0')}`;

  return (
    <div ref={wrapRef} className="relative w-[212px] h-[212px] cursor-pointer select-none" onClick={toggleSound}>
      <video
        ref={vidRef}
        src={url}
        loop
        muted={muted}
        playsInline
        preload="metadata"
        onTimeUpdate={(e) => {
          const v = e.currentTarget;
          if (Number.isFinite(v.duration) && v.duration > 0) {
            setProgress((v.currentTime / v.duration) * 100);
          }
        }}
        className="w-full h-full rounded-full object-cover shadow-lg border-2 border-tg-border"
      />
      {/* Circular progress SVG ring */}
      <svg
        className="absolute inset-0 w-full h-full -rotate-90 pointer-events-none"
        viewBox="0 0 212 212"
      >
        <circle
          cx="106"
          cy="106"
          r={radius}
          fill="none"
          stroke="rgb(var(--tg-accent) / 0.9)"
          strokeWidth="3"
          strokeDasharray={circ}
          strokeDashoffset={circ - (circ * progress) / 100}
          strokeLinecap="round"
        />
      </svg>

      {/* Mute / Duration badge */}
      <span className="absolute top-3 left-3 inline-flex items-center gap-1 px-2 py-0.5 rounded-full glass-dark-pill-flat text-white text-[11px]">
        {muted ? <VolumeX className="w-3 h-3" /> : <Volume2 className="w-3 h-3" />}
        <span>{durFmt}</span>
      </span>

      {/* Timestamp pill */}
      <span className="absolute bottom-2 right-2 inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full glass-dark-pill-flat text-white text-[11px]">
        {formatTime(createdAt)}
        {isOut &&
          (isRead ? (
            <CheckCheck className="w-3.5 h-3.5 text-[#6CC1FF]" />
          ) : (
            <Check className="w-3.5 h-3.5" />
          ))}
      </span>
    </div>
  );
};

