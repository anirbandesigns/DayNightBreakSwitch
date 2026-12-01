// Glue: spring physics for the knob, input, the frame loop, page colours and readouts.
import { Glass } from "./glass";
import { Room, SH, SW } from "./room";
import { Sound } from "./sound";

export interface Els {
  canvas: HTMLCanvasElement;
  root: HTMLElement;
  clock: HTMLElement;
  light: HTMLElement;
  music: HTMLElement;
}
export interface Handle {
  dispose(): void;
  setSound(on: boolean): void;
}

const clamp = (v: number, a = 0, b = 1) => (v < a ? a : v > b ? b : v);

const BEZ = 9; // bezel thickness, scene px
const PAD = 22; // shadow margin, scene px
const KNOB_MIN = 16;
const KNOB_SPAN = 144;

const NIGHT = { bg: [19, 16, 43], fg: [232, 226, 250], mute: [146, 138, 188] };
const DAY = { bg: [221, 218, 235], fg: [34, 30, 58], mute: [104, 98, 134] };
const DAWN = [196, 144, 166];
const mixc = (a: number[], b: number[], t: number) => a.map((v, i) => v + (b[i] - v) * t);
const rgb = (c: number[], a = 1) =>
  a >= 1 ? `rgb(${c.map(Math.round).join(",")})` : `rgba(${c.map(Math.round).join(",")},${a})`;

export const clockText = (p: number) => {
  const m = Math.round(120 + 480 * p);
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
};
export const lightText = (p: number) =>
  p < 0.15 ? "Night" : p < 0.4 ? "First light" : p < 0.65 ? "Sunrise" : p < 0.85 ? "Morning" : "Party";
export const musicText = (p: number) =>
  p < 0.12 ? "Crickets" : p < 0.32 ? "Music box" : p < 0.56 ? "Beat" : p < 0.85 ? "Band" : "Party";

export function mount(els: Els, sound: Sound, onError: (m: string) => void): Handle {
  const { canvas, root } = els;
  let glass: Glass;
  try {
    glass = new Glass(canvas);
  } catch (e) {
    onError(e instanceof Error ? e.message : "WebGL2 is unavailable");
    return { dispose() {}, setSound() {} };
  }

  const room = new Room({
    bulb: (i, on) => sound.pluck(i, on),
    lamp: () => sound.lampClick(),
    wake: () => sound.mrrp(),
    party: (on) => (on ? sound.partyIn() : sound.brake()),
    knock: () => sound.knock(),
    puppy: () => sound.yip(),
  });

  /* ---------- layout ---------- */
  let scale = 3,
    trackX = 0,
    trackY = 0;
  const layout = () => {
    const dpr = Math.min(window.devicePixelRatio || 1, 3);
    const cssW = Math.min(canvas.parentElement?.clientWidth || 600, 960);
    const raw = (cssW * dpr) / (SW + 2 * (BEZ + PAD));
    scale = raw >= 3 ? Math.floor(raw) : Math.max(raw, 0.6);
    const W = Math.round((SW + 2 * (BEZ + PAD)) * scale);
    const H = Math.round((SH + 2 * (BEZ + PAD)) * scale);
    glass.resize(W, H);
    canvas.style.width = `${W / dpr}px`;
    canvas.style.height = `${H / dpr}px`;
    trackX = (W - SW * scale) / 2;
    trackY = (H - SH * scale) / 2;
  };
  layout();
  const ro = new ResizeObserver(layout);
  if (canvas.parentElement) ro.observe(canvas.parentElement);
  window.addEventListener("resize", layout);

  /* ---------- the knob: a spring that lags the finger ---------- */
  let target = 0;
  let x = 0,
    v = 0;
  let wob = 0,
    wobV = 0;
  let dragging = false;

  const stepPhysics = (dt: number) => {
    const k = 200,
      c = 22.6;
    const h = 1 / 240;
    let n = Math.ceil(dt / h);
    n = Math.min(n, 24);
    for (let i = 0; i < n; i++) {
      const a = k * (target - x) - c * v;
      v += a * h;
      x += v * h;
      if (x < 0) {
        x = 0;
        v = Math.max(v, 0) * 0.2;
      } else if (x > 1) {
        x = 1;
        v = Math.min(v, 0) * 0.2;
      }
      // jelly wobble on a damped spring fed by the acceleration
      const wa = -420 * wob - 7.4 * wobV - a * 0.7;
      wobV += wa * h;
      wob += wobV * h;
      wob = clamp(wob, -1.3, 1.3);
    }
  };

  /* ---------- input ---------- */
  const local = (e: PointerEvent) => {
    const r = canvas.getBoundingClientRect();
    return { x: (e.clientX - r.left) * (canvas.width / r.width), y: (e.clientY - r.top) * (canvas.height / r.height) };
  };
  const sceneX = (devX: number) => (devX - trackX) / scale;
  let drag: { id: number; sx: number; sy: number; moved: boolean; knob: boolean; off: number } | null = null;

  const startAudio = () => sound.start();
  window.addEventListener("pointerdown", startAudio, true);
  window.addEventListener("keydown", startAudio, true);

  const onDown = (e: PointerEvent) => {
    const pt = local(e);
    const bz = BEZ * scale;
    if (
      pt.x < trackX - bz ||
      pt.x > trackX + SW * scale + bz ||
      pt.y < trackY - bz ||
      pt.y > trackY + SH * scale + bz
    )
      return;
    canvas.setPointerCapture(e.pointerId);
    const kc = KNOB_MIN + KNOB_SPAN * x;
    const px = sceneX(pt.x);
    const knob = Math.abs(px - kc) < 17;
    drag = { id: e.pointerId, sx: e.clientX, sy: e.clientY, moved: false, knob, off: knob ? kc - px : 0 };
    dragging = true;
    canvas.style.cursor = "grabbing";
    sound.grab();
    canvas.focus({ preventScroll: true });
  };
  const onMove = (e: PointerEvent) => {
    if (!drag || e.pointerId !== drag.id) return;
    if (!drag.moved && Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy) > 5) drag.moved = true;
    if (drag.moved) {
      const px = sceneX(local(e).x) + drag.off;
      target = clamp((px - KNOB_MIN) / KNOB_SPAN);
    }
  };
  const onUp = (e: PointerEvent) => {
    if (!drag || e.pointerId !== drag.id) return;
    if (!drag.moved && e.type === "pointerup") target = target < 0.5 ? 1 : 0;
    drag = null;
    dragging = false;
    canvas.style.cursor = "grab";
    sound.release();
  };
  const onKey = (e: KeyboardEvent) => {
    const big = e.shiftKey ? 0.1 : 0.04;
    let handled = true;
    switch (e.key) {
      case "ArrowRight":
      case "ArrowUp":
        target = clamp(target + big);
        break;
      case "ArrowLeft":
      case "ArrowDown":
        target = clamp(target - big);
        break;
      case "PageUp":
        target = clamp(target + 0.1);
        break;
      case "PageDown":
        target = clamp(target - 0.1);
        break;
      case "Home":
        target = 0;
        break;
      case "End":
        target = 1;
        break;
      case " ":
      case "Enter":
        target = target < 0.5 ? 1 : 0;
        break;
      default:
        handled = false;
    }
    if (handled) e.preventDefault();
  };
  canvas.style.cursor = "grab";
  canvas.addEventListener("pointerdown", onDown);
  canvas.addEventListener("pointermove", onMove);
  canvas.addEventListener("pointerup", onUp);
  canvas.addEventListener("pointercancel", onUp);
  canvas.addEventListener("keydown", onKey);

  /* ---------- page colours and readouts ---------- */
  let lastCss = "";
  const lastTxt = { clock: "", light: "", music: "", now: -1 };
  const paint = (p: number) => {
    const bg = mixc(mixc(NIGHT.bg, DAY.bg, p), DAWN, 0.13 * Math.sin(Math.PI * p));
    const fg = mixc(NIGHT.fg, DAY.fg, p);
    const mute = mixc(NIGHT.mute, DAY.mute, p);
    const key = rgb(bg) + rgb(fg);
    if (key !== lastCss) {
      lastCss = key;
      root.style.setProperty("--bg", rgb(bg));
      root.style.setProperty("--fg", rgb(fg));
      root.style.setProperty("--mute", rgb(mute));
      root.style.setProperty("--line", rgb(fg, 0.18));
      document.documentElement.style.backgroundColor = rgb(bg);
    }
    const c = clockText(p),
      l = lightText(p),
      m = musicText(p);
    if (c !== lastTxt.clock) {
      lastTxt.clock = c;
      els.clock.textContent = c;
    }
    if (l !== lastTxt.light) {
      lastTxt.light = l;
      els.light.textContent = l;
    }
    if (m !== lastTxt.music) {
      lastTxt.music = m;
      els.music.textContent = m;
    }
    const now = Math.round(p * 100);
    if (now !== lastTxt.now) {
      lastTxt.now = now;
      canvas.setAttribute("aria-valuenow", String(now));
      canvas.setAttribute("aria-valuetext", `${c}, ${l}, ${m}`);
    }
  };

  /* ---------- frame loop ---------- */
  let raf = 0;
  let last = performance.now() / 1000;
  const frame = (ms: number) => {
    raf = requestAnimationFrame(frame);
    const t = ms / 1000;
    const dt = clamp(t - last, 0.001, 0.05);
    last = t;
    stepPhysics(dt);
    room.update(t, dt, x, v);
    const beat = sound.beat() ?? (t * 100) / 60;
    room.render(t, beat);

    const sp = Math.abs(v);
    const st = 1 + Math.min(0.55, sp * 0.2);
    glass.draw({
      scene: room.scene,
      lit: room.lit,
      trackX,
      trackY,
      scale,
      bezel: BEZ * scale,
      day: clamp((x - 0.2) / 0.6),
      time: t,
      knobX: KNOB_MIN + KNOB_SPAN * x,
      stretchX: st,
      stretchY: 1 / st,
      lean: wob * 0.22,
      wobble: wob,
    });
    sound.update(x, sp, dragging);
    paint(x);
  };
  paint(0);
  raf = requestAnimationFrame(frame);

  return {
    dispose() {
      cancelAnimationFrame(raf);
      ro.disconnect();
      window.removeEventListener("resize", layout);
      window.removeEventListener("pointerdown", startAudio, true);
      window.removeEventListener("keydown", startAudio, true);
      canvas.removeEventListener("pointerdown", onDown);
      canvas.removeEventListener("pointermove", onMove);
      canvas.removeEventListener("pointerup", onUp);
      canvas.removeEventListener("pointercancel", onUp);
      canvas.removeEventListener("keydown", onKey);
    },
    setSound(on: boolean) {
      sound.setEnabled(on);
    },
  };
}
