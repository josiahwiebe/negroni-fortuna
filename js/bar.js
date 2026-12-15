// The bar, painted on the wall in glaze the way a bodega paints its still lifes
// on tile: one bottle at a time, a mixing glass and a tumbler, standing on a border course.
// This file holds their outlines (measured from the real bottles, in metres),
// the shader code that paints them (BAR_GLSL, which shaders.js puts into the
// wall's shader) and how they move through a pour (poseBar).

const TILE = 0.12 // metres
/** Metres to tiles. Drawn a little under life size, so a tipped bottle clears the rosette. */
const K = 0.85 / TILE
/** Wall y of the shelf line, in tiles below the rosette. */
export const SHELF = 3.5
/** Where things stand along the shelf, in tiles from the centre. */
const SPOT = { mix: 0.05, glass: -1.3, stand: 1.35, cap: 0.74 }
/** How far up the mixing glass a quarter-ounce comes, in tiles (far more than it would: it is a picture). */
const QUARTER = 0.076
/** Its thick base, in tiles. */
const MIX_FLOOR = 0.1
const MIX = { h: 0.155 * K, rim: 0.047 * K, profile: [[0.041, 0], [0.043, 0.004], [0.047, 0.155]] }
/** Everything on the shelf is drawn this much bigger, measured from the shelf line. */
export const ZOOM = 1.12
/** The tumbler: half its width, its height, where its floor is and how high the drink comes, in tiles. */
const CUP = { half: 0.335, h: 0.6, floor: 0.045, full: 0.4 }

// profile: the outline from the base up, [half-width, height]. label: [from, to, half-width].
// sleeve: the foil or band on the neck. cap: its own outline, and where on the bottle it sits.
// Colours are glazes, 0..1.
const BOTTLES = [
  {
    // Drumshanbo Gunpowder Irish Gin: squat ribbed blue glass, kraft label, wooden stopper
    height: 0.2023, fill: 0.1, liquid: true,
    profile: [[0.04, 0.0008], [0.0478, 0.01], [0.0478, 0.146], [0.0443, 0.1564], [0.032, 0.1665], [0.0145, 0.1715], [0.0139, 0.1953], [0.0169, 0.1988], [0.0145, 0.2023]],
    label: [0.0337, 0.1286, 0.0398], sleeve: [0.1755, 0.1945, 0.0148],
    cap: [[0.0092, -0.022], [0.0092, 0], [0.013, 0], [0.0162, 0.0167]], capAt: 0.2025, capHead: 0.0167,
    glass: [0.2, 0.41, 0.86], drink: [0.42, 0.6, 0.94], paper: [0.82, 0.65, 0.42], foil: [0.09, 0.13, 0.36], top: [0.74, 0.54, 0.32],
  },
  {
    // Campari: tall clear glass with a fluted foot, a third full, gold cap
    height: 0.305, fill: 0.087, liquid: true,
    profile: [[0.033, 0.0015], [0.036, 0.012], [0.036, 0.192], [0.031, 0.2047], [0.0163, 0.2263], [0.0127, 0.248], [0.0127, 0.305]],
    label: [0.1132, 0.1704, 0.034], sleeve: [0.2478, 0.2836, 0.0146],
    cap: [[0.0152, 0], [0.0152, 0.0259], [0.0146, 0.0269]], capAt: 0.2836, capHead: 0,
    glass: [0.9, 0.93, 0.9], drink: [0.74, 0.11, 0.1], paper: [0.17, 0.21, 0.4], foil: [0.82, 0.68, 0.38], top: [0.82, 0.68, 0.38],
  },
  {
    // Harveys Bristol Cream: glass so dark a blue it is nearly black, blue label and cap
    height: 0.296, fill: 0.232, liquid: false,
    profile: [[0.033, 0.0015], [0.0364, 0.012], [0.0364, 0.168], [0.0307, 0.189], [0.021, 0.21], [0.0156, 0.227], [0.0138, 0.239], [0.0138, 0.296]],
    label: [0.0156, 0.1359, 0.0346], sleeve: [0.239, 0.2777, 0.0157],
    cap: [[0.0157, 0], [0.0157, 0.0218], [0.015, 0.0228]], capAt: 0.2777, capHead: 0,
    glass: [0.07, 0.09, 0.25], drink: [0.07, 0.09, 0.25], paper: [0.13, 0.31, 0.8], foil: [0.11, 0.27, 0.74], top: [0.11, 0.27, 0.74],
  },
  {
    // St-Germain: a slender fluted bottle flaring up from its foot, bronze cap
    height: 0.254, fill: 0.214, liquid: true,
    profile: [[0.0245, 0.001], [0.0254, 0.012], [0.0219, 0.054], [0.0251, 0.098], [0.0299, 0.152], [0.0329, 0.192], [0.0304, 0.2007], [0.0235, 0.2155], [0.0165, 0.2205], [0.015, 0.224], [0.015, 0.254]],
    label: [0.112, 0.188, 0.0222], sleeve: null,
    cap: [[0.0163, 0], [0.0198, 0.039], [0.019, 0.0405]], capAt: 0.2195, capHead: 0,
    glass: [0.92, 0.93, 0.86], drink: [0.93, 0.8, 0.42], paper: [0.96, 0.93, 0.83], foil: [0.44, 0.36, 0.2], top: [0.44, 0.36, 0.2],
  },
]

// ---- the shader's copy of all that
const f = (v) => v.toFixed(4)
const outlines = [...BOTTLES.map((b) => b.profile), ...BOTTLES.map((b) => b.cap), MIX.profile]
const points = outlines.flat()
const firsts = outlines.map((_, i) => outlines.slice(0, i).reduce((n, o) => n + o.length, 0))
const list = (type, items) => `${type}[${items.length}](${items.join(', ')})`
const vec3s = (key) => list('vec3', BOTTLES.map((b) => `vec3(${b[key].map(f).join(', ')})`))

export const BAR_GLSL = /* glsl */ `
uniform vec3 uBot;        // the bottle: xy where its base is on the wall (tiles), z how far it is tipped (radians)
uniform float uBotLevel;  // wall y of the liquid's surface inside it
uniform vec3 uCap;        // its cap or stopper, placed the same way
uniform vec4 uStream;     // what is being poured: x, y of its top, y of its foot, half-width (0: nothing)
uniform float uStreamInk; // 0..3 an ingredient's glaze, 4 saline, 5 the finished drink
uniform float uKind;      // which bottle: 0 gin, 1 Campari, 2 sherry, 3 St-Germain
uniform float uBotGone;   // 0: the bottle is there .. 1: it has shrunk away
uniform vec3 uMix;        // the mixing glass, placed like the bottle
uniform vec3 uMixFill;    // x: wall y of the surface inside it, y: 0 in layers as poured .. 1 stirred together, z: how deep the stirring has drawn it down in the middle
uniform vec4 uSpoon;      // the bar spoon: x where its bowl is across the mixing glass, y where its top is, z how far it is lifted, w 0 there .. 1 not there
uniform float uMixGone;
uniform vec3 uCup;        // the tumbler, placed like the bottle
uniform vec2 uCupFill;    // x: wall y of the drink's surface on its axis, y: how the surface slopes
uniform vec3 uPal;        // the second tumbler, which comes to the toast
uniform vec2 uPalFill;
uniform vec2 uSprig;      // the rosemary: x how far above its place in the glass, y 0 there .. 1 not there
uniform vec3 uClink;      // where the glasses touch, and how long ago (0..1, 1 when it is over)

const vec2 OUTLINE[${points.length}] = ${list('vec2', points.map(([r, z]) => `vec2(${f(r * K)}, ${f(z * K)})`))};
const ivec2 RUN[${outlines.length}] = ${list('ivec2', outlines.map((o, i) => `ivec2(${firsts[i]}, ${o.length})`))}; // first point and how many: four bottles, four caps, the mixing glass
const float TALL[4] = ${list('float', BOTTLES.map((b) => f(b.height * K)))};
const vec3 LABEL[4] = ${list('vec3', BOTTLES.map((b) => `vec3(${f(((b.label[0] + b.label[1]) / 2) * K)}, ${f(((b.label[1] - b.label[0]) / 2) * K)}, ${f(b.label[2] * K)})`))}; // middle, half-height, half-width
const vec3 SLEEVE[4] = ${list('vec3', BOTTLES.map((b) => (b.sleeve ? `vec3(${f(((b.sleeve[0] + b.sleeve[1]) / 2) * K)}, ${f(((b.sleeve[1] - b.sleeve[0]) / 2) * K)}, ${f(b.sleeve[2] * K)})` : 'vec3(0.0)')))};
const vec3 GLASS_C[4] = ${vec3s('glass')};
const vec3 DRINK_C[4] = ${vec3s('drink')};
const vec3 PAPER_C[4] = ${vec3s('paper')};
const vec3 FOIL_C[4] = ${vec3s('foil')};
const vec3 TOP_C[4] = ${vec3s('top')};
const vec3 NEGRONI = vec3(0.80, 0.17, 0.08);
const float MIX_TALL = ${f(MIX.h)};

float sdBox(vec2 p, vec2 b) { vec2 d = abs(p) - b; return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0); }
float sdLine(vec2 p, vec2 a, vec2 b) { vec2 e = b - a, w = p - a; return length(w - e * clamp(dot(w, e) / dot(e, e), 0.0, 1.0)); }

// A point seen from something standing at at.xy and tipped over by at.z:
// x across from its axis, y up from its base.
vec2 standing(vec2 p, vec3 at) {
  vec2 d = p - at.xy;
  float c = cos(at.z), s = sin(at.z);
  return vec2(dot(d, vec2(c, -s)), dot(d, vec2(-s, -c)));
}

// Distance to an outline turned about its axis, which is what a bottle looks like from the side.
float sdOutline(vec2 p, int which) {
  ivec2 run = RUN[which];
  p.x = abs(p.x);
  vec2 a = vec2(0.0, OUTLINE[run.x].y);
  float d = 1e9, r = -1.0;
  for (int i = 0; i <= run.y; i++) {
    vec2 b = i < run.y ? OUTLINE[run.x + i] : vec2(0.0, a.y);
    vec2 e = b - a, w = p - a;
    vec2 n = w - e * clamp(dot(w, e) / max(dot(e, e), 1e-8), 0.0, 1.0);
    d = min(d, dot(n, n));
    if (i > 0 && i < run.y && p.y >= a.y && p.y < b.y) r = mix(a.x, b.x, (p.y - a.y) / max(b.y - a.y, 1e-6));
    a = b;
  }
  return sqrt(d) * (p.x < r ? -1.0 : 1.0);
}

void pouring(vec2 p, inout vec3 col, inout float ld) {
  if (uStream.w <= 0.0) return;
  int ink = int(uStreamInk + 0.5);
  float mid = 0.5 * (uStream.y + uStream.z);
  float sway = 0.012 * sin(p.y * 9.0 - uTime * 14.0) * smoothstep(0.0, 0.3, p.y - uStream.y);
  float d = sdBox(p - vec2(uStream.x + sway, mid), vec2(0.0, 0.5 * abs(uStream.z - uStream.y))) - uStream.w;
  lay(col, ld, d * ${f(2 * ZOOM)}, ink == 5 ? NEGRONI : uInk[ink]);
}

// The lower wall under the shelf: one plain design, the way a dado is tiled.
void tDado(vec2 q, float soak, Look L, inout vec3 col, inout float ld) {
  vec2 a = abs(q);
  lay(col, ld, (a.x + a.y - 0.9) * 0.7071, L.c1);
  lay(col, ld, (a.x + a.y - 0.56 * (1.0 - soak)) * 0.7071, L.base);
  lay(col, ld, length(a) - 0.13, L.c2);
  lay(col, ld, length(a - 1.0) - 0.2, L.c2);
}

const float ZOOM = ${f(ZOOM)};
const float Z2 = 2.0 * ZOOM; // lay() measures in half-tiles

// A tumbler: short and wide, its base curving under, one large clear cube of ice
// and a sprig of rosemary leaning on the rim. side: which way the sprig leans.
void tumbler(vec2 p, vec3 at, vec2 fill, float side, bool poured, inout vec3 col, inout float ld) {
  vec2 g = standing(p, at);
  g.x *= side;
  if (abs(g.x) > 0.75 || g.y < -0.1 || g.y > 2.2) return;
  float below = p.y - fill.x - fill.y * (p.x - at.x); // how deep under the drink's surface
  if (g.y < 0.8) {
    float dg = max(sdBox(g - vec2(0.0, 0.38), vec2(0.335, 0.38) - 0.15) - 0.15, g.y - 0.6);
    lay(col, ld, dg * Z2, mix(uInk[4], vec3(0.66, 0.78, 0.90), 0.38));
    lay(col, ld, max(max(dg + 0.04, 0.045 - g.y), -below) * Z2, NEGRONI);
  }
  if (poured) pouring(p, col, ld);
  if (g.y < 0.8) {
    vec2 ic = rot(0.12) * (g - vec2(0.015, 0.275));
    vec3 ice = mix(uInk[4], vec3(0.72, 0.85, 0.95), 0.6);
    lay(col, ld, (sdBox(ic, vec2(0.2) - 0.05) - 0.05) * Z2, mix(ice, mix(ice, NEGRONI, 0.6), smoothstep(-0.015, 0.015, below)));
    lay(col, ld, (sdLine(ic, vec2(-0.1, 0.11), vec2(-0.02, 0.13)) - 0.014) * Z2, uInk[4]);
  }
  if (uSprig.y > 0.99) return;
  float before = gWorn;
  gWorn = max(gWorn, 0.2 * uSprig.y);
  const float LEN = 0.86;
  vec2 up = normalize(vec2(0.17, 1.0)), o = g - vec2(0.245, 0.1 + uSprig.x);
  vec2 sp = vec2(dot(o, up), dot(o, vec2(up.y, -up.x))); // along the stem, across it
  lay(col, ld, (sdLine(sp, vec2(0.0), vec2(LEN, 0.0)) - 0.018) * Z2, vec3(0.33, 0.30, 0.15));
  // needles in pairs, shorter toward the tip
  float dn = sdLine(sp, vec2(LEN - 0.03, 0.0), vec2(LEN + 0.06, 0.0)) - 0.024;
  float near = floor((sp.x - 0.5) / 0.1);
  for (float k = near - 1.0; k <= near + 0.5; k++) {
    if (k < 0.0 || k > 3.0) continue;
    dn = min(dn, sdLine(vec2(sp.x - 0.5 - k * 0.1, abs(sp.y)), vec2(0.0), (0.16 - 0.018 * k) * vec2(0.6, 0.8)) - 0.024);
  }
  lay(col, ld, dn * Z2, vec3(0.17, 0.40, 0.20));
  gWorn = before;
}

// The clink: short gold strokes flying off the rims, and a few drops of the drink.
void clink(vec2 p, inout vec3 col, inout float ld) {
  float a = uClink.z;
  vec2 c = p - uClink.xy;
  if (a <= 0.0 || a >= 1.0 || dot(c, c) > 1.6) return;
  float out1 = 1.0 - (1.0 - a) * (1.0 - a);
  vec2 ray = pmod(c, 9.0, PI / 2.0);
  float r0 = 0.16 + 0.36 * out1;
  if (c.y < 0.12) lay(col, ld, (sdSegX(ray, r0, r0 + 0.26 * (1.0 - a)) - 0.05 * (1.0 - a * a)) * Z2, uInk[5]);
  for (float i = 0.0; i < 4.0; i++) {
    float side = i - 1.5;
    vec2 at = vec2(side * 0.36 * a, -(0.95 + 0.22 * mod(i, 2.0)) * a + 1.25 * a * a);
    lay(col, ld, (length(c - at) - 0.055 * (1.0 - a * a * a)) * Z2, NEGRONI);
  }
}

// The bar spoon, seen from the mixing glass: t is across and up from its base.
void spoon(vec2 t, inout vec3 col, inout float ld) {
  if (uSpoon.w > 0.99) return;
  float before = gWorn;
  gWorn = max(gWorn, 0.2 * uSpoon.w);
  vec2 foot = vec2(uSpoon.x, ${f(MIX_FLOOR + 0.08)} + uSpoon.z), top = vec2(uSpoon.y, MIX_TALL + 0.55 + uSpoon.z);
  lay(col, ld, (sdLine(t, foot, top) - 0.022) * Z2, uInk[5]);
  lay(col, ld, (length(t - top) - 0.052) * Z2, uInk[5]);
  gWorn = before;
}

// p is a point on the wall, in tiles; gone is how far the whole bar is worn away.
void bar(vec2 p, float gone, inout vec3 col, inout float ld) {
  gWorn = gone;
  // the shelf: a border course of cobalt and pearls, a line of ochre under it
  float fy = p.y - uJunc;
  if (fy > -0.05 && fy < 0.4) {
    lay(col, ld, (abs(fy - 0.1) - 0.1) * 2.0, uInk[0]);
    lay(col, ld, (length(vec2(mod(p.x, 0.25) - 0.125, fy - 0.1)) - 0.042) * 2.0, uInk[4]);
    lay(col, ld, (abs(fy - 0.27) - 0.028) * 2.0, uInk[5]);
  }

  // everything on the shelf is drawn a size up, measured from the shelf line
  p = vec2(p.x / ZOOM, uJunc + (p.y - uJunc) / ZOOM);
  bool intoCup = uStream.x < uCup.x + 0.6;
  tumbler(p, uPal, uPalFill, -1.0, false, col, ld);
  tumbler(p, uCup, uCupFill, 1.0, intoCup, col, ld);

  // the mixing glass: clear, with a thick base, each pour lying on the last
  vec2 t = standing(p, uMix);
  gWorn = max(gone, worn(uMixGone));
  if (uMixGone < 0.99 && abs(t.x) < 0.5 && t.y > -0.1 && t.y < MIX_TALL + 0.1) {
    float dt = sdOutline(t, 8);
    vec3 clear = mix(uInk[4], vec3(0.66, 0.78, 0.90), 0.38);
    lay(col, ld, dt * Z2, clear);
    float hollow = max(dt + 0.045, ${f(MIX_FLOOR)} - t.y);
    lay(col, ld, hollow * Z2, mix(uInk[4], clear, 0.3));
    // cut diamonds, as a change of tone
    if (hollow * Z2 + gWorn < -0.04) {
      vec2 cut = abs(fract(vec2(t.x + t.y, t.x - t.y) * 4.2) - 0.5);
      col = mix(col, clear, 0.5 * (1.0 - smoothstep(0.04, 0.09, min(cut.x, cut.y))));
    }
    spoon(t, col, ld); // what is under the surface gets painted over
    float sunk = uMixFill.z * (1.0 - 2.0 * smoothstep(0.0, 0.3, abs(t.x)));
    float wet = max(hollow, uMixFill.x + sunk - p.y);
    // stirring drags the layers up and down through each other until they are one
    float hq = (uMix.y - ${f(MIX_FLOOR)} - p.y) / ${f(QUARTER)} + 2.4 * smoothstep(0.0, 0.4, uMixFill.y) * sin(t.x * 8.0 - uWind * 1.5);
    vec3 layer = hq < 4.0 ? uInk[0] : (hq < 7.0 ? uInk[1] : (hq < 10.0 ? uInk[2] : uInk[3]));
    lay(col, ld, wet * Z2, mix(layer, NEGRONI, uMixFill.y));
    float fade = 0.12 * smoothstep(0.0, 0.35, uMixFill.y);
    if (fade < 0.12) {
      stroke(ld, max(abs(hq - 4.0) * ${f(QUARTER)}, wet) * Z2 + fade);
      stroke(ld, max(abs(hq - 7.0) * ${f(QUARTER)}, wet) * Z2 + fade);
      stroke(ld, max(abs(hq - 10.0) * ${f(QUARTER)}, wet) * Z2 + fade);
    }
  } else if (abs(t.x) < 0.6 && t.y > 0.0 && t.y < MIX_TALL + 1.6) spoon(t, col, ld);
  gWorn = gone;
  if (!intoCup) pouring(p, col, ld);
  clink(p, col, ld);

  if (uBotGone > 0.99) return;
  gWorn = max(gone, worn(uBotGone));
  int kind = int(uKind + 0.5);

  vec2 b = standing(p, uBot);
  float tall = TALL[kind];
  if (abs(b.x) < 0.5 && b.y > -0.1 && b.y < tall + 0.1) {
    float db = sdOutline(b, kind);
    vec3 glass = GLASS_C[kind];
    lay(col, ld, db * Z2, glass);
    if (kind != 2) lay(col, ld, max(max(db + 0.04, 0.055 - b.y), uBotLevel - p.y) * Z2, DRINK_C[kind]);
    // ribs and flutes are only a change of tone: glaze brushed on in stripes
    if (db * Z2 + gWorn < -0.04) {
      float ribs = kind == 0 ? 15.0 : (kind == 1 ? 13.0 : (kind == 3 ? 9.0 : 0.0));
      float upTo = kind == 0 ? 1.02 : (kind == 1 ? 0.52 : 1.38);
      float stripe = smoothstep(0.25, 0.4, abs(fract(b.x * ribs) - 0.5)) * step(0.06, b.y) * step(b.y, upTo);
      col = mix(col, mix(col, uInk[4], 0.3), stripe * step(0.5, ribs));
    }
    vec3 s = SLEEVE[kind];
    if (s.z > 0.0) lay(col, ld, (sdBox(b - vec2(0.0, s.x), s.zy - 0.01) - 0.01) * Z2, FOIL_C[kind]);

    // the label, and a few brush marks standing in for its lettering
    vec3 l = LABEL[kind];
    vec2 lb = b - vec2(0.0, l.x);
    float dl = max(sdBox(lb, l.zy - 0.02) - 0.02, db + 0.022);
    lay(col, ld, dl * Z2, PAPER_C[kind]);
    float in1 = dl + 0.03;
    vec3 navy = vec3(0.09, 0.13, 0.36);
    if (kind == 0) {
      lay(col, ld, max(length(lb - vec2(0.0, 0.12)) - 0.095, in1) * Z2, navy);
      lay(col, ld, max(sdBox(lb - vec2(0.0, -0.075), vec2(0.2, 0.028)), in1) * Z2, navy);
      lay(col, ld, max(sdBox(lb - vec2(0.0, -0.175), vec2(0.15, 0.02)), in1) * Z2, navy);
    } else if (kind == 1) {
      lay(col, ld, max(sdBox(lb - vec2(0.0, 0.03), vec2(l.z - 0.04, 0.062)), in1) * Z2, uInk[4]);
      lay(col, ld, max(sdBox(lb - vec2(0.0, -0.105), vec2(l.z - 0.07, 0.02)), in1) * Z2, uInk[1]);
    } else if (kind == 2) {
      stroke(ld, max(abs(sdBox(lb, l.zy - 0.05)), in1) * Z2);
      lay(col, ld, max((abs(lb.x) + abs(lb.y - 0.2) - 0.085) * 0.7071, in1) * Z2, uInk[4]);
      lay(col, ld, max(sdBox(lb - vec2(0.0, -0.02), vec2(0.165, 0.04)), in1) * Z2, uInk[4]);
      lay(col, ld, max(sdBox(lb - vec2(0.0, -0.16), vec2(0.11, 0.02)), in1) * Z2, uInk[5]);
    } else {
      lay(col, ld, max(length(lb - vec2(0.0, 0.125)) - 0.06, in1) * Z2, uInk[5]);
      lay(col, ld, max(sdBox(lb - vec2(0.0, -0.02), vec2(0.1, 0.026)), in1) * Z2, vec3(0.2, 0.17, 0.13));
      lay(col, ld, max(sdBox(lb - vec2(0.0, -0.13), vec2(0.07, 0.017)), in1) * Z2, uInk[5]);
    }
    // one long glint where the light catches the glass
    vec3 hi = kind == 0 ? vec3(-0.31, 0.12, 0.98) : (kind == 1 ? vec3(-0.17, 0.12, 0.7) : (kind == 2 ? vec3(-0.19, 1.04, 1.26) : vec3(0.0)));
    if (hi.z > 0.0) lay(col, ld, (sdLine(b, vec2(hi.x, hi.y), vec2(hi.x, hi.z)) - 0.013) * Z2, mix(glass, uInk[4], 0.75));
  }

  vec2 c = standing(p, uCap);
  if (abs(c.x) < 0.3 && abs(c.y) < 0.45) lay(col, ld, sdOutline(c, 4 + kind) * Z2, TOP_C[kind]);
}
`

// ---- liquid
// The inside of each vessel as a cloud of points [across, up]. Tip the vessel and
// the liquid is simply the lowest points, as many as there were to begin with:
// its surface stays level and no more or less of it shows than was poured.
function inside(profile, floor, top, wall) {
  const pts = []
  const step = 0.02
  for (let y = floor; y < top; y += step) {
    let r = 0
    for (let i = 1; i < profile.length; i++) {
      const [r0, z0] = profile[i - 1]
      const [r1, z1] = profile[i]
      if (y / K >= z0 && y / K <= z1) r = (r0 + ((r1 - r0) * (y / K - z0)) / Math.max(z1 - z0, 1e-6)) * K - wall
    }
    // scattered a little, so the surface glides instead of stepping from row to row
    for (let x = -r + step / 2; x < r; x += step) pts.push([x, y + step * ((pts.length * 0.618034) % 1)])
  }
  return pts
}
const BOTTLE_IN = BOTTLES.map((b) => inside(b.profile, 0.055, b.height * K - 0.02, 0.04))
const MIX_IN = inside(MIX.profile, MIX_FLOOR, MIX.h, 0.045)
const share = (pts, test) => pts.filter(test).length / pts.length
/** How much of each bottle is full before anything is poured, and of the mixing glass with everything in, 0..1. */
const BOTTLE_FULL = BOTTLES.map((b, i) => share(BOTTLE_IN[i], ([, y]) => y < b.fill * K))
const MIX_FULL = share(MIX_IN, ([, y]) => y < MIX_FLOOR + 11 * QUARTER)

const heights = (pts, [, y, angle]) => {
  const c = Math.cos(angle)
  const si = Math.sin(angle)
  return Float32Array.from(pts, ([x, up]) => y - x * si - up * c).sort()
}
/** Wall y of the surface when a vessel standing at `at` is `full` (0..1) of liquid. */
function surfaceIn(pts, at, full) {
  const ys = heights(pts, at)
  const n = (1 - full) * (ys.length - 1)
  if (full <= 0) return ys.at(-1) + 0.05
  const i = Math.floor(n)
  return ys[i] + (ys[Math.min(i + 1, ys.length - 1)] - ys[i]) * (n - i)
}

// ---- how it moves
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v))
const smooth = (v) => { v = clamp(v, 0, 1); return v * v * (3 - 2 * v) }
const lerp = (a, b, t) => a + (b - a) * t
const AWAY = [99, 99, 0]
/** Quarter-ounces in the mixing glass once each ingredient is in: gin, Campari, sherry, St-Germain. */
const POURED = [0, 4, 7, 10, 11]
/** Where the two tumblers stand once they have been clinked, from the centre. */
const APART = 0.6

/** How far through its pour a pour step is, `t` seconds after it opened. */
export const pourProgress = (t) => clamp((t - 1.7) / 1.3, 0, 1)
/** When the glasses touch at the toast, seconds after it opened. */
export const CLINK = 1.9

/** A bar with nothing happening on it, for the wall to draw from. */
export const makeBar = () => ({
  kind: 0, bot: [...AWAY], botGone: 1, botLevel: 99, cap: [...AWAY],
  stream: [0, 0, 0, 0], streamInk: 0,
  mix: [SPOT.mix, SHELF, 0], mixFill: [SHELF - MIX_FLOOR, 0, 0], mixGone: 0, spoon: [0.1, 0.14, 0, 1],
  cup: [SPOT.glass, SHELF, 0], cupFill: [SHELF - CUP.floor + 0.02, 0],
  pal: [...AWAY], palFill: [99, 0],
  sprig: [0, 1], clink: [0, 0, 1],
})

/** The drink's surface in a tumbler, `fill` tiles deep. */
const cupSurface = ([, y, angle], fill) => y - Math.cos(angle) * (CUP.floor + (fill > 0 ? fill : -0.02))

/**
 * Put everything where it is `t` seconds into a step. `step` is one of STEPS in
 * story.js: `pours` is the ingredient it adds, `poured` how many are in already.
 * `from` is how the bar stood when the step opened, or null if it was not there:
 * things ease from there into this step. `edge` is how far the side of the screen
 * is from the centre, in tiles. `stir` is how the stirring is going: `wind` how far round
 * (radians), `mixed` 0..1, `speed` in radians a second. `calm` skips the movement and shows how the step ends.
 */
export function poseBar(bar, step, t, { from = null, edge = 3, stir = { wind: 0, mixed: 0, speed: 0 }, calm = false } = {}) {
  const served = step.id === 'garnish' || step.id === 'toast'
  const done = step.id === 'strain' || served
  Object.assign(bar, makeBar())
  let quarters = POURED[step.poured]
  let cupDeep = served ? CUP.full : 0

  if (step.pours != null) {
    const b = BOTTLES[step.pours]
    const tall = b.height * K
    const p = calm ? 1 : pourProgress(t)
    const lift = calm ? 0 : smooth((t - 1.0) / 0.7) * (1 - smooth((t - 3.1) / 0.7))
    quarters += p * (POURED[step.pours + 1] - POURED[step.pours])
    bar.kind = step.pours
    bar.botGone = calm ? 0 : 1 - smooth((t - 0.2) / 0.45)

    // the bottle turns about its middle while that travels from the shelf to over the mixing glass
    const angle = lift * 2.2
    const ax = -Math.sin(angle)
    const ay = -Math.cos(angle)
    const tip = [SPOT.mix + 0.1, SHELF - MIX.h - 0.2] // where its mouth ends up
    const mid = [
      lerp(SPOT.stand, tip[0] + Math.sin(2.2) * tall / 2, lift),
      lerp(SHELF - tall / 2, tip[1] + Math.cos(2.2) * tall / 2, lift) - 0.3 * Math.sin(Math.PI * lift),
    ]
    const base = [mid[0] - (ax * tall) / 2, mid[1] - (ay * tall) / 2]
    const mouth = [mid[0] + (ax * tall) / 2, mid[1] + (ay * tall) / 2]
    bar.bot = [...base, angle]
    if (b.liquid) bar.botLevel = surfaceIn(BOTTLE_IN[step.pours], bar.bot, BOTTLE_FULL[step.pours] * (1 - 0.2 * p))
    if (lift > 0.97 && p > 0 && p < 1) {
      bar.stream = [mouth[0] + ax * 0.02, mouth[1], SHELF - MIX_FLOOR - quarters * QUARTER, 0.03 * Math.min(1, p * 8, (1 - p) * 8)]
      bar.streamInk = step.pours
    }

    // the cap comes off with a hop and waits on the shelf (a stopper is put down on its head)
    const off = calm ? 1 : smooth((t - 0.65) / 0.4)
    const flip = b.capHead > 0
    const rest = [SPOT.cap, SHELF - (flip ? b.capHead * K : 0), flip ? Math.PI : 0]
    const on = [base[0] + ax * b.capAt * K, base[1] + ay * b.capAt * K, angle]
    bar.cap = [lerp(on[0], rest[0], off), lerp(on[1], rest[1], off) - 0.45 * Math.sin(Math.PI * off), lerp(on[2], rest[2] - (flip ? 0 : Math.PI * 2), off)]
  }

  bar.mixFill = [SHELF - MIX_FLOOR - (served ? 0 : quarters) * QUARTER, done ? 1 : 0, 0]

  if (step.id === 'saline' && !calm) {
    // two drops, one after the other
    for (const at of [0.9, 1.65]) {
      const fall = (t - at) / 0.38
      if (fall > 0 && fall < 1) {
        const y = lerp(SHELF - MIX.h - 0.9, bar.mixFill[0] - 0.07, fall * fall)
        bar.stream = [SPOT.mix, y, y + 0.07, 0.024]
        bar.streamInk = 4
      }
    }
  }

  if (step.id === 'stir') {
    const spin = Math.min(1, Math.abs(stir.speed) / 4)
    bar.mixFill[1] = stir.mixed
    bar.mixFill[2] = 0.07 * spin
    // the bowl goes round the glass, the top only leans; from the side that is to and fro
    bar.spoon = [0.17 * Math.cos(stir.wind), 0.1 - 0.05 * Math.cos(stir.wind), calm ? 0 : 0.9 * (1 - smooth((t - 0.5) / 0.5)), calm ? 0 : 1 - smooth((t - 0.45) / 0.25)]
  }

  if (step.id === 'strain') {
    // carried over first, then tipped further and further: it pours whatever
    // would stand above the lip, so the glass empties exactly as it tilts
    const PEAK = 1.75
    const over = calm ? 0 : smooth((t - 0.6) / 0.8) * (1 - smooth((t - 3.5) / 0.8))
    const tilt = calm ? 0 : lerp(0.4 * smooth((t - 0.7) / 0.7), PEAK, smooth((t - 1.4) / 1.9)) * (1 - smooth((t - 3.5) / 0.75))
    const ax = -Math.sin(tilt)
    const ay = -Math.cos(tilt)
    // the corner of the rim it pours from goes to just above the glass
    const corner = [
      lerp(SPOT.mix - MIX.rim, SPOT.glass + 0.22, over),
      lerp(SHELF - MIX.h, SHELF - 1.02, over) - 0.25 * Math.sin(Math.PI * over),
    ]
    bar.mix = [corner[0] + MIX.rim * Math.cos(tilt) - MIX.h * ax, corner[1] - MIX.rim * Math.sin(tilt) - MIX.h * ay, tilt]
    const ys = heights(MIX_IN, bar.mix)
    const held = ys.filter((y) => y > corner[1] + 0.03).length / ys.length // what it can hold at this tilt
    const left = calm || t > 3.3 ? 0 : Math.min(MIX_FULL, held)
    bar.mixFill = [left > 0.002 ? surfaceIn(MIX_IN, bar.mix, left) : ys.at(-1) + 0.05, 1, 0]
    cupDeep = CUP.full * (1 - left / MIX_FULL)
    if (left < MIX_FULL && left > 0.002) {
      bar.stream = [corner[0] - 0.01, corner[1] - 0.01, SHELF - 0.05 - cupDeep, 0.034 * Math.min(1, (1 - left / MIX_FULL) * 12, (left / MIX_FULL) * 12)]
      bar.streamInk = 5
    }
  }

  if (served) {
    bar.mixGone = 1
    bar.sprig = [0, 0]
    bar.cup = [0, SHELF, 0]
  }
  if (step.id === 'garnish' && !calm) {
    // the glass takes the middle of the shelf, then the sprig drops in
    bar.cup[0] = from ? lerp(from.cup[0], 0, smooth((t - 0.3) / 0.8)) : 0
    const fall = clamp((t - 1.2) / 0.45, 0, 1)
    const bounce = t > 1.65 ? 0.07 * Math.exp(-7 * (t - 1.65)) * Math.abs(Math.sin(13 * (t - 1.65))) : 0
    bar.sprig = [0.85 * (1 - fall * fall) + bounce, 1 - smooth((t - 1.1) / 0.25)]
  }
  let slosh = 0
  if (step.id === 'toast') {
    // a second glass comes in from the side, both are raised, and they meet in the
    // middle. The clink sets off the kiln (see story.js), and as the new wall comes
    // out of the glow they are put down on it
    const lean = 0.22
    const after = t - CLINK
    const up = calm ? 0 : smooth((t - 0.65) / 0.55) * (1 - smooth((after - 1.45) / 0.8))
    const touch = CUP.half * Math.cos(lean) + CUP.h * Math.sin(lean) // half the distance between them, rims touching
    const swing = smooth((t - 1.25) / 0.25) * 0.14 // a little back first
    const hit = clamp((t - 1.52) / (CLINK - 1.52), 0, 1)
    const gap = after < 0 ? lerp(APART + swing, touch, hit * hit) : touch + 0.13 * (1 - Math.exp(-9 * after))
    const x = calm ? APART : lerp(APART, gap, up)
    const tilt = up * (after < 0 ? lean * smooth((t - 1.2) / 0.6) : lean * Math.exp(-3 * after))
    const y = SHELF - 0.62 * up
    const come = calm ? 1 : 1 - (1 - clamp((t - 0.1) / 0.9, 0, 1)) ** 3
    bar.cup = [x * (calm ? 1 : smooth(t / 0.7)), y, tilt]
    bar.pal = [lerp(-edge - 0.8, -x, come), y, -tilt]
    bar.clink = [0, y - CUP.h * Math.cos(lean), calm || after < 0 ? 1 : clamp(after / 0.75, 0, 1)]
    if (after > 0 && !calm) slosh = 0.34 * Math.exp(-2.1 * after) * Math.sin(11 * after)
    else if (!calm) slosh = -0.12 * Math.sin(Math.PI * clamp((t - 0.1) / 1.1, 0, 1))
  }

  bar.cupFill = [cupSurface(bar.cup, cupDeep), slosh]
  bar.palFill = [cupSurface(bar.pal, cupDeep), t > CLINK ? -slosh : slosh]

  // ease out of however the last step left things
  if (from && !calm && t < 0.6) {
    const k = smooth(t / 0.5)
    for (const key of ['mix', 'mixFill', 'spoon', 'cup', 'cupFill', 'sprig']) bar[key] = bar[key].map((v, i) => lerp(from[key][i], v, k))
    if (done) bar.mixFill[1] = 1
    bar.mixGone = lerp(from.mixGone, bar.mixGone, k)
    // the last bottle shrinks away where it stands before this one grows
    if (from.botGone < 1 && t < 0.2) Object.assign(bar, { kind: from.kind, bot: from.bot, cap: from.cap, botLevel: from.botLevel, botGone: lerp(from.botGone, 1, smooth(t / 0.2)) })
  }
}
