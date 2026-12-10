import { act, render, renderHook, screen } from '@testing-library/react';
import { activeLine, useActiveLine } from '../src/lib/active';

// wavesurfer.js draws on a canvas and decodes audio; neither exists in jsdom.
const { built, Fake } = vi.hoisted(() => {
  const built: InstanceType<typeof Fake>[] = [];
  class Fake {
    handlers: Record<string, ((...args: unknown[]) => void)[]> = {};
    on = vi.fn((name: string, handler: (...args: unknown[]) => void) => {
      (this.handlers[name] ??= []).push(handler);
    });
    fire(name: string, ...args: unknown[]) {
      for (const handler of this.handlers[name] ?? []) handler(...args);
    }
    load = vi.fn<(url: string, peaks?: unknown, duration?: number) => Promise<void>>(async () => {});
    destroy = vi.fn();
    setTime = vi.fn();
    getCurrentTime = () => 42;
    isPlaying = () => true;
    play = vi.fn(async () => {});
    playPause = vi.fn();
    skip = vi.fn();
    setPlaybackRate = vi.fn();
    constructor() {
      built.push(this);
    }
  }
  return { built, Fake };
});
vi.mock('wavesurfer.js', () => ({ default: Fake }));

import { Player } from '../src/components/Player';

const signed = (path: string, expires: number) =>
  `http://media.test/${path}?expires=${expires}&sig=x${expires}`;

function player(audioUrl: string, peaksUrl: string | null = null) {
  return <Player audioUrl={audioUrl} peaksUrl={peaksUrl} durationSeconds={61.5} onTime={() => {}} />;
}

describe('the player', () => {
  beforeEach(() => {
    built.length = 0;
    vi.stubGlobal(
      'fetch',
      async () => new Response(JSON.stringify({ peaks: [1, 2], max: 100, duration_seconds: 61.5 })),
    );
  });
  afterEach(() => vi.unstubAllGlobals());

  it('keeps playing when the recording is read again with freshly signed links', async () => {
    const { rerender } = render(player(signed('audio', 1), signed('peaks', 1)));
    await vi.waitFor(() => expect(built[0]?.load).toHaveBeenCalledTimes(1));
    rerender(player(signed('audio', 2), signed('peaks', 2)));
    rerender(player(signed('audio', 3), signed('peaks', 3)));
    expect(built).toHaveLength(1);
    expect(built[0]!.destroy).not.toHaveBeenCalled();
    expect(built[0]!.load).toHaveBeenCalledTimes(1);

    // Another audio is another player.
    rerender(player(signed('other', 4)));
    expect(built[0]!.destroy).toHaveBeenCalled();
    expect(built).toHaveLength(2);
  });

  it('loads the fresh link where it stood when the old one has expired', async () => {
    const { rerender } = render(player(signed('audio', 1)));
    const wave = await vi.waitFor(() => {
      expect(built[0]?.load).toHaveBeenCalledTimes(1);
      return built[0]!;
    });
    rerender(player(signed('audio', 2)));
    act(() => wave.fire('error', new Error('403')));
    await vi.waitFor(() => expect(wave.load).toHaveBeenLastCalledWith(signed('audio', 2), undefined, 61.5));
    await vi.waitFor(() => expect(wave.setTime).toHaveBeenCalledWith(42));
    expect(wave.play).toHaveBeenCalled();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();

    // No fresher link to try: the error is shown.
    act(() => wave.fire('error', new Error('The audio could not be loaded.')));
    expect(await screen.findByRole('alert')).toHaveTextContent('The audio could not be loaded.');
  });

  it('leaves Space to a focused button, link, radio or editable text', () => {
    render(
      <>
        {player(signed('audio', 1))}
        <a href="#x">a link</a>
        <span role="radio" aria-checked="false" tabIndex={0}>
          a radio
        </span>
        <div contentEditable suppressContentEditableWarning>
          <span>editable</span>
        </div>
      </>,
    );
    const wave = built[0]!;
    const space = (target: Element) =>
      target.dispatchEvent(
        new KeyboardEvent('keydown', { code: 'Space', key: ' ', bubbles: true, cancelable: true }),
      );
    for (const target of [
      screen.getByRole('button', { name: 'Play' }),
      screen.getByRole('link'),
      screen.getByRole('radio'),
      screen.getByText('editable'),
    ]) {
      expect(space(target)).toBe(true); // not prevented: the control gets its Space
    }
    expect(wave.playPause).not.toHaveBeenCalled();
    expect(space(document.body)).toBe(false);
    expect(wave.playPause).toHaveBeenCalledTimes(1);
  });

  it('keeps the clock running as it plays', () => {
    render(player(signed('audio', 1)));
    const wave = built[0]!;
    act(() => {
      for (let t = 0; t < 2; t += 1 / 60) wave.fire('timeupdate', t);
    });
    expect(screen.getByText(/^00:02 \//)).toBeInTheDocument();
  });
});

describe('the active line', () => {
  const lines = [
    { index: 0, startSeconds: 0.4, endSeconds: 3.1, textScript: '', textRoman: 'a' },
    { index: 1, startSeconds: 3.5, endSeconds: 6.0, textScript: '', textRoman: 'b' },
  ];

  it('is the line being played, or the one about to start', () => {
    expect(activeLine(lines, 1)).toBe(0);
    expect(activeLine(lines, 3.2)).toBe(1);
    expect(activeLine(lines, 10)).toBe(-1);
  });

  it('renders again only when the line changes, not on every frame', () => {
    let renders = 0;
    const { result } = renderHook(() => {
      renders += 1;
      return useActiveLine(lines, 0);
    });
    const before = renders;
    act(() => {
      for (let t = 0.5; t < 3; t += 1 / 60) result.current.onTime(t);
    });
    expect(result.current.activeIndex).toBe(0);
    expect(renders - before).toBeLessThanOrEqual(1);
    act(() => result.current.onTime(4));
    expect(result.current.activeIndex).toBe(1);
  });
});
