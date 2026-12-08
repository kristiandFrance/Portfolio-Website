/**
 * The architecture: one brutalist relief wall that fills the background.
 *
 * The wall is a grid of concrete blocks (merged into 1×1 up to 6×4 cell
 * footprints) that jut out of a flat plane toward the camera. Each block
 * can carry a smaller CAP block on its face, so juts step out in two
 * stages the way cast concrete is often built up. A few blocks are CUTS:
 * they sit almost flush with the plane while the wall around them stands
 * proud, so they read as deep recesses. A handful of thin FINS run along
 * the grid lines as structural divisions.
 *
 * One square patch of the wall is the ZONE. The juts inside it reach much
 * further out, and a real sparse octree is built over their faces: that
 * is the navigation lattice you see meshed onto the architecture. The rest
 * of the wall is scenery that reconfigures in waves out from the zone.
 *
 * Dependency-free maths, shared by the browser scene and the build-time
 * poster generator. Units are wall cells; +z points out of the wall.
 */

import { ROOT_HALF } from './octree-build.js';

export const WALL = {
  cols: 44,
  rows: 30,
  /* the zone's lower-left cell and its size in cells */
  zone: { x: 24, y: 12, size: 6 },
  /* the visible seam between neighbouring blocks */
  gap: 0.035,
};

/** half-size of the zone cube, in cells */
export const ZONE_HALF = WALL.zone.size / 2;

/** the zone cube's centre in wall space; it starts just off the wall face
    so the flat plane itself is never meshed */
export const ZONE_CENTER = [
  WALL.zone.x + ZONE_HALF - WALL.cols / 2,
  WALL.zone.y + ZONE_HALF - WALL.rows / 2,
  ZONE_HALF + 0.06,
];

/**
 * Seeded pseudo-random generator (mulberry32), so the architecture is the
 * same on every load and in the build-time poster.
 */
export function SeededRandom(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Reports whether a cell lies inside the zone.
 */
function InZone(i, j) {
  const z = WALL.zone;
  return i >= z.x && i < z.x + z.size && j >= z.y && j < z.y + z.size;
}

/**
 * Partitions the wall grid into blocks. A block never straddles the zone
 * boundary, so every block is either scenery or part of the octree's
 * subject. Returns objects of the form
 *   { x, y, w, h, zone, metal, capMetal, cut, tone, cap: { ox, oy, fw, fh } | null, r }
 * where x, y, w, h are in cells and the cap is described as fractions of
 * its block's footprint.
 */
export function BuildWallBlocks(seed = 5) {
  const rand = SeededRandom(seed);
  const { cols, rows } = WALL;
  const taken = new Uint8Array(cols * rows);
  /**
   * Reports whether a w×h footprint at (x, y) is free and in one region.
   */
  const Free = (x, y, w, h) => {
    if (x + w > cols || y + h > rows) return false;
    const region = InZone(x, y);
    for (let j = y; j < y + h; j++) {
      for (let i = x; i < x + w; i++) {
        if (taken[j * cols + i] || InZone(i, j) !== region) return false;
      }
    }
    return true;
  };
  const shapes = [[3, 3], [3, 2], [2, 3], [2, 2], [3, 1], [1, 3], [2, 1], [1, 2], [1, 1]];
  // far from the zone the wall is cut into a few large forms, so the
  // background reads as architecture rather than a field of small cubes
  const bigShapes = [[6, 4], [4, 6], [5, 5], [5, 3], [3, 5], [4, 4], [4, 3], [3, 4], [3, 3]];
  const zc = [WALL.zone.x + WALL.zone.size / 2, WALL.zone.y + WALL.zone.size / 2];
  const zoneShapes = [[2, 2], [2, 1], [1, 2], [1, 1], [1, 1]];
  const out = [];
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      if (taken[y * cols + x]) continue;
      let pick = [1, 1];
      // the zone is cut finer, so the octree has more structure to wrap
      const far = Math.hypot(x - zc[0], y - zc[1]) > 9;
      const pool = InZone(x, y) ? zoneShapes : far ? bigShapes : shapes;
      for (let k = 0; k < 6; k++) {
        const s = pool[(rand() * pool.length) | 0];
        if (Free(x, y, s[0], s[1])) { pick = s; break; }
      }
      for (let j = y; j < y + pick[1]; j++) for (let i = x; i < x + pick[0]; i++) taken[j * cols + i] = 1;
      const hasCap = rand() < 0.55;
      const fw = 0.35 + rand() * 0.45;
      const fh = 0.35 + rand() * 0.45;
      out.push({
        x,
        y,
        w: pick[0],
        h: pick[1],
        zone: InZone(x, y),
        // a minority of scenery blocks, and some caps, are dark metal
        metal: !InZone(x, y) && rand() < 0.12,
        // a few scenery blocks are cut deep into the wall
        cut: !InZone(x, y) && rand() < 0.1,
        capMetal: rand() < 0.3,
        tone: 0.82 + rand() * 0.26,
        cap: hasCap ? { ox: (rand() * 2 - 1) * (1 - fw), oy: (rand() * 2 - 1) * (1 - fh), fw, fh } : null,
        r: rand(),
      });
    }
  }
  return out;
}

/**
 * Builds `count` depth sets for the scenery (non-zone) blocks. Each set is
 * a Float32Array of [baseDepth, capDepth] pairs, one pair per block (zone
 * blocks get zeros here). Roughly a third of the wall juts in any set.
 */
export function BuildWallDepths(blocks, count = 8, seed = 21) {
  const rand = SeededRandom(seed);
  const zc = ZONE_CENTER;
  const sets = [];
  for (let k = 0; k < count; k++) {
    const d = new Float32Array(blocks.length * 2);
    blocks.forEach((b, i) => {
      if (b.zone) return;
      const cx = b.x + b.w / 2 - WALL.cols / 2;
      const cy = b.y + b.h / 2 - WALL.rows / 2;
      // juts grow taller near the zone, so the meshed mass rises out of the wall
      const near = Math.max(0, 1 - Math.hypot(cx - zc[0], cy - zc[1]) / 14);
      const n = rand();
      const out = n > 0.58 ? (n - 0.58) / 0.42 : 0;
      const lift = rand();
      if (b.cut) {
        // a recess: almost flush with the plane, so the wall around it
        // stands proud and the cut reads deep
        d[i * 2] = 0.04 + lift * 0.06;
        d[i * 2 + 1] = 0;
        return;
      }
      // the general surface stands off the plane, so recesses have depth
      d[i * 2] = 0.45 + lift * 0.35 + out * (1.0 + near * 2.4);
      d[i * 2 + 1] = b.cap && out > 0 && rand() < 0.6 ? 0.2 + rand() * 0.8 : 0;
    });
    sets.push(d);
  }
  return sets;
}

/**
 * Builds the wall's fins: thin structural divisions laid along grid lines,
 * well clear of the zone so its juts never swallow them. Each fin is a
 * box [cx, cy, cz, hx, hy, hz] in wall space.
 */
export function BuildFins(count = 9, seed = 11) {
  const rand = SeededRandom(seed);
  const zc = [ZONE_CENTER[0], ZONE_CENTER[1]];
  const fins = [];
  for (let k = 0; k < count * 8 && fins.length < count; k++) {
    const vertical = rand() < 0.65;
    const len = 4 + Math.floor(rand() * 7);
    const gx = Math.floor(rand() * WALL.cols) - WALL.cols / 2;
    const gy = Math.floor(rand() * WALL.rows) - WALL.rows / 2;
    const cx = vertical ? gx : gx + len / 2;
    const cy = vertical ? gy + len / 2 : gy;
    // keep clear of the zone and of the wall's edge
    if (Math.hypot(cx - zc[0], cy - zc[1]) < 9 + len / 2) continue;
    if (Math.abs(cx) > WALL.cols / 2 - 2 || Math.abs(cy) > WALL.rows / 2 - 2) continue;
    const depth = 1.4 + rand() * 1.4;
    const t = 0.05; // half-thickness, in cells
    fins.push(vertical ? [cx, cy, depth / 2, t, len / 2, depth / 2] : [cx, cy, depth / 2, len / 2, t, depth / 2]);
  }
  return fins;
}

/**
 * Builds `count` depth sets for the zone blocks, in the same pair layout
 * as BuildWallDepths (scenery blocks get zeros). Blocks nearer the zone's
 * centre reach further, giving the stepped massing the octree wraps; each
 * set flips a share of blocks so every change pushes some out and pulls
 * others in.
 */
export function BuildZoneDepths(blocks, count = 7, seed = 33) {
  const rand = SeededRandom(seed);
  const reach = ZONE_HALF * 2 * 0.94;
  const z = WALL.zone;
  const sets = [];
  let prev = null;
  for (let k = 0; k < count; k++) {
    const d = new Float32Array(blocks.length * 2);
    blocks.forEach((b, i) => {
      if (!b.zone) return;
      const u = (b.x + b.w / 2 - z.x) / z.size - 0.5;
      const v = (b.y + b.h / 2 - z.y) / z.size - 0.5;
      const centre = 1 - Math.min(1, Math.hypot(u, v) * 1.6);
      let out = rand() < 0.62;
      if (prev && rand() < 0.4) out = prev[i * 2] < 0.6; // force a share of flips
      const base = out ? (0.3 + rand() * 0.7) * (0.35 + centre * 0.65) * reach * 0.8 : 0.15 + rand() * 0.3;
      d[i * 2] = base;
      d[i * 2 + 1] = b.cap && out && rand() < 0.7 ? Math.min(reach - base, 0.3 + rand() * 1.6) : 0;
    });
    sets.push(d);
    prev = d;
  }
  return sets;
}

/**
 * Resolves one block at the given depths into its two boxes, base and
 * cap, each as [cx, cy, cz, hx, hy, hz] in wall space, written into out
 * (12 numbers). A zero-depth cap collapses onto the base's face.
 */
export function BlockBoxes(b, base, cap, out) {
  const g = WALL.gap;
  const cx = b.x + b.w / 2 - WALL.cols / 2;
  const cy = b.y + b.h / 2 - WALL.rows / 2;
  const hx = b.w / 2 - g;
  const hy = b.h / 2 - g;
  out[0] = cx; out[1] = cy; out[2] = base / 2;
  out[3] = hx; out[4] = hy; out[5] = Math.max(base / 2, 0.001);
  if (b.cap) {
    out[6] = cx + b.cap.ox * hx;
    out[7] = cy + b.cap.oy * hy;
    out[8] = base + cap / 2;
    out[9] = hx * b.cap.fw;
    out[10] = hy * b.cap.fh;
    out[11] = Math.max(cap / 2, 0.001);
  } else {
    out[6] = cx; out[7] = cy; out[8] = base;
    out[9] = 0.001; out[10] = 0.001; out[11] = 0.001;
  }
  return out;
}

/**
 * Triangulates the zone's boxes for one depth set into a triangle soup in
 * ZONE space: the zone cube becomes the octree's root cell, centred on the
 * origin with half-size ROOT_HALF.
 */
export function ZoneSoup(blocks, depths) {
  const k = ROOT_HALF / ZONE_HALF;
  const zc = ZONE_CENTER;
  const tris = [];
  const box = new Array(12);
  /**
   * Appends the six faces of one box (two triangles each) to the soup.
   */
  const AddBox = (cx, cy, cz, hx, hy, hz) => {
    if (hz < 0.02) return; // a collapsed cap adds nothing
    const V = (sx, sy, sz) => [
      (cx + sx * hx - zc[0]) * k,
      (cy + sy * hy - zc[1]) * k,
      (cz + sz * hz - zc[2]) * k,
    ];
    const faces = [
      [V(1, -1, -1), V(1, 1, -1), V(1, 1, 1), V(1, -1, 1)],
      [V(-1, -1, 1), V(-1, 1, 1), V(-1, 1, -1), V(-1, -1, -1)],
      [V(-1, 1, -1), V(-1, 1, 1), V(1, 1, 1), V(1, 1, -1)],
      [V(-1, -1, 1), V(-1, -1, -1), V(1, -1, -1), V(1, -1, 1)],
      [V(-1, -1, 1), V(1, -1, 1), V(1, 1, 1), V(-1, 1, 1)],
    ];
    // the back face sits on the wall and is never seen, so it is skipped
    for (const [p0, p1, p2, p3] of faces) tris.push(p0, p1, p2, p0, p2, p3);
  };
  blocks.forEach((b, i) => {
    if (!b.zone) return;
    BlockBoxes(b, depths[i * 2], depths[i * 2 + 1], box);
    AddBox(box[0], box[1], box[2], box[3], box[4], box[5]);
    AddBox(box[6], box[7], box[8], box[9], box[10], box[11]);
  });
  const positions = new Float32Array(tris.length * 3);
  tris.forEach((t, i) => positions.set(t, i * 3));
  return { positions, triCount: tris.length / 3 };
}
