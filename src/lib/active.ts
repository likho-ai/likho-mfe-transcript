import type { Line } from '@likho-ai/web-sdk';
import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * The line being played at a moment; between lines (a pause, or a moment opened from a search
 * just before a line), the one about to start. -1 when there is none.
 */
export function activeLine(lines: readonly Line[], time: number): number {
  const playing = lines.findIndex((line) => time >= line.startSeconds && time < line.endSeconds);
  if (playing >= 0) return playing;
  return lines.findIndex((line) => line.startSeconds >= time && line.startSeconds - time <= 1);
}

/**
 * The active line as the player moves, and the `onTime` to give the player. The player reports
 * its time every frame; the page only renders again when the active line changes.
 */
export function useActiveLine(lines: readonly Line[], startAt: number) {
  const [time, setTime] = useState(startAt);
  const current = useRef(lines);
  useEffect(() => {
    current.current = lines;
  }, [lines]);
  const onTime = useCallback(
    (seconds: number) =>
      setTime((previous) =>
        activeLine(current.current, previous) === activeLine(current.current, seconds) ? previous : seconds,
      ),
    [],
  );
  return { activeIndex: activeLine(lines, time), onTime };
}
