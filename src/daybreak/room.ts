// The pixel-art room: a 176x50 CPU pixel buffer, redrawn every frame.
// Objects are stamped from filled shapes; an automatic 1px outline plus a
// light top / dark bottom turns each one into a sprite. A second pass lights
// the buffer twice: once as the room really is, once fully lit (for the glass).

export const SW = 176;
export const SH = 50;

export interface RoomEvents {
  bulb(i: number, on: boolean): void;
  lamp(on: boolean): void;
  wake(): void;
  party(on: boolean): void;
  knock(): void;
  puppy(): void;
}

/* ---------- helpers ---------- */
const clamp = (v: number, a = 0, b = 1) => (v < a ? a : v > b ? b : v);
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const sstep = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
const fract = (x: number) => x - Math.floor(x);
const hash = (n: number) => fract(Math.sin(n * 127.1 + 311.7) * 43758.5453);

const cr = (c: number) => (c >> 16) & 255;
const cg = (c: number) => (c >> 8) & 255;
const cb = (c: number) => c & 255;
function mix(a: number, b: number, t: number) {
  const r = cr(a) + (cr(b) - cr(a)) * t;
  const g = cg(a) + (cg(b) - cg(a)) * t;
  const bl = cb(a) + (cb(b) - cb(a)) * t;
  return ((r | 0) << 16) | ((g | 0) << 8) | (bl | 0);
}
const lighten = (c: number, t: number) => mix(c, 0xffffff, t);
const darken = (c: number, t: number) => mix(c, 0x1a1030, t);

const BAY = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
const bay = (x: number, y: number) => (BAY[((y & 3) << 2) | (x & 3)] + 0.5) / 16;

/* ---------- pixel buffer + layer ---------- */
const buf = new Uint8ClampedArray(SW * SH * 3);
const emb = new Uint8Array(SW * SH);
const lay = new Int32Array(SW * SH).fill(-1);
let act = false;
let X0 = 0,
  Y0 = 0,
  X1 = 0,
  Y1 = 0;
let em = false;
let cx0 = 0,
  cy0 = 0,
  cx1 = SW,
  cy1 = SH;

function px(x: number, y: number, c: number) {
  x = Math.floor(x);
  y = Math.floor(y);
  if (x < cx0 || y < cy0 || x >= cx1 || y >= cy1) return;
  const i = y * SW + x;
  if (act) {
    lay[i] = c;
    if (x < X0) X0 = x;
    if (x > X1) X1 = x;
    if (y < Y0) Y0 = y;
    if (y > Y1) Y1 = y;
  } else {
    const j = i * 3;
    buf[j] = c >> 16;
    buf[j + 1] = (c >> 8) & 255;
    buf[j + 2] = c & 255;
    emb[i] = em ? 255 : 0;
  }
}
function blend(x: number, y: number, c: number, a: number) {
  x = Math.floor(x);
  y = Math.floor(y);
  if (x < cx0 || y < cy0 || x >= cx1 || y >= cy1) return;
  const i = y * SW + x;
  const j = i * 3;
  buf[j] += (cr(c) - buf[j]) * a;
  buf[j + 1] += (cg(c) - buf[j + 1]) * a;
  buf[j + 2] += (cb(c) - buf[j + 2]) * a;
  if (em) emb[i] = 255;
}
function begin() {
  act = true;
  X0 = SW;
  Y0 = SH;
  X1 = -1;
  Y1 = -1;
}
function erase(x: number, y: number, w: number, h: number) {
  for (let j = y; j < y + h; j++)
    for (let i = x; i < x + w; i++) if (i >= 0 && j >= 0 && i < SW && j < SH) lay[j * SW + i] = -1;
}
interface Flush {
  out?: boolean;
  shade?: boolean;
  em?: boolean;
  alpha?: number;
}
function put(x: number, y: number, c: number, e: boolean, a: number) {
  const i = y * SW + x;
  const j = i * 3;
  if (a >= 1) {
    buf[j] = c >> 16;
    buf[j + 1] = (c >> 8) & 255;
    buf[j + 2] = c & 255;
    emb[i] = e ? 255 : 0;
  } else {
    buf[j] += (cr(c) - buf[j]) * a;
    buf[j + 1] += (cg(c) - buf[j + 1]) * a;
    buf[j + 2] += (cb(c) - buf[j + 2]) * a;
    if (e) emb[i] = 255;
  }
}
function flush(o: Flush = {}) {
  act = false;
  if (X1 < X0) return;
  const shade = o.shade !== false;
  const outl = o.out !== false;
  const e = !!o.em;
  const a = o.alpha ?? 1;
  const x0 = Math.max(0, X0 - 1),
    x1 = Math.min(SW - 1, X1 + 1),
    y0 = Math.max(0, Y0 - 1),
    y1 = Math.min(SH - 1, Y1 + 1);
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const i = y * SW + x;
      const c = lay[i];
      if (c < 0) continue;
      let k = c;
      if (shade) {
        const up = y > 0 ? lay[i - SW] : -1;
        const dn = y < SH - 1 ? lay[i + SW] : -1;
        if (dn < 0) k = darken(c, 0.22);
        else if (up < 0) k = lighten(c, 0.24);
      }
      put(x, y, k, e, a);
    }
  }
  if (outl) {
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const i = y * SW + x;
        if (lay[i] >= 0) continue;
        let n = -1;
        if (x > 0 && lay[i - 1] >= 0) n = lay[i - 1];
        else if (x < SW - 1 && lay[i + 1] >= 0) n = lay[i + 1];
        else if (y > 0 && lay[i - SW] >= 0) n = lay[i - SW];
        else if (y < SH - 1 && lay[i + SW] >= 0) n = lay[i + SW];
        if (n >= 0) put(x, y, darken(n, 0.62), e, a);
      }
    }
  }
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) lay[y * SW + x] = -1;
}

function rect(x: number, y: number, w: number, h: number, c: number) {
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) px(x + i, y + j, c);
}
function ell(cx: number, cy: number, rx: number, ry: number, c: number) {
  for (let y = Math.floor(cy - ry); y <= Math.ceil(cy + ry); y++)
    for (let x = Math.floor(cx - rx); x <= Math.ceil(cx + rx); x++) {
      const dx = (x + 0.5 - cx) / rx;
      const dy = (y + 0.5 - cy) / ry;
      if (dx * dx + dy * dy <= 1) px(x, y, c);
    }
}
function line(x0: number, y0: number, x1: number, y1: number, c: number) {
  x0 = Math.round(x0);
  y0 = Math.round(y0);
  x1 = Math.round(x1);
  y1 = Math.round(y1);
  const dx = Math.abs(x1 - x0),
    dy = -Math.abs(y1 - y0);
  const sx = x0 < x1 ? 1 : -1,
    sy = y0 < y1 ? 1 : -1;
  let err = dx + dy;
  for (let n = 0; n < 400; n++) {
    px(x0, y0, c);
    if (x0 === x1 && y0 === y1) break;
    const e2 = 2 * err;
    if (e2 >= dy) {
      err += dy;
      x0 += sx;
    }
    if (e2 <= dx) {
      err += dx;
      y0 += sy;
    }
  }
}
function trap(ya: number, yb: number, xl0: number, xr0: number, xl1: number, xr1: number, c: number) {
  for (let y = ya; y <= yb; y++) {
    const t = yb === ya ? 0 : (y - ya) / (yb - ya);
    const xl = Math.round(lerp(xl0, xl1, t));
    const xr = Math.round(lerp(xr0, xr1, t));
    for (let x = xl; x <= xr; x++) px(x, y, c);
  }
}

// local (mirrorable) sprite transform
let tx = 0,
  ty = 0,
  tf = 1;
const xf = (ox: number, oy: number, flip: boolean) => {
  tx = Math.round(ox);
  ty = Math.round(oy);
  tf = flip ? -1 : 1;
};
const Lp = (x: number, y: number, c: number) => px(tf > 0 ? tx + x : tx - x - 1, ty + y, c);
const Lr = (x: number, y: number, w: number, h: number, c: number) => {
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) Lp(x + i, y + j, c);
};
const Le = (cx: number, cy: number, rx: number, ry: number, c: number) => {
  for (let y = Math.floor(cy - ry); y <= Math.ceil(cy + ry); y++)
    for (let x = Math.floor(cx - rx); x <= Math.ceil(cx + rx); x++) {
      const dx = (x + 0.5 - cx) / rx;
      const dy = (y + 0.5 - cy) / ry;
      if (dx * dx + dy * dy <= 1) Lp(x, y, c);
    }
};

/* ---------- palette ---------- */
const WALL = 0xf7e08c,
  WALL_LN = 0xe8c86c,
  WALL_DOT = 0xf2b86a;
const TEAL = 0x2f9d93,
  TEAL_D = 0x1f7a78,
  CREAM = 0xf3e6c6,
  WOOD = 0xb97a45,
  WOOD_D = 0x8a5530,
  WOOD_L = 0xd09a62,
  BRASS = 0xd4ad50;
const O = 0xf0963f,
  OD = 0xc9661f,
  OL = 0xffd39c,
  WH = 0xfff4e0,
  PK = 0xf59aa6,
  DK = 0x2b1a2e,
  EY = 0xb8e060;
const BULB_COL = [0xff6b6b, 0xffc94d, 0x6be0b0, 0x5fc4ff, 0xff86d6, 0xff9a4d, 0xb48cff, 0x9aff6b];
const BULB_X = [16, 36, 57, 77, 98, 118, 139, 160];
const SPOT_COL = [0xff4fd8, 0x4fe0ff, 0xffe14f, 0x7bff6a];
const wireY = (x: number) => 1 + Math.round(3.4 * (1 - Math.pow((x - 87.5) / 85, 2)));

const SKY: [number, number, number][] = [
  [0, 0x0a0e2e, 0x1a2250],
  [0.3, 0x151a4a, 0x37357a],
  [0.45, 0x3a2d78, 0xc0608a],
  [0.6, 0x6a55b0, 0xffa77a],
  [0.78, 0x6aa6e8, 0xffd2a8],
  [1, 0x58a8f0, 0xbfe6ff],
];
function skyCol(s: number, v: number) {
  let i = 0;
  while (i < SKY.length - 2 && s > SKY[i + 1][0]) i++;
  const a = SKY[i],
    b = SKY[i + 1];
  const t = clamp((s - a[0]) / (b[0] - a[0]));
  return mix(mix(a[1], a[2], v), mix(b[1], b[2], v), t);
}
const ROOFS: [number, number, number, boolean][] = [
  [73, 6, 23, false],
  [79, 7, 21, true],
  [86, 5, 24, false],
  [91, 8, 20, true],
  [99, 4, 23, false],
];
const KNOCK_GAP = 0.25;

interface Echo {
  x: number;
  dir: number;
  t: number;
}

export class Room {
  scene = new Uint8Array(SW * SH * 4);
  lit = new Uint8Array(SW * SH * 4);

  private p = 0;
  private xk = 16;
  private xb = -8;
  private lampOn = 0;
  private lampTarget = false;
  private bulbs = new Float32Array(8);
  private bulbOn: boolean[] = new Array(8).fill(false);
  private catState = 0;
  private catX = 88;
  private catFace = 1;
  private catWalking = false;
  private walkPh = 0;
  private doorOpen = 0;
  private doorTarget = false;
  private puppyT = -1;
  private knockStart = -100;
  private nextKnock = -1;
  private party = false;
  private echoes: Echo[] = [];
  private lastEcho = 0;
  private waitAmt = 0;
  private first = true;

  constructor(private ev: RoomEvents) {}

  /** advance the story; p is the knob position 0..1, v its velocity in p/s */
  update(t: number, dt: number, p: number, v: number) {
    this.p = p;
    this.xk = 16 + 144 * p;
    this.xb = -8 + 192 * p;
    const silent = this.first;
    this.first = false;

    for (let i = 0; i < 8; i++) {
      const on = this.xk >= BULB_X[i] - 2;
      if (on !== this.bulbOn[i]) {
        this.bulbOn[i] = on;
        if (!silent) this.ev.bulb(i, on);
      }
      const k = Math.min(1, dt * (on ? 14 : 6));
      this.bulbs[i] += ((on ? 1 : 0) - this.bulbs[i]) * k;
    }

    const lampWant = this.lampTarget ? p > 0.08 : p > 0.1;
    if (lampWant !== this.lampTarget) {
      this.lampTarget = lampWant;
      if (!silent) this.ev.lamp(lampWant);
    }
    this.lampOn += ((lampWant ? 1 : 0) - this.lampOn) * Math.min(1, dt * 18);

    const st = p < 0.16 ? 0 : p < 0.3 ? 1 : p < 0.42 ? 2 : p < 0.85 ? 3 : 4;
    if (st !== this.catState) {
      if (this.catState === 0 && st === 1 && !silent) this.ev.wake();
      const wasParty = this.catState === 4;
      this.catState = st;
      if ((st === 4) !== wasParty && !silent) this.ev.party(st === 4);
    }
    this.party = st === 4;
    let tgt = 88;
    if (st === 2) tgt = 90;
    if (st >= 3) tgt = lerp(90, 110, sstep(0.42, 0.66, p));
    if (st < 3) {
      this.catX = tgt;
      this.catWalking = false;
    } else {
      const d = tgt - this.catX;
      this.catWalking = Math.abs(d) > 0.35;
      if (this.catWalking) {
        this.catFace = d > 0 ? 1 : -1;
        this.catX += Math.sign(d) * Math.min(Math.abs(d), 15 * dt);
        this.walkPh += dt * 11;
      } else {
        this.catFace = 1;
      }
    }

    // the puppy outside
    const waiting = p >= 0.8 && !this.doorTarget;
    this.waitAmt += ((p >= 0.8 ? 1 : 0) - this.waitAmt) * Math.min(1, dt * 6);
    const open = this.doorTarget ? p > 0.97 : p >= 0.985;
    this.doorTarget = open;
    this.doorOpen += ((open ? 1 : 0) - this.doorOpen) * Math.min(1, dt * 3.4);
    if (this.doorOpen > 0.85 && this.puppyT < 0) {
      this.puppyT = 0;
      this.ev.puppy();
    }
    if (this.puppyT >= 0) {
      this.puppyT += dt;
      if (!open && this.doorOpen < 0.3) this.puppyT = -1;
    }
    if (waiting) {
      if (this.nextKnock < 0) this.nextKnock = t + 0.5;
      if (t >= this.nextKnock) {
        this.knockStart = t;
        this.nextKnock = t + 2.8;
        this.ev.knock();
      }
    } else {
      this.nextKnock = -1;
    }

    // glowing crescent echoes behind the moving knob
    const sp = Math.abs(v) * 144;
    if (sp > 14 && t - this.lastEcho > 0.055) {
      this.lastEcho = t;
      this.echoes.push({ x: this.xk, dir: Math.sign(v), t });
      if (this.echoes.length > 9) this.echoes.shift();
    }
    while (this.echoes.length && t - this.echoes[0].t > 0.5) this.echoes.shift();
  }

  render(t: number, beat: number) {
    const p = this.p;
    const fr = beat - Math.floor(beat);
    const mus = sstep(0.08, 0.2, p);
    const thump = mus * Math.exp(-fr * 5.5);
    const party = sstep(0.82, 0.88, p);

    em = false;
    act = false;
    cx0 = 0;
    cy0 = 0;
    cx1 = SW;
    cy1 = SH;

    this.drawWall();
    this.drawWindow(t);
    this.drawPicture();
    this.drawClock();
    this.drawShelf();
    this.drawDoor(t);
    this.drawCabinet(thump);
    this.drawPlant(t, beat, mus, thump);
    this.drawLamp();
    this.drawRug();
    this.drawBed();
    this.drawSpill(t);
    this.drawCat(t, beat);
    this.drawPuppy(t, beat);
    this.drawNotes(beat, mus);
    this.drawBall(t, party);
    this.drawConfetti(t, party);
    this.drawBulbs();
    this.drawArcs(t);
    this.drawBang(t);
    this.drawEchoes(t);

    this.compose(this.scene, false, t, party);
    this.compose(this.lit, true, t, party);
  }

  /* ---------- background ---------- */
  private drawWall() {
    for (let y = 0; y < SH; y++) {
      for (let x = 0; x < SW; x++) {
        let c: number;
        if (y < 26) {
          const a = (x + y) % 12;
          const b = (((x - y) % 12) + 12) % 12;
          c = WALL;
          if (a === 0 || b === 0) c = WALL_LN;
          else if ((x % 12 === 0 && y % 12 === 6) || (x % 12 === 6 && y % 12 === 0)) c = WALL_DOT;
          if (y < 3) c = darken(c, 0.08 * (3 - y));
        } else if (y === 26) c = CREAM;
        else if (y === 27) c = mix(CREAM, WOOD_D, 0.45);
        else if (y < 36) {
          const m = x % 15;
          c = TEAL;
          if (m === 0) c = TEAL_D;
          else if (m === 1) c = lighten(TEAL, 0.14);
          else if (y === 29) c = lighten(TEAL, 0.14);
          else if (y === 35) c = darken(TEAL, 0.2);
        } else if (y === 36) c = CREAM;
        else if (y === 37) c = mix(CREAM, WOOD_D, 0.55);
        else {
          const row = (y - 38) >> 2;
          const seam = (y - 38) % 4 === 3;
          const off = row * 23;
          const plank = Math.floor((x + off) / 38);
          const joint = (x + off) % 38 === 0;
          const tone = hash(plank * 7 + row * 13) * 0.16 - 0.08;
          c = tone > 0 ? lighten(0xc98a52, tone) : darken(0xc98a52, -tone);
          if (seam || joint) c = 0x8f5a34;
          else if (hash(x * 3.1 + y * 17.7) > 0.93) c = lighten(c, 0.12);
        }
        px(x, y, c);
      }
    }
  }

  private ws(x: number) {
    return clamp(0.5 + (this.xb - x) / 50);
  }

  private drawWindow(t: number) {
    // sky, per column: the dawn really does cross the window
    cx0 = 73;
    cx1 = 103;
    cy0 = 7;
    cy1 = 27;
    em = true;
    for (let y = 7; y < 27; y++)
      for (let x = 73; x < 103; x++) px(x, y, skyCol(this.ws(x), (y - 7) / 19));
    // stars
    for (let k = 0; k < 16; k++) {
      const hx = 73 + Math.floor(hash(k) * 30);
      const hy = 7 + Math.floor(hash(k + 50) * 12);
      const a = (1 - sstep(0.3, 0.5, this.ws(hx))) * (0.55 + 0.45 * Math.sin(t * 2.2 + k * 1.7));
      if (a > 0.4) {
        px(hx, hy, 0xfff4c8);
        if (a > 0.85 && k % 3 === 0) {
          px(hx - 1, hy, 0xb8b0e8);
          px(hx + 1, hy, 0xb8b0e8);
          px(hx, hy - 1, 0xb8b0e8);
          px(hx, hy + 1, 0xb8b0e8);
        }
      }
    }
    // crescent moon
    const sm = this.ws(80);
    if (sm < 0.5) {
      const my = 11.5 + sstep(0.2, 0.45, sm) * 12;
      for (let y = 0; y < 27; y++)
        for (let x = 73; x < 90; x++) {
          const a = Math.hypot(x + 0.5 - 79.5, y + 0.5 - my);
          const b = Math.hypot(x + 0.5 - 81.3, y + 0.5 - (my - 1.2));
          if (a < 3.7 && b >= 3.2) px(x, y, 0xfff0b8);
        }
    }
    // sun
    const ss = this.ws(91);
    if (ss > 0.4) {
      const sy = lerp(31, 12, sstep(0.42, 0.98, ss));
      for (let y = 7; y < 27; y++)
        for (let x = 83; x < 100; x++) {
          const d = Math.hypot(x + 0.5 - 91.5, y + 0.5 - sy);
          if (d < 4) px(x, y, d < 2.4 ? 0xfff7c8 : 0xffe27a);
          else if (d < 9 && bay(x, y) < (1 - d / 9) * 0.55) blend(x, y, 0xffe2b0, 0.55);
        }
    }
    // clouds
    for (let k = 0; k < 3; k++) {
      const a = sstep(0.62, 0.9, this.ws(88));
      if (a <= 0.02) break;
      const cx = 73 + ((t * 1.3 + k * 17) % 46) - 10;
      const cy = 9 + k * 4;
      for (let y = cy - 3; y <= cy + 3; y++)
        for (let x = cx - 8; x <= cx + 8; x++) {
          const inb =
            Math.pow((x + 0.5 - cx) / 6, 2) + Math.pow((y + 0.5 - cy - 0.5) / 1.6, 2) <= 1 ||
            Math.pow((x + 0.5 - cx + 2) / 3.2, 2) + Math.pow((y + 0.5 - cy + 0.5) / 2.4, 2) <= 1 ||
            Math.pow((x + 0.5 - cx - 2.5) / 3.4, 2) + Math.pow((y + 0.5 - cy) / 2.1, 2) <= 1;
          if (inb && bay(x, y) < a) px(x, y, y >= cy + 1 ? 0xdcebff : 0xffffff);
        }
    }
    // town of roofs
    for (const [bx, bw, top, gable] of ROOFS) {
      const s = this.ws(bx + bw / 2);
      const body = mix(0x141a3c, 0xc98a68, sstep(0.3, 0.8, s));
      const roof = mix(0x0d1230, 0xa8504a, sstep(0.3, 0.8, s));
      for (let y = top; y < 27; y++) for (let x = bx; x < bx + bw; x++) px(x, y, body);
      if (gable) {
        for (let r = 0; r < 3; r++) for (let x = bx + r; x < bx + bw - r; x++) px(x, top - 1 - r, roof);
      } else {
        for (let x = bx; x < bx + bw; x++) px(x, top - 1, roof);
      }
      const lit = 1 - sstep(0.35, 0.6, s);
      for (let j = 0; j < 3; j++)
        for (let i = 0; i < Math.floor(bw / 2); i++) {
          const wx = bx + 1 + i * 2,
            wy = top + 1 + j * 2;
          if (wy < 26 && hash(wx * 9 + wy * 5) < 0.6 * lit + 0.05 * lit) px(wx, wy, 0xffd36e);
        }
    }
    em = false;
    cx0 = 0;
    cy0 = 0;
    cx1 = SW;
    cy1 = SH;

    // frame with four panes
    begin();
    rect(70, 4, 36, 26, 0xf1e6cc);
    erase(73, 7, 14, 9);
    erase(89, 7, 14, 9);
    erase(73, 18, 14, 9);
    erase(89, 18, 14, 9);
    flush();
    begin();
    rect(68, 30, 40, 2, 0xe6d3a8);
    flush();
    // curtains
    for (const side of [0, 1]) {
      begin();
      for (let y = 3; y <= 30; y++) {
        let xl = 64,
          xr = 73;
        if (y >= 20 && y <= 22) {
          xl = 66;
          xr = 71;
        } else if (y > 22) {
          xl = 63;
          xr = 73;
        }
        for (let x = xl; x <= xr; x++) {
          const X = side ? 175 - x : x;
          px(X, y, x % 3 === 0 ? 0xcf4a4f : 0xe8645e);
        }
      }
      flush();
      begin();
      for (let x = 66; x <= 71; x++) px(side ? 175 - x : x, 21, 0xf3e6c6);
      px(side ? 104 : 71, 22, 0xd4ad50);
      flush({ out: false });
    }
    begin();
    rect(62, 2, 52, 1, BRASS);
    rect(61, 1, 2, 3, 0xe8c870);
    rect(113, 1, 2, 3, 0xe8c870);
    flush();
  }

  private drawPicture() {
    begin();
    rect(51, 5, 13, 12, 0xd7a63f);
    erase(53, 7, 9, 8);
    flush();
    for (let y = 7; y < 15; y++) for (let x = 53; x < 62; x++) px(x, y, mix(0x7fd8f0, 0x3a9ad0, (y - 7) / 7));
    // jelly shark
    for (let y = 8; y < 14; y++)
      for (let x = 54; x < 61; x++) {
        const dx = (x + 0.5 - 57.5) / 3.4,
          dy = (y + 0.5 - 10.8) / 1.8;
        if (dx * dx + dy * dy <= 1) px(x, y, y >= 11 ? 0xdde8ff : 0xa9bfe6);
      }
    px(56, 8, 0x8fa6d4);
    px(57, 7, 0x8fa6d4);
    px(57, 8, 0x8fa6d4);
    px(60, 9, 0x8fa6d4);
    px(61, 8, 0x8fa6d4);
    px(60, 12, 0x8fa6d4);
    px(61, 13, 0x8fa6d4);
    px(55, 10, DK);
    px(56, 9, 0xffffff);
    px(54, 11, 0x6e86b8);
    px(54, 13, 0xe8fbff);
    px(55, 12, 0xe8fbff);
  }

  private drawClock() {
    begin();
    ell(150.5, 7.5, 5.5, 5.5, BRASS);
    ell(150.5, 7.5, 4.2, 4.2, 0xfff4dc);
    flush();
    px(150, 4, 0xb98a4a);
    px(150, 11, 0xb98a4a);
    px(147, 7, 0xb98a4a);
    px(153, 7, 0xb98a4a);
    const hrs = 2 + 8 * this.p;
    const ha = ((hrs % 12) / 12) * Math.PI * 2;
    const ma = (hrs % 1) * Math.PI * 2;
    line(150, 7, 150 + Math.sin(ma) * 3.4, 7 - Math.cos(ma) * 3.4, 0x3a2a4a);
    line(150, 7, 150 + Math.sin(ha) * 2.2, 7 - Math.cos(ha) * 2.2, 0xd4504e);
    px(150, 7, 0x3a2a4a);
  }

  private drawShelf() {
    begin();
    rect(10, 15, 38, 2, WOOD);
    rect(13, 17, 1, 2, WOOD_D);
    rect(43, 17, 1, 2, WOOD_D);
    flush();
    const jars: [number, number, number][] = [
      [12, 7, 0xff7f7a],
      [19, 9, 0x6fe0b4],
      [26, 6, 0xb99bff],
    ];
    for (const [x, h, c] of jars) {
      begin();
      rect(x, 15 - h, 6, h, c);
      rect(x + 1, 15 - h - 2, 4, 2, 0xf0d890);
      flush();
      px(x + 1, 15 - h + 1, 0xffffff);
      px(x + 1, 15 - h + 2, 0xfff6d8);
      px(x + 4, 13, lighten(c, 0.5));
    }
    const books: [number, number, number][] = [
      [34, 3, 9],
      [37, 2, 8],
      [39, 3, 10],
      [42, 2, 8],
      [44, 3, 9],
    ];
    const bc = [0x3f6fc0, 0xe9c04a, 0xd4504e, 0x4fb07a, 0x8d5bc8];
    books.forEach(([x, w, h], i) => {
      begin();
      rect(x, 15 - h, w, h, bc[i]);
      flush();
      rect(x, 15 - h + 2, w, 1, 0xf6ead0);
    });
  }

  private drawDoor(t: number) {
    const a = this.doorOpen;
    const wait = this.waitAmt;
    // knock jolt
    let jolt = 0;
    for (let k = 0; k < 3; k++) {
      const age = t - (this.knockStart + k * KNOCK_GAP);
      if (age >= 0 && age < 0.1) jolt = 2;
      else if (age >= 0.1 && age < 0.2) jolt = Math.max(jolt, 1);
    }
    // behind the leaf
    if (a > 0.02) {
      em = true;
      for (let y = 15; y < 38; y++) {
        const c = y < 30 ? mix(0xff9d45, 0xffb860, (y - 15) / 15) : mix(0xe2823a, 0xc86a2c, (y - 30) / 8);
        rect(140, y, 22, 1, c);
      }
      rect(140, 30, 22, 1, 0xffd08a);
      rect(150, 17, 4, 7, 0xffe0a8);
      em = false;
    } else {
      const warm = wait > 0.5;
      em = warm;
      rect(140, 15, 22, 23, warm ? 0xffb257 : 0x2a1f3d);
      if (warm) {
        rect(140, 35, 22, 1, 0xffd58a);
        rect(140, 36, 22, 1, 0xffb257);
        rect(140, 37, 22, 1, 0xf08a35);
        // paws shifting about on the other side
        const k = Math.floor(t * 2.2);
        for (let j = 0; j < 3; j++) {
          const x = 141 + Math.floor(hash(k * 3 + j + 4) * 17);
          rect(x, 36, 2, 2, 0x7a3510);
          px(x, 35, 0x9a4a18);
        }
      }
      em = false;
    }
    // the leaf
    const wv = Math.max(3, Math.round(22 * Math.cos(a * 1.32)));
    const lx = 140 - (a > 0.02 ? 0 : jolt);
    begin();
    rect(lx, 15, wv, 20, 0x3f6fc0);
    if (a > 0.3) rect(lx + wv - 2, 14, 2, 22, 0x3f6fc0);
    flush();
    if (wv >= 14) {
      const s = wv / 22;
      const panel = (x: number, y: number, w: number, h: number) => {
        rect(lx + Math.round(x * s), y, Math.max(2, Math.round(w * s)), h, 0x2f58a8);
        rect(lx + Math.round(x * s) + 1, y + 1, Math.max(1, Math.round(w * s) - 1), h - 1, 0x5a90e0);
      };
      panel(2, 17, 8, 7);
      panel(12, 17, 8, 7);
      panel(2, 26, 8, 7);
      panel(12, 26, 8, 7);
      if (a < 0.2) {
        rect(lx + 19, 24, 2, 2, 0xf0d060);
        px(lx + 19, 24, 0xfff0a0);
      }
    }
    // frame
    begin();
    rect(138, 13, 26, 25, 0xe9d4a8);
    erase(140, 15, 22, 23);
    flush();
  }

  private drawCabinet(thump: number) {
    begin();
    rect(8, 30, 34, 8, WOOD);
    rect(10, 38, 3, 2, WOOD_D);
    rect(37, 38, 3, 2, WOOD_D);
    flush();
    for (const x of [10, 26]) {
      rect(x, 32, 14, 5, WOOD_D);
      rect(x + 1, 33, 12, 3, WOOD_L);
      rect(x + 6, 34, 2, 1, BRASS);
    }
    const y0 = 21;
    begin();
    rect(11, y0, 28, 9, 0xd8433a);
    rect(17, y0 - 3, 16, 1, 0x39324a);
    rect(17, y0 - 2, 1, 2, 0x39324a);
    rect(32, y0 - 2, 1, 2, 0x39324a);
    rect(36, y0 - 4, 1, 4, 0xcfd3e0);
    const rad = 3.4 + thump * 1.1;
    for (const sx of [17, 33]) {
      ell(sx, y0 + 5, rad, rad, 0x2d2a3a);
      ell(sx, y0 + 5, rad - 1.3, rad - 1.3, 0x4a4660);
      ell(sx, y0 + 5, 1 + thump * 0.6, 1 + thump * 0.6, 0x8a86a0);
    }
    rect(22, y0 + 1, 7, 5, 0xefe6c8);
    px(24, y0 + 3, 0x3a2a4a);
    px(27, y0 + 3, 0x3a2a4a);
    rect(23, y0 + 7, 1, 1, 0xffd04a);
    rect(27, y0 + 7, 1, 1, 0x7fe0c0);
    flush();
  }

  private drawPlant(t: number, beat: number, mus: number, thump: number) {
    const sway = Math.sin(beat * Math.PI * 0.5) * 1.8 * mus + Math.sin(t * 1.1) * 0.5;
    begin();
    trap(31, 37, 49, 58, 50, 56, 0xd2693a);
    rect(48, 30, 11, 2, 0xe07a48);
    flush();
    const leaves: [number, number][] = [
      [-10, -9],
      [-6, -14],
      [-2, -17],
      [3, -15],
      [7, -12],
      [10, -8],
      [-11, -4],
    ];
    begin();
    leaves.forEach(([dx, dy], k) => {
      const ex = 53 + dx + sway * (Math.abs(dy) / 14);
      const ey = 30 + dy - thump * 1.2;
      let lx = 53,
        ly = 30;
      for (let n = 1; n <= 12; n++) {
        const u = n / 12;
        const x = lerp(53, ex, u) + (1 - u) * (dx > 0 ? 0 : 0) * 0;
        const y = lerp(30, ey, u * u * 0.4 + u * 0.6);
        px(x, y, k % 2 ? 0x3fb05f : 0x56c46e);
        px(x + 1, y, k % 2 ? 0x56c46e : 0x3fb05f);
        lx = x;
        ly = y;
      }
      ell(lx + 0.5, ly, 2.4, 1.7, k % 2 ? 0x6bd07c : 0x4fbf68);
    });
    flush();
  }

  private drawLamp() {
    const on = this.lampOn > 0.5;
    begin();
    ell(117, 37.5, 4.5, 1.6, BRASS);
    rect(116, 22, 2, 15, 0xd4ad50);
    flush();
    begin();
    trap(13, 21, 113, 121, 110, 124, on ? 0xc9ffec : 0x7fe0c0);
    rect(116, 11, 2, 2, 0xe8c870);
    flush({ em: on });
    px(121, 22, 0xe8c870);
    px(121, 23, 0xe8c870);
    px(121, 24, 0xf0d060);
  }

  private drawRug() {
    begin();
    const rows = [0xe86f5d, 0xe86f5d, 0xfff0d6, 0x2f9d93, 0x2f9d93, 0xfff0d6, 0xe86f5d, 0xe86f5d];
    for (let y = 41; y < 49; y++) {
      const u = (y - 41) / 7;
      const xl = Math.round(lerp(93, 89, u));
      const xr = Math.round(lerp(141, 145, u));
      for (let x = xl; x <= xr; x++) {
        let c = rows[y - 41];
        if (c === 0xfff0d6 && x % 4 === 0) c = 0xe8c8a0;
        px(x, y, c);
      }
    }
    flush();
  }

  private drawBed() {
    begin();
    ell(88, 36, 12, 4, 0x7d4fb8);
    ell(88, 35.4, 9.6, 2.8, 0xa57de0);
    flush();
  }

  private drawSpill(t: number) {
    const w = this.waitAmt * (1 - this.doorOpen);
    if (w <= 0.02) return;
    em = true;
    for (let y = 38; y < 44; y++)
      for (let x = 134; x < 166; x++) {
        const v = w * (1 - (y - 37) / 7) * clamp(1 - Math.abs(x - 150.5) / 19);
        if (v > bay(x, y) * 0.9) blend(x, y, 0xffb050, 0.6);
      }
    em = false;
    void t;
  }

  /* ---------- the cat ---------- */
  private headTop = 28;

  private drawCat(t: number, beat: number) {
    const st = this.catState;
    const blink = t % 3.3 < 0.14;
    if (st === 0) {
      const br = Math.sin(t * 1.9) * 0.5 + 0.5;
      xf(88, 37, true);
      begin();
      Le(0, -4, 9, 4 + br * 0.8, O);
      Le(7, -3, 3.6, 3, O);
      Lp(5, -6, O);
      Lp(5, -7, O);
      Lp(6, -6, O);
      Lp(9, -6, O);
      Lp(9, -7, O);
      Lp(8, -6, O);
      Lr(-9, -2, 15, 2, OD);
      flush();
      for (let k = 0; k < 4; k++) Lr(-6 + k * 3, -7, 1, 2, OD);
      Lr(7, -4, 2, 1, DK);
      Lp(10, -3, PK);
      this.headTop = 28;
      // rising z's
      em = true;
      for (let k = 0; k < 3; k++) {
        const ph = (t * 0.35 + k / 3) % 1;
        const zx = 80 - ph * 3 + Math.sin(ph * 6 + k) * 2;
        const zy = 28 - ph * 20;
        if (bay(Math.floor(zx), Math.floor(zy)) < 1.2 - ph) {
          const big = ph > 0.45;
          const c = 0xfff4ff;
          if (big) {
            rect(zx, zy, 4, 1, c);
            px(zx + 2, zy + 1, c);
            px(zx + 1, zy + 2, c);
            rect(zx, zy + 3, 4, 1, c);
          } else {
            rect(zx, zy, 3, 1, c);
            px(zx + 1, zy + 1, c);
            rect(zx, zy + 2, 3, 1, c);
          }
        }
      }
      em = false;
    } else if (st === 1) {
      xf(88, 37, true);
      const nod = Math.round(Math.sin(t * 1.4) * 0.5 + 0.5);
      begin();
      Le(1, -3, 8, 3.4, O);
      Lr(5, -7 + nod, 5, 6, O);
      Le(8, -8 + nod, 3.7, 3.3, O);
      Lp(6, -12 + nod, O);
      Lp(6, -11 + nod, O);
      Lp(7, -11 + nod, O);
      Lp(10, -12 + nod, O);
      Lp(10, -11 + nod, O);
      Lp(9, -11 + nod, O);
      Lr(5, -1, 6, 1, OL);
      Lr(-9, -2, 4, 2, OD);
      Lp(-10, -3 - (Math.sin(t * 2) > 0 ? 1 : 0), OD);
      Lp(-10, -4, OD);
      flush();
      for (let k = 0; k < 3; k++) Lr(-4 + k * 3, -6, 1, 2, OD);
      if (blink) Lr(9, -8 + nod, 2, 1, DK);
      else {
        Lr(9, -9 + nod, 2, 2, EY);
        Lr(10, -9 + nod, 1, 2, DK);
      }
      Lr(10, -7 + nod, 2, 2, WH);
      Lp(12, -8 + nod, PK);
      this.headTop = 37 - 13 + nod;
    } else if (st === 2) {
      xf(90, 38, false);
      begin();
      Le(-3, -3, 3, 3, O);
      Le(3, -3, 3, 3, O);
      Le(0, -6, 4.6, 6, O);
      Le(0, -15, 4.2, 3.6, O);
      Lp(-4, -19, O);
      Lp(-4, -20, O);
      Lp(-3, -19, O);
      Lp(3, -19, O);
      Lp(3, -20, O);
      Lp(2, -19, O);
      Lr(4, -2, 5, 2, OD);
      Lr(8, -5, 2, 4, OD);
      Lr(-2, -5, 2, 5, OL);
      Lr(0, -5, 2, 5, OL);
      flush();
      Lr(-1, -9, 2, 4, OL);
      if (blink) {
        Lr(-3, -15, 2, 1, DK);
        Lr(1, -15, 2, 1, DK);
      } else {
        Lr(-3, -16, 2, 2, EY);
        Lr(1, -16, 2, 2, EY);
        Lr(-2, -16, 1, 2, DK);
        Lr(1, -16, 1, 2, DK);
      }
      Lr(-1, -13, 2, 1, PK);
      Lr(-1, -19, 2, 1, OD);
      this.headTop = 19;
    } else if (st === 3) {
      const gy = lerp(38, 45, sstep(88, 97, this.catX));
      const flip = this.catFace < 0;
      xf(this.catX, gy, flip);
      const walking = this.catWalking;
      const swg = (k: number) => (walking ? Math.sin(this.walkPh + k * Math.PI) : 0);
      begin();
      const legs: [number, number, boolean][] = [
        [2, 1, true],
        [-4, 0, true],
        [4, 0, false],
        [-6, 1, false],
      ];
      for (const [x, k, far] of legs) {
        const s = swg(k);
        const lift = s > 0.4 ? 1 : 0;
        Lr(x + Math.round(s * 1.2), -5 - lift, 2, 5, far ? OD : O);
      }
      Le(0, -8, 7, 3.4, O);
      Le(8, -11, 3.5, 3.1, O);
      Lp(6, -15, O);
      Lp(6, -14, O);
      Lp(7, -14, O);
      Lp(10, -15, O);
      Lp(10, -14, O);
      Lp(9, -14, O);
      const wag = Math.round(Math.sin(t * 4));
      Lr(-9, -10, 2, 2, OD);
      Lr(-10 + wag, -12, 2, 2, OD);
      Lr(-10 + wag, -14, 2, 2, OL);
      flush();
      for (let k = 0; k < 4; k++) Lr(-4 + k * 3, -11, 1, 2, OD);
      Lr(9, -12, 2, 2, EY);
      Lp(10, -12, DK);
      Lp(10, -11, DK);
      Lr(11, -10, 1, 2, WH);
      Lp(12, -10, PK);
      this.headTop = gy - 15;
    } else {
      const gy = 45;
      const hop = Math.abs(Math.sin(beat * Math.PI)) * 2;
      const sway = (b: number) => Math.sin(b * Math.PI * 0.5) * 4;
      // pink ghost trails
      for (let k = 3; k >= 1; k--) {
        const b = beat - k * 0.4;
        this.dancer(this.catX + sway(b), gy - Math.abs(Math.sin(b * Math.PI)) * 2, b, true, 0.34 - k * 0.07, t);
      }
      this.dancer(this.catX + sway(beat), gy - hop, beat, false, 1, t);
      this.headTop = gy - hop - 22;
    }
  }

  private dancer(ox: number, oy: number, beat: number, ghost: boolean, alpha: number, t: number) {
    xf(ox, oy, false);
    const c = (x: number) => (ghost ? 0xff8ad8 : x);
    const even = Math.floor(beat) % 2 === 0;
    const tw = Math.round(Math.sin(beat * Math.PI * 2));
    begin();
    Lr(-3, -4, 2, 4, c(O));
    Lr(1, -4, 2, 4, c(O));
    Lr(-4, -1, 3, 1, c(OL));
    Lr(1, -1, 3, 1, c(OL));
    Le(0, -9, 3.6, 5.6, c(O));
    Le(0, -8, 2, 3.5, c(OL));
    Le(0, -17, 4.2, 3.6, c(O));
    Lp(-4, -21, c(O));
    Lp(-4, -20, c(O));
    Lp(-3, -20, c(O));
    Lp(3, -21, c(O));
    Lp(3, -20, c(O));
    Lp(2, -20, c(O));
    // arms alternate up and down on the beat
    if (even) {
      Lr(-6, -17, 2, 6, c(O));
      Lr(4, -12, 2, 5, c(O));
    } else {
      Lr(-6, -12, 2, 5, c(O));
      Lr(4, -17, 2, 6, c(O));
    }
    Lr(4, -3, 2, 2, c(OD));
    Lr(6 + tw, -5, 2, 2, c(OD));
    Lr(7 + tw, -7, 2, 2, c(OL));
    if (ghost) flush({ out: false, shade: false, em: true, alpha });
    else {
      flush();
      // sunglasses
      Lr(-4, -18, 3, 2, 0x16121f);
      Lr(1, -18, 3, 2, 0x16121f);
      Lr(-1, -18, 2, 1, 0x16121f);
      Lp(-4, -18, 0x6a64a0);
      Lp(1, -18, 0x6a64a0);
      Lr(-1, -14, 2, 1, PK);
      Lp(-2, -13, DK);
      Lp(1, -13, DK);
    }
  }

  private drawPuppy(t: number, beat: number) {
    if (this.puppyT < 0 || this.doorOpen < 0.5) return;
    const u = sstep(0, 1.4, this.puppyT);
    const x = lerp(150, 133, u);
    const gy = lerp(37, 45, u);
    const bob = Math.abs(Math.sin(beat * Math.PI)) * 1.5;
    xf(x, gy - bob, true);
    const W = 0xfdf6ec,
      BR = 0x8a5a3a;
    const wag = Math.sin(t * 22) > 0 ? 1 : 0;
    begin();
    Lr(3, -4, 2, 4, W);
    Lr(-4, -4, 2, 4, W);
    Le(0, -6, 5.2, 3.5, W);
    Le(6.5, -9, 3.5, 3.1, W);
    Lr(5, -12, 2, 4, BR);
    Lr(9, -12, 2, 3, BR);
    Lr(-7, -9 - wag, 2, 3, W);
    flush();
    Lr(-2, -8, 3, 2, 0xc9a07a);
    Lp(8, -10, DK);
    Lp(10, -9, DK);
    Lp(10, -7, PK);
  }

  /* ---------- effects ---------- */
  private drawNotes(beat: number, mus: number) {
    if (mus < 0.05) return;
    em = true;
    for (let k = 0; k < 7; k++) {
      const bk = Math.floor(beat) - k;
      if (hash(bk * 7.3) > mus * 1.2) continue;
      const age = beat - bk;
      const x = 26 + hash(bk) * 8 + age * 5.5 + Math.sin(age * 2 + bk) * 2;
      const y = 16 - age * 2.7;
      const a = clamp(1 - (age - 4.2) / 1.2);
      const xi = Math.floor(x),
        yi = Math.floor(y);
      if (yi < -4 || bay(xi, yi) >= a) continue;
      const c = [0xff8ab0, 0x7fe0ff, 0xffe27a, 0xb8ff9a][((bk % 4) + 4) % 4];
      begin();
      rect(xi, yi + 4, 2, 2, c);
      rect(xi + 1, yi, 1, 5, c);
      px(xi + 2, yi + 1, c);
      px(xi + 2, yi + 2, c);
      flush({ shade: false, em: true });
    }
    em = false;
  }

  private drawBall(t: number, party: number) {
    const drop = sstep(0.8, 0.9, this.p);
    if (drop < 0.02) return;
    const by = -6 + drop * 15;
    em = false;
    for (let y = 0; y < by - 4; y++) px(88, y, 0x9a96b8);
    begin();
    ell(88, by, 5, 5, 0xcfd6e8);
    flush();
    for (let y = Math.floor(by - 5); y <= Math.ceil(by + 5); y++)
      for (let x = 83; x <= 93; x++) {
        if (Math.hypot(x + 0.5 - 88, y + 0.5 - by) < 4.6 && (x + y) % 2 === 0) px(x, y, 0x9aa4c8);
      }
    em = true;
    const sx = 88 + Math.round(Math.sin(t * 2.4) * 3);
    px(sx, by - 2, 0xffffff);
    px(88 + Math.round(Math.cos(t * 3.1) * 3), by + 1, 0xfff0a0);
    em = false;
    void party;
  }

  private drawConfetti(t: number, party: number) {
    if (party < 0.02) return;
    const n = Math.floor(party * 40);
    em = true;
    const cols = [0xff6b6b, 0xffc94d, 0x6be0b0, 0x5fc4ff, 0xff86d6, 0xb48cff];
    for (let k = 0; k < n; k++) {
      const x = hash(k * 1.7) * SW + Math.sin(t * 2 + k) * 3;
      const sp = 7 + hash(k * 3.3) * 12;
      const y = ((t * sp + hash(k * 5.1) * 60) % 56) - 3;
      if (Math.sin(t * 9 + k * 2.3) > -0.3) {
        px(x, y, cols[k % 6]);
        if (k % 3 === 0) px(x, y + 1, cols[k % 6]);
      }
    }
    em = false;
  }

  private drawBulbs() {
    for (let x = 3; x < 173; x++) px(x, wireY(x), 0x3a2a4a);
    for (let i = 0; i < 8; i++) {
      const b = this.bulbs[i];
      const x = BULB_X[i];
      const y = wireY(x);
      const c = b > 0.5 ? lighten(BULB_COL[i], 0.5 * b) : darken(BULB_COL[i], 0.4);
      px(x, y + 1, 0x3a2a4a);
      begin();
      rect(x - 1, y + 2, 3, 2, c);
      px(x, y + 4, c);
      flush({ em: b > 0.5 });
    }
  }

  private drawArcs(t: number) {
    em = true;
    for (let k = 0; k < 3; k++) {
      const age = t - (this.knockStart + k * KNOCK_GAP);
      if (age < 0 || age > 0.55) continue;
      const a = 1 - age / 0.55;
      for (const off of [0, 5]) {
        const r = 3 + age * 36 - off;
        if (r < 2) continue;
        const span = 0.75;
        const steps = Math.ceil(r * span * 2);
        for (let n = 0; n <= steps; n++) {
          const th = Math.PI - span + (n / steps) * span * 2;
          const x = Math.round(140 + Math.cos(th) * r);
          const y = Math.round(25 + Math.sin(th) * r * 1.1);
          if (bay(x, y) < a * (off ? 0.7 : 1)) px(x, y, 0xfff2d0);
        }
      }
    }
    em = false;
  }

  private drawBang(t: number) {
    const age = t - this.knockStart;
    if (age < 0 || age > 0.95) return;
    const pop = age < 0.18 ? Math.sin((age / 0.18) * Math.PI * 0.5) * 3.5 : 3.5 - (age - 0.18) * 0.8;
    const y = Math.round(this.headTop - 10 + 3.5 - pop);
    const x = Math.round(this.catX) - 1;
    begin();
    rect(x, y, 3, 5, 0xffe14d);
    rect(x, y + 6, 3, 2, 0xffe14d);
    flush({ shade: false, em: true });
  }

  private drawEchoes(t: number) {
    em = true;
    for (const e of this.echoes) {
      const age = (t - e.t) / 0.5;
      const a = (1 - age) * 0.85;
      const c = mix(0xff6f61, 0xff7fd6, age);
      const sh = e.dir * 4.2;
      for (let y = 0; y < SH; y++)
        for (let x = Math.floor(e.x - 15); x <= Math.ceil(e.x + 15); x++) {
          const inO = Math.pow((x + 0.5 - e.x) / 13.5, 2) + Math.pow((y + 0.5 - 25) / 27, 2) <= 1;
          if (!inO) continue;
          const inI = Math.pow((x + 0.5 - e.x - sh) / 13.5, 2) + Math.pow((y + 0.5 - 25) / 27, 2) <= 1;
          if (!inI && bay(x, y) < a) px(x, y, c);
        }
    }
    em = false;
  }

  /* ---------- lighting ---------- */
  private compose(out: Uint8Array, lit: boolean, t: number, party: number) {
    const xb = this.xb;
    const lamp = this.lampOn;
    const bulbs = this.bulbs;
    const spots: [number, number, number][] = [];
    if (party > 0.02)
      for (let k = 0; k < 4; k++)
        spots.push([
          88 + 62 * Math.sin(t * 0.9 + k * 1.6),
          24 + 14 * Math.sin(t * 1.3 + k * 2.3),
          SPOT_COL[k],
        ]);
    const bulbY = BULB_X.map((x) => wireY(x) + 3);

    for (let y = 0; y < SH; y++) {
      for (let x = 0; x < SW; x++) {
        const i = y * SW + x;
        const j = i * 3;
        const e = emb[i];
        let r = buf[j],
          g = buf[j + 1],
          b = buf[j + 2];
        let tt = 1;
        let day = true;
        if (!lit) {
          tt = clamp((xb - x) / 14 + 0.5);
          day = bay(x, y) < tt;
        }
        if (!e) {
          const ar = r,
            ag = g,
            ab = b;
          if (day) {
            r = ar;
            g = ag * 0.99;
            b = ab * 0.96;
          } else {
            r = ar * 0.27 + 9;
            g = ag * 0.3 + 11;
            b = ab * 0.52 + 34;
          }
          // the lamp's banded warm pool
          if (lamp > 0.01) {
            const dx = (x - 117) / 27,
              dy = (y - 25) / 22;
            const rr = Math.sqrt(dx * dx + dy * dy);
            if (rr < 1) {
              const band = Math.floor((1 - rr) * 4) / 4;
              const k = band * 0.85 * lamp * (day ? 0.3 : 1);
              r += (ar * 1.1 - r) * k;
              g += (ag * 0.95 - g) * k;
              b += (ab * 0.72 - b) * k;
            }
          }
          // bulbs: coloured dithered glow
          for (let n = 0; n < 8; n++) {
            const bv = bulbs[n];
            if (bv < 0.03) continue;
            const dx = x - BULB_X[n];
            if (dx > 12 || dx < -12) continue;
            const dy = y - bulbY[n];
            const rr = Math.sqrt(dx * dx + dy * dy) / 12;
            if (rr >= 1) continue;
            const v = Math.pow(1 - rr, 1.4) * bv * (day ? 0.55 : 1);
            const c = BULB_COL[n];
            if (v > bay(x, y) * 0.95) {
              r += cr(c) * 0.34;
              g += cg(c) * 0.34;
              b += cb(c) * 0.34;
            } else if (v > 0.35) {
              r += cr(c) * 0.1;
              g += cg(c) * 0.1;
              b += cb(c) * 0.1;
            }
          }
          // light shafts through the window panes
          if (y >= 32) {
            const fy = clamp(1 - (y - 31) / 20);
            const nightK = 1 - tt;
            if (nightK > 0.05) {
              const u = x - (y - 31) * 0.5;
              if ((u >= 73 && u < 87) || (u >= 89 && u < 103)) {
                const v = 0.2 * fy * nightK;
                if (bay(x, y) < 0.8) {
                  r += 255 * 0.3 * v * 1.2;
                  g += 255 * 0.42 * v * 1.2;
                  b += 255 * 0.9 * v * 1.2;
                }
              }
            }
            if (tt > 0.05) {
              const u = x + (y - 31) * 0.45;
              if ((u >= 73 && u < 87) || (u >= 89 && u < 103)) {
                const v = 0.2 * fy * tt;
                if (bay(x + 1, y) < 0.8) {
                  r += 255 * v;
                  g += 220 * v;
                  b += 140 * v;
                }
              }
            }
          }
          // disco spots
          for (const [sx, sy, sc] of spots) {
            const d = Math.hypot(x - sx, (y - sy) * 1.2);
            if (d < 8) {
              const v = (1 - d / 8) * party;
              if (v > bay(x, y) * 0.6) {
                const k = 0.42 * party;
                r += (cr(sc) - r) * k;
                g += (cg(sc) - g) * k;
                b += (cb(sc) - b) * k;
              }
            }
          }
          // warm dawn band just behind the knob
          if (!lit && day) {
            const d = xb - x;
            const band = Math.exp(-Math.pow((d - 5) / 6, 2));
            r += 64 * band;
            g += 24 * band;
            b -= 18 * band;
          }
        }
        const k4 = i * 4;
        out[k4] = r < 0 ? 0 : r > 255 ? 255 : r;
        out[k4 + 1] = g < 0 ? 0 : g > 255 ? 255 : g;
        out[k4 + 2] = b < 0 ? 0 : b > 255 ? 255 : b;
        out[k4 + 3] = 255;
      }
    }
  }
}
