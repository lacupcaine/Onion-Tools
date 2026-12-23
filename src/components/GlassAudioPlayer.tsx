import { Download, Pause, Play, Square, Volume2, VolumeX } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import type { GeneratedClip } from "../types/studio";
import { formatSeconds, triggerMp3Download, triggerWavDownload } from "../utils/audio";

export interface BrowserSpeechPlaybackState {
  active: boolean;
  paused: boolean;
  title: string;
  subtitle: string;
  index: number;
  total: number;
}

interface GlassAudioPlayerProps {
  clip: GeneratedClip | null;
  isGenerating: boolean;
  browserSpeech?: BrowserSpeechPlaybackState;
  onToggleBrowserSpeechPause?: () => void;
  onStopBrowserSpeech?: () => void;
}

const SPEED_OPTIONS = [0.75, 1, 1.25, 1.5];
const BAR_COUNT = 56;

export function GlassAudioPlayer({
  clip,
  isGenerating,
  browserSpeech,
  onToggleBrowserSpeechPause,
  onStopBrowserSpeech,
}: GlassAudioPlayerProps) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const sourceRef = useRef<MediaElementAudioSourceNode | null>(null);
  const rafRef = useRef<number | null>(null);
  const smoothedBarsRef = useRef<Float32Array>(new Float32Array(BAR_COUNT));
  const freqDataRef = useRef<Uint8Array<ArrayBuffer> | null>(null);
  const timeDataRef = useRef<Uint8Array<ArrayBuffer> | null>(null);
  const isScrubbingRef = useRef<boolean>(false);

  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [playbackRate, setPlaybackRate] = useState(1);
  const [isMuted, setIsMuted] = useState(false);
  const [isExportingMp3, setIsExportingMp3] = useState(false);
  const [hoverRatio, setHoverRatio] = useState<number | null>(null);
  const [canvasSize, setCanvasSize] = useState<{ width: number; height: number }>({
    width: 360,
    height: 48,
  });

  // Keep refs synced for smooth 60fps animation without restarting RAF on every timeupdate
  const stateRef = useRef({
    isPlaying: false,
    currentTime: 0,
    duration: 0,
    hoverRatio: null as number | null,
    isMuted: false,
  });

  stateRef.current = {
    isPlaying,
    currentTime,
    duration,
    hoverRatio,
    isMuted,
  };

  // Responsive HiDPI canvas sizing
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const updateSize = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        setCanvasSize({
          width: Math.round(rect.width),
          height: Math.round(rect.height),
        });
      }
    };

    updateSize();
    const observer = new ResizeObserver(updateSize);
    observer.observe(el);
    return () => observer.disconnect();
  }, [clip, isGenerating]);

  // Clean up AudioContext on unmount
  useEffect(() => {
    return () => {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
      }
      if (audioCtxRef.current) {
        audioCtxRef.current.close().catch(() => {});
      }
    };
  }, []);

  const ensureAudioAnalyser = useCallback(() => {
    const audio = audioRef.current;
    if (!audio) return;

    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;

      if (!audioCtxRef.current) {
        audioCtxRef.current = new AudioCtx();
      }
      const ctx = audioCtxRef.current;
      if (ctx.state === "suspended") {
        ctx.resume().catch(() => {});
      }

      if (!sourceRef.current) {
        const source = ctx.createMediaElementSource(audio);
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 256;
        analyser.smoothingTimeConstant = 0.72;
        source.connect(analyser);
        analyser.connect(ctx.destination);

        sourceRef.current = source;
        analyserRef.current = analyser;
        freqDataRef.current = new Uint8Array(new ArrayBuffer(analyser.frequencyBinCount));
        timeDataRef.current = new Uint8Array(new ArrayBuffer(analyser.fftSize));
      }
    } catch {
      // Fallback envelope animation will still run cleanly during playback
    }
  }, []);

  // Draw live 60fps waveform or resting progress waveform
  const drawFrame = useCallback(
    (timestamp: number) => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;

      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const targetW = Math.max(1, Math.floor(canvasSize.width * dpr));
      const targetH = Math.max(1, Math.floor(canvasSize.height * dpr));
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }

      const cssW = canvasSize.width;
      const cssH = canvasSize.height;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, cssW, cssH);

      const {
        isPlaying: playing,
        currentTime: curT,
        duration: dur,
        hoverRatio: hover,
        isMuted: muted,
      } = stateRef.current;

      const liveTime = audioRef.current ? audioRef.current.currentTime : curT;
      const liveDur = audioRef.current && audioRef.current.duration ? audioRef.current.duration : dur;
      const progressRatio = liveDur > 0 ? Math.min(1, Math.max(0, liveTime / liveDur)) : 0;

      const isDark = document.documentElement.classList.contains("dark");
      const reducedMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;

      const analyser = analyserRef.current;
      const freqData = freqDataRef.current;
      const timeData = timeDataRef.current;

      let hasLiveSignal = false;
      let rmsEnergy = 0;

      if (playing && !reducedMotion && analyser && freqData && timeData) {
        analyser.getByteFrequencyData(freqData);
        analyser.getByteTimeDomainData(timeData);

        let sumSq = 0;
        for (let t = 0; t < timeData.length; t++) {
          const norm = (timeData[t] - 128) / 128;
          sumSq += norm * norm;
        }
        rmsEnergy = Math.sqrt(sumSq / timeData.length);

        for (let k = 0; k < Math.min(freqData.length, 48); k++) {
          if (freqData[k] > 2) {
            hasLiveSignal = true;
            break;
          }
        }
      }

      const paddingX = 6;
      const usableW = Math.max(10, cssW - paddingX * 2);
      const step = usableW / BAR_COUNT;
      const barWidth = Math.max(2, Math.min(4.5, step * 0.56));
      const maxBarH = Math.max(12, cssH - 12);
      const minBarH = 4;
      const midY = cssH / 2;

      // Build gradient for played & active spectrum
      const activeGrad = ctx.createLinearGradient(paddingX, 0, paddingX + usableW, 0);
      if (isDark) {
        activeGrad.addColorStop(0, "rgba(96, 165, 250, 0.96)");
        activeGrad.addColorStop(0.5, "rgba(56, 189, 248, 0.98)");
        activeGrad.addColorStop(1, "rgba(45, 212, 191, 0.96)");
      } else {
        activeGrad.addColorStop(0, "rgba(29, 78, 216, 0.94)");
        activeGrad.addColorStop(0.55, "rgba(37, 99, 235, 0.95)");
        activeGrad.addColorStop(1, "rgba(13, 148, 136, 0.92)");
      }

      const phase = timestamp * 0.005;
      const smoothed = smoothedBarsRef.current;

      for (let i = 0; i < BAR_COUNT; i++) {
        const barRatio = i / (BAR_COUNT - 1);
        // Base organic silhouette across the track
        const baseSilhouette =
          0.22 +
          0.16 * Math.sin(i * 0.42 + 0.5) +
          0.12 * Math.cos(i * 0.93) +
          0.08 * Math.sin(i * 1.7);

        let targetLevel = baseSilhouette * 0.55;

        if (playing && !reducedMotion) {
          if (hasLiveSignal && freqData && !muted) {
            // Mirror & focus into vocal frequency bands (bins 1..44) so all bars stay lively
            const distFromCenter = Math.abs(barRatio - 0.5) * 2;
            const binPos = Math.floor(1 + Math.pow(distFromCenter, 0.85) * 38);
            const neighborBin = Math.min(freqData.length - 1, binPos + 1);
            const freqVal = (freqData[binPos] * 0.65 + freqData[neighborBin] * 0.35) / 255;

            // Blend frequency bin + instantaneous voice RMS wave modulation
            const waveRipple =
              0.5 + 0.5 * Math.sin(phase * 1.35 + i * 0.48) * Math.cos(phase * 0.7 - i * 0.25);
            const rmsBoost = Math.min(1, rmsEnergy * 3.1) * (0.38 + 0.62 * waveRipple);
            targetLevel = Math.max(0.14, Math.min(1, freqVal * 0.78 + rmsBoost * 0.58));
          } else {
            // Smooth fallback voice-like pulse if AudioContext is suspended or muted
            const pulse =
              0.38 +
              0.28 * Math.sin(phase * 1.4 + i * 0.45) +
              0.18 * Math.cos(phase * 2.1 - i * 0.75);
            targetLevel = Math.max(0.14, Math.min(0.92, pulse));
          }
        }

        // Fast attack, fluid release interpolation
        const prev = smoothed[i] || targetLevel;
        const factor = targetLevel > prev ? 0.38 : 0.16;
        const next = playing ? prev + (targetLevel - prev) * factor : prev + (targetLevel - prev) * 0.22;
        smoothed[i] = next;

        const barH = Math.max(minBarH, Math.min(maxBarH, next * maxBarH));
        const x = paddingX + i * step + (step - barWidth) / 2;
        const y = midY - barH / 2;

        const isPlayed = barRatio <= progressRatio;
        const isNearPlayhead = playing && Math.abs(barRatio - progressRatio) < 0.055;
        const isHoveredPreview = hover !== null && barRatio <= hover && !isPlayed;

        if (isPlayed) {
          ctx.fillStyle = activeGrad;
          ctx.globalAlpha = isNearPlayhead ? 1 : 0.92;
        } else if (isHoveredPreview) {
          ctx.fillStyle = isDark ? "rgba(96, 165, 250, 0.45)" : "rgba(37, 99, 235, 0.36)";
          ctx.globalAlpha = 1;
        } else if (playing) {
          ctx.fillStyle = isDark ? "rgba(148, 163, 184, 0.36)" : "rgba(15, 23, 42, 0.2)";
          ctx.globalAlpha = 1;
        } else {
          ctx.fillStyle = isDark ? "rgba(148, 163, 184, 0.26)" : "rgba(15, 23, 42, 0.15)";
          ctx.globalAlpha = 1;
        }

        ctx.beginPath();
        ctx.roundRect(x, y, barWidth, barH, barWidth / 2);
        ctx.fill();
      }

      ctx.globalAlpha = 1;

      // Subtle frosted playhead marker
      if (liveDur > 0 || playing) {
        const playheadX = paddingX + progressRatio * usableW;
        ctx.strokeStyle = isDark ? "rgba(224, 242, 254, 0.9)" : "rgba(29, 78, 216, 0.92)";
        ctx.lineWidth = 1.75;
        ctx.beginPath();
        ctx.moveTo(playheadX, 5);
        ctx.lineTo(playheadX, cssH - 5);
        ctx.stroke();

        ctx.fillStyle = isDark ? "#7dd3fc" : "#1d4ed8";
        ctx.beginPath();
        ctx.arc(playheadX, midY, 3.2, 0, Math.PI * 2);
        ctx.fill();
      }

      // Hover scrub hairline
      if (hover !== null) {
        const hoverX = paddingX + Math.min(1, Math.max(0, hover)) * usableW;
        ctx.strokeStyle = isDark ? "rgba(255, 255, 255, 0.35)" : "rgba(15, 23, 42, 0.25)";
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(hoverX, 6);
        ctx.lineTo(hoverX, cssH - 6);
        ctx.stroke();
      }
    },
    [canvasSize],
  );

  // Run continuous 60fps animation while playing, and crisp static redraw when paused/scrubbed
  useEffect(() => {
    if (!clip) return;

    if (isPlaying) {
      let active = true;
      const tick = (now: number) => {
        if (!active) return;
        drawFrame(now);
        rafRef.current = requestAnimationFrame(tick);
      };
      rafRef.current = requestAnimationFrame(tick);
      return () => {
        active = false;
        if (rafRef.current !== null) {
          cancelAnimationFrame(rafRef.current);
        }
      };
    } else {
      drawFrame(performance.now());
    }
  }, [isPlaying, currentTime, duration, hoverRatio, clip, drawFrame]);

  // Auto-play newly generated or selected clip
  useEffect(() => {
    const audio = audioRef.current;
    if (!audio || !clip) return;

    setCurrentTime(0);
    setDuration(0);
    audio.src = clip.audioUrl;
    audio.playbackRate = playbackRate;
    audio.muted = isMuted;

    ensureAudioAnalyser();
    audio
      .play()
      .then(() => {
        setIsPlaying(true);
      })
      .catch(() => {
        setIsPlaying(false);
      });
  }, [clip, ensureAudioAnalyser]);

  useEffect(() => {
    if (audioRef.current) {
      audioRef.current.playbackRate = playbackRate;
    }
  }, [playbackRate]);

  useEffect(() => {
    if (audioRef.current) {
      audioRef.current.muted = isMuted;
    }
  }, [isMuted]);

  const togglePlay = () => {
    const audio = audioRef.current;
    if (!audio || !clip) return;
    ensureAudioAnalyser();
    if (audio.paused) {
      audio.play().then(() => setIsPlaying(true)).catch(() => {});
    } else {
      audio.pause();
      setIsPlaying(false);
    }
  };

  const seekByClientX = (clientX: number) => {
    const el = containerRef.current;
    const audio = audioRef.current;
    if (!el || !audio || !duration) return;
    const rect = el.getBoundingClientRect();
    const ratio = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
    const nextTime = ratio * duration;
    audio.currentTime = nextTime;
    setCurrentTime(nextTime);
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!duration) return;
    isScrubbingRef.current = true;
    e.currentTarget.setPointerCapture(e.pointerId);
    seekByClientX(e.clientX);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const el = containerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const ratio = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
    setHoverRatio(ratio);
    if (isScrubbingRef.current) {
      seekByClientX(e.clientX);
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (isScrubbingRef.current) {
      isScrubbingRef.current = false;
      try {
        e.currentTarget.releasePointerCapture(e.pointerId);
      } catch {
        // ignore if already released
      }
    }
  };

  const handleWaveformKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const audio = audioRef.current;
    if (!audio || !duration) return;
    const step = 5;
    if (e.key === "ArrowRight") {
      e.preventDefault();
      const next = Math.min(duration, currentTime + step);
      audio.currentTime = next;
      setCurrentTime(next);
    } else if (e.key === "ArrowLeft") {
      e.preventDefault();
      const next = Math.max(0, currentTime - step);
      audio.currentTime = next;
      setCurrentTime(next);
    } else if (e.key === " " || e.key === "Enter") {
      e.preventDefault();
      togglePlay();
    }
  };

  const cycleSpeed = () => {
    const currentIndex = SPEED_OPTIONS.indexOf(playbackRate);
    const nextSpeed = SPEED_OPTIONS[(currentIndex + 1) % SPEED_OPTIONS.length];
    setPlaybackRate(nextSpeed);
  };

  const showBrowserSpeech = Boolean(browserSpeech?.active);

  if (!clip && !isGenerating && !showBrowserSpeech) {
    return null;
  }

  return (
    <section
      aria-label="Audio Playback Studio"
      className="glass-panel rounded-[24px] px-4 sm:px-6 py-4 transition-all duration-200"
    >
      <audio
        ref={audioRef}
        onTimeUpdate={() => {
          if (audioRef.current) setCurrentTime(audioRef.current.currentTime);
        }}
        onLoadedMetadata={() => {
          if (audioRef.current) setDuration(audioRef.current.duration || 0);
        }}
        onEnded={() => setIsPlaying(false)}
        onPause={() => setIsPlaying(false)}
        onPlay={() => {
          ensureAudioAnalyser();
          setIsPlaying(true);
        }}
      />

      {showBrowserSpeech && browserSpeech ? (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-3.5 min-w-0">
            <button
              type="button"
              onClick={onToggleBrowserSpeechPause}
              aria-label={browserSpeech.paused ? "Resume browser voice" : "Pause browser voice"}
              className="btn-primary h-11 w-11 px-0 rounded-xl"
            >
              {browserSpeech.paused ? (
                <Play className="h-4 w-4 ml-0.5" />
              ) : (
                <Pause className="h-4 w-4" />
              )}
            </button>

            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                {browserSpeech.title || "Reading Aloud"}
              </p>
              <p className="text-xs text-slate-600 dark:text-slate-400 truncate">
                {browserSpeech.subtitle}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <div className="hidden sm:flex items-end gap-1 h-7 px-3 rounded-xl glass-input" aria-hidden="true">
              {[
                { h: "h-2.5", d: "delay-0" },
                { h: "h-4.5", d: "delay-75" },
                { h: "h-3", d: "delay-150" },
                { h: "h-5", d: "delay-200" },
                { h: "h-3", d: "delay-300" },
                { h: "h-4", d: "delay-100" },
                { h: "h-2", d: "delay-150" },
              ].map((bar, i) => (
                <span
                  key={i}
                  className={`w-1 rounded-full bg-blue-600 dark:bg-blue-400 transition-all ${
                    browserSpeech.paused ? "h-1.5 opacity-40" : `${bar.h} ${bar.d} animate-pulse`
                  }`}
                />
              ))}
            </div>

            <button
              type="button"
              onClick={onStopBrowserSpeech}
              className="btn-glass"
            >
              <Square className="h-3.5 w-3.5" />
              <span>Stop</span>
            </button>
          </div>
        </div>
      ) : isGenerating ? (
        <div className="flex items-center justify-between gap-4 py-1">
          <div className="flex items-center gap-3 min-w-0">
            <div className="h-10 w-10 shrink-0 rounded-xl bg-blue-600/15 dark:bg-blue-400/15 flex items-center justify-center">
              <div className="h-4 w-4 rounded-full border-2 border-blue-600 dark:border-blue-400 border-t-transparent animate-spin" />
            </div>
            <div className="min-w-0">
              <p className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                Synthesizing studio audio...
              </p>
              <p className="text-xs text-slate-600 dark:text-slate-400 truncate">
                Applying voice timbre, delivery style, and pacing
              </p>
            </div>
          </div>
          <span className="font-mono text-xs text-slate-500 dark:text-slate-400 shrink-0">24 kHz</span>
        </div>
      ) : clip ? (
        <div className="flex flex-col lg:flex-row lg:items-center gap-4 justify-between">
          {/* Track Info & Play/Pause */}
          <div className="flex items-center gap-3.5 min-w-0 lg:max-w-[280px]">
            <button
              type="button"
              onClick={togglePlay}
              aria-label={isPlaying ? "Pause audio" : "Play audio"}
              className="btn-primary h-11 w-11 px-0 rounded-xl"
            >
              {isPlaying ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4 ml-0.5" />}
            </button>

            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                {clip.title}
              </p>
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-600 dark:text-slate-400">
                <span>{clip.voiceLabel}</span>
                <span aria-hidden="true">·</span>
                <span className="truncate max-w-full sm:max-w-[180px]">{clip.styleSummary}</span>
              </div>
            </div>
          </div>

          {/* Interactive Real-Time Animated Glass Waveform Scrub Visualizer */}
          <div className="flex items-center gap-2.5 sm:gap-3 w-full lg:flex-1 lg:max-w-xl">
            <span className="font-mono text-xs text-slate-700 dark:text-slate-300 w-10 text-right shrink-0">
              {formatSeconds(currentTime)}
            </span>

            <div
              ref={containerRef}
              role="slider"
              tabIndex={0}
              aria-label="Audio waveform seek slider"
              aria-valuemin={0}
              aria-valuemax={Math.round(duration || 0)}
              aria-valuenow={Math.round(currentTime)}
              aria-valuetext={`${formatSeconds(currentTime)} of ${formatSeconds(duration)}`}
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerUp}
              onPointerLeave={() => setHoverRatio(null)}
              onKeyDown={handleWaveformKeyDown}
              className={`relative flex-1 h-12 rounded-2xl glass-input overflow-hidden cursor-pointer select-none touch-none focus:outline-none focus:ring-2 focus:ring-blue-600/40 dark:focus:ring-blue-400/40 transition-shadow ${
                isPlaying
                  ? "shadow-[0_0_24px_-6px_rgba(37,99,235,0.35)] dark:shadow-[0_0_26px_-6px_rgba(56,189,248,0.32)]"
                  : ""
              }`}
            >
              <canvas
                ref={canvasRef}
                className="block w-full h-full pointer-events-none"
              />
            </div>

            <span className="font-mono text-xs text-slate-500 dark:text-slate-400 w-10 shrink-0">
              {formatSeconds(duration)}
            </span>
          </div>

          {/* Speed, Mute & Export Controls */}
          <div className="flex flex-wrap items-center justify-between sm:justify-end gap-2 shrink-0">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={cycleSpeed}
                className="btn-glass font-mono"
                title="Change playback speed"
              >
                {playbackRate}x
              </button>

              <button
                type="button"
                onClick={() => setIsMuted((prev) => !prev)}
                aria-label={isMuted ? "Unmute audio" : "Mute audio"}
                className="btn-glass px-2.5"
              >
                {isMuted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
              </button>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={isExportingMp3}
                onClick={async () => {
                  setIsExportingMp3(true);
                  try {
                    await triggerMp3Download(clip.audioUrl, clip.fileName);
                  } finally {
                    setIsExportingMp3(false);
                  }
                }}
                className="btn-primary"
              >
                <Download className="h-3.5 w-3.5" />
                <span>{isExportingMp3 ? "Encoding..." : "Export MP3"}</span>
              </button>

              <button
                type="button"
                onClick={() => triggerWavDownload(clip.audioUrl, clip.fileName)}
                className="btn-glass"
                title="Download uncompressed WAV"
              >
                <span>WAV</span>
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </section>
  );
}
