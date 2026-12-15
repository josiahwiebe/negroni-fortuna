// GLSL for the tile wall and the small fluid simulation that smears its glaze.
// Everything is WebGL2 (GLSL ES 3.00). Lengths inside a tile are in "q units":
// the tile runs from -1 to 1 on both axes, so one q unit is half a tile.

/** One big triangle that covers the screen; no vertex buffers needed. */
import { BAR_GLSL } from './bar.js'

export const VERT = /* glsl */ `#version 300 es
out vec2 vUv;
void main() {
  vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  vUv = p;
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`

/** How many segments the central rosette has: one per quarter-ounce of the drink. */
export const PETALS = 11

export const WALL_FRAG = /* glsl */ `#version 300 es
precision highp float;
precision highp int;

in vec2 vUv;
out vec4 outColor;

uniform vec2 uRes;        // canvas size in device px
uniform float uTime;
uniform vec2 uOrigin;     // where wall coordinate (0,0) sits, device px from the top-left
uniform float uTile;      // tile size in device px
uniform sampler2D uMurA;  // painted lettering and plaques for look A
uniform sampler2D uMurB;  // ... and for look B
uniform vec4 uMapA;       // where mural A sits on the wall: xy wall origin and z tile size in mural px, w 1 when there is one
uniform vec4 uMapB;
uniform vec2 uMurSizeA;   // mural size in its own px
uniform vec2 uMurSizeB;
uniform sampler2D uDisp;  // how far the wet glaze has been pushed, in simulation cells
uniform vec2 uDispScale;  // simulation cell size in device px (0 when the glaze cannot move)
uniform vec4 uWave;       // the change from look A to look B: xy where it began (wall coords, in tiles), z seconds since, w speed in tiles/s
uniform float uMorphDur;  // how long one tile takes to change
uniform vec2 uLight;      // slides the window reflection across the wall
uniform vec3 uPress;      // xy: a tile being pressed, z: how far in (0..1)
uniform float uSpin;      // rosette / wheel angle
uniform float uKiln;      // 0..1 firing flash
uniform float uStir;      // 0..1 how far the stir has blended the pool
uniform float uWind;      // how far the wheel has been turned by stirring, radians
uniform float uCalm;      // 1 when the visitor asked for reduced motion
uniform vec3 uInk[8];     // 0 cobalt 1 red 2 amber 3 green 4 tin white 5 ochre 6 manganese 7 grout
uniform vec2 uDrop[2];    // saline drops: x = seconds since it landed (<0 none), y = unused
uniform float uJunc;      // wall y (in tiles) of the shelf the painted bar stands on

struct Look {
  float pattern;   // which tile design
  float variety;   // 0: every tile the same, 1: a patchwork
  float grout;     // 0..1
  float lineW;     // outline half-width, q units
  float raised;    // 1: outlines are raised unglazed ridges, 0: painted lines
  float gloss;     // how shiny the glaze is
  float breathe;   // how much the design moves by itself
  float seed;
  float rosR;      // rosette radius in tiles (0: none)
  float rosGlow;   // 0..1 extra life in the rosette (the finished tile)
  float bar;       // 1: the bar is painted on the wall, standing on a shelf at uJunc
  vec3 base;       // tin-white ground
  vec3 c1;
  vec3 c2;
  vec3 c3;
  vec3 c4;
  vec3 line;
  vec3 ink;        // lettering and plaque frames
  vec3 ink2;       // the second lettering colour
};
uniform Look uA;
uniform Look uB;
uniform float uFillA[11];
uniform float uFillB[11];

const float IDLE_EVERY = 13.0; // seconds between one tile's little turns

const float PI = 3.14159265359;
const float TAU = 6.28318530718;
// Which glaze each of the eleven segments takes: gin, sherry, gin, Campari, gin,
// St-Germain, Campari, sherry, gin, Campari, sherry. No two neighbours match.
const int ING[11] = int[11](0, 2, 0, 1, 0, 3, 1, 2, 0, 1, 2);

float gPx; // device px per q unit, set in main

float h21(vec2 p) {
  ivec2 i = ivec2(floor(p));
  uint x = uint(i.x) * 0x9E3779B9u ^ (uint(i.y) * 0x85EBCA6Bu + 0x165667B1u);
  x ^= x >> 16; x *= 0x7FEB352Du; x ^= x >> 15; x *= 0x846CA68Bu; x ^= x >> 16;
  return float(x) * (1.0 / 4294967296.0);
}
float vnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), f.x), f.y);
}
float fbm(vec2 p) {
  return 0.55 * vnoise(p) + 0.3 * vnoise(p * 2.13 + 7.7) + 0.15 * vnoise(p * 4.31 + 19.1);
}
mat2 rot(float a) { float c = cos(a), s = sin(a); return mat2(c, -s, s, c); }

// Repeat a shape n times round the centre; the copy we are in ends up along +x.
vec2 pmod(vec2 p, float n, float r) {
  float a = atan(p.y, p.x) + r;
  float s = TAU / n;
  a = mod(a + 0.5 * s, s) - 0.5 * s;
  return length(p) * vec2(cos(a), sin(a));
}
// A leaf lying on the x axis from x0 to x1, at most w wide each side.
float sdLens(vec2 p, float x0, float x1, float w) {
  float h = 0.5 * (x1 - x0);
  float R = (h * h + w * w) / (2.0 * w);
  p.x -= 0.5 * (x0 + x1);
  p.y = abs(p.y);
  return length(vec2(p.x, p.y + R - w)) - R;
}
float sdSegX(vec2 p, float x0, float x1) {
  p.x -= clamp(p.x, x0, x1);
  return length(p);
}

// Paint a shape over what is there: inside it the colour and the nearest outline
// both become the shape's own.
// Every shape can be worn away from its edges inward by gWorn (q units). That is
// how one tile design turns into another: the old one's shapes shrink to nothing
// while the new one's swell from nothing, painted over them.
float gWorn = 0.0;
float worn(float gone) { return 0.95 * pow(clamp(gone, 0.0, 1.0), 2.6); } // gone: 0 whole .. 1 nothing left
void lay(inout vec3 col, inout float ld, float d, vec3 c) {
  d += gWorn;
  float k = clamp(0.5 - d * gPx, 0.0, 1.0);
  col = mix(col, c, k);
  ld = mix(min(ld, abs(d)), abs(d), k);
}
void stroke(inout float ld, float d) { ld = min(ld, abs(d) + gWorn); }

// ---- Tile designs. q is -1..1 across the tile; every design mirrors across the
// tile's edges, so neighbours join up without a seam. ----

// An eight-pointed star with a ring of pearls shared at every corner.
void tEstrella(vec2 q, float br, Look L, inout vec3 col, inout float ld) {
  vec2 a = abs(q);
  vec2 pc = a - 1.0;
  float rc = length(pc);
  lay(col, ld, rc - 0.76, L.c1);
  lay(col, ld, rc - 0.57, L.base);
  vec2 pp = pmod(pc, 16.0, PI / 16.0);
  lay(col, ld, length(pp - vec2(0.665, 0.0)) - 0.045, L.base);
  vec2 pl = pmod(pc, 8.0, PI / 8.0);
  lay(col, ld, sdLens(pl, 0.16, 0.50, 0.105), L.c2);
  lay(col, ld, rc - 0.12, L.c3);
  vec2 p8 = pmod(q, 8.0, br);
  lay(col, ld, sdLens(p8, 0.19, 0.615, 0.125), L.c1);
  lay(col, ld, sdLens(p8, 0.27, 0.52, 0.05), L.base);
  vec2 p8b = pmod(q, 8.0, PI / 8.0 + br);
  lay(col, ld, sdLens(p8b, 0.15, 0.42, 0.085), L.c2);
  float r = length(q);
  lay(col, ld, r - 0.15, L.c3);
  lay(col, ld, r - 0.065, L.base);
  vec2 m = vec2(max(a.x, a.y) - 1.0, min(a.x, a.y));
  lay(col, ld, abs(m.x) * 1.25 + abs(m.y) - 0.15, L.c2);
}

// Four round lobes and four leaves: the quatrefoil.
void tCuatro(vec2 q, float br, Look L, inout vec3 col, inout float ld) {
  vec2 a = abs(q);
  vec2 ax = a.x > a.y ? a : a.yx;
  float lobe = length(ax - vec2(0.5, 0.0));
  lay(col, ld, lobe - 0.47, L.c1);
  lay(col, ld, lobe - 0.335, L.base);
  vec2 lp = pmod(ax - vec2(0.5, 0.0), 6.0, br * 2.0);
  lay(col, ld, sdLens(lp, 0.07, 0.29, 0.07), L.c2);
  lay(col, ld, lobe - 0.065, L.c3);
  vec2 dg = vec2(a.x + a.y, a.x - a.y) * 0.70710678;
  lay(col, ld, sdLens(dg, 0.14, 0.86, 0.15), L.c1);
  lay(col, ld, sdLens(dg, 0.27, 0.72, 0.06), L.base);
  lay(col, ld, length(q) - 0.13, L.c3);
  vec2 pc = a - 1.0;
  float rc = length(pc);
  lay(col, ld, rc - 0.36, L.c2);
  lay(col, ld, rc - 0.22, L.base);
  lay(col, ld, rc - 0.10, L.c1);
}

// Circles laid over circles: the lattice a solera's barrel ends make.
void tSolera(vec2 q, float br, Look L, inout vec3 col, inout float ld) {
  vec2 a = abs(q);
  float r0 = length(q);
  vec2 pc = a - 1.0;
  float r1 = length(pc);
  float lens = max(r0 - 1.0, r1 - 1.0);
  lay(col, ld, lens, L.c1);
  stroke(ld, r0 - 1.0);
  stroke(ld, r1 - 1.0);
  lay(col, ld, lens + 0.10, L.c2);
  lay(col, ld, lens + 0.215, L.c1);
  vec2 s8 = pmod(q, 8.0, br);
  lay(col, ld, sdLens(s8, 0.10, 0.37, 0.07), L.c3);
  lay(col, ld, r0 - 0.10, L.c1);
  vec2 c8 = pmod(pc, 8.0, 0.0);
  lay(col, ld, sdLens(c8, 0.10, 0.37, 0.07), L.c3);
  lay(col, ld, r1 - 0.10, L.c1);
  vec2 m = vec2(max(a.x, a.y) - 1.0, min(a.x, a.y));
  lay(col, ld, length(m) - 0.075, L.c2);
}

// Elderflower: a five-petalled blossom, leaves reaching for the corners.
void tSauco(vec2 q, float br, Look L, inout vec3 col, inout float ld) {
  vec2 a = abs(q);
  vec2 dg = vec2(a.x + a.y, a.x - a.y) * 0.70710678;
  lay(col, ld, sdLens(dg, 0.50, 1.38, 0.20), L.c1);
  lay(col, ld, sdLens(dg, 0.62, 1.28, 0.065), L.c2);
  vec2 m = vec2(max(a.x, a.y), min(a.x, a.y));
  lay(col, ld, sdLens(m, 0.62, 1.38, 0.125), L.c2);
  lay(col, ld, length(m - vec2(0.52, 0.30)) - 0.055, L.c3);
  lay(col, ld, length(m - vec2(0.72, 0.42)) - 0.04, L.c3);
  vec2 p5 = pmod(q, 5.0, PI / 2.0 + br * 3.0);
  lay(col, ld, length(p5 - vec2(0.25, 0.0)) - 0.158, L.c4);
  lay(col, ld, sdLens(p5, 0.14, 0.33, 0.032), L.c3);
  lay(col, ld, length(q) - 0.10, L.c3);
  lay(col, ld, length(q) - 0.04, L.c1);
  vec2 pc = a - 1.0;
  vec2 c4 = pmod(pc, 4.0, PI / 4.0);
  lay(col, ld, length(c4 - vec2(0.18, 0.0)) - 0.115, L.c4);
  lay(col, ld, length(pc) - 0.075, L.c3);
}

// Salt: a quiet lattice of pearls and small crystals.
void tPerla(vec2 q, float br, Look L, inout vec3 col, inout float ld) {
  vec2 g = q * 1.5;
  vec2 gi = floor(g + 0.5);
  vec2 gf = g - gi;
  float par = mod(gi.x + gi.y, 2.0);
  float dDot = (length(gf) - 0.17) / 1.5;
  float dDia = (abs(gf.x) + abs(gf.y) - 0.27) / 1.5;
  lay(col, ld, mix(dDot, dDia, par), mix(L.c1, L.c2, par));
  lay(col, ld, mix((length(gf) - 0.07) / 1.5, (abs(gf.x) + abs(gf.y) - 0.10) / 1.5, par), L.base);
  vec2 e = abs(gf) - 0.5;
  lay(col, ld, length(e) / 1.5 - 0.035, L.c3);
}

// The Talavera daisy, in every colour the kiln has.
void tFiesta(vec2 q, float br, Look L, inout vec3 col, inout float ld) {
  vec2 a = abs(q);
  vec2 pc = a - 1.0;
  float rc = length(pc);
  float sc = rc - (0.55 + 0.03 * cos(16.0 * atan(pc.y, pc.x)));
  lay(col, ld, sc, L.c1);
  lay(col, ld, rc - 0.40, L.base);
  vec2 pp = pmod(pc, 8.0, PI / 8.0);
  lay(col, ld, length(pp - vec2(0.225, 0.0)) - 0.09, L.c2);
  lay(col, ld, rc - 0.11, L.c3);
  vec2 m = vec2(max(a.x, a.y), min(a.x, a.y));
  lay(col, ld, sdLens(m, 0.66, 1.34, 0.12), L.c4);
  stroke(ld, max(m.y, 0.74 - m.x));
  vec2 p12 = pmod(q, 12.0, br);
  lay(col, ld, sdSegX(p12, 0.30, 0.56) - 0.082, L.c2);
  lay(col, ld, sdSegX(p12, 0.34, 0.50) - 0.03, L.c3);
  float r = length(q);
  lay(col, ld, r - 0.225, L.c3);
  vec2 pd = pmod(q, 10.0, -br * 2.0);
  lay(col, ld, length(pd - vec2(0.15, 0.0)) - 0.03, L.c1);
  lay(col, ld, r - 0.07, L.c1);
}

// How much of the white the stirring has covered: 1 is a wall red from edge to edge.
float soaked() { return smoothstep(0.25, 1.0, uStir); }

// The stir: one great whirlpool round the rosette, painted straight across the
// tiles. The tiles stay put; it is the picture on them that turns. w is in tiles.
void tRemolino(vec2 w, Look L, inout vec3 col, inout float ld) {
  const float ARMS = 5.0;
  float r = max(length(w), 0.3);
  // the arms trail behind the turning, and are drawn out longer the more it is stirred
  float k = 1.9 + 1.7 * uStir;
  float turn = 0.5 * uWind + uTime * 0.05;
  float u = (ARMS * (atan(w.y, w.x) - turn) + k * r) / TAU;
  float steep = length(vec2(k, ARMS / r));
  float gap = TAU / steep; // from one arm to the next, in tiles
  float d = (fract(u) - 0.5) * gap; // across the arm we are in, from its middle
  // leaves and pearls carried along in the white water between two arms
  float e = (fract(u + 0.5) - 0.5) * gap;
  float on = r - e * k / steep; // how far out the middle of the stream is here
  float a = k / ARMS;
  float along = 0.5 * (on * sqrt(1.0 + a * a * on * on) + log(a * on + sqrt(1.0 + a * a * on * on)) / a) + 0.12 * uWind;
  vec2 p = vec2((fract(along / 0.46) - 0.5) * 0.46, e) * 2.0;
  lay(col, ld, sdLens(p, -0.29, 0.29, 0.1), L.c2);
  p.x = 0.46 - abs(p.x);
  lay(col, ld, length(p) - 0.06, L.c3);
  // the arms go over them, swelling as the drink is stirred until they run together
  float full = soaked();
  lay(col, ld, (abs(d) - mix(0.31, 0.62, full) * gap) * 2.0, L.c2);
  lay(col, ld, (abs(d + 0.05 * gap) - mix(0.15, 0.24, full) * gap) * 2.0, L.c1);
}

// A petal lying on the x axis: a small round foot at x0 swelling to a round head at x1.
float sdPetal(vec2 p, float x0, float x1, float r0, float r1) {
  p = vec2(abs(p.y), p.x - x0);
  float h = x1 - x0;
  float b = (r0 - r1) / h;
  float a = sqrt(1.0 - b * b);
  float k = dot(p, vec2(-b, a));
  if (k < 0.0) return length(p) - r0;
  if (k > a * h) return length(p - vec2(0.0, h)) - r1;
  return dot(p, vec2(a, b)) - r0;
}

// The rosette: eleven petals, one per quarter-ounce. p is in q units from its
// centre, R its radius in q units.
void rosette(vec2 p, float R, float fill[11], float glow, float wet, inout vec3 col, inout float ld) {
  float rr = length(p) / R;
  if (rr > 1.08) return;
  lay(col, ld, (rr - 1.0) * R, uInk[4]);
  lay(col, ld, (abs(rr - 0.905) - 0.062) * R, uInk[0]);
  vec2 pr = pmod(p / R, 22.0, uSpin);
  lay(col, ld, (length(pr - vec2(0.905, 0.0)) - 0.027) * R, uInk[4]);
  float a = atan(p.y, p.x) + uSpin;
  float s = TAU / 11.0;
  int idx = int(min(mod(floor(a / s), 11.0), 10.0));
  float la = mod(a, s) - 0.5 * s;
  vec2 pl = rr * vec2(cos(la), sin(la));
  float f = sdPetal(pl, 0.275, 0.645, 0.04, 0.148);
  // each petal is brushed in from the centre outward
  float fl = fill[idx];
  float edge = (rr - 0.235) / 0.56 + 0.10 * (vnoise(vec2(la * 30.0, float(idx) * 3.1)) - 0.5);
  float painted = 1.0 - smoothstep(-0.03, 0.03, edge - fl * 1.12);
  vec3 pc = mix(uInk[ING[idx]], vec3(0.80, 0.14, 0.08), 0.92 * uStir * wet); // wet: at the stir the four glazes run together
  pc = mix(pc, pc * 1.2 + 0.05, glow * 0.5 * (0.5 + 0.5 * sin(uTime * 1.3 + float(idx) * 1.7)));
  // before the brush arrives a petal is only a faint wash of what it will be
  vec3 wash = mix(uInk[4], pc, 0.10);
  lay(col, ld, f * R, mix(wash, pc, painted));
  // the brush's leading edge leaves a line while it is still moving
  if (fl > 0.02 && fl < 0.98) stroke(ld, max(abs(edge - fl * 1.12) * 0.56 * R, f * R));
  // a pale vein down each petal, once the rosette is big enough to carry one
  if (R > 1.4) lay(col, ld, sdLens(pl, 0.43, 0.71, 0.034) * R + 0.1 * (1.0 - smoothstep(1.4, 2.2, R)), mix(wash, mix(pc, uInk[4], 0.62), painted));
  lay(col, ld, (rr - 0.165) * R, uInk[5]);
  lay(col, ld, (rr - 0.095) * R, uInk[4]);
  // the two drops of saline: the first lands as a dot, the second as the ring round it
  if (uDrop[0].x >= 0.0) lay(col, ld, (rr - 0.036 * smoothstep(0.0, 0.25, uDrop[0].x)) * R, uInk[0]);
  if (uDrop[1].x >= 0.0) lay(col, ld, (abs(rr - 0.066) - 0.011 * smoothstep(0.0, 0.25, uDrop[1].x)) * R, uInk[0]);
}

${BAR_GLSL}
struct Surf { vec3 alb; float h; float gloss; };

// One look's design on one tile.
void design(Look L, vec2 q, vec2 cell, float turn, inout vec3 col, inout float ld) {
  float hv = h21(cell + L.seed * 17.0);
  float br = turn + (1.0 - uCalm) * L.breathe * (0.17 * sin(uTime * 0.8 + hv * TAU) + uTime * 0.035 * (mod(cell.x + cell.y, 2.0) * 2.0 - 1.0));
  int pid = int(L.pattern + 0.5);
  if (pid == 7) {
    // light red to rich red
    L.c1 = mix(vec3(0.98, 0.66, 0.54), vec3(0.82, 0.17, 0.11), uStir);
    L.c2 = mix(vec3(0.92, 0.38, 0.28), vec3(0.58, 0.04, 0.04), uStir);
  }
  if (L.variety > 0.5) {
    // a patchwork wall: each tile picks its own design, and sometimes swaps its glazes
    float pick = hv * 4.0;
    if (pid == 6) pid = pick < 1.9 ? 6 : (pick < 2.7 ? 2 : (pick < 3.4 ? 1 : 3));
    else pid = pick < 1.3 ? 1 : (pick < 2.5 ? 2 : (pick < 3.4 ? 3 : 1));
    if (h21(cell * 1.7 + 31.0 + L.seed) > 0.62) { vec3 t = L.c1; L.c1 = L.c2; L.c2 = t; }
  }
  if (L.bar > 0.5 && cell.y > uJunc) {
    // at the stir the tiles under the shelf soak through too, from the middle out
    float soak = pid == 7 ? soaked() : 0.0;
    if (soak > 0.0) lay(col, ld, (abs(q.x) + abs(q.y)) / 2.2 - soak, L.c2);
    tDado(q, soak, L, col, ld);
  }
  else if (pid == 1) tEstrella(q, br, L, col, ld);
  else if (pid == 2) tCuatro(q, br, L, col, ld);
  else if (pid == 3) tSolera(q, br, L, col, ld);
  else if (pid == 4) tSauco(q, br, L, col, ld);
  else if (pid == 5) tPerla(q, br, L, col, ld);
  else if (pid == 6) tFiesta(q, br, L, col, ld);
  // each tile was painted by hand, so the picture never quite lines up from one to the next
  else if (pid == 7) tRemolino(cell + q * 0.5 + (vec2(h21(cell + 3.0), h21(cell + 8.0)) - 0.5) * 0.045, L, col, ld);
}

float lineAt(float ld, float lw) { float aa = 1.3 / gPx; return 1.0 - smoothstep(lw - aa, lw + aa, ld); }

// The wall at one spot, part-way from look A to look B. m is how far this tile
// has changed (0..1), all how far the things painted across many tiles have.
Surf scene(vec2 w, vec2 q, vec2 cell, float m, float all, float whirl, vec4 mA, vec4 mB) {
  Surf s;
  Look L = uB;
  L.base = mix(uA.base, uB.base, m);
  L.line = mix(uA.line, uB.line, m);
  L.ink = mix(uA.ink, uB.ink, m);
  L.ink2 = mix(uA.ink2, uB.ink2, m);
  L.raised = mix(uA.raised, uB.raised, m);
  L.lineW = mix(uA.lineW, uB.lineW, m);
  L.gloss = mix(uA.gloss, uB.gloss, m);
  float hv = h21(cell + 17.0);
  // a potter's hand is never quite square
  vec2 wob = (vec2(vnoise(w * 4.6 + 3.0), vnoise(w * 4.6 + 54.3)) - 0.5) * 0.034;
  vec2 qq = q + wob;

  vec3 col = L.base;
  float ld = 9.0;
  float ldOld = 9.0, old = 0.0; // reduced motion only: the last look's outlines, and how much of them is left

  // the rosette stays where it is through a change; it only grows, shrinks or takes new glaze
  float R = 2.0 * mix(uA.rosR, uB.rosR, all);
  float wet = mix(step(6.5, uA.pattern), step(6.5, uB.pattern), all);

  if (uCalm > 0.5 && m > 0.0 && m < 1.0) {
    // reduced motion: one look fades into the other, nothing moves
    vec3 was = L.base;
    Look A = uA; A.base = L.base;
    design(A, qq, cell, 0.0, was, ldOld);
    design(L, qq, cell, 0.0, col, ld);
    col = mix(was, col, m);
    old = 1.0 - m;
  } else {
    if (m < 1.0) {
      Look A = uA; A.base = L.base;
      gWorn = worn(smoothstep(0.0, 0.9, m));
      design(A, qq, cell, whirl - 1.1 * m * m, col, ld);
    }
    if (m > 0.0) {
      gWorn = worn(1.0 - smoothstep(0.05, 1.0, m));
      design(L, qq, cell, whirl + 1.1 * (1.0 - m) * (1.0 - m), col, ld);
    }
    gWorn = 0.0;
  }

  // the plaque: plain tiles under the lettering, with a painted frame. The rosette
  // goes over it, so the cover's one painted tile can shrink away in plain sight
  float plq = smoothstep(0.35, 0.65, max(min(mA.b, mB.b), max(mA.b * (1.0 - smoothstep(0.6, 1.0, m)), mB.b * smoothstep(0.0, 0.4, m))));
  col = mix(col, L.base, plq);
  ld = mix(ld, 9.0, plq);
  ldOld = mix(ldOld, 9.0, plq);

  if (R > 0.04) {
    float fill[11];
    for (int i = 0; i < 11; i++) fill[i] = uA.rosR < 0.01 ? uFillB[i] : (uB.rosR < 0.01 ? uFillA[i] : mix(uFillA[i], uFillB[i], all));
    rosette(w * 2.0 + wob, R, fill, mix(uA.rosGlow, uB.rosGlow, all), wet, col, ld);
  }
  if (max(uA.bar, uB.bar) > 0.5) {
    // the bar stays put too; it grows in and shrinks away whole
    float gone = uA.bar * uB.bar > 0.5 ? 0.0 : (uB.bar > 0.5 ? 1.0 - all : all);
    if (gone < 0.99) { bar(w + wob * 0.5, worn(gone), col, ld); gWorn = 0.0; }
  }

  // lettering: the old words are wiped off from the left and the new ones brushed on
  // behind them; whatever both have (the plaque's frame) never leaves
  float across = clamp(w.x / 3.0 + 0.5, 0.0, 1.0) * 0.35 + 0.12 * vnoise(w * 11.0);
  vec2 wipe = uCalm > 0.5 ? vec2(all) : smoothstep(0.0, 1.0, (uWave.z - vec2(0.0, 0.32) - across) / 0.22);
  vec2 ink = max(min(mA.rg, mB.rg), max(mA.rg * (1.0 - wipe.x), mB.rg * wipe.y));
  float lw = L.lineW * (0.82 + 0.4 * vnoise(w * 7.0 + 3.0));
  float line = mix(lineAt(ld, lw), lineAt(ldOld, lw), old);
  float tinted = smoothstep(0.03, 0.12, distance(col, L.base));
  float pooled = exp(-max(ld - lw, 0.0) / 0.085);

  // glaze goes on thick and thin: thin where the brush ran dry, deep where it pooled
  float thick = fbm(w * 3.1 + 9.0 + hv * 9.0);
  float streak = vnoise(vec2(w.x * 21.0 + hv * 40.0, w.y * 2.2));
  vec3 thin = mix(col, L.base, 0.30) * 1.06;
  vec3 deep = col * vec3(0.74, 0.76, 0.84);
  float t = clamp(0.42 + (thick - 0.5) * 1.3 + (streak - 0.5) * 0.35 + pooled * 0.42 * L.raised, 0.0, 1.0);
  vec3 glaze = mix(thin, deep, t);
  vec3 ground = L.base * (0.965 + 0.05 * thick) * mix(vec3(1.0), vec3(0.985, 0.99, 1.015), hv);
  vec3 alb = mix(ground, glaze, tinted);

  // outlines: a raised unglazed ridge, or a painted manganese line
  vec3 ridge = mix(L.line, L.line * 0.9, vnoise(w * 30.0));
  alb = mix(alb, ridge, line * mix(0.92, 1.0, L.raised));

  // lettering and frames painted over the glaze
  alb = mix(alb, L.ink * mix(1.12, 0.8, thick), ink.x * 0.96);
  alb = mix(alb, L.ink2 * mix(1.1, 0.84, thick), ink.y * 0.96);

  // every tile comes out of the kiln a slightly different white
  alb *= 0.972 + 0.045 * hv;

  s.alb = alb;
  // height: ridges stand proud, glaze sits in its pools, lettering is a thick enamel
  s.h = L.raised * line * 1.35 + tinted * (1.0 - pooled) * 0.35 * L.raised + (ink.x + ink.y) * 0.9 + (thick - 0.5) * 0.5;
  // glaze on the move is wet
  s.gloss = L.gloss * (1.0 + 1.2 * m * (1.0 - m));
  return s;
}

// The lettering painted on the wall at one spot (wall coords, in tiles).
vec4 mural(sampler2D tex, vec4 map, vec2 size, vec2 wp) {
  vec2 p = (map.xy + wp * map.z) / size;
  vec2 inside = step(vec2(0.0), p) * step(p, vec2(1.0));
  return textureLod(tex, vec2(p.x, 1.0 - p.y), 0.0) * (inside.x * inside.y * map.w);
}

void main() {
  vec2 frag = vec2(gl_FragCoord.x, uRes.y - gl_FragCoord.y);
  gPx = uTile * 0.5;

  // wet glaze: look up where this bit of glaze started out
  vec2 d = texture(uDisp, vUv).xy * uDispScale;
  vec2 pos = frag + vec2(d.x, -d.y);

  vec2 w = (pos - uOrigin) / uTile;
  vec2 cell = floor(w + 0.5);
  vec2 q = (w - cell) * 2.0;

  // the change spreads outward from where it began. How far along it is varies
  // smoothly, so shapes that cross from tile to tile stay whole
  float all = smoothstep(0.0, 1.0, uWave.z / (uCalm > 0.5 ? uMorphDur : 0.9));
  float lead = uCalm > 0.5 ? uWave.z : uWave.z - length(w - uWave.xy) / uWave.w;
  float m = clamp(lead / uMorphDur, 0.0, 1.0);

  // a design spins into place as it arrives, like a wheel coming to rest
  float since = max(uWave.z - length(cell - uWave.xy) / uWave.w - 0.4 * uMorphDur, 0.0);
  float whirl = uCalm < 0.5 ? 0.6 * exp(-2.8 * since) * sin(3.4 * since) : 0.0;
  // the wall is never quite still: every so often a tile's design gives a small
  // turn and settles again, each tile in its own time
  if (uCalm < 0.5) {
    float into = fract(uTime / IDLE_EVERY + h21(cell + 71.0)) * IDLE_EVERY;
    whirl += 0.5 * exp(-1.1 * into) * sin(2.3 * into);
  }

  // a tile being pressed sinks into the wall
  float pressed = (cell == uPress.xy) ? uPress.z : 0.0;
  vec2 qf = q * (1.0 + 0.07 * pressed);

  float e = max(abs(qf.x), abs(qf.y));
  vec2 wf = cell + qf * 0.5;
  vec4 mA = mural(uMurA, uMapA, uMurSizeA, wf);
  vec4 mB = mural(uMurB, uMapB, uMurSizeB, wf);

  Surf s = scene(wf, qf, cell, m, all, whirl, mA, mB);
  float grout = mix(uA.grout, uB.grout, m);

  // grout and the tile's rounded shoulder
  float tiled = step(0.01, grout);
  float gw = 0.02 * grout;
  float aa = 1.4 / gPx;
  float inTile = mix(1.0, 1.0 - smoothstep(1.0 - gw - aa, 1.0 - gw + aa, e), tiled);
  float shoulder = smoothstep(1.0 - gw - 0.05, 1.0 - gw, e) * grout;
  float h = s.h - shoulder * 0.9;

  // light: a soft key from the upper left, a tight glint, and a window that
  // each tile reflects a little differently because none of them sits quite flat
  float hpx = h * 1.7;
  vec2 g = vec2(dFdx(hpx), -dFdy(hpx));
  g = clamp(g, -1.6, 1.6);
  vec2 tilt = (vec2(h21(cell + 5.0), h21(cell + 13.0)) - 0.5) * 0.11 * tiled;
  vec2 wav = (vec2(vnoise(wf * 1.7 + 9.0), vnoise(wf * 1.7 + 40.0)) - 0.5) * 0.035;
  vec3 n = normalize(vec3(-g + tilt + wav, 1.0));
  vec3 Ld = normalize(vec3(-0.42, -0.58, 0.70));
  float diff = clamp(dot(n, Ld), 0.0, 1.0);
  vec3 hf = normalize(Ld + vec3(0.0, 0.0, 1.0));
  float spec = pow(clamp(dot(n, hf), 0.0, 1.0), 90.0);
  // a soft pane of window light; each tile's own lean catches a different piece of it
  vec3 nw = normalize(vec3(-g * 0.3 + tilt + wav, 1.0));
  vec2 r = nw.xy * 2.0 + (frag - 0.5 * uRes) / uRes.y * 0.42 - uLight;
  float win = (1.0 - smoothstep(0.02, 0.15, abs(r.x + 0.05))) * (1.0 - smoothstep(0.05, 0.20, abs(r.y)));

  // a long soft sheen that drifts across the whole wall
  float sheen = exp(-pow((dot(frag / uRes.y, vec2(0.55, 0.83)) - 0.55 - uLight.x * 3.0) / 0.22, 2.0));
  vec3 colr = s.alb * (0.655 + 0.42 * diff);
  colr += s.gloss * (spec * 0.5 + win * 0.085 + sheen * 0.04) * vec3(1.0, 0.985, 0.95);
  // contact shadow where the tile meets its grout
  colr *= 1.0 - 0.10 * shoulder;

  // grout
  vec3 gcol = uInk[7] * (0.9 + 0.2 * vnoise(frag * 0.35)) * (0.86 + 0.14 * vnoise(wf * 9.0));
  colr = mix(gcol, colr, inTile);

  colr *= 1.0 - 0.22 * pressed;

  // the kiln: everything goes to white heat, then comes back fired
  vec3 heat = mix(vec3(1.0, 0.56, 0.16), vec3(1.0, 0.97, 0.88), smoothstep(0.3, 1.0, uKiln));
  colr = mix(colr, heat, smoothstep(0.0, 1.0, uKiln) * 0.94);

  // a breath of grain so flat glaze never bands
  colr += (h21(frag + fract(uTime) * 61.0) - 0.5) * 0.012;
  outColor = vec4(colr, 1.0);
}`

// ---- The fluid that carries the wet glaze. Velocity and displacement are both
// kept in simulation cells, which are square on screen. ----

export const SIM_ADVECT = /* glsl */ `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 o;
uniform sampler2D uVel;
uniform sampler2D uSrc;
uniform vec2 uTexel;   // one velocity cell in uv
uniform float uDt;
uniform float uKeep;
uniform float uDisp;   // 1 when uSrc is the displacement field
void main() {
  vec2 v = texture(uVel, vUv).xy;
  vec2 back = vUv - v * uDt * uTexel;
  vec2 s = texture(uSrc, back).xy;
  if (uDisp > 0.5) s -= v * uDt;
  o = vec4(s * uKeep, 0.0, 1.0);
}`

export const SIM_FORCE = /* glsl */ `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 o;
uniform sampler2D uSrc;
uniform vec2 uAspect;  // uv to square space
uniform vec2 uPoint;
uniform vec2 uForce;   // cells per second to add at the centre
uniform float uRadius;
uniform float uKind;   // 0 push, 1 swirl about the point, 2 ring pushing outward
void main() {
  vec2 v = texture(uSrc, vUv).xy;
  vec2 d = (vUv - uPoint) * uAspect;
  float r = length(d);
  if (uKind < 0.5) {
    v += uForce * exp(-r * r / (uRadius * uRadius));
  } else if (uKind < 1.5) {
    float fall = exp(-r * r / (uRadius * uRadius)) * smoothstep(0.0, 0.03, r);
    v += vec2(-d.y, d.x) / max(r, 1e-4) * uForce.x * fall;
  } else {
    float ring = exp(-pow((r - uForce.y) / uRadius, 2.0));
    v += d / max(r, 1e-4) * uForce.x * ring;
  }
  o = vec4(v, 0.0, 1.0);
}`

export const SIM_DIVERGENCE = /* glsl */ `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 o;
uniform sampler2D uVel;
uniform vec2 uTexel;
void main() {
  float l = texture(uVel, vUv - vec2(uTexel.x, 0.0)).x;
  float r = texture(uVel, vUv + vec2(uTexel.x, 0.0)).x;
  float b = texture(uVel, vUv - vec2(0.0, uTexel.y)).y;
  float t = texture(uVel, vUv + vec2(0.0, uTexel.y)).y;
  o = vec4(0.5 * (r - l + t - b), 0.0, 0.0, 1.0);
}`

export const SIM_PRESSURE = /* glsl */ `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 o;
uniform sampler2D uP;
uniform sampler2D uDiv;
uniform vec2 uTexel;
uniform float uKeep;
void main() {
  float l = texture(uP, vUv - vec2(uTexel.x, 0.0)).x;
  float r = texture(uP, vUv + vec2(uTexel.x, 0.0)).x;
  float b = texture(uP, vUv - vec2(0.0, uTexel.y)).x;
  float t = texture(uP, vUv + vec2(0.0, uTexel.y)).x;
  float d = texture(uDiv, vUv).x;
  o = vec4((l + r + b + t) * uKeep * 0.25 - d * 0.25, 0.0, 0.0, 1.0); // uKeep < 1 on the first pass lets old pressure fade
}`

export const SIM_PROJECT = /* glsl */ `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 o;
uniform sampler2D uP;
uniform sampler2D uVel;
uniform vec2 uTexel;
void main() {
  float l = texture(uP, vUv - vec2(uTexel.x, 0.0)).x;
  float r = texture(uP, vUv + vec2(uTexel.x, 0.0)).x;
  float b = texture(uP, vUv - vec2(0.0, uTexel.y)).x;
  float t = texture(uP, vUv + vec2(0.0, uTexel.y)).x;
  vec2 v = texture(uVel, vUv).xy - 0.5 * vec2(r - l, t - b);
  // nothing flows through the edge of the wall
  vec2 edge = min(vUv, 1.0 - vUv) / uTexel;
  v *= smoothstep(0.0, 2.0, min(edge.x, edge.y));
  o = vec4(v, 0.0, 1.0);
}`
