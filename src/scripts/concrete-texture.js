/**
 * Procedural cast-concrete texture, drawn once into a canvas.
 *
 * This is the default surface for every block in the architecture. It is
 * tileable, greyscale and small (512px), so it costs one texture upload and
 * no network request. An AI-generated or photographed texture can replace
 * it at any time: see docs/AI_ASSETS.md and Stage.astro.
 */

/**
 * Builds a tileable value-noise sampler with the given lattice period.
 * Returns a function (x, y) -> [0, 1] where x and y are in lattice units.
 */
function TileNoise(period, rand) {
  const grid = new Float32Array(period * period);
  for (let i = 0; i < grid.length; i++) grid[i] = rand();
  const at = (ix, iy) => grid[((iy % period) + period) % period * period + (((ix % period) + period) % period)];
  return (x, y) => {
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    const fx = x - ix;
    const fy = y - iy;
    // smoothstep fade so the lattice never shows
    const ux = fx * fx * (3 - 2 * fx);
    const uy = fy * fy * (3 - 2 * fy);
    const a = at(ix, iy);
    const b = at(ix + 1, iy);
    const c = at(ix, iy + 1);
    const d = at(ix + 1, iy + 1);
    return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
  };
}

/**
 * Small seeded random generator (mulberry32) so the texture is identical
 * on every load.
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
 * Draws the concrete into a new canvas and returns it.
 * Layers, from broad to fine: blotchy cement tone, board-formed horizontal
 * banding, fine grain, and pitted air holes.
 */
export function CreateConcreteCanvas(size = 512, seed = 3) {
  const rand = SeededRandom(seed);
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const img = ctx.createImageData(size, size);
  const data = img.data;

  // octaves share one period in texels, so every layer tiles with the canvas
  const octaves = [4, 8, 16, 32, 64, 128].map((p) => ({ p, n: TileNoise(p, rand) }));
  const boards = TileNoise(8, rand);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let v = 0;
      let amp = 0.5;
      let norm = 0;
      for (const { p, n } of octaves) {
        v += n((x / size) * p, (y / size) * p) * amp;
        norm += amp;
        amp *= 0.55;
      }
      v /= norm;

      // board-formed concrete: a faint horizontal plank rhythm with seams
      const plank = (y / size) * 8;
      const seam = Math.abs(plank - Math.round(plank));
      const boardTone = boards(0.5, plank) * 0.06;
      const seamDark = seam < 0.012 ? 0.12 : 0;

      const grain = (rand() - 0.5) * 0.07;
      let tone = 0.62 + (v - 0.5) * 0.55 + boardTone - seamDark + grain;
      tone = Math.max(0, Math.min(1, tone));

      const i = (y * size + x) * 4;
      // a hair warm, so concrete agrees with the copper light
      data[i] = tone * 255;
      data[i + 1] = tone * 248;
      data[i + 2] = tone * 238;
      data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);

  // air holes: small dark pits with a lit lower lip, wrapped at the edges
  const pits = Math.round(size * size * 0.0011);
  for (let k = 0; k < pits; k++) {
    const px = rand() * size;
    const py = rand() * size;
    const r = 0.6 + rand() * rand() * 2.6;
    for (const ox of [-size, 0, size]) {
      for (const oy of [-size, 0, size]) {
        const cx = px + ox;
        const cy = py + oy;
        if (cx < -4 || cy < -4 || cx > size + 4 || cy > size + 4) continue;
        ctx.fillStyle = 'rgba(20,18,16,0.55)';
        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = 'rgba(255,250,240,0.12)';
        ctx.beginPath();
        ctx.arc(cx, cy + r * 0.6, r * 0.7, 0, Math.PI);
        ctx.fill();
      }
    }
  }
  return canvas;
}
