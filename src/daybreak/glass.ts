// Raw WebGL2: one full-canvas fragment shader draws the drop shadow, the moulded
// bezel, the nearest-sampled pixel room, and the jelly-glass knob on top.
import { SH, SW } from "./room";

const VERT = `#version 300 es
in vec2 aPos;
void main(){ gl_Position = vec4(aPos, 0.0, 1.0); }`;

const FRAG = `#version 300 es
precision highp float;
precision highp int;
uniform vec2 uRes;
uniform vec4 uTrack;    // x, y, w, h (device px, top-left origin)
uniform float uScale;   // device px per scene px
uniform float uBez;     // bezel thickness, device px
uniform float uDay;     // 0 night .. 1 day (materials)
uniform float uTime;
uniform sampler2D uScene;
uniform sampler2D uLit;
uniform vec4 uKnob;     // cx, cy, halfW, halfH (device px)
uniform vec2 uDyn;      // lean, width wobble
out vec4 outColor;

float sdRB(vec2 p, vec2 b, float r){
  vec2 q = abs(p) - b + r;
  return min(max(q.x, q.y), 0.0) + length(max(q, 0.0)) - r;
}
vec2 trackC(){ return uTrack.xy + uTrack.zw * 0.5; }
float sdTrack(vec2 P){ return sdRB(P - trackC(), uTrack.zw * 0.5, uTrack.w * 0.5); }
float sdBez(vec2 P){ return sdRB(P - trackC(), uTrack.zw * 0.5 + uBez, uTrack.w * 0.5 + uBez); }

float sdKnob(vec2 P){
  vec2 q = P - uKnob.xy;
  q.x -= uDyn.x * q.y;
  float hw = uKnob.z * (1.0 + 0.10 * uDyn.y);
  float hh = uKnob.w * (1.0 - 0.05 * uDyn.y);
  float y = q.y - clamp(q.y, -(hh - hw), hh - hw);
  return length(vec2(q.x, y)) - hw;
}
vec2 knobGrad(vec2 P){
  return normalize(vec2(sdKnob(P + vec2(1.0, 0.0)) - sdKnob(P - vec2(1.0, 0.0)),
                        sdKnob(P + vec2(0.0, 1.0)) - sdKnob(P - vec2(0.0, 1.0))) + 1e-5);
}

// moulded plastic: white gloss by day, graphite by night
vec3 bezelCol(vec2 P){
  float dO = sdBez(P);
  float dI = max(sdTrack(P), 0.0);
  float outer = max(-dO, 0.0);
  float u = clamp(outer / (outer + dI + 1e-4), 0.0, 1.0);
  vec2 g = normalize(vec2(sdBez(P + vec2(1.0, 0.0)) - sdBez(P - vec2(1.0, 0.0)),
                          sdBez(P + vec2(0.0, 1.0)) - sdBez(P - vec2(0.0, 1.0))) + 1e-5);
  vec2 n2 = g * cos(u * 3.14159265) * 1.25;
  vec3 n = normalize(vec3(n2, 0.85));
  vec3 L = normalize(vec3(-0.45, -0.75, 0.55));
  float diff = max(dot(n, L), 0.0);
  vec3 H = normalize(L + vec3(0.0, 0.0, 1.0));
  float sp = pow(max(dot(n, H), 0.0), mix(38.0, 70.0, uDay));
  vec3 dayBase = vec3(0.955, 0.95, 0.975);
  vec3 nightBase = vec3(0.20, 0.205, 0.245);
  vec3 base = mix(nightBase, dayBase, uDay);
  vec3 col = base * (0.5 + 0.62 * diff);
  col = mix(col, mix(vec3(0.07, 0.07, 0.11), vec3(0.74, 0.72, 0.88), uDay), (1.0 - diff) * 0.32);
  col += vec3(1.0) * sp * mix(0.55, 0.95, uDay);
  // a broad reflection of the sky along the top of the dome
  float env = smoothstep(0.1, 0.5, -n2.y) * 0.1;
  col += env * mix(vec3(0.5, 0.55, 0.85), vec3(1.0), uDay);
  col *= mix(0.8, 1.0, smoothstep(0.0, 3.0 * uScale * 0.5, outer));
  col += smoothstep(1.2, 0.0, abs(outer - uScale * 0.35)) * 0.07;
  return col;
}

// the room inside the track, lit or as-is
vec3 roomCol(vec2 P, bool lit){
  vec2 sc = (P - uTrack.xy) / uScale;
  ivec2 ip = clamp(ivec2(floor(sc)), ivec2(0), ivec2(${SW - 1}, ${SH - 1}));
  vec3 c = (lit ? texelFetch(uLit, ip, 0) : texelFetch(uScene, ip, 0)).rgb;
  float dT = sdTrack(P);
  // slight inner shadow along the top of the track, and a soft one all round
  float top = exp(-max(sc.y, 0.0) / 3.4) * 0.5;
  float rim = exp(dT / (uScale * 1.6)) * 0.22;
  c *= 1.0 - clamp(top + rim, 0.0, 0.7);
  c += smoothstep(uScale * 1.2, 0.0, -dT) * 0.04 * step(uTrack.y + uTrack.w * 0.5, P.y);
  return c;
}

vec3 baseCol(vec2 P, bool lit){
  float dT = sdTrack(P);
  vec3 bz = bezelCol(P);
  vec3 rm = roomCol(P, lit);
  return mix(bz, rm, clamp(0.5 - dT, 0.0, 1.0));
}

void main(){
  vec2 P = vec2(gl_FragCoord.x, uRes.y - gl_FragCoord.y);
  float th = uTrack.w;

  // composite of bezel + room
  float dO = sdBez(P);
  float covO = clamp(0.5 - dO, 0.0, 1.0);
  vec3 col = baseCol(P, false);

  // the knob's soft shadow on the room
  vec2 so = vec2(0.05, 0.1) * th;
  float ks = sdKnob(P - so);
  float shadow = (1.0 - smoothstep(-0.02 * th, 0.16 * th, ks)) * 0.5;
  float inTrack = clamp(0.5 - sdTrack(P), 0.0, 1.0);
  col *= 1.0 - shadow * mix(0.35, 1.0, inTrack);

  // page drop shadow, gone before the canvas edge
  float sd = sdBez(P - vec2(0.0, 0.2 * th));
  float blur = 0.26 * th;
  float sa = pow(1.0 - smoothstep(-blur * 0.6, blur * 1.25, sd), 2.0) * 0.44;
  float edge = min(min(P.x, uRes.x - P.x), min(P.y, uRes.y - P.y));
  sa *= smoothstep(0.0, 0.14 * th, edge);
  vec3 shCol = mix(vec3(0.0, 0.0, 0.03), vec3(0.08, 0.05, 0.2), uDay);

  // the jelly glass knob
  float d = sdKnob(P);
  float cov = clamp(0.5 - d, 0.0, 1.0);
  float hw = uKnob.z;
  if (d < 1.0) {
    vec2 q = P - uKnob.xy;
    q.x -= uDyn.x * q.y;
    vec2 u = q / vec2(hw, uKnob.w);
    float depth = max(-d, 0.0);
    float rim = 1.0 - clamp(depth / (hw * 0.55), 0.0, 1.0);
    vec2 n2 = knobGrad(P);
    float bend = rim * rim * hw * 0.5;
    vec2 c0 = uKnob.xy + (P - uKnob.xy) / 1.28;
    vec3 gl;
    gl.r = baseCol(c0 + n2 * bend * 0.90, true).r;
    gl.g = baseCol(c0 + n2 * bend * 1.00, true).g;
    gl.b = baseCol(c0 + n2 * bend * 1.16, true).b;
    // darker refraction band, bright edge, Fresnel tint
    float band = smoothstep(0.45, 0.8, rim) * (1.0 - smoothstep(0.82, 1.0, rim));
    gl *= 1.0 - 0.34 * band;
    float lightSide = 0.55 + 0.45 * dot(n2, normalize(vec2(-1.0, -1.0)));
    float edgeL = exp(-depth / (0.045 * hw + 0.5)) * lightSide;
    gl += vec3(1.0) * edgeL * 0.75;
    float fres = pow(rim, 3.0);
    gl = mix(gl, vec3(0.74, 0.88, 1.0), fres * 0.32);
    gl *= vec3(0.97, 0.995, 1.03);
    // light focused toward the foot
    vec2 fp = (u - vec2(0.04, 0.6)) / vec2(0.5, 0.2);
    gl += vec3(1.0, 0.9, 0.7) * exp(-dot(fp, fp)) * 0.3;
    gl *= 1.0 + 0.1 * smoothstep(0.0, 1.0, u.y);
    // long soft streak, upper left
    vec2 sp = u - vec2(-0.5, -0.28);
    float sy = sp.y - clamp(sp.y, -0.3, 0.3);
    float sdStreak = length(vec2(sp.x * 1.0, sy)) - 0.05;
    gl += vec3(1.0) * (1.0 - smoothstep(0.0, 0.17, sdStreak)) * 0.5;
    gl += vec3(1.0) * (1.0 - smoothstep(0.0, 0.05, sdStreak)) * 0.25;
    // small dot, lower right
    float dd = length((u - vec2(0.42, 0.62)) * vec2(hw, hw)) / hw;
    gl += vec3(1.0) * (1.0 - smoothstep(0.05, 0.14, dd)) * 0.95;
    col = mix(col, gl, cov);
  }

  float a = max(covO, cov);
  vec3 prem = col * a + shCol * sa * (1.0 - a);
  float alpha = a + sa * (1.0 - a);
  outColor = vec4(prem, alpha);
}`;

export interface GlassFrame {
  scene: Uint8Array;
  lit: Uint8Array;
  trackX: number;
  trackY: number;
  scale: number;
  bezel: number;
  day: number;
  time: number;
  knobX: number; // scene px
  stretchX: number;
  stretchY: number;
  lean: number;
  wobble: number;
}

export class Glass {
  private gl: WebGL2RenderingContext;
  private prog: WebGLProgram;
  private tex: WebGLTexture[] = [];
  private u: Record<string, WebGLUniformLocation | null> = {};
  width = 0;
  height = 0;

  constructor(private canvas: HTMLCanvasElement) {
    const gl = canvas.getContext("webgl2", { antialias: false, alpha: true, premultipliedAlpha: true });
    if (!gl) throw new Error("WebGL2 unavailable");
    this.gl = gl;
    const mk = (type: number, src: string) => {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) || "shader");
      return s;
    };
    const prog = gl.createProgram()!;
    gl.attachShader(prog, mk(gl.VERTEX_SHADER, VERT));
    gl.attachShader(prog, mk(gl.FRAGMENT_SHADER, FRAG));
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog) || "link");
    this.prog = prog;
    gl.useProgram(prog);
    for (const n of ["uRes", "uTrack", "uScale", "uBez", "uDay", "uTime", "uScene", "uLit", "uKnob", "uDyn"])
      this.u[n] = gl.getUniformLocation(prog, n);

    const vb = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, vb);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(prog, "aPos");
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);

    for (let i = 0; i < 2; i++) {
      const t = gl.createTexture()!;
      gl.activeTexture(gl.TEXTURE0 + i);
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, SW, SH, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      // never smoothed
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      this.tex.push(t);
    }
    gl.uniform1i(this.u.uScene, 0);
    gl.uniform1i(this.u.uLit, 1);
    gl.clearColor(0, 0, 0, 0);
  }

  resize(w: number, h: number) {
    this.width = w;
    this.height = h;
    this.canvas.width = w;
    this.canvas.height = h;
    this.gl.viewport(0, 0, w, h);
  }

  draw(f: GlassFrame) {
    const gl = this.gl;
    const s = f.scale;
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.tex[0]);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, SW, SH, gl.RGBA, gl.UNSIGNED_BYTE, f.scene);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.tex[1]);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, SW, SH, gl.RGBA, gl.UNSIGNED_BYTE, f.lit);
    gl.uniform2f(this.u.uRes, this.width, this.height);
    gl.uniform4f(this.u.uTrack, f.trackX, f.trackY, SW * s, SH * s);
    gl.uniform1f(this.u.uScale, s);
    gl.uniform1f(this.u.uBez, f.bezel);
    gl.uniform1f(this.u.uDay, f.day);
    gl.uniform1f(this.u.uTime, f.time);
    // knob: a vertical capsule a little taller than the track; volume-preserving stretch
    gl.uniform4f(this.u.uKnob, f.trackX + f.knobX * s, f.trackY + 25 * s, 14 * s * f.stretchX, 29 * s * f.stretchY);
    gl.uniform2f(this.u.uDyn, f.lean, f.wobble);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
}
