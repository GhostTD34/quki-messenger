import React, { useEffect, useRef, useState } from 'react';
import { Pause, Play } from 'lucide-react';

interface Props {
  className?: string;
}

function getMotionRestricted(): boolean {
  if (typeof window === 'undefined') return false;
  const root = document.documentElement;
  const prefersReduced =
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  return (
    prefersReduced ||
    root.classList.contains('reduce-motion') ||
    root.classList.contains('glass-eco')
  );
}

export const AuthBackgroundVideo: React.FC<Props> = ({ className = '' }) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [motionRestricted, setMotionRestricted] = useState<boolean>(() =>
    getMotionRestricted()
  );
  const [paused, setPaused] = useState<boolean>(() => getMotionRestricted());
  const [videoReady, setVideoReady] = useState(false);

  useEffect(() => {
    const syncRestriction = () => {
      const restricted = getMotionRestricted();
      setMotionRestricted(restricted);
      if (restricted) {
        setPaused(true);
      }
    };

    const mql =
      typeof window.matchMedia === 'function'
        ? window.matchMedia('(prefers-reduced-motion: reduce)')
        : null;
    if (mql) {
      if (typeof mql.addEventListener === 'function') {
        mql.addEventListener('change', syncRestriction);
      } else {
        mql.addListener(syncRestriction);
      }
    }

    const observer = new MutationObserver(syncRestriction);
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['class'],
    });

    return () => {
      if (mql) {
        if (typeof mql.removeEventListener === 'function') {
          mql.removeEventListener('change', syncRestriction);
        } else {
          mql.removeListener(syncRestriction);
        }
      }
      observer.disconnect();
    };
  }, []);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;

    // Ensure muted is set imperatively so autoplay succeeds on Safari/iOS/Chrome
    video.muted = true;
    if (paused) {
      video.pause();
    } else {
      const playPromise = video.play();
      if (playPromise && typeof playPromise.catch === 'function') {
        playPromise.catch(() => {
          // Autoplay blocked by browser policy; poster remains visible
        });
      }
    }
  }, [paused, motionRestricted]);

  const togglePlayback = () => {
    setPaused((prev) => !prev);
  };

  return (
    <>
      <div
        className={`absolute inset-0 z-0 overflow-hidden pointer-events-none select-none bg-[#020203] ${className}`}
        aria-hidden="true"
      >
        {/* Instant-load poster layer (prevents any black flash before video decodes) */}
        <img
          src="/assets/auth-bg-poster.jpg?v=4"
          alt=""
          aria-hidden="true"
          className="absolute inset-0 w-full h-full object-cover scale-[1.02]"
        />

        {/* Seamless looping Quki motion-graphics video */}
        {(!motionRestricted || !paused) && (
          <video
            ref={videoRef}
            src="/assets/auth-bg.mp4?v=4"
            poster="/assets/auth-bg-poster.jpg?v=4"
            autoPlay={!paused}
            loop
            muted
            playsInline
            preload="auto"
            disablePictureInPicture
            disableRemotePlayback
            aria-hidden="true"
            tabIndex={-1}
            onLoadedData={() => setVideoReady(true)}
            onCanPlay={() => setVideoReady(true)}
            className={`absolute inset-0 w-full h-full object-cover scale-[1.02] transition-opacity duration-700 ${
              videoReady ? 'opacity-100' : 'opacity-0'
            }`}
          />
        )}

        {/* Theme-adaptive readability scrim */}
        <div className="absolute inset-0 bg-white/35 backdrop-blur-[2px] dark:bg-transparent dark:bg-[radial-gradient(circle_at_center,rgba(0,0,0,0.0)_0%,rgba(0,0,0,0.38)_100%)] dark:backdrop-blur-0" />
      </div>

      {/* Subtle pause/play control in bottom-right corner */}
      <button
        type="button"
        onClick={togglePlayback}
        aria-label={paused ? 'Воспроизвести фоновое видео' : 'Пауза фонового видео'}
        title={paused ? 'Воспроизвести фон' : 'Пауза фона'}
        className="fixed bottom-4 right-4 z-20 w-8 h-8 rounded-full glass-dark-pill text-white/75 hover:text-white opacity-30 hover:opacity-100 focus-visible:opacity-100 flex items-center justify-center transition pointer-events-auto"
      >
        {paused ? <Play className="w-3.5 h-3.5 ml-0.5" /> : <Pause className="w-3.5 h-3.5" />}
      </button>
    </>
  );
};
