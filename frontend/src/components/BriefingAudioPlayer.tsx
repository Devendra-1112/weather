import { useEffect, useState } from 'react';
import { Download, Headphones, Pause, Play, Square } from 'lucide-react';
import {
  downloadBriefingTranscript,
  sanitizeBriefingForSpeech,
} from '../utils/speechBriefing';

export function BriefingAudioPlayer({
  title,
  text,
  compact = false,
}: {
  title: string;
  text: string;
  compact?: boolean;
}) {
  const [status, setStatus] = useState<'idle' | 'playing' | 'paused'>('idle');
  const [rate, setRate] = useState<number>(1.0);
  const speechSupported =
    typeof window !== 'undefined' &&
    Boolean(window.speechSynthesis) &&
    typeof window.speechSynthesis?.speak === 'function' &&
    typeof window.SpeechSynthesisUtterance !== 'undefined';

  useEffect(() => {
    return () => {
      window?.speechSynthesis?.cancel?.();
    };
  }, [text]);

  const handlePlay = () => {
    if (!speechSupported) return;
    if (status === 'paused') {
      window.speechSynthesis.resume();
      setStatus('playing');
      return;
    }

    window.speechSynthesis.cancel();
    const spoken = sanitizeBriefingForSpeech(text);
    const utterance = new window.SpeechSynthesisUtterance(spoken);
    utterance.rate = rate;
    utterance.onend = () => setStatus('idle');
    utterance.onerror = () => setStatus('idle');
    window.speechSynthesis.speak(utterance);
    setStatus('playing');
  };

  const handlePause = () => {
    if (!speechSupported || status !== 'playing') return;
    window.speechSynthesis.pause();
    setStatus('paused');
  };

  const handleStop = () => {
    if (!speechSupported) return;
    window.speechSynthesis.cancel();
    setStatus('idle');
  };

  return (
    <div
      className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--cc-border)] bg-[var(--cc-bg-surface-muted)]/80 px-3 py-2 ${
        compact ? 'text-[11px]' : 'text-xs'
      }`}
    >
      <div className="flex flex-wrap items-center gap-2">
        <Headphones className="h-3.5 w-3.5 shrink-0 text-sky-400" aria-hidden="true" />
        <span className="font-medium text-[var(--cc-text-secondary)]">Weather Podcast Audio</span>

        {speechSupported ? (
          <>
            {status === 'playing' ? (
              <button
                type="button"
                onClick={handlePause}
                className="cc-focus-ring inline-flex items-center gap-1 rounded-lg bg-sky-500/20 px-2.5 py-1 font-medium text-sky-600 transition hover:bg-sky-500/30 dark:text-sky-300"
              >
                <Pause className="h-3 w-3" /> Pause
              </button>
            ) : (
              <button
                type="button"
                onClick={handlePlay}
                className="cc-focus-ring inline-flex items-center gap-1 rounded-lg bg-sky-500 px-2.5 py-1 font-semibold text-slate-950 transition hover:bg-sky-400"
              >
                <Play className="h-3 w-3" /> {status === 'paused' ? 'Resume' : 'Play Briefing'}
              </button>
            )}
            {status !== 'idle' && (
              <button
                type="button"
                onClick={handleStop}
                aria-label="Stop audio briefing"
                className="cc-focus-ring inline-flex items-center gap-1 rounded-lg border border-[var(--cc-border-strong)] px-2 py-1 text-[var(--cc-text-secondary)] hover:text-[var(--cc-text-primary)]"
              >
                <Square className="h-3 w-3" /> Stop
              </button>
            )}
            <label className="inline-flex items-center gap-1 text-[10px] text-[var(--cc-text-muted)]">
              Speed
              <select
                aria-label="Podcast playback speed"
                value={rate}
                onChange={(e) => {
                  const nextRate = Number(e.target.value);
                  setRate(nextRate);
                  if (status === 'playing') {
                    window.speechSynthesis.cancel();
                    setStatus('idle');
                  }
                }}
                className="cc-focus-ring rounded border border-[var(--cc-border)] bg-[var(--cc-bg-surface)] px-1 py-0.5 text-[10px] text-[var(--cc-text-primary)]"
              >
                <option value={0.9}>0.9x</option>
                <option value={1.0}>1.0x</option>
                <option value={1.2}>1.2x</option>
              </select>
            </label>
          </>
        ) : (
          <span className="text-[10px] text-[var(--cc-text-muted)]">
            Browser TTS unavailable (script download enabled)
          </span>
        )}
      </div>

      <button
        type="button"
        onClick={() => downloadBriefingTranscript(title, text)}
        className="cc-focus-ring inline-flex items-center gap-1 rounded-lg border border-[var(--cc-border-strong)] px-2 py-1 text-[11px] font-medium text-[var(--cc-text-secondary)] transition hover:border-sky-400 hover:text-[var(--cc-text-primary)]"
      >
        <Download className="h-3 w-3" />
        Script (.txt)
      </button>
    </div>
  );
}
