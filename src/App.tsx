import { useEffect, useRef, useState } from "react";
import { mount, type Handle } from "./daybreak/engine";
import { Sound } from "./daybreak/sound";

export default function App() {
  const rootRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const clockRef = useRef<HTMLElement>(null);
  const lightRef = useRef<HTMLElement>(null);
  const musicRef = useRef<HTMLElement>(null);
  const handle = useRef<Handle | null>(null);
  const [soundOn, setSoundOn] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const sound = new Sound();
    const h = mount(
      {
        canvas: canvasRef.current!,
        root: rootRef.current!,
        clock: clockRef.current!,
        light: lightRef.current!,
        music: musicRef.current!,
      },
      sound,
      setError,
    );
    handle.current = h;
    return () => {
      h.dispose();
      sound.dispose();
      handle.current = null;
    };
  }, []);

  const toggleSound = () => {
    const next = !soundOn;
    setSoundOn(next);
    handle.current?.setSound(next);
  };

  const label = "font-mono text-[10px] uppercase tracking-[0.2em] text-(--mute)";

  return (
    <div
      ref={rootRef}
      className="daybreak flex min-h-svh w-full flex-col items-center px-5 pt-7 pb-7 sm:px-10 sm:pt-10 sm:pb-9"
    >
      <header className="w-full max-w-[960px]">
        <p className={`${label} sm:text-[11px]`}>Material Studies / No. 062 · WebGL + Web Audio</p>
        <h1 className="font-display mt-4 text-[clamp(3rem,11vw,6.75rem)] leading-[0.92] font-normal tracking-[-0.025em] italic">
          Daybreak Switch.
        </h1>
        <p className="mt-4 max-w-[60ch] text-[13px] leading-snug text-(--mute) sm:text-[15px]">
          Drag the jelly glass across a sleeping room and the morning follows it.
        </p>
      </header>

      <main className="flex w-full flex-1 items-center justify-center py-5 sm:py-8">
        <div className="flex w-full max-w-[960px] justify-center">
          <canvas
            ref={canvasRef}
            role="slider"
            tabIndex={0}
            aria-label="Daybreak switch, night to morning"
            aria-orientation="horizontal"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={0}
            aria-valuetext="02:00, Night, Crickets"
            className="block max-w-full touch-pan-y rounded-[48px] outline-offset-2 select-none focus-visible:outline-2 focus-visible:outline-(--mute)"
          />
        </div>
      </main>

      {error && (
        <p className="mb-4 text-sm text-(--mute)" role="alert">
          This study needs WebGL2, which isn&apos;t available here ({error}).
        </p>
      )}

      <footer className="w-full max-w-[960px]">
        <dl className="grid grid-cols-3 border-t border-(--line)">
          {[
            ["Clock", clockRef, "02:00", "font-mono text-[1.2rem] tracking-tight sm:text-[1.6rem]"],
            ["Light", lightRef, "Night", "font-display text-[1.35rem] italic sm:text-[1.9rem]"],
            ["Music", musicRef, "Crickets", "font-display text-[1.35rem] italic sm:text-[1.9rem]"],
          ].map(([name, ref, initial, cls], i) => (
            <div key={name as string} className={`py-3 sm:py-4 ${i < 2 ? "border-r border-(--line)" : ""} ${i > 0 ? "pl-3 sm:pl-5" : ""}`}>
              <dt className={label}>{name as string}</dt>
              <dd
                ref={ref as React.RefObject<HTMLElement>}
                className={`mt-1 leading-none ${cls as string}`}
              >
                {initial as string}
              </dd>
            </div>
          ))}
        </dl>
        <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 border-t border-(--line) pt-3 sm:pt-4">
          <p className="max-w-[46ch] text-[12px] leading-snug text-(--mute) sm:text-[13px]">
            Drag the glass or the track, tap to cross over, or use the arrow keys, Home and End.
          </p>
          <button
            type="button"
            onClick={toggleSound}
            aria-pressed={soundOn}
            className="font-mono cursor-pointer rounded-full border border-(--line) px-4 py-2 text-[11px] tracking-[0.16em] uppercase transition-colors hover:border-(--mute) focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--mute)"
          >
            Sound {soundOn ? "on" : "off"}
          </button>
        </div>
      </footer>
    </div>
  );
}
