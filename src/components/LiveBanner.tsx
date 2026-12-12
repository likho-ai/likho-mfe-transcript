import { Button, Mascot, Meter } from '@likho-ai/ui';
import { useCancelJob, useJobLive, type Layer } from '@likho-ai/web-sdk';
import { clock } from '../lib/format';
import { Lines } from './Lines';

const noSeek = () => {};

/** Shown while a job is queued or running: the mascot listens, lines arrive as they are written. */
export function LiveBanner({
  jobId,
  status,
  layer,
  canChange,
}: {
  jobId: string;
  status: string;
  layer: Layer;
  /** Whether the person may cancel the job; a viewer only watches. */
  canChange: boolean;
}) {
  const live = useJobLive(jobId);
  const cancel = useCancelJob();
  const total = live.totalSeconds;
  const written = live.progressSeconds;
  const current = live.status ?? status;
  const label = current === 'queued' ? 'Waiting for a worker' : 'Transcribing';

  return (
    <section
      aria-labelledby="live-title"
      className="rounded-card border border-line bg-surface p-5 shadow-card"
    >
      <div className="flex flex-wrap items-center gap-4">
        <Mascot pose="listening" size={64} decorative />
        <div className="min-w-0 flex-1">
          <h2 id="live-title" className="font-bold">
            {label}
            {total > 0 && `, ${clock(written)} of ${clock(total)} written`}
          </h2>
          {/* Announced: only the status changing, not the progress or the lines as they stream in. */}
          <p role="status" aria-live="polite" className="sr-only">
            {label}
          </p>
          <div className="mt-2 max-w-md">
            <Meter label="Progress" value={total > 0 ? Math.min(1, written / total) : 0} />
          </div>
          {live.connection === 'error' && (
            <p className="mt-1 text-sm text-ink-3">Reconnecting to the live updates…</p>
          )}
          {cancel.error && (
            <p role="alert" className="mt-1 text-sm text-[var(--likho-status-failed-ink)]">
              {cancel.error.message}
            </p>
          )}
        </div>
        {canChange && (
          <Button variant="ghost" onClick={() => cancel.mutate({ id: jobId })} disabled={cancel.isPending}>
            Cancel
          </Button>
        )}
      </div>
      {live.lines.length > 0 && (
        <div className="mt-4 max-h-96 overflow-y-auto">
          <Lines lines={live.lines} layer={layer} activeIndex={-1} onSeek={noSeek} fadeIn />
        </div>
      )}
    </section>
  );
}
