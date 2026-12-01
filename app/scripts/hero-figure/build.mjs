// Landing hero figure: a slice-reading rig on a bench, drawn with the anatomy kit (scripts/hero-figure/kit, copied
// from the anatomy skill). Writes public/landing/home/hero-figure.svg (static art, moving parts in data-item groups)
// and src/landing/home/heroFigure.json (the numbers the live component needs). Run: node app/scripts/hero-figure/build.mjs
//
// The object: a back tower with a ruled rail carries a scanner ring on a cantilever arm. Thirteen film plates clamp to
// two guide rods on a round pedestal; each shows a real SOOP sub-47 DWI slice (every other of 26, slices.py). On scroll
// the plates spread along the rods, the ring sweeps up through them with its scan sheet, plate 16 slides out onto the
// light box, Skanda V1's recorded box (measured from the recorded read) draws on, and a report card feeds out of the
// printer. Painter's order: the static back parts first, then every horizontal part sorted by height at run time
// (for horizontal parts that overlap on screen, the higher one is the nearer along the ray).
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import * as k from "./kit/iso-kit.mjs";
import * as G from "./kit/lathe.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const APP = join(HERE, "..", "..");
const SL = JSON.parse(readFileSync(join(HERE, "slices.json"), "utf8"));

const W = 680, H = 760, AZ = 38;

// ---------------------------------------------------------------- world plan (units ≈ 1 px of the object)
const BASE = { x: -104, y: -104, w: 276, d: 256, r: 10 };
const BASE_H = 12, FOOT_H = 5;
const PED = { c: [0, 0], r: 48, h: 10 };
const ROD_R = 1.8;
const RODS = [[-40, -20], [-20, -40]];
const ROD_TOP = 160;
const PLATE = { x: -33, y: -33, w: 66, d: 66, r: 2.5 };
const PT = 1.6; // plate thickness
const WIN = k.insetPlan(PLATE, 4);
const N = SL.slices.length; // 13
const Z0 = PED.h + 2; // first plate's underside
const GAP_REST = 2.4, GAP_OPEN = 11;
const RING = { rIn: 52, rOut: 62, h: 8, home: 1.5 };
const RING_PARK = Z0 + (N - 1) * GAP_OPEN + 8;
const TOWER = { x: -75, y: -75, w: 22, d: 22, r: 2 };
const TOWER_TOP = 182;
const RAIL = { x: TOWER.x + TOWER.w, y: -70, w: 2.4, d: 12, r: 0.6 };
const LIGHT = { x: 84, y: -26, w: 74, d: 74, r: 4 };
const LIGHT_TOP = 27;
const LIGHT_C = [LIGHT.x + LIGHT.w / 2, LIGHT.y + LIGHT.d / 2];
const PRINTER = { x: -84, y: 90, w: 76, d: 46, r: 4 };
const PRINTER_TOP = 24;
const FACE_Y = PRINTER.y + PRINTER.d; // printer front face
const CARD = { x: PRINTER.x + 12, y: FACE_Y - 44, w: 52, d: 44, r: 1.4 };
const CARD_Z = 11, CARD_OUT = 38;
const BOX_SLICE = SL.slices.indexOf(SL.boxSlice);

const P = k.fitProjection(
  [...k.boxCorners(BASE, -BASE_H - FOOT_H, 0), ...k.boxCorners(TOWER, 0, TOWER_TOP + 9), ...k.boxCorners(LIGHT, 0, LIGHT_TOP + 4),
    [CARD.x, CARD.y + CARD.d + CARD_OUT, CARD_Z], [RING.rOut, 0, RING_PARK + RING.h], [-RING.rOut, 0, RING_PARK + RING.h], [0, RING.rOut, RING.home]],
  W, H, { pad: 22, azimuth: AZ },
);
const at = (p) => k.iso(p, P);
const S = (paths, style) => k.solidSvg(paths, style);
const L = (d, style) => k.lineSvg(d, style);
const D = (pts, style) => k.dotsSvg(pts, style);
const f = (n) => Math.round(n * 10) / 10;
const poly = (pts, close = true) => "M" + pts.map(([x, y]) => `${f(x)} ${f(y)}`).join("L") + (close ? "Z" : "");
const depth = (p) => k.depthOf(p, P);
const byDepth = (pts) => [...pts].sort((a, b) => depth([a[0], a[1], a[2] ?? 0]) - depth([b[0], b[1], b[2] ?? 0]));
const o = at([0, 0, 0]);
const basis = [[1, 0, 0], [0, 1, 0], [0, 0, 1]].map((v) => { const p = at(v); return [p[0] - o[0], p[1] - o[1]]; });
const AZR = (AZ * Math.PI) / 180;

// ---------------------------------------------------------------- base
function base() {
  const out = [`<path class="iso-halo" d="${k.haloOf(BASE, -BASE_H - FOOT_H, BASE_H, P)}"/>`];
  for (const [x, y] of byDepth(k.corners(BASE, 24))) {
    out.push(S(k.cylinder(x, y, 8, -BASE_H - FOOT_H, 1.8, P, 28), { tone: "lo" }));
    out.push(S(k.cylinder(x, y, 6.2, -BASE_H - FOOT_H + 1.8, FOOT_H - 1.8, P, 28), { tone: "mid" }));
  }
  out.push(S(k.slabOf(BASE, -BASE_H, BASE_H, P, 8, 1.6), { tone: "mid", inner: L(k.sideSeam(BASE, -5, P, 8), { tone: "faint" }) }));
  out.push(L(k.planOutline(k.insetPlan(BASE, 6), 0, P), { tone: "lo" }));
  const screws = k.corners(BASE, 11);
  out.push(L(screws.map(([x, y]) => k.ring(x, y, 2.3, 0, P, 16)).join(""), { tone: "lo" }), D(screws.map(([x, y]) => at([x, y, 0])), { size: 0.5 }));
  // ruler strip along the front edge, ticks hanging from its back edge
  const strip = { x: 4, y: BASE.y + BASE.d - 16, w: 150, d: 7, r: 1 };
  out.push(S(k.slabOf(strip, 0, 0.6, P, 3), { tone: "lo", crease: "none" }));
  const t = k.topTicks(strip.x + 4, strip.x + strip.w - 4, 5, 5, strip.y + 0.6, 0.6, [2.2, 3.8], P);
  out.push(L(t.minor, { tone: "lo" }), L(t.major, { tone: "mid" }));
  out.push(D([at([strip.x + 2, strip.y + 3.5, 0.6]), at([strip.x + strip.w - 2, strip.y + 3.5, 0.6])], { size: 0.45 }));
  // label plate with one engraved word and three rule lines
  const label = { x: 112, y: 92, w: 48, d: 26, r: 1.6 };
  out.push(S(k.slabOf(label, 0, 0.8, P, 4, 0.3), { tone: "lo" }));
  out.push(L(k.planOutline(k.insetPlan(label, 1.6), 0.8, P, 4), { tone: "faint" }));
  out.push(k.faceTextSvg(k.topMatrix([label.x + 5, label.y + 8], 0.8, P, "x"), "RADGENIS · RG-1", { size: 3.1, tone: "mid" }));
  [[label.x + 5, label.x + 40], [label.x + 5, label.x + 32], [label.x + 5, label.x + 24]].forEach(([a, b], i) =>
    out.push(L(k.lineOnTop([a, label.y + 13 + i * 3.6], [b, label.y + 13 + i * 3.6], 0.8, P), { tone: "lo", free: true })));
  out.push(D([at([label.x + label.w - 3.5, label.y + 3.5, 0.8]), at([label.x + label.w - 3.5, label.y + label.d - 3.5, 0.8])], { size: 0.45 }));
  return out.join("");
}

// ---------------------------------------------------------------- tower, rail and rule
function tower() {
  const out = [];
  const flange = k.insetPlan(TOWER, -6);
  out.push(S(k.slabOf(flange, 0, 5, P, 4, 0.6), { tone: "mid" }));
  out.push(D(k.corners(flange, 3.2).map(([x, y]) => at([x, y, 5])), { size: 0.5 }));
  const seams = [48, 96, 144].map((z) => k.sideSeam(TOWER, z, P, 4)).join("");
  out.push(S(k.slabOf(TOWER, 5, TOWER_TOP - 5, P, 4, 0.6), { tone: "mid", inner: L(seams, { tone: "faint" }) }));
  // rail on the +x face, with a height rule: ticks grow from the rail's front edge
  out.push(S(k.slabOf(RAIL, 8, TOWER_TOP - 16, P, 2, 0.3), { tone: "lo" }));
  const minor = [], major = [];
  for (let z = 12, i = 0; z <= TOWER_TOP - 12; z += 5, i++) {
    const big = i % 5 === 0, y0 = RAIL.y + RAIL.d, x = RAIL.x + RAIL.w;
    (big ? major : minor).push(k.segment([TOWER.x + TOWER.w, y0 - 0.2, z], [TOWER.x + TOWER.w, y0 + (big ? 3.6 : 2), z], P));
  }
  out.push(L(minor.join(""), { tone: "lo" }), L(major.join(""), { tone: "mid" }));
  // top cap with a crank
  const cap = k.insetPlan(TOWER, -2);
  out.push(S(k.slabOf(cap, TOWER_TOP, 5, P, 4, 0.6), { tone: "mid" }));
  out.push(D(k.corners(cap, 2.6).map(([x, y]) => at([x, y, TOWER_TOP + 5])), { size: 0.45 }));
  const cx = TOWER.x + TOWER.w / 2, cy = TOWER.y + TOWER.d / 2;
  out.push(S(k.cylinder(cx, cy, 6, TOWER_TOP + 5, 3, P, 32), { tone: "mid" }));
  out.push(L(k.knurl(cx, cy, 6, TOWER_TOP + 5, TOWER_TOP + 8, 34, P), { tone: "lo" }));
  out.push(L(k.lineOnTop([cx - 2, cy], [cx + 5, cy], TOWER_TOP + 8, P), { tone: "hi" }), D([at([cx, cy, TOWER_TOP + 8])], { size: 0.5, tone: "hi" }));
  return out.join("");
}

// ---------------------------------------------------------------- pedestal, rods, yoke
function pedestal() {
  const out = [`<path class="iso-halo" d="${k.haloOf({ x: -PED.r, y: -PED.r, w: PED.r * 2, d: PED.r * 2, r: PED.r }, 0, 0.1, P)}" style="filter:blur(3px)"/>`];
  out.push(S(k.cylinder(0, 0, PED.r, 0, PED.h, P, 96, 0.8), { tone: "mid", inner: L(k.sideArc(0, 0, PED.r, 4, P, 64), { tone: "faint" }) }));
  out.push(L(k.ring(0, 0, PED.r - 4, PED.h, P, 96), { tone: "lo" }));
  const bolts = Array.from({ length: 8 }, (_, i) => { const a = (i / 8) * Math.PI * 2 + 0.2; return [Math.cos(a) * (PED.r - 7.5), Math.sin(a) * (PED.r - 7.5)]; });
  out.push(L(bolts.map(([x, y]) => k.ring(x, y, 1.6, PED.h, P, 12)).join(""), { tone: "lo" }), D(bolts.map(([x, y]) => at([x, y, PED.h])), { size: 0.45 }));
  for (const [x, y] of RODS) out.push(S(k.cylinder(x, y, 3.4, PED.h, 2.4, P, 24, 0.3), { tone: "mid" }));
  return out.join("");
}
function rods() {
  return RODS.map(([x, y]) => S(k.cylinder(x, y, ROD_R, PED.h + 2.4, ROD_TOP - PED.h - 2.4, P, 20), { tone: "hi", crease: "none" })).join("");
}
function yoke() {
  const [a, b] = RODS, ux = (b[0] - a[0]), uy = (b[1] - a[1]), len = Math.hypot(ux, uy), dx = ux / len, dy = uy / len, nx = -dy, ny = dx;
  const ext = 6, half = 4.6;
  const ringPts = [[a[0] - dx * ext + nx * half, a[1] - dy * ext + ny * half], [b[0] + dx * ext + nx * half, b[1] + dy * ext + ny * half],
    [b[0] + dx * ext - nx * half, b[1] + dy * ext - ny * half], [a[0] - dx * ext - nx * half, a[1] - dy * ext - ny * half]];
  const out = [S(k.extrude(ringPts, ROD_TOP, 6, P, { bevel: 0.5 }), { tone: "mid" })];
  for (const [x, y] of byDepth(RODS)) {
    out.push(S(k.cylinder(x, y, 3.2, ROD_TOP + 6, 3.6, P, 24), { tone: "mid" }));
    out.push(L(k.knurl(x, y, 3.2, ROD_TOP + 6, ROD_TOP + 9.6, 22, P), { tone: "lo" }));
    out.push(D([at([x, y, ROD_TOP + 9.6])], { size: 0.5, tone: "hi" }));
  }
  const mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  out.push(D([at([mid[0], mid[1], ROD_TOP + 6])], { size: 0.45 }));
  return out.join("");
}

// ---------------------------------------------------------------- plates (built at z = 0, moved by the live code)
const slab = (plan, z, h, steps, bevel) => k.slabOf(plan, z, h, P, steps, bevel);
function plate(i) {
  const n = SL.slices[i];
  const out = [];
  // clamp tabs from the plate's back edges to the rods' front faces
  const tabs = [{ x: RODS[0][0] + ROD_R - 0.2, y: RODS[0][1] - 3, w: PLATE.x - RODS[0][0] - ROD_R + 0.4, d: 6, r: 0.8 },
    { x: RODS[1][0] - 3, y: RODS[1][1] + ROD_R - 0.2, w: 6, d: PLATE.y - RODS[1][1] - ROD_R + 0.4, r: 0.8 }];
  for (const t of tabs) out.push(S(slab(t, 0.1, PT - 0.2, 2, 0.2), { tone: "mid" }));
  out.push(S(slab(PLATE, 0, PT, 3, 0.4), { tone: "mid" }));
  // film window: the slice, laid on the top face with an affine map (an isometric projection is affine)
  const z = PT;
  const p0 = at([WIN.x, WIN.y, z]), px = at([WIN.x + WIN.w, WIN.y, z]), py = at([WIN.x, WIN.y + WIN.d, z]);
  const m = [px[0] - p0[0], px[1] - p0[1], py[0] - p0[0], py[1] - p0[1], p0[0], p0[1]].map(f);
  const clip = `rgp${n}`;
  out.push(`<clipPath id="${clip}"><path d="${k.planOutline(WIN, z, P, 3)}"/></clipPath>`);
  // the clip sits on a wrapper: on the transformed element itself it would be read in the image's unit square
  out.push(`<g clip-path="url(#${clip})"><rect class="rg-film" x="0" y="0" width="1" height="1" transform="matrix(${m.join(" ")})"/>`);
  out.push(`<image href="/landing/home/slices/dwi-${String(n).padStart(2, "0")}.webp" x="0" y="0" width="1" height="1" preserveAspectRatio="none" transform="matrix(${m.join(" ")})"/></g>`);
  out.push(L(k.planOutline(WIN, z, P, 3), { tone: "lo" }));
  out.push(D(k.corners(PLATE, 2).map(([x, y]) => at([x, y, z])), { size: 0.42 }));
  out.push(D(tabs.map((t) => at([t.x + t.w / 2, t.y + t.d / 2, PT - 0.1])), { size: 0.38, tone: "lo" }));
  // the scan sheet lights a plate's rim as it passes
  out.push(`<path class="rg-hot" d="${k.planOutline(PLATE, z, P, 3)}"/>`);
  if (i === BOX_SLICE) {
    const [u0, v0, u1, v1] = SL.box;
    const q = (u, v) => [WIN.x + u * WIN.w, WIN.y + v * WIN.d];
    const box = [q(u0, v0), q(u1, v0), q(u1, v1), q(u0, v1)].map(([x, y]) => at([x, y, z + 0.05]));
    out.push(`<path class="rg-box-tint" d="${poly(box)}"/>`);
    out.push(`<path class="rg-box" pathLength="1" d="${poly(box)}"/>`);
    const corner = box[0];
    out.push(`<circle class="rg-box-dot" cx="${f(corner[0])}" cy="${f(corner[1])}" r="1.3"/>`);
  }
  return out.join("");
}

// ---------------------------------------------------------------- scanner ring, split into back and front halves
function arc(r, z, from, to, steps = 96) {
  return Array.from({ length: steps + 1 }, (_, j) => { const t = from + ((to - from) * j) / steps; return at([Math.cos(t) * r, Math.sin(t) * r, z]); });
}
function ringHalf(side) {
  const { rIn, rOut, h } = RING;
  const out = [];
  if (side === "back") {
    const a0 = AZR + Math.PI / 2, a1 = AZR + (3 * Math.PI) / 2;
    const outTop = arc(rOut, h, a0, a1), inTop = arc(rIn, h, a0, a1), inBot = arc(rIn, 0, a0, a1);
    out.push(`<g class="iso-solid"><path class="iso-fill" d="${poly([...outTop, ...inBot.slice().reverse()])}"/>`);
    out.push(`<path class="iso-shade" data-shade="2" d="${poly([...inTop, ...inBot.slice().reverse()])}"/>`);
    out.push(`<path class="iso-top" d="${poly([...outTop, ...inTop.slice().reverse()])}"/>`);
    out.push(L(poly(arc(rIn + 5, h, a0, a1, 64), false), { tone: "faint" }));
    out.push(L(poly(inBot, false), { tone: "lo" }), L(poly(inTop, false), { tone: "mid" }), L(poly(outTop, false), { tone: "hi" }), "</g>");
  } else {
    const a0 = AZR - Math.PI / 2, a1 = AZR + Math.PI / 2;
    const outTop = arc(rOut, h, a0, a1), outBot = arc(rOut, 0, a0, a1), inTop = arc(rIn, h, a0, a1);
    out.push(`<g class="iso-solid"><path class="iso-fill" d="${poly([...inTop, ...outBot.slice().reverse()])}"/>`);
    out.push(`<path class="iso-shade" data-shade="3" d="${poly([...outTop, ...outBot.slice().reverse()])}"/>`);
    out.push(`<path class="iso-top" d="${poly([...outTop, ...inTop.slice().reverse()])}"/>`);
    out.push(L(poly(arc(rOut, h - 3, a0, a1, 64), false), { tone: "faint" }), L(poly(arc(rIn + 5, h, a0, a1, 64), false), { tone: "faint" }));
    const ends = [a0, a1].map((t) => `M${f(at([Math.cos(t) * rOut, Math.sin(t) * rOut, h])[0])} ${f(at([Math.cos(t) * rOut, Math.sin(t) * rOut, h])[1])}L${f(at([Math.cos(t) * rOut, Math.sin(t) * rOut, 0])[0])} ${f(at([Math.cos(t) * rOut, Math.sin(t) * rOut, 0])[1])}`).join("");
    out.push(L(poly(outTop, false), { tone: "lo" }), L(poly(inTop, false), { tone: "hi" }), L(poly(outBot, false) + ends, { tone: "hi" }), "</g>");
  }
  // detector caps round the top, each half carrying its own (sorted far to near)
  const caps = Array.from({ length: 28 }, (_, i) => (i / 28) * Math.PI * 2 + 0.06)
    .filter((t) => (Math.cos(t - AZR) < 0) === (side === "back"))
    .map((t) => [Math.cos(t) * ((rIn + rOut) / 2), Math.sin(t) * ((rIn + rOut) / 2)]);
  for (const [x, y] of byDepth(caps)) out.push(S(k.cylinder(x, y, 2.1, h, 1.6, P, 16), { tone: "mid", crease: "lo" }));
  return out.join("");
}
function sheet() {
  const pts = arc(RING.rIn - 0.3, RING.h / 2, 0, Math.PI * 2, 120).slice(0, -1);
  return `<path class="rg-sheet" d="${poly(pts)}"/><path class="rg-sheet-edge" d="${poly(pts)}"/>`;
}
function carriage() {
  // block on the rail, lock knob, and the arm that rests on the ring's back top face
  const out = [];
  const block = { x: RAIL.x + RAIL.w, y: RAIL.y - 2, w: 7, d: 16, r: 1.4 };
  out.push(S(slab(block, -2, 14, 3, 0.5), { tone: "mid" }));
  out.push(D([at([block.x + block.w, block.y + 3, 10]), at([block.x + block.w, block.y + block.d - 3, 10])].concat([at([block.x + 3.5, block.y + 3, 12]), at([block.x + 3.5, block.y + block.d - 3, 12])]), { size: 0.45 }));
  const F = G.frameAlong([block.x + block.w, block.y + block.d / 2, 4], [1, 0, 0]);
  out.push(S(G.disc(0, 1.6, 3.2, F, P), { tone: "mid" }));
  out.push(S(G.disc(1.6, 5.2, 2.6, F, P), { tone: "mid", inner: k.fadedSvg(G.ribsOf(F, 1.6, 5.2, 2.6, 22, P, { fade: [0.1, 0.55] }), { tone: "lo" }) }));
  // the arm runs onto the ring's top face (y = -58 lies on the annulus for |x| < 21.9) and ends in a bolted pad
  const arm = { x: block.x + block.w - 0.2, y: -61, w: -4 - (block.x + block.w), d: 6, r: 1 };
  const pad = { x: -15, y: -62, w: 13, d: 8, r: 1.2 };
  out.push(S(slab(pad, RING.h, 1.2, 3, 0.3), { tone: "lo" }));
  out.push(S(slab(arm, RING.h + 1.2, 2.8, 3, 0.4), { tone: "mid" }));
  out.push(D([at([arm.x + 4, -58, RING.h + 4]), at([-12, -58, RING.h + 4]), at([-6.5, -58, RING.h + 4])], { size: 0.45 }));
  return out.join("");
}

// ---------------------------------------------------------------- light box and printer
function lightBox() {
  const out = [`<path class="iso-halo" d="${k.haloOf(LIGHT, 0, 0.1, P)}" style="filter:blur(3px)"/>`];
  for (const [x, y] of byDepth(k.corners(LIGHT, 7))) out.push(S(k.cylinder(x, y, 3.4, 0, 3.4, P, 20), { tone: "lo" }));
  out.push(S(slab(LIGHT, 3.4, LIGHT_TOP - 3.4 - 1.2, 6, 0.6), { tone: "mid", inner: L(k.sideSeam(LIGHT, 9, P, 6), { tone: "faint" }) }));
  const panel = k.insetPlan(LIGHT, 3.2);
  out.push(S(slab(panel, LIGHT_TOP - 1.2, 1.2, 4, 0.3), { tone: "hi", lit: true, className: "rg-light" }));
  out.push(D(k.corners(LIGHT, 1.8).map(([x, y]) => at([x, y, LIGHT_TOP - 1.2])), { size: 0.45 }));
  // switch on the +y face: a boss and a rocker
  const sw = { x: LIGHT.x + LIGHT.w - 18, y: LIGHT.y + LIGHT.d, w: 10, d: 2, r: 0.8 };
  out.push(S(slab(sw, 12, 6, 2, 0.2), { tone: "lo" }));
  out.push(S(slab({ x: sw.x + 2, y: sw.y + 2, w: 6, d: 1.2, r: 0.5 }, 13, 4, 2), { tone: "hi", crease: "lo" }));
  out.push(`<circle class="rg-led" cx="${f(at([sw.x - 4, sw.y + 2, 15])[0])}" cy="${f(at([sw.x - 4, sw.y + 2, 15])[1])}" r="1.1"/>`);
  return out.join("");
}
function printer() {
  const out = [`<path class="iso-halo" d="${k.haloOf(PRINTER, 0, 0.1, P)}" style="filter:blur(3px)"/>`];
  for (const [x, y] of byDepth(k.corners(PRINTER, 6))) out.push(S(k.cylinder(x, y, 2.6, 0, 2, P, 16), { tone: "lo" }));
  out.push(S(slab(PRINTER, 2, PRINTER_TOP - 2, 6, 0.6), { tone: "mid", inner: L(k.sideSeam(PRINTER, 17, P, 6), { tone: "faint" }) }));
  // feed slot on the front face: a dark recess
  const sx0 = CARD.x - 3, sx1 = CARD.x + CARD.w + 3, z0 = CARD_Z - 1.2, z1 = CARD_Z + 2;
  const slot = [[sx0, FACE_Y, z0], [sx1, FACE_Y, z0], [sx1, FACE_Y, z1], [sx0, FACE_Y, z1]].map(at);
  out.push(`<path class="rg-slot" d="${poly(slot)}"/>`, L(poly(slot), { tone: "lo" }));
  // top: lid outline, rule lines, a feed knob and a status lamp
  const lid = k.insetPlan(PRINTER, 4);
  out.push(L(k.planOutline(lid, PRINTER_TOP, P, 4), { tone: "faint" }));
  [[0, 30], [0, 22]].forEach(([a, b], i) => out.push(L(k.lineOnTop([lid.x + 5 + a, lid.y + 8 + i * 4], [lid.x + 5 + b, lid.y + 8 + i * 4], PRINTER_TOP, P), { tone: "lo", free: true })));
  const kx = PRINTER.x + PRINTER.w - 13, ky = PRINTER.y + 12;
  out.push(S(k.cylinder(kx, ky, 5, PRINTER_TOP, 3.4, P, 28), { tone: "mid" }), L(k.knurl(kx, ky, 5, PRINTER_TOP, PRINTER_TOP + 3.4, 30, P), { tone: "lo" }));
  out.push(L(k.lineOnTop([kx, ky], [kx + 3.6, ky + 1.4], PRINTER_TOP + 3.4, P), { tone: "hi" }));
  const lamp = at([PRINTER.x + PRINTER.w - 10, PRINTER.y + PRINTER.d - 6, PRINTER_TOP]);
  out.push(`<circle class="rg-led" data-printer cx="${f(lamp[0])}" cy="${f(lamp[1])}" r="1.2"/>`);
  out.push(D(k.corners(PRINTER, 2.4).map(([x, y]) => at([x, y, PRINTER_TOP])), { size: 0.45 }));
  return out.join("");
}
function card() {
  // built at rest (inside the printer); the live code slides it out along +y, clipped at the face plane
  const out = [];
  out.push(S(slab(CARD, CARD_Z, 0.8, 3, 0.25), { tone: "hi", crease: "lo" }));
  const z = CARD_Z + 0.8, x0 = CARD.x + 4, y0 = CARD.y + 5;
  out.push(L(k.lineOnTop([x0, y0], [x0 + 26, y0], z, P), { tone: "hi", free: true }));
  [[30], [40], [36], [22]].forEach(([len], i) => out.push(L(k.lineOnTop([x0, y0 + 6 + i * 3.4], [x0 + len, y0 + 6 + i * 3.4], z, P), { tone: "mid", free: true })));
  const thumb = { x: CARD.x + CARD.w - 17, y: CARD.y + 4, w: 13, d: 13, r: 0.8 };
  out.push(L(k.planOutline(thumb, z, P, 2), { tone: "mid" }));
  const [u0, v0, u1, v1] = SL.box;
  const q = (u, v) => [thumb.x + 1 + u * (thumb.w - 2), thumb.y + 1 + v * (thumb.d - 2)];
  out.push(`<path class="rg-card-mark" d="${poly([q(u0, v0), q(u1, v0), q(u1, v1), q(u0, v1)].map(([x, y]) => at([x, y, z])))}"/>`);
  [[18], [28]].forEach(([len], i) => out.push(L(k.lineOnTop([x0, y0 + 24 + i * 3.4], [x0 + len, y0 + 24 + i * 3.4], z, P), { tone: "lo", free: true })));
  out.push(L(k.lineOnTop([x0 + 24, y0 + 34], [x0 + 44, y0 + 34], z, P), { tone: "mid" }));
  return out.join("");
}

// ---------------------------------------------------------------- assemble
const g = (item, body, extra = "") => `<g data-item="${item}"${extra}>${body}</g>`;
// The card is clipped to the viewer side of the printer's front face plane (at the card's height).
const fa = at([-400, FACE_Y, CARD_Z + 0.4]), fb = at([400, FACE_Y, CARD_Z + 0.4]);
const dir = [fb[0] - fa[0], fb[1] - fa[1]], nrm = [-dir[1], dir[0]];
const toward = at([0, FACE_Y + 10, CARD_Z + 0.4]), side = Math.sign((toward[0] - fa[0]) * nrm[0] + (toward[1] - fa[1]) * nrm[1]);
const far = 3000, nn = Math.hypot(...nrm), nu = [(nrm[0] / nn) * side * far, (nrm[1] / nn) * side * far];
const cardClip = poly([fa, fb, [fb[0] + nu[0], fb[1] + nu[1]], [fa[0] + nu[0], fa[1] + nu[1]]]);

const svg = k.figureSvg({
  width: W, height: H,
  label: "Illustration of a slice-reading rig: thirteen film plates holding diffusion MRI slices of one stroke patient (SOOP sub-47) on two guide rods, a scanner ring on a tower that sweeps up through them, a light box where slice 16 is read with Skanda V1's recorded box, and a printer that feeds out a draft report card.",
  body: [
    `<g data-static="back">${base()}${tower()}${pedestal()}</g>`,
    g("ringBack", ringHalf("back") + carriage(), ` data-move="ring"`),
    `<g data-static="rods">${rods()}</g>`,
    `<g data-sorted>`,
    ...SL.slices.map((_, i) => g(`plate${i}`, plate(i), ` data-plate="${i}"`)),
    g("sheet", sheet(), ` data-move="ring"`),
    g("ringFront", ringHalf("front"), ` data-move="ring"`),
    g("yoke", yoke()),
    g("light", lightBox()),
    g("printer", printer()),
    g("card", `<clipPath id="rgcard"><path d="${cardClip}"/></clipPath><g clip-path="url(#rgcard)"><g data-card>${card()}</g></g>`),
    `</g>`,
  ],
});
writeFileSync(join(APP, "public", "landing", "home", "hero-figure.svg"), svg);

const meta = {
  width: W, height: H, basis: basis.map((v) => v.map((n) => +n.toFixed(5))),
  plates: N, slices: SL.slices, boxPlate: BOX_SLICE, plateThickness: PT,
  z0: Z0, gapRest: GAP_REST, gapOpen: GAP_OPEN,
  ring: { home: RING.home, park: RING_PARK, h: RING.h },
  light: { x: LIGHT_C[0], y: LIGHT_C[1], top: LIGHT_TOP },
  yokeKey: ROD_TOP + 6, lightKey: LIGHT_TOP, printerKey: PRINTER_TOP, cardKey: PRINTER_TOP + 0.5, cardOut: CARD_OUT,
};
writeFileSync(join(APP, "src", "landing", "home", "heroFigure.json"), JSON.stringify(meta, null, 1));
console.log("hero figure:", (svg.length / 1024).toFixed(0), "KB");
