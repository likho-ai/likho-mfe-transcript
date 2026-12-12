/**
 * The waveform player: wavesurfer.js over the peaks likho-media computed, so the waveform is
 * drawn at once and the audio is only streamed when it plays. Space plays or pauses; the arrow
 * keys skip 5 s.
 */
import { Button } from '@likho-ai/ui';
import { Pause, Play, RotateCcw, RotateCw } from 'lucide-react';
import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import WaveSurfer from 'wavesurfer.js';
import { clock } from '../lib/format';

export interface PlayerHandle {
  seek(seconds: number): void;
}

interface Peaks {
  peaks: number[];
  max: number;
  duration_seconds: number;
}

const SPEEDS = [0.75, 1, 1.25, 1.5, 2];
const CONTROL_ROLES = ['button', 'checkbox', 'radio', 'switch'];

/** The audio a link points to, without the signature and expiry of its query. */
function withoutQuery(url: string): string {
  return url.split(/[?#]/)[0]!;
}

/** A control Space activates: a button, a link, or anything with a button-like role. */
function isControl(target: HTMLElement): boolean {
  return (
    ['BUTTON', 'A'].includes(target.tagName) || CONTROL_ROLES.includes(target.getAttribute('role') ?? '')
  );
}

export const Player = forwardRef<
  PlayerHandle,
  {
    audioUrl: string;
    peaksUrl: string | null;
    durationSeconds: number;
    onTime: (seconds: number) => void;
    /** Where to stand when the audio is ready (a line opened from a search), without playing. */
    startAt?: number;
  }
>(function Player({ audioUrl, peaksUrl, durationSeconds, onTime, startAt = 0 }, ref) {
  const container = useRef<HTMLDivElement>(null);
  const surfer = useRef<WaveSurfer | null>(null);
  const [playing, setPlaying] = useState(false);
  const [time, setTime] = useState(0);
  const [duration, setDuration] = useState(durationSeconds);
  const [speed, setSpeed] = useState(1);
  const [error, setError] = useState<string | null>(null);

  // The links are signed and expire, so each refetch of the recording brings new ones for the same
  // audio. The player is built once per audio (the links without their query); the latest links are
  // kept here, for a reload when an expired one fails.
  const latest = useRef({ audioUrl, peaksUrl, durationSeconds, onTime, startAt });
  useEffect(() => {
    latest.current = { audioUrl, peaksUrl, durationSeconds, onTime, startAt };
  });
  const media = `${withoutQuery(audioUrl)} ${peaksUrl ? withoutQuery(peaksUrl) : ''}`;
  const ready = useRef(false);

  useImperativeHandle(ref, () => ({
    seek: (seconds) => {
      surfer.current?.setTime(seconds);
      if (!surfer.current?.isPlaying()) void surfer.current?.play();
    },
  }));

  useEffect(() => {
    if (!container.current) return;
    let cancelled = false;
    const { audioUrl, peaksUrl, durationSeconds, startAt } = latest.current;
    let loaded = audioUrl;
    let peaks: number[][] | undefined;
    ready.current = false;
    setError(null);
    const styles = getComputedStyle(document.documentElement);
    const wave = new WaveSurfer({
      container: container.current,
      height: 72,
      waveColor: styles.getPropertyValue('--likho-wave').trim() || '#c7d2ff',
      progressColor: styles.getPropertyValue('--likho-accent').trim() || '#7c3aed',
      cursorColor: styles.getPropertyValue('--likho-accent-strong').trim() || '#5d0ec0',
      barWidth: 2,
      barGap: 1,
      barRadius: 2,
      normalize: true,
    });
    surfer.current = wave;
    wave.on('play', () => setPlaying(true));
    wave.on('pause', () => setPlaying(false));
    wave.on('finish', () => setPlaying(false));
    wave.on('ready', (d) => {
      setDuration(d);
      if (!ready.current && startAt > 0 && startAt < d) wave.setTime(startAt);
      ready.current = true;
    });
    wave.on('timeupdate', (t) => {
      // The clock shows whole seconds: a few updates a second are plenty.
      setTime(Math.floor(t * 4) / 4);
      latest.current.onTime(t);
    });
    let reloading = false;
    const failed = (e: unknown) => {
      // The error event and the load's own rejection both land here; one reload at a time.
      if (cancelled || reloading) return;
      // The link expired and the recording has a fresh one: load it where the player stood.
      const fresh = latest.current.audioUrl;
      if (fresh !== loaded) {
        loaded = fresh;
        reloading = true;
        const at = wave.getCurrentTime();
        const wasPlaying = wave.isPlaying();
        wave
          .load(fresh, peaks, latest.current.durationSeconds || undefined)
          .then(() => {
            reloading = false;
            if (cancelled) return;
            wave.setTime(at);
            if (wasPlaying) void wave.play();
          })
          .catch((again: unknown) => {
            reloading = false;
            failed(again);
          });
        return;
      }
      setError(e instanceof Error ? e.message : 'The audio could not be loaded.');
    };
    wave.on('error', failed);

    (async () => {
      if (peaksUrl) {
        try {
          const body = (await (await fetch(peaksUrl)).json()) as Peaks;
          peaks = [body.peaks.map((p) => p / (body.max || 100))];
        } catch {
          /* no waveform: wavesurfer decodes the audio itself */
        }
      }
      if (cancelled) return;
      try {
        await wave.load(audioUrl, peaks, durationSeconds || undefined);
      } catch (e) {
        failed(e);
      }
    })();

    return () => {
      cancelled = true;
      wave.destroy();
      surfer.current = null;
    };
  }, [media]);

  // A new moment to stand at in the same audio (?t= changed): move there without rebuilding.
  useEffect(() => {
    if (ready.current && startAt > 0) surfer.current?.setTime(startAt);
  }, [startAt]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement;
      if (
        ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName) ||
        target.isContentEditable ||
        target.closest?.('[contenteditable]:not([contenteditable="false"])')
      )
        return;
      if (event.code === 'Space') {
        // Space presses a focused button, link, radio or switch; it plays only from elsewhere.
        if (isControl(target)) return;
        event.preventDefault();
        void surfer.current?.playPause();
      } else if (event.key === 'ArrowRight') surfer.current?.skip(5);
      else if (event.key === 'ArrowLeft') surfer.current?.skip(-5);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const changeSpeed = () => {
    const next = SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.length]!;
    setSpeed(next);
    surfer.current?.setPlaybackRate(next, true);
  };

  return (
    <section
      aria-label="Player"
      className="rounded-card border border-line bg-surface p-4 shadow-card sm:p-5"
    >
      <div ref={container} className="w-full" data-testid="waveform" />
      {error && (
        <p role="alert" className="mt-2 text-sm text-[var(--likho-status-failed-ink)]">
          {error}
        </p>
      )}
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <Button
          size="icon"
          variant="primary"
          aria-label={playing ? 'Pause' : 'Play'}
          onClick={() => void surfer.current?.playPause()}
        >
          {playing ? <Pause aria-hidden="true" /> : <Play aria-hidden="true" />}
        </Button>
        <Button size="icon" aria-label="Back 5 seconds" onClick={() => surfer.current?.skip(-5)}>
          <RotateCcw aria-hidden="true" />
        </Button>
        <Button size="icon" aria-label="Forward 5 seconds" onClick={() => surfer.current?.skip(5)}>
          <RotateCw aria-hidden="true" />
        </Button>
        <Button size="sm" aria-label={`Speed ${speed} times`} onClick={changeSpeed}>
          {speed}×
        </Button>
        <span className="ml-auto font-mono text-sm tabular-nums text-ink-2" aria-live="off">
          {clock(time)} / {clock(duration)}
        </span>
      </div>
    </section>
  );
});
