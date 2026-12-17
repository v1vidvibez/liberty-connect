import { Buffer } from 'node:buffer';
import fs from 'node:fs';
import path from 'node:path';
import { deflateSync } from 'node:zlib';

const REPO_ROOT = path.resolve(import.meta.dirname, '..');
const OUT_DIR = path.join(REPO_ROOT, 'assets', 'icons');
const ICO_SIZES = [16, 32, 48, 64, 128, 256];

// Precompute IEEE 802.3 CRC32 table for valid PNG chunks
const CRC_TABLE = new Uint32Array(256);
for (let n = 0; n < 256; n += 1) {
  let c = n;
  for (let k = 0; k < 8; k += 1) {
    c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  CRC_TABLE[n] = c >>> 0;
}

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function makePngChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcInput = Buffer.concat([typeBuf, data]);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(crcInput), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

function encodePngRgba(width, height, rgba) {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // color type RGBA
  ihdr[10] = 0; // compression
  ihdr[11] = 0; // filter
  ihdr[12] = 0; // interlace

  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y += 1) {
    const rowStart = y * (stride + 1);
    raw[rowStart] = 0; // filter type None
    rgba.copy(raw, rowStart + 1, y * stride, (y + 1) * stride);
  }

  const compressed = deflateSync(raw, { level: 9 });
  return Buffer.concat([
    signature,
    makePngChunk('IHDR', ihdr),
    makePngChunk('IDAT', compressed),
    makePngChunk('IEND', Buffer.alloc(0)),
  ]);
}

function encodeIcoFromPngs(entries) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0); // reserved
  header.writeUInt16LE(1, 2); // type: 1 = ICO
  header.writeUInt16LE(entries.length, 4);

  const dirSize = entries.length * 16;
  let offset = 6 + dirSize;
  const dirBuffers = [];
  const dataBuffers = [];

  for (const { size, png } of entries) {
    const entry = Buffer.alloc(16);
    entry[0] = size >= 256 ? 0 : size;
    entry[1] = size >= 256 ? 0 : size;
    entry[2] = 0; // color palette count
    entry[3] = 0; // reserved
    entry.writeUInt16LE(1, 4); // planes
    entry.writeUInt16LE(32, 6); // bits per pixel
    entry.writeUInt32LE(png.length, 8);
    entry.writeUInt32LE(offset, 12);
    dirBuffers.push(entry);
    dataBuffers.push(png);
    offset += png.length;
  }

  return Buffer.concat([header, ...dirBuffers, ...dataBuffers]);
}

// ---------- SDF & Color Math Helpers ----------

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

function mix(a, b, t) {
  return a + (b - a) * t;
}

function smoothstep(edge0, edge1, x) {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

function blendOver(dst, srcR, srcG, srcB, srcA) {
  const a = clamp(srcA, 0, 1);
  if (a <= 0) return;
  const invA = 1 - a;
  const outA = a + dst[3] * invA;
  if (outA <= 1e-6) return;
  dst[0] = (srcR * a + dst[0] * dst[3] * invA) / outA;
  dst[1] = (srcG * a + dst[1] * dst[3] * invA) / outA;
  dst[2] = (srcB * a + dst[2] * dst[3] * invA) / outA;
  dst[3] = outA;
}

function sdRoundedBox(px, py, bx, by, r) {
  const qx = Math.abs(px) - bx + r;
  const qy = Math.abs(py) - by + r;
  return (
    Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) +
    Math.min(Math.max(qx, qy), 0) -
    r
  );
}

function sdSquircle(px, py, r, p = 4.4) {
  const ax = Math.abs(px) / r;
  const ay = Math.abs(py) / r;
  const d = Math.pow(Math.pow(ax, p) + Math.pow(ay, p), 1 / p);
  return (d - 1) * r;
}

function sdChamferBox(px, py, bx, by, c) {
  const ax = Math.abs(px) - bx;
  const ay = Math.abs(py) - by;
  const diag = (Math.abs(px) + Math.abs(py) - (bx + by - c)) * Math.SQRT1_2;
  return Math.max(ax, ay, diag);
}

function sdCircle(px, py, cx, cy, r) {
  return Math.hypot(px - cx, py - cy) - r;
}

function sdSegment(px, py, ax, ay, bx, by) {
  const pax = px - ax;
  const pay = py - ay;
  const bax = bx - ax;
  const bay = by - ay;
  const denom = bax * bax + bay * bay;
  const h = denom > 1e-8 ? clamp((pax * bax + pay * bay) / denom, 0, 1) : 0;
  return Math.hypot(pax - bax * h, pay - bay * h);
}

function sdShield(px, py, scale = 1) {
  const x = Math.abs(px) / scale;
  const y = py / scale;
  // Crisp geometric heraldic shield: flat-ish arched top, straight upper sides, tapered lower point
  const topEdge = -0.58 - y + 0.08 * x * x;
  const sideEdge = x - (y < 0.05 ? 0.46 : 0.46 - (y - 0.05) * 0.72);
  const bottomEdge = (y - 0.62) * 0.8 + x * 0.56;
  const d = Math.max(topEdge, sideEdge, bottomEdge);
  return d * scale;
}

function sdStar5(px, py, rOuter, rInner) {
  // Upright 5-point star in screen coordinates (y increases downward, top point at -y)
  const sector = (2 * Math.PI) / 5;
  const angle = Math.atan2(px, -py) + sector / 2;
  const a = ((angle % sector) + sector) % sector;
  const mirrored = Math.abs(a - sector / 2);
  const r = Math.hypot(px, py);
  const x1 = 0;
  const y1 = rOuter;
  const x2 = Math.sin(sector / 2) * rInner;
  const y2 = Math.cos(sector / 2) * rInner;
  const lx = Math.sin(mirrored) * r;
  const ly = Math.cos(mirrored) * r;
  const nx = -(y2 - y1);
  const ny = x2 - x1;
  const nLen = Math.hypot(nx, ny);
  return ((lx - x1) * nx + (ly - y1) * ny) / nLen;
}

// ---------- Icon Shaders (Normalized coordinates x,y in [-1, 1]) ----------

function shadeHost(x, y, aa) {
  const col = [0, 0, 0, 0];

  // Deep navy rounded squircle housing
  const baseD = sdSquircle(x, y, 0.9, 4.4);
  const baseA = 1 - smoothstep(-aa, aa, baseD);
  if (baseA > 0) {
    const t = clamp((y + 0.9) / 1.8, 0, 1);
    const radial = clamp(1 - Math.hypot(x, y + 0.35) * 0.7, 0, 1);
    const r = mix(10, 14, t) + radial * 14;
    const g = mix(24, 44, t) + radial * 32;
    const b = mix(52, 86, t) + radial * 48;
    blendOver(col, r, g, b, baseA);

    // Subtle top gloss highlight inside squircle
    const glossA = smoothstep(0.1, -0.85, y) * 0.16 * baseA;
    blendOver(col, 140, 225, 255, glossA);

    // Outer cyan rim
    const rimD = Math.abs(baseD + 0.025) - 0.018;
    const rimA = (1 - smoothstep(-aa, aa, rimD)) * baseA;
    blendOver(col, 56, 189, 248, rimA * 0.75);
  }

  // Geometric Liberty Connect Hub Shield
  const shieldD = sdShield(x, y - 0.02, 1.05);
  const shieldA = 1 - smoothstep(-aa, aa, shieldD);
  if (shieldA > 0) {
    const st = clamp((y + 0.6) / 1.25, 0, 1);
    const sr = mix(18, 8, st);
    const sg = mix(116, 178, st);
    const sb = mix(232, 228, st);
    blendOver(col, sr, sg, sb, shieldA * 0.95);

    // Crisp bright inner bevel on shield
    const innerEdge = Math.abs(shieldD + 0.03) - 0.02;
    const innerA = (1 - smoothstep(-aa, aa, innerEdge)) * shieldA;
    blendOver(col, 186, 238, 255, innerA * 0.9);
  }

  // Hub Network Topology inside shield (center node + 3 satellite nodes)
  const cx = 0;
  const cy = 0.02;
  const nodes = [
    [0, -0.3],
    [-0.24, 0.16],
    [0.24, 0.16],
  ];

  for (const [nx, ny] of nodes) {
    const linkD = sdSegment(x, y, cx, cy, nx, ny) - 0.034;
    const linkA = 1 - smoothstep(-aa, aa, linkD);
    blendOver(col, 224, 247, 255, linkA * 0.92);
  }

  // Outer triangle subtle connector
  const triD = Math.min(
    sdSegment(x, y, nodes[0][0], nodes[0][1], nodes[1][0], nodes[1][1]),
    sdSegment(x, y, nodes[0][0], nodes[0][1], nodes[2][0], nodes[2][1]),
    sdSegment(x, y, nodes[1][0], nodes[1][1], nodes[2][0], nodes[2][1]),
  ) - 0.018;
  blendOver(col, 125, 226, 255, (1 - smoothstep(-aa, aa, triD)) * 0.55);

  for (const [nx, ny] of nodes) {
    const nodeD = sdCircle(x, y, nx, ny, 0.088);
    blendOver(col, 255, 255, 255, 1 - smoothstep(-aa, aa, nodeD));
    const coreD = sdCircle(x, y, nx, ny, 0.04);
    blendOver(col, 14, 165, 233, 1 - smoothstep(-aa, aa, coreD));
  }

  // Central Hub Core
  const centerOuter = sdCircle(x, y, cx, cy, 0.125);
  blendOver(col, 255, 255, 255, 1 - smoothstep(-aa, aa, centerOuter));
  const centerInner = sdCircle(x, y, cx, cy, 0.062);
  blendOver(col, 8, 55, 118, 1 - smoothstep(-aa, aa, centerInner));

  return col;
}

function shadePhone(x, y, aa) {
  const col = [0, 0, 0, 0];

  // Sleek iOS squircle base with cobalt -> electric sky gradient
  const baseD = sdSquircle(x, y, 0.91, 4.6);
  const baseA = 1 - smoothstep(-aa, aa, baseD);
  if (baseA > 0) {
    const t = clamp((y + 0.91) / 1.82, 0, 1);
    const diag = clamp((x - y + 1.4) / 2.8, 0, 1);
    const r = mix(10, 42, diag * 0.6 + (1 - t) * 0.4);
    const g = mix(74, 186, 1 - t * 0.75);
    const b = mix(228, 255, 1 - t * 0.2);
    blendOver(col, r, g, b, baseA);

    // Liquid glass top specular sheen
    const sheenD = sdCircle(x, y, -0.15, -1.05, 1.25);
    const sheenA = (1 - smoothstep(-0.08, 0.08, sheenD)) * 0.24 * baseA;
    blendOver(col, 255, 255, 255, sheenA);

    // Subtle glass rim highlight
    const rimD = Math.abs(baseD + 0.022) - 0.015;
    blendOver(col, 220, 244, 255, (1 - smoothstep(-aa, aa, rimD)) * 0.55 * baseA);
  }

  // Frosted glass iPhone silhouette centered slightly left-down
  const bodyD = sdRoundedBox(x + 0.12, y - 0.06, 0.32, 0.54, 0.12);
  const bodyA = 1 - smoothstep(-aa, aa, bodyD);
  if (bodyA > 0) {
    blendOver(col, 255, 255, 255, bodyA * 0.96);

    // Inner display panel (deep iOS cobalt glass)
    const screenD = sdRoundedBox(x + 0.12, y - 0.06, 0.25, 0.46, 0.08);
    const screenA = 1 - smoothstep(-aa, aa, screenD);
    if (screenA > 0) {
      const st = clamp((y + 0.5) / 1.0, 0, 1);
      blendOver(col, mix(14, 10, st), mix(64, 132, st), mix(186, 250, st), screenA);

      // Mini Dynamic Island pill
      const islandD = sdRoundedBox(x + 0.12, y + 0.35, 0.09, 0.03, 0.028);
      blendOver(col, 4, 10, 24, (1 - smoothstep(-aa, aa, islandD)) * screenA);

      // Home indicator bar
      const homeD = sdRoundedBox(x + 0.12, y - 0.42, 0.1, 0.017, 0.017);
      blendOver(col, 255, 255, 255, (1 - smoothstep(-aa, aa, homeD)) * 0.85 * screenA);

      // Clean frosted chat/signal bars on screen
      const barTop = sdRoundedBox(x + 0.16, y + 0.1, 0.12, 0.045, 0.04);
      const barMid = sdRoundedBox(x + 0.08, y - 0.06, 0.12, 0.045, 0.04);
      blendOver(col, 255, 255, 255, (1 - smoothstep(-aa, aa, barTop)) * 0.9 * screenA);
      blendOver(col, 165, 230, 255, (1 - smoothstep(-aa, aa, barMid)) * 0.88 * screenA);
    }
  }

  // Radiant glass signal beacon arcs in upper-right quadrant (with rounded caps)
  const bx = 0.28;
  const by = -0.22;
  const dx = x - bx;
  const dy = y - by;
  const a0 = -Math.PI * 0.46;
  const a1 = -0.04;
  const angle = Math.atan2(dy, dx);
  const clampedA = clamp(angle, a0, a1);
  for (const radius of [0.22, 0.38]) {
    const cx = Math.cos(clampedA) * radius;
    const cy = Math.sin(clampedA) * radius;
    const arcD = Math.hypot(dx - cx, dy - cy) - 0.042;
    blendOver(col, 255, 255, 255, (1 - smoothstep(-aa, aa, arcD)) * 0.95);
  }
  const beaconCore = sdCircle(x, y, bx, by, 0.072);
  blendOver(col, 255, 255, 255, 1 - smoothstep(-aa, aa, beaconCore));

  return col;
}

function shadeTablet(x, y, aa) {
  const col = [0, 0, 0, 0];

  // Rugged chamfered dark slate tactical MDT housing
  const outerD = sdChamferBox(x, y, 0.9, 0.82, 0.24);
  const outerA = 1 - smoothstep(-aa, aa, outerD);
  if (outerA > 0) {
    const t = clamp((y + 0.82) / 1.64, 0, 1);
    blendOver(col, mix(30, 15, t), mix(41, 23, t), mix(59, 36, t), outerA);

    // Metallic rugged outer bezel stroke
    const bevelD = Math.abs(outerD + 0.03) - 0.022;
    blendOver(col, 100, 116, 139, (1 - smoothstep(-aa, aa, bevelD)) * outerA * 0.85);
  }

  // Inner recessed dark tactical display screen
  const screenD = sdChamferBox(x, y, 0.72, 0.64, 0.14);
  const screenA = 1 - smoothstep(-aa, aa, screenD);
  if (screenA > 0) {
    const st = clamp((y + 0.64) / 1.28, 0, 1);
    blendOver(col, mix(10, 17, st), mix(15, 24, st), mix(26, 39, st), screenA);

    // Subtle amber inner border glow
    const sRim = Math.abs(screenD + 0.018) - 0.014;
    blendOver(col, 245, 158, 11, (1 - smoothstep(-aa, aa, sRim)) * 0.65 * screenA);
  }

  // 4 corner rugged bolts
  const bolts = [
    [-0.76, -0.58],
    [0.76, -0.58],
    [-0.76, 0.58],
    [0.76, 0.58],
  ];
  for (const [bx, by] of bolts) {
    const boltD = sdCircle(x, y, bx, by, 0.045);
    blendOver(col, 148, 163, 184, (1 - smoothstep(-aa, aa, boltD)) * outerA * 0.85);
  }

  // Tactical Amber Shield Badge in center-top
  const badgeD = sdShield(x, y + 0.1, 0.72);
  const badgeA = 1 - smoothstep(-aa, aa, badgeD);
  if (badgeA > 0) {
    const bt = clamp((y + 0.55) / 0.9, 0, 1);
    blendOver(col, mix(251, 217, bt), mix(191, 119, bt), mix(36, 6, bt), badgeA);

    // Inner recessed dark slate shield cavity
    const innerBadgeD = sdShield(x, y + 0.1, 0.6);
    blendOver(col, 15, 23, 42, (1 - smoothstep(-aa, aa, innerBadgeD)) * badgeA);

    // Crisp upright glowing amber 5-point tactical star inside shield
    const starD = sdStar5(x, y + 0.12, 0.2, 0.085);
    blendOver(col, 251, 191, 36, (1 - smoothstep(-aa, aa, starD)) * badgeA);
  }

  // Tactical HUD status bars along bottom of MDT screen
  const bar1 = sdRoundedBox(x + 0.25, y - 0.44, 0.22, 0.045, 0.025);
  const bar2 = sdRoundedBox(x - 0.22, y - 0.44, 0.18, 0.045, 0.025);
  const led = sdCircle(x, y, 0.52, 0.44, 0.048);
  blendOver(col, 245, 158, 11, (1 - smoothstep(-aa, aa, bar1)) * 0.92);
  blendOver(col, 56, 189, 248, (1 - smoothstep(-aa, aa, bar2)) * 0.9);
  blendOver(col, 34, 197, 94, 1 - smoothstep(-aa, aa, led));

  return col;
}

function renderIconRgba(size, shaderFn) {
  const rgba = Buffer.alloc(size * size * 4);
  const samples = size <= 48 ? 4 : 2;
  const invSamples = 1 / (samples * samples);
  const aa = 2.0 / size;

  for (let py = 0; py < size; py += 1) {
    for (let px = 0; px < size; px += 1) {
      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;

      for (let sy = 0; sy < samples; sy += 1) {
        for (let sx = 0; sx < samples; sx += 1) {
          const u = ((px + (sx + 0.5) / samples) / size) * 2 - 1;
          const v = ((py + (sy + 0.5) / samples) / size) * 2 - 1;
          const c = shaderFn(u, v, aa);
          r += c[0] * c[3];
          g += c[1] * c[3];
          b += c[2] * c[3];
          a += c[3];
        }
      }

      const outA = a * invSamples;
      const idx = (py * size + px) * 4;
      if (outA > 1e-6) {
        rgba[idx] = clamp(Math.round((r * invSamples) / outA), 0, 255);
        rgba[idx + 1] = clamp(Math.round((g * invSamples) / outA), 0, 255);
        rgba[idx + 2] = clamp(Math.round((b * invSamples) / outA), 0, 255);
        rgba[idx + 3] = clamp(Math.round(outA * 255), 0, 255);
      } else {
        rgba[idx] = 0;
        rgba[idx + 1] = 0;
        rgba[idx + 2] = 0;
        rgba[idx + 3] = 0;
      }
    }
  }

  return rgba;
}

function main() {
  fs.mkdirSync(OUT_DIR, { recursive: true });

  const icons = [
    { name: 'host', shader: shadeHost },
    { name: 'phone', shader: shadePhone },
    { name: 'tablet', shader: shadeTablet },
  ];

  for (const icon of icons) {
    const frames = [];
    let png256 = null;

    for (const size of ICO_SIZES) {
      const rgba = renderIconRgba(size, icon.shader);
      const png = encodePngRgba(size, size, rgba);
      frames.push({ size, png });
      if (size === 256) {
        png256 = png;
      }
    }

    const pngPath = path.join(OUT_DIR, `${icon.name}.png`);
    const icoPath = path.join(OUT_DIR, `${icon.name}.ico`);
    fs.writeFileSync(pngPath, png256);
    fs.writeFileSync(icoPath, encodeIcoFromPngs(frames));
    console.log(
      `Generated ${icon.name}.png (${png256.length} B) and ${icon.name}.ico (${fs.statSync(icoPath).size} B)`,
    );
  }
}

main();
