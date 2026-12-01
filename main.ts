// Tiny Robot Coffee Buddy Art Jam
// SPDX-License-Identifier: MIT
//
// Draws one square 1024x1024 PNG of a tiny robot buddy holding a cup of
// coffee, in a clean flat-vector style with a warm cozy palette, and writes
// it to $MAKEFUN_OUTPUT_DIR/entry.png (falling back to /output/entry.png).
// Stdlib only: the rasterizer and the PNG encoder (zlib + CRC32) are
// hand-rolled in this file.

import { mkdirSync, writeFileSync } from "node:fs";
import { deflateSync } from "node:zlib";
import { join } from "node:path";

const W = 1024;
const H = 1024;

// ---------------------------------------------------------------- palette
type RGB = [number, number, number];
const CREAM: RGB = [253, 243, 224]; // background
const PEACH: RGB = [250, 224, 186]; // background edge
const HALO: RGB = [251, 231, 192]; // soft glow behind the robot
const TEAL: RGB = [111, 191, 168]; // robot body
const TEAL_DARK: RGB = [58, 124, 108]; // outlines / ears / antenna
const TEAL_DEEP: RGB = [44, 96, 84]; // feet, shadow accents
const BELLY: RGB = [255, 246, 227]; // belly panel + cup
const INK: RGB = [43, 58, 66]; // eyes, smile
const BLUSH: RGB = [244, 154, 160]; // cheeks
const CUP_BAND: RGB = [201, 123, 74]; // cup band
const COFFEE: RGB = [107, 66, 38]; // coffee surface + beans
const BEAN: RGB = [122, 74, 43]; // coffee beans
const HEART: RGB = [232, 106, 106]; // hearts
const WHITE: RGB = [255, 255, 255];
const SHADOW: RGB = [120, 70, 30];

// ---------------------------------------------------------------- canvas
const px = new Uint8Array(W * H * 4);

function blend(x: number, y: number, c: RGB, a: number): void {
  if (x < 0 || y < 0 || x >= W || y >= H) return;
  const i = (y * W + x) * 4;
  const ia = 1 - a;
  px[i] = Math.round(px[i] * ia + c[0] * a);
  px[i + 1] = Math.round(px[i + 1] * ia + c[1] * a);
  px[i + 2] = Math.round(px[i + 2] * ia + c[2] * a);
  px[i + 3] = 255;
}

function disc(cx: number, cy: number, r: number, c: RGB, a = 1): void {
  const r2 = r * r;
  for (let y = Math.floor(cy - r); y <= Math.ceil(cy + r); y++) {
    for (let x = Math.floor(cx - r); x <= Math.ceil(cx + r); x++) {
      const dx = x - cx;
      const dy = y - cy;
      if (dx * dx + dy * dy <= r2) blend(x, y, c, a);
    }
  }
}

function ellipse(cx: number, cy: number, rx: number, ry: number, c: RGB, a = 1): void {
  for (let y = Math.floor(cy - ry); y <= Math.ceil(cy + ry); y++) {
    for (let x = Math.floor(cx - rx); x <= Math.ceil(cx + rx); x++) {
      const dx = (x - cx) / rx;
      const dy = (y - cy) / ry;
      if (dx * dx + dy * dy <= 1) blend(x, y, c, a);
    }
  }
}

function rect(x0: number, y0: number, x1: number, y1: number, c: RGB, a = 1): void {
  for (let y = Math.floor(y0); y <= Math.ceil(y1); y++) {
    for (let x = Math.floor(x0); x <= Math.ceil(x1); x++) blend(x, y, c, a);
  }
}

function roundRect(x: number, y: number, w: number, h: number, r: number, c: RGB, a = 1): void {
  rect(x + r, y, x + w - r, y + h, c, a);
  rect(x, y + r, x + w, y + h - r, c, a);
  disc(x + r, y + r, r, c, a);
  disc(x + w - r, y + r, r, c, a);
  disc(x + r, y + h - r, r, c, a);
  disc(x + w - r, y + h - r, r, c, a);
}

function poly(points: Array<[number, number]>, c: RGB, a = 1): void {
  // Even-odd scanline fill.
  let minY = Infinity;
  let maxY = -Infinity;
  for (const [, y] of points) {
    minY = Math.min(minY, y);
    maxY = Math.max(maxY, y);
  }
  for (let y = Math.floor(minY); y <= Math.ceil(maxY); y++) {
    const xs: number[] = [];
    for (let i = 0; i < points.length; i++) {
      const [x1, y1] = points[i];
      const [x2, y2] = points[(i + 1) % points.length];
      if ((y1 <= y && y2 > y) || (y2 <= y && y1 > y)) {
        xs.push(x1 + ((y - y1) * (x2 - x1)) / (y2 - y1));
      }
    }
    xs.sort((p, q) => p - q);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      for (let x = Math.ceil(xs[k]); x <= xs[k + 1]; x++) blend(x, y, c, a);
    }
  }
}

function thickLine(x1: number, y1: number, x2: number, y2: number, w: number, c: RGB, a = 1): void {
  const len = Math.hypot(x2 - x1, y2 - y1);
  const steps = Math.max(1, Math.ceil(len / (w * 0.25)));
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    disc(x1 + (x2 - x1) * t, y1 + (y2 - y1) * t, w / 2, c, a);
  }
}

function bezier(
  p0: [number, number],
  p1: [number, number],
  p2: [number, number],
  p3: [number, number],
  w: number,
  c: RGB,
  a = 1,
): void {
  const steps = 48;
  let prev: [number, number] | null = null;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const u = 1 - t;
    const x =
      u * u * u * p0[0] + 3 * u * u * t * p1[0] + 3 * u * t * t * p2[0] + t * t * t * p3[0];
    const y =
      u * u * u * p0[1] + 3 * u * u * t * p1[1] + 3 * u * t * t * p2[1] + t * t * t * p3[1];
    if (prev) thickLine(prev[0], prev[1], x, y, w, c, a);
    prev = [x, y];
  }
}

function arc(cx: number, cy: number, r: number, a0: number, a1: number, w: number, c: RGB, a = 1): void {
  const steps = 64;
  let prev: [number, number] | null = null;
  for (let i = 0; i <= steps; i++) {
    const t = a0 + ((a1 - a0) * i) / steps;
    const p: [number, number] = [cx + r * Math.cos(t), cy + r * Math.sin(t)];
    if (prev) thickLine(prev[0], prev[1], p[0], p[1], w, c, a);
    prev = p;
  }
}

function heart(cx: number, cy: number, s: number, c: RGB, a = 1): void {
  disc(cx - s * 0.42, cy - s * 0.18, s * 0.5, c, a);
  disc(cx + s * 0.42, cy - s * 0.18, s * 0.5, c, a);
  poly(
    [
      [cx - s * 0.88, cy - s * 0.05],
      [cx + s * 0.88, cy - s * 0.05],
      [cx, cy + s * 0.95],
    ],
    c,
    a,
  );
}

function bean(cx: number, cy: number, rx: number, ry: number, c: RGB): void {
  ellipse(cx, cy, rx, ry, c);
  bezier(
    [cx - rx * 0.55, cy - ry * 0.75],
    [cx + rx * 0.5, cy - ry * 0.2],
    [cx - rx * 0.5, cy + ry * 0.2],
    [cx + rx * 0.55, cy + ry * 0.75],
    5,
    COFFEE,
  );
}

function sparkle(cx: number, cy: number, s: number, c: RGB, a = 1): void {
  poly(
    [
      [cx, cy - s],
      [cx + s * 0.28, cy - s * 0.28],
      [cx + s, cy],
      [cx + s * 0.28, cy + s * 0.28],
      [cx, cy + s],
      [cx - s * 0.28, cy + s * 0.28],
      [cx - s, cy],
      [cx - s * 0.28, cy - s * 0.28],
    ],
    c,
    a,
  );
}

// ---------------------------------------------------------------- background
// Warm radial wash: cream in the middle, peach toward the corners.
for (let y = 0; y < H; y++) {
  for (let x = 0; x < W; x++) {
    const d = Math.hypot(x - W / 2, y - H / 2) / (W * 0.72);
    const t = Math.min(1, Math.max(0, d));
    const i = (y * W + x) * 4;
    px[i] = Math.round(CREAM[0] + (PEACH[0] - CREAM[0]) * t);
    px[i + 1] = Math.round(CREAM[1] + (PEACH[1] - CREAM[1]) * t);
    px[i + 2] = Math.round(CREAM[2] + (PEACH[2] - CREAM[2]) * t);
    px[i + 3] = 255;
  }
}
// Soft halo behind the robot so the silhouette pops as one icon.
disc(512, 540, 360, HALO, 0.55);
disc(512, 540, 300, HALO, 0.35);

// Ground shadow.
ellipse(512, 888, 265, 40, SHADOW, 0.16);
ellipse(512, 884, 210, 30, SHADOW, 0.14);

// Floating cozy bits (drawn first so the robot overlaps them where they meet).
heart(238, 296, 30, HEART, 0.9);
heart(800, 300, 24, HEART, 0.85);
heart(836, 560, 20, HEART, 0.8);
bean(236, 660, 30, 20, BEAN);
bean(812, 786, 26, 17, BEAN);
sparkle(300, 470, 18, CUP_BAND, 0.9);
sparkle(742, 200, 16, CUP_BAND, 0.9);
sparkle(196, 500, 13, TEAL_DARK, 0.8);

// ---------------------------------------------------------------- robot
// Legs and feet.
roundRect(424, 776, 52, 84, 20, TEAL_DARK);
roundRect(548, 776, 52, 84, 20, TEAL_DARK);
ellipse(448, 852, 56, 26, TEAL_DEEP);
ellipse(576, 852, 56, 26, TEAL_DEEP);

// Waving arm (viewer's left): raised high, friendly, with a clear
// three-finger wave (fingers fanned upward from the mitten hand).
thickLine(396, 606, 308, 492, 36, TEAL);
disc(296, 478, 28, TEAL);
disc(268, 446, 12, TEAL);
disc(290, 434, 12, TEAL);
disc(312, 438, 12, TEAL);

// Body.
roundRect(392, 520, 240, 306, 72, TEAL);
// Belly panel.
roundRect(434, 580, 156, 196, 52, BELLY);
// Tiny coffee-bean emblem on the belly.
bean(512, 664, 34, 22, BEAN);
// Belly buttons.
disc(512, 730, 8, CUP_BAND);
disc(512, 756, 8, CUP_BAND);

// Head.
roundRect(368, 250, 288, 252, 84, TEAL);
// Side ear bolts.
disc(362, 376, 26, TEAL_DARK);
disc(362, 376, 12, CUP_BAND);
disc(662, 376, 26, TEAL_DARK);
disc(662, 376, 12, CUP_BAND);
// Antenna with a heart tip.
thickLine(512, 252, 512, 196, 10, TEAL_DARK);
heart(512, 168, 26, HEART);

// Face: big glossy eyes, happy raised eyebrows, smile, blush.
disc(452, 372, 36, INK);
disc(572, 372, 36, INK);
disc(440, 358, 13, WHITE);
disc(560, 358, 13, WHITE);
disc(464, 384, 6, WHITE, 0.9);
disc(584, 384, 6, WHITE, 0.9);
arc(452, 330, 30, Math.PI * 1.15, Math.PI * 1.85, 9, TEAL_DARK);
arc(572, 330, 30, Math.PI * 1.15, Math.PI * 1.85, 9, TEAL_DARK);
arc(512, 428, 42, Math.PI * 0.15, Math.PI * 0.85, 10, INK);
ellipse(404, 442, 26, 15, BLUSH, 0.85);
ellipse(620, 442, 26, 15, BLUSH, 0.85);

// Coffee arm (viewer's right): bent forward, holding the cup.
thickLine(628, 606, 700, 686, 36, TEAL);
disc(700, 690, 26, TEAL);

// Cup handle (behind the cup body).
arc(792, 700, 30, -Math.PI * 0.55, Math.PI * 0.55, 15, BELLY);
// Cup body.
roundRect(652, 632, 132, 132, 26, BELLY);
// Cup band with a heart.
rect(652, 684, 784, 720, CUP_BAND);
heart(718, 702, 12, WHITE);
// Coffee surface.
ellipse(718, 634, 62, 14, COFFEE);
// Steam curls rising from the cup.
bezier([692, 622], [676, 590], [708, 566], [690, 534], 8, WHITE, 0.75);
bezier([744, 622], [760, 592], [730, 566], [748, 536], 8, WHITE, 0.75);

// ---------------------------------------------------------------- PNG encode
const crcTable = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  crcTable[n] = c >>> 0;
}
function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body), 0);
  return Buffer.concat([len, body, crc]);
}

const raw = Buffer.alloc(H * (1 + W * 4));
for (let y = 0; y < H; y++) {
  raw[y * (1 + W * 4)] = 0; // filter: none
  raw.set(px.subarray(y * W * 4, (y + 1) * W * 4), y * (1 + W * 4) + 1);
}
const ihdr = Buffer.alloc(13);
ihdr.writeUInt32BE(W, 0);
ihdr.writeUInt32BE(H, 4);
ihdr[8] = 8; // bit depth
ihdr[9] = 6; // color type RGBA
ihdr[10] = 0;
ihdr[11] = 0;
ihdr[12] = 0;

const png = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  chunk("IHDR", ihdr),
  chunk("IDAT", deflateSync(raw, { level: 9 })),
  chunk("IEND", Buffer.alloc(0)),
]);

const outDir = process.env.MAKEFUN_OUTPUT_DIR || process.env.MAKEFUN_BOT_DIR || "/output";
mkdirSync(outDir, { recursive: true });
const outPath = join(outDir, "entry.png");
writeFileSync(outPath, png);
console.log(`wrote ${outPath} (${png.length} bytes, ${W}x${H})`);
