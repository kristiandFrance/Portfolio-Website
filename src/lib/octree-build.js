/**
 * Sparse voxel octree over brutalist concrete massing — the site's hero object.
 *
 * This module is dependency-free maths shared by the browser scene
 * (src/scripts/octree-scene.js) and the build-time poster generator
 * (scripts/generate-assets.mjs), so the animated object and its static
 * fallback are guaranteed to be the same structure.
 *
 * Only cells that intersect the surface subdivide; empty space stays
 * empty. That sparseness is the entire point — see /work/octree.
 */

export const MAX_LEVEL = 4;
export const ROOT_HALF = 1.5;

/* ------------------------------------------------------------------ */
/* Brutalist massing: the architecture the octree wraps.              */
/*                                                                     */
/* A fixed set of concrete blocks. Three are the CORE and never move;  */
/* the rest are ACTUATORS, beams and slabs that slide out of a core    */
/* face along one axis. A layout is just one extension value per       */
/* actuator, so every layout has the same blocks in the same order and */
/* the scene can tween any block from one layout to the next.          */
/* ------------------------------------------------------------------ */

/** The architecture's hard limit inside the root cell, so no block ever
    pokes out of the tree. */
const MASS_LIMIT = 1.4;

/* core blocks as [cx, cy, cz, hx, hy, hz] — the blocks that never move */
const CORE_BLOCKS = [
  [0.06, -0.08, 0.02, 0.4, 0.98, 0.38], // the tower
  [-0.08, 0.34, 0.0, 0.78, 0.17, 0.52], // the slab across it
  [0.04, -0.96, 0.06, 0.92, 0.2, 0.74], // the plinth
];

/**
 * Seeded pseudo-random generator (mulberry32), so the massing is the same
 * on every load and in the build-time poster.
 */
function SeededRandom(seed) {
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
 * Builds the actuator list: each is a block that slides out of one face of
 * a core block. Returns objects of the form
 *   { axis, dir, face, cross: [c0, c1], half: [h0, h1], maxLen }
 * where `axis` is 0/1/2 (x/y/z), `dir` is ±1, `face` is the core face's
 * coordinate on that axis, `cross` is the block's centre on the two other
 * axes and `half` its half-size on them.
 */
function BuildActuators(count, seed) {
  const rand = SeededRandom(seed);
  const out = [];
  let guard = 0;
  while (out.length < count && guard++ < 500) {
    const core = CORE_BLOCKS[(rand() * CORE_BLOCKS.length) | 0];
    const axis = (rand() * 3) | 0;
    const dir = rand() < 0.5 ? -1 : 1;
    // the plinth only pushes sideways; a beam out of its underside is invisible
    if (core === CORE_BLOCKS[2] && axis === 1) continue;
    const others = [0, 1, 2].filter((a) => a !== axis);
    const face = core[axis] + dir * core[axis + 3];
    const cross = [];
    const half = [];
    for (const a of others) {
      // a beam is thinner than the face it leaves, and sits inside it
      const h = Math.min(core[a + 3] * 0.9, 0.07 + rand() * 0.26);
      const room = core[a + 3] - h;
      cross.push(core[a] + (rand() * 2 - 1) * room);
      half.push(h);
    }
    const maxLen = Math.min(MASS_LIMIT - Math.abs(face), 0.25 + rand() * 0.75);
    if (maxLen < 0.18) continue;
    out.push({ axis, dir, face, others, cross, half, maxLen });
  }
  return out;
}

export const ACTUATOR_COUNT = 18;
export const ACTUATORS = BuildActuators(ACTUATOR_COUNT, 7);
export const BLOCK_COUNT = CORE_BLOCKS.length + ACTUATOR_COUNT;

/**
 * Returns the extension (0 = flush with its core, 1 = fully out) of every
 * actuator for each of `count` layouts. Roughly half the actuators are out
 * in any layout, and each layout flips at least a third of them relative to
 * the one before it, so every change visibly pushes some blocks out and
 * pulls others in.
 */
export function BuildLayouts(count = 5, seed = 11) {
  const rand = SeededRandom(seed);
  const layouts = [];
  let prev = null;
  for (let l = 0; l < count; l++) {
    const ext = new Float32Array(ACTUATOR_COUNT);
    for (let i = 0; i < ACTUATOR_COUNT; i++) {
      let out = rand() < 0.5;
      if (prev && rand() < 0.34) out = prev[i] < 0.5; // force a share of flips
      ext[i] = out ? 0.45 + rand() * 0.55 : 0;
    }
    layouts.push(ext);
    prev = ext;
  }
  return layouts;
}

/**
 * Resolves one layout into concrete blocks, each as
 * [cx, cy, cz, hx, hy, hz]. Core blocks come first, then actuators in a
 * fixed order. A retracted actuator becomes a sliver sunk into its core
 * face, so it can still be tweened but adds nothing visible.
 */
export function LayoutBlocks(ext) {
  const blocks = CORE_BLOCKS.map((b) => b.slice());
  ACTUATORS.forEach((a, i) => {
    const len = a.maxLen * ext[i];
    // the inner end sits just inside the core so the joint never shows a seam
    const inner = a.face - a.dir * 0.04;
    const outer = a.face + a.dir * len;
    const b = [0, 0, 0, 0, 0, 0];
    b[a.axis] = (inner + outer) / 2;
    b[a.axis + 3] = Math.max(Math.abs(outer - inner) / 2, 0.02);
    b[a.others[0]] = a.cross[0];
    b[a.others[1]] = a.cross[1];
    b[a.others[0] + 3] = a.half[0];
    b[a.others[1] + 3] = a.half[1];
    blocks.push(b);
  });
  return blocks;
}

/**
 * Triangulates blocks into a non-indexed triangle soup the octree can
 * intersect. Retracted actuators (shorter than `minLen`) are skipped, so
 * the tree spends nothing on blocks you cannot see.
 */
export function BlocksToSoup(blocks, minLen = 0.05) {
  const tris = [];
  const coreCount = CORE_BLOCKS.length;
  blocks.forEach((b, bi) => {
    if (bi >= coreCount) {
      const a = ACTUATORS[bi - coreCount];
      if (b[a.axis + 3] * 2 < minLen) return;
    }
    const [cx, cy, cz, hx, hy, hz] = b;
    const v = (sx, sy, sz) => [cx + sx * hx, cy + sy * hy, cz + sz * hz];
    // each face as two triangles, corners listed in quad order
    const faces = [
      [v(1, -1, -1), v(1, 1, -1), v(1, 1, 1), v(1, -1, 1)],
      [v(-1, -1, 1), v(-1, 1, 1), v(-1, 1, -1), v(-1, -1, -1)],
      [v(-1, 1, -1), v(-1, 1, 1), v(1, 1, 1), v(1, 1, -1)],
      [v(-1, -1, 1), v(-1, -1, -1), v(1, -1, -1), v(1, -1, 1)],
      [v(-1, -1, 1), v(1, -1, 1), v(1, 1, 1), v(-1, 1, 1)],
      [v(1, -1, -1), v(-1, -1, -1), v(-1, 1, -1), v(1, 1, -1)],
    ];
    for (const [p0, p1, p2, p3] of faces) tris.push(p0, p1, p2, p0, p2, p3);
  });
  const positions = new Float32Array(tris.length * 3);
  tris.forEach((t, i) => positions.set(t, i * 3));
  return { positions, triCount: tris.length / 3 };
}

/* ------------------------------------------------------------------ */
/* Triangle–AABB intersection (Akenine-Möller separating axis test)   */
/* ------------------------------------------------------------------ */

function planeBoxOverlap(nx, ny, nz, d, hx, hy, hz) {
  const r = hx * Math.abs(nx) + hy * Math.abs(ny) + hz * Math.abs(nz);
  return Math.abs(d) <= r;
}

function triBoxOverlap(cx, cy, cz, h, p, i0, i1, i2) {
  // translate triangle so the box is centred at origin
  const v0x = p[i0] - cx, v0y = p[i0 + 1] - cy, v0z = p[i0 + 2] - cz;
  const v1x = p[i1] - cx, v1y = p[i1 + 1] - cy, v1z = p[i1 + 2] - cz;
  const v2x = p[i2] - cx, v2y = p[i2 + 1] - cy, v2z = p[i2 + 2] - cz;

  // 1. box-axis tests (triangle AABB vs box)
  if (Math.min(v0x, v1x, v2x) > h || Math.max(v0x, v1x, v2x) < -h) return false;
  if (Math.min(v0y, v1y, v2y) > h || Math.max(v0y, v1y, v2y) < -h) return false;
  if (Math.min(v0z, v1z, v2z) > h || Math.max(v0z, v1z, v2z) < -h) return false;

  // edge vectors
  const e0x = v1x - v0x, e0y = v1y - v0y, e0z = v1z - v0z;
  const e1x = v2x - v1x, e1y = v2y - v1y, e1z = v2z - v1z;
  const e2x = v0x - v2x, e2y = v0y - v2y, e2z = v0z - v2z;

  // 2. nine cross-product axis tests
  const axisTest = (ax, ay, az) => {
    const p0 = ax * v0x + ay * v0y + az * v0z;
    const p1 = ax * v1x + ay * v1y + az * v1z;
    const p2 = ax * v2x + ay * v2y + az * v2z;
    const r = h * (Math.abs(ax) + Math.abs(ay) + Math.abs(az));
    return Math.min(p0, p1, p2) > r || Math.max(p0, p1, p2) < -r;
  };

  if (axisTest(0, -e0z, e0y)) return false;
  if (axisTest(e0z, 0, -e0x)) return false;
  if (axisTest(-e0y, e0x, 0)) return false;
  if (axisTest(0, -e1z, e1y)) return false;
  if (axisTest(e1z, 0, -e1x)) return false;
  if (axisTest(-e1y, e1x, 0)) return false;
  if (axisTest(0, -e2z, e2y)) return false;
  if (axisTest(e2z, 0, -e2x)) return false;
  if (axisTest(-e2y, e2x, 0)) return false;

  // 3. triangle-plane test
  const nx = e0y * e1z - e0z * e1y;
  const ny = e0z * e1x - e0x * e1z;
  const nz = e0x * e1y - e0y * e1x;
  const d = nx * v0x + ny * v0y + nz * v0z;
  return planeBoxOverlap(nx, ny, nz, d, h, h, h);
}

/* ------------------------------------------------------------------ */
/* Sparse octree build                                                 */
/* ------------------------------------------------------------------ */

/**
 * Builds the sparse octree.
 * Returns {
 *   levels: Array<{ level, half, cells: Array<{x, y, z, ix, iy, iz}> }>,
 *   totalNodes: number
 * }
 * Cell (ix,iy,iz) are integer grid coords within that level, used for
 * neighbour lookup by the A* traversal.
 */
export function buildOctree(positions, triCount, maxLevel = MAX_LEVEL) {
  // per-cell triangle lists so children only test the parent's triangles
  const rootTris = new Uint32Array(triCount);
  for (let i = 0; i < triCount; i++) rootTris[i] = i * 9;

  let current = [
    { x: 0, y: 0, z: 0, ix: 0, iy: 0, iz: 0, tris: rootTris },
  ];

  const levels = [
    { level: 0, half: ROOT_HALF, cells: [{ x: 0, y: 0, z: 0, ix: 0, iy: 0, iz: 0 }] },
  ];
  let totalNodes = 1;

  for (let level = 1; level <= maxLevel; level++) {
    const half = ROOT_HALF / Math.pow(2, level);
    const next = [];
    const cells = [];

    for (const parent of current) {
      for (let oz = -1; oz <= 1; oz += 2) {
        for (let oy = -1; oy <= 1; oy += 2) {
          for (let ox = -1; ox <= 1; ox += 2) {
            const cx = parent.x + ox * half;
            const cy = parent.y + oy * half;
            const cz = parent.z + oz * half;

            // gather intersecting triangles from the parent's list
            const hits = [];
            for (let t = 0; t < parent.tris.length; t++) {
              const base = parent.tris[t];
              if (triBoxOverlap(cx, cy, cz, half, positions, base, base + 3, base + 6)) {
                hits.push(base);
              }
            }
            if (hits.length === 0) continue; // sparse: empty space never subdivides

            const cell = {
              x: cx,
              y: cy,
              z: cz,
              ix: parent.ix * 2 + (ox > 0 ? 1 : 0),
              iy: parent.iy * 2 + (oy > 0 ? 1 : 0),
              iz: parent.iz * 2 + (oz > 0 ? 1 : 0),
            };
            cells.push(cell);
            next.push({ ...cell, tris: Uint32Array.from(hits) });
          }
        }
      }
    }

    levels.push({ level, half, cells });
    totalNodes += cells.length;
    current = next;
  }

  return { levels, totalNodes };
}

/* ------------------------------------------------------------------ */
/* A* over the leaf lattice (face-adjacent surface cells)              */
/* ------------------------------------------------------------------ */

export function buildLeafGraph(leafLevel) {
  const dim = Math.pow(2, leafLevel.level);
  const key = (ix, iy, iz) => ix + iy * dim + iz * dim * dim;
  const map = new Map();
  leafLevel.cells.forEach((c, i) => map.set(key(c.ix, c.iy, c.iz), i));

  const neighbours = leafLevel.cells.map((c) => {
    const out = [];
    const dirs = [
      [1, 0, 0], [-1, 0, 0],
      [0, 1, 0], [0, -1, 0],
      [0, 0, 1], [0, 0, -1],
    ];
    for (const [dx, dy, dz] of dirs) {
      const n = map.get(key(c.ix + dx, c.iy + dy, c.iz + dz));
      if (n !== undefined) out.push(n);
    }
    return out;
  });

  return { neighbours };
}

export function aStar(cells, neighbours, start, goal) {
  const dist = (a, b) => {
    const ca = cells[a];
    const cb = cells[b];
    return Math.hypot(ca.x - cb.x, ca.y - cb.y, ca.z - cb.z);
  };

  const open = new Set([start]);
  const came = new Map();
  const g = new Map([[start, 0]]);
  const f = new Map([[start, dist(start, goal)]]);

  while (open.size > 0) {
    let current = -1;
    let best = Infinity;
    for (const n of open) {
      const fn = f.get(n) ?? Infinity;
      if (fn < best) {
        best = fn;
        current = n;
      }
    }
    if (current === goal) {
      const path = [current];
      while (came.has(current)) {
        current = came.get(current);
        path.push(current);
      }
      return path.reverse();
    }
    open.delete(current);
    for (const n of neighbours[current]) {
      const tentative = (g.get(current) ?? Infinity) + dist(current, n);
      if (tentative < (g.get(n) ?? Infinity)) {
        came.set(n, current);
        g.set(n, tentative);
        f.set(n, tentative + dist(n, goal));
        open.add(n);
      }
    }
  }
  return null;
}

/**
 * One pass of Chaikin corner-cutting over a polyline of [x,y,z] points —
 * the cheap cousin of the spline smoothing the real plugin does on agent
 * paths. Keeps endpoints.
 */
export function chaikin(points) {
  if (points.length < 3) return points;
  const out = [points[0]];
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i];
    const b = points[i + 1];
    out.push(
      [a[0] * 0.75 + b[0] * 0.25, a[1] * 0.75 + b[1] * 0.25, a[2] * 0.75 + b[2] * 0.25],
      [a[0] * 0.25 + b[0] * 0.75, a[1] * 0.25 + b[1] * 0.75, a[2] * 0.25 + b[2] * 0.75]
    );
  }
  out.push(points[points.length - 1]);
  return out;
}
