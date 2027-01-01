// Draws the app icon, a red film reel, by tracing it as a 3D shape. Run: node tools/icon.mjs <size> <out.png>
import { deflateSync, crc32 } from 'node:zlib';
import { writeFileSync } from 'node:fs';
const [size = 512, out = 'public/icon-512.png'] = process.argv.slice(2), N = +size, AA = N > 300 ? 2 : 3;

const { sin, cos, max, min, abs, hypot, PI } = Math;
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const add = (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
const norm = (a) => { const l = hypot(...a); return [a[0] / l, a[1] / l, a[2] / l]; };
const mix = (a, b, t) => a.map((x, i) => x + (b[i] - x) * t);
const clamp = (x) => min(1, max(0, x));

const YAW = -0.62, PITCH = -0.42, SPIN = 0.3, cy = cos(YAW), sy = sin(YAW), cp = cos(PITCH), sp = sin(PITCH);
const turn = ([x, y, z]) => { const y1 = y * cp - z * sp, z1 = y * sp + z * cp; return [x * cy + z1 * sy, y1, -x * sy + z1 * cy]; };
const slab = (d2, z, half, round) => { const a = d2 + round, b = abs(z) - half + round; return min(max(a, b), 0) + hypot(max(a, 0), max(b, 0)) - round; };
const HOLES = 5, WALL = -1.25;

/** Distance to the nearest surface, and what it is: 0 the reel, 1 the wound film, 2 the wall behind. */
function scene(p) {
  const [x, y, z] = turn(p), r = hypot(x, y);
  const step = 2 * PI / HOLES, a = Math.atan2(y, x) + SPIN, near = a - Math.round(a / step) * step;
  const hole = hypot(r * cos(near) - 0.585, r * sin(near)) - 0.235;
  const face = max(r - 1, -hole, 0.1 - r);
  const reel = min(slab(face, abs(z) - 0.25, 0.06, 0.035), slab(max(r - 0.24, 0.1 - r), z, 0.36, 0.03));
  const film = slab(r - 0.86, z, 0.17, 0.01), wall = p[2] - WALL;
  return reel < film ? (reel < wall ? [reel, 0] : [wall, 2]) : film < wall ? [film, 1] : [wall, 2];
}
const normal = (p) => { const e = 0.0015, d = (i) => { const a = [...p], b = [...p]; a[i] += e; b[i] -= e; return scene(a)[0] - scene(b)[0]; }; return norm([d(0), d(1), d(2)]); };
const KEY = norm([-0.55, 0.85, 0.9]), RIM = norm([0.9, -0.35, 0.25]);
function shadow(p, l) {
  let k = 1;
  for (let t = 0.03, i = 0; i < 40 && t < 4; i++) { const d = scene(add(p, l, t))[0]; if (d < 0.001) return 0; k = min(k, 9 * d / t); t += max(0.02, d); }
  return k;
}
function color(u, v) {
  const from = [0, 0, 5.2], dir = norm([u * 0.262, v * 0.262, -1]);
  let t = 3, kind = 2;
  for (let i = 0; i < 110; i++) { const [d, k] = scene(add(from, dir, t)); kind = k; if (d < 0.0006 * t) break; t += d * 0.92; if (t > 9) break; }
  const p = add(from, dir, t), n = normal(p), lit = max(0, dot(n, KEY)) * shadow(add(p, n, 0.01), KEY);
  if (kind === 2) {
    const glow = clamp(1 - hypot(u + 0.35, v - 0.45) / 1.9);
    return mix([0.016, 0.002, 0.004], [0.15, 0.004, 0.01], glow * glow).map((c) => c * (0.35 + 0.75 * lit));
  }
  const open = clamp(0.35 + 0.65 * scene(add(p, n, 0.14))[0] / 0.14);
  const bounce = add(dir, n, -2 * dot(dir, n)), edge = (1 - max(0, -dot(dir, n))) ** 4;
  const shine = max(0, dot(bounce, KEY)) ** (kind ? 18 : 70) * (lit > 0 ? 1 : 0), rim = max(0, dot(n, RIM)) ** 2;
  // A soft studio light overhead, seen in the gloss.
  const box = clamp((bounce[1] - 0.1) * 1.6) * clamp(1 - abs(bounce[0] + 0.25) * 1.1);
  if (kind === 1) {
    const q = turn(p), groove = 0.75 + 0.25 * sin(hypot(q[0], q[1]) * 150);
    return [0.075, 0.006, 0.012].map((c, i) => (c * (0.3 + 1.5 * lit) * groove + shine * 0.06 + rim * [0.12, 0.01, 0.015][i]) * open);
  }
  // The light is close, so the far side falls into shade.
  const far = 1.25 - 0.95 * clamp((p[0] - p[1] + 1.3) / 2.6), base = [0.74, 0.006, 0.012].map((c) => c * far);
  return base.map((c, i) => (c * (0.16 + 0.95 * lit) + rim ** 3 * [0.3, 0.004, 0.008][i]) * open + shine * 0.7 * [1, 0.72, 0.68][i] + (box * 0.16 + edge * 0.2) * [1, 0.2, 0.18][i] * open);
}
const tone = (c) => { c *= 1.15; return Math.round(255 * clamp((c * (2.51 * c + 0.03)) / (c * (2.43 * c + 0.59) + 0.14)) ** (1 / 2.2)); };

const rows = Buffer.alloc(N * (N * 3 + 1));
for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
  let sum = [0, 0, 0];
  for (let a = 0; a < AA * AA; a++) sum = add(sum, color(((i + (a % AA + 0.5) / AA) / N) * 2 - 1, 1 - ((j + (Math.floor(a / AA) + 0.5) / AA) / N) * 2));
  sum.forEach((c, k) => { rows[j * (N * 3 + 1) + 1 + i * 3 + k] = tone(c / (AA * AA)); });
}
const chunk = (type, data) => {
  const b = Buffer.concat([Buffer.from(type), data]), len = Buffer.alloc(4), crc = Buffer.alloc(4);
  len.writeUInt32BE(data.length); crc.writeUInt32BE(crc32(b)); return Buffer.concat([len, b, crc]);
};
const head = Buffer.alloc(13); head.writeUInt32BE(N); head.writeUInt32BE(N, 4); head.set([8, 2], 8);
writeFileSync(out, Buffer.concat([Buffer.from('\x89PNG\r\n\x1a\n', 'latin1'), chunk('IHDR', head), chunk('IDAT', deflateSync(rows, { level: 9 })), chunk('IEND', Buffer.alloc(0))]));
