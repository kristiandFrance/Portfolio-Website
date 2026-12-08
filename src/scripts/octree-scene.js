/**
 * THE INSTRUMENT, brutalist cut: one WebGL scene behind the whole page.
 *
 *  1. ARCHITECTURE.  A cluster of cast-concrete blocks sits inside the root
 *     cell of a sparse voxel octree. Some blocks are fixed; the rest are
 *     beams and slabs that push out of, or pull back into, the core.
 *  2. THE OCTREE IS REAL.  Every layout of the blocks gets its own sparse
 *     octree, built in the browser over the blocks' faces. Only cells that
 *     touch a face subdivide, so the lattice hugs the architecture.
 *  3. THE SWARM.  When the blocks move, the old lattice comes apart into a
 *     stream of fragments that flows onto the new lattice as it draws.
 *  4. THE WALL.  Behind it all, a relief wall of concrete pillars pushes
 *     and retracts in step with the cluster, kept dark and fogged so it
 *     never competes with the name.
 *
 * Position and size still come from a DOM anchor (`[data-oct-anchor]`), so
 * CSS owns the composition and the 3D follows it.
 */

import {
  AdditiveBlending,
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  Color,
  ConeGeometry,
  DirectionalLight,
  DynamicDrawUsage,
  EdgesGeometry,
  Fog,
  Group,
  HemisphereLight,
  InstancedMesh,
  Layers,
  Line,
  LineBasicMaterial,
  LineSegments,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  OrthographicCamera,
  PerspectiveCamera,
  PlaneGeometry,
  PointLight,
  Points,
  Quaternion,
  RepeatWrapping,
  SRGBColorSpace,
  Scene,
  ShaderMaterial,
  TextureLoader,
  Vector2,
  Vector3,
  WebGLRenderer,
  WebGLRenderTarget,
} from 'three';
import {
  BuildLayouts,
  LayoutBlocks,
  BlocksToSoup,
  BLOCK_COUNT,
  ACTUATOR_COUNT,
  buildOctree,
  buildLeafGraph,
  aStar,
  chaikin,
  MAX_LEVEL,
  ROOT_HALF,
} from '../lib/octree-build.js';
import { CreateConcreteCanvas } from './concrete-texture.js';

/* ══════════════════════════════════════════════════════════════
   TUNING: every taste constant lives here.
   ══════════════════════════════════════════════════════════════ */
const T = {
  ground: '#090909',
  line: '#c9b29a', // warm hairline, never white
  copper: '#d96b35',
  ember: '#ff6a20',

  /* long lens, far back: near-orthographic, so the blocks read like an
     axonometric drawing */
  camZ: 13.5,
  fov: 15,

  bloom: { strength: 0.22, radius: 1.6, scale: 0.5 },

  agent: { speed: 1.5, tintRadius: 0.3, tintLift: 0.28, trailCount: 18, trailLife: 1.2, goalFill: 0.14 },

  lens: { radiusPx: 170, latticeFade: 0.12 },

  load: { delay: 0.3, step: 0.4, dur: 0.6 },

  dolly: { dur: 2.2, fromZ: 5.6, fromFov: 37, fromScale: 0.84 },

  /* the cluster's size inside its DOM anchor */
  fit: 0.84,

  /* how far the object sinks when a phone step's copy covers it */
  dim: 0.8,

  /* how far the object turns when a scene advances a step */
  roll: 0.85,

  /* resting pose: yawed and tipped so three faces of every block show */
  pose: { tilt: 0.44, yaw: 0.66, sway: 0.16, swayFreq: 0.06 },

  /* the architecture cycle */
  cycle: { layouts: 6, hold: 6.5 },

  /* a layout change: blocks slide with a stagger, the swarm carries the
     old lattice onto the new one, which draws as the swarm lands */
  morph: {
    blockDur: 1.5,
    blockStagger: 0.9,
    drawDur: 1.6,
    flowCount: 2600,
    flowCountMobile: 1100,
    flowDur: 2.8,
    spread: 0.28,
  },

  concrete: {
    texScale: 0.55, // texture repeats per world unit
    massTint: '#a39a90',
    wallTint: '#6f6862',
    edge: 0.55, // how much a block's arrises catch the light
  },

  /* the relief wall behind everything */
  wall: {
    cols: 22,
    rows: 15,
    cell: 0.62,
    colsMobile: 12,
    rowsMobile: 16,
    cellMobile: 0.78,
    z: -6.5,
    yaw: -0.52,
    tilt: 0.2,
    offsetX: 0.9,
    minDepth: 0.12,
    maxDepth: 2.6,
  },

  fog: { near: 14, far: 27 },

  /* restrained amber light inside the cluster */
  glow: { intensity: 5.5, distance: 9, opacity: 0.16 },
};

/* Per-chapter state. Position and scale come from the DOM anchor; these
   control lattice opacity per level, the A* agent, and how bright the
   concrete reads. The shape never changes between chapters any more. */
const STATES = {
  hero: { levels: [0.2, 0.24, 0.32, 0.48, 0.78], traverse: false, lens: 1, mass: 1, wall: 1 },
  statement: { levels: [0.12, 0.14, 0.2, 0.32, 0.6], traverse: true, lens: 1, mass: 0.6, wall: 0.45 },
  shipped: { levels: [0.08, 0.1, 0.14, 0.24, 0.46], traverse: true, lens: 1, mass: 0.5, wall: 0.35 },
  projects: { levels: [0.06, 0.08, 0.12, 0.2, 0.38], traverse: false, lens: 1, mass: 0.4, wall: 0.3 },
  jam: { levels: [0.05, 0.06, 0.09, 0.16, 0.3], traverse: false, lens: 1, mass: 0.4, wall: 0.3 },
  about: { levels: [0.05, 0.06, 0.08, 0.14, 0.28], traverse: false, lens: 1, mass: 0.4, wall: 0.3 },
  contact: { levels: [0.1, 0.12, 0.16, 0.26, 0.5], traverse: false, lens: 1, mass: 0.85, wall: 0.6 },
};

/* the twelve edges of a unit cell, as ±1 endpoint pairs */
const CELL_EDGES = [
  [-1, -1, -1, 1, -1, -1], [-1, 1, -1, 1, 1, -1], [-1, -1, 1, 1, -1, 1], [-1, 1, 1, 1, 1, 1],
  [-1, -1, -1, -1, 1, -1], [1, -1, -1, 1, 1, -1], [-1, -1, 1, -1, 1, 1], [1, -1, 1, 1, 1, 1],
  [-1, -1, -1, -1, -1, 1], [1, -1, -1, 1, -1, 1], [-1, 1, -1, -1, 1, 1], [1, 1, -1, 1, 1, 1],
];

const BLOOM_LAYER = 1;

const C_LINE = new Color(T.line);
const C_COPPER = new Color(T.copper);
const C_EMBER = new Color(T.ember);

const EASE_OUT = (t) => 1 - Math.pow(1 - t, 3);
const smooth01 = (x, a, b) => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/* shared uniforms */
const uLens = { value: new Vector3(-99999, -99999, 1) };
const uLensStrength = { value: 0 };
const uAgent = { value: new Vector3(999, 999, 999) };
const uAgentAmt = { value: 0 };

/**
 * Picks a random point ON one of a layout's leaf-cell edges and writes the
 * two ends of a short fragment of that edge into outA and outB. Sampling
 * edges (not cell centres) is what makes the swarm read as the lattice
 * itself coming apart.
 */
function SampleFragment(layout, outA, outB) {
  const lf = layout.leaf;
  const c = lf.cells[(Math.random() * lf.cells.length) | 0];
  const e = CELL_EDGES[(Math.random() * 12) | 0];
  const h = lf.half;
  const t0 = Math.random() * 0.55;
  const t1 = t0 + 0.45;
  const o = [c.x, c.y, c.z];
  for (let k = 0; k < 3; k++) {
    const a = e[k];
    const b = e[k + 3];
    outA[k] = o[k] + (a + (b - a) * t0) * h;
    outB[k] = o[k] + (a + (b - a) * t1) * h;
  }
}

/**
 * Creates the shader material for one octree level's lattice lines.
 * Cells draw in with a per-cell stagger (uProgress), warm toward copper
 * near the core of the cluster and near the A* agent, and thin out under
 * the cursor so the concrete beneath shows through.
 */
function LatticeMaterial() {
  return new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: {
      uProgress: { value: 0 },
      uOpacity: { value: 0 },
      uColor: { value: C_LINE.clone() },
      uCopper: { value: C_COPPER.clone() },
      uAgentGlow: { value: 0 },
      uLens,
      uLensStrength,
      uAgent,
      uAgentAmt,
    },
    vertexShader: /* glsl */ `
      attribute vec3 aCenter;
      attribute float aDelay;
      uniform float uProgress;
      uniform vec3 uAgent;
      varying float vA;
      varying float vNear;
      varying float vCore;
      void main() {
        float t = clamp((uProgress - aDelay * 0.55) / 0.45, 0.0, 1.0);
        float e = 1.0 - pow(1.0 - t, 3.0);
        vec3 pos = aCenter + (position - aCenter) * mix(0.86, 1.0, e);
        vA = e;
        vNear = 1.0 - smoothstep(${(T.agent.tintRadius * 0.3).toFixed(3)}, ${T.agent.tintRadius.toFixed(3)}, distance(aCenter, uAgent));
        // the heart of the cluster runs hot, the extremities stay cool
        vCore = 1.0 - smoothstep(0.15, 1.25, length(aCenter * vec3(1.0, 0.8, 1.0)));
        gl_Position = projectionMatrix * modelViewMatrix * vec4(pos, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      precision mediump float;
      uniform vec3 uColor; uniform vec3 uCopper;
      uniform float uOpacity; uniform float uAgentGlow; uniform float uAgentAmt;
      uniform vec3 uLens; uniform float uLensStrength;
      varying float vA; varying float vNear; varying float vCore;
      void main() {
        float a = vA * uOpacity;
        float d = distance(gl_FragCoord.xy, uLens.xy);
        float inside = 1.0 - smoothstep(uLens.z * 0.35, uLens.z, d);
        a *= mix(1.0, ${T.lens.latticeFade}, inside * uLensStrength);
        float near = vNear * uAgentGlow * uAgentAmt;
        vec3 col = mix(uColor, uCopper, clamp(vCore * 0.85 + near, 0.0, 1.0));
        a *= 1.0 + vCore * 0.6;
        a += near * ${T.agent.tintLift} * vA;
        if (a < 0.004) discard;
        gl_FragColor = vec4(col, a);
      }
    `,
  });
}

/**
 * Builds the LineSegments for one octree level: twelve edges per cell,
 * each vertex tagged with its cell centre and a draw-in delay.
 */
function BuildLevelLines(level) {
  const { cells, half } = level;
  const pos = new Float32Array(cells.length * 24 * 3);
  const cen = new Float32Array(cells.length * 24 * 3);
  const del = new Float32Array(cells.length * 24);
  let p = 0;
  let d = 0;
  cells.forEach((c, i) => {
    const hash = Math.abs(Math.sin(i * 12.9898 + c.ix * 78.233)) % 1;
    const sweep = (c.x + c.y * 0.6 + 3) / 6;
    const delay = Math.min(0.98, sweep * 0.45 + hash * 0.5);
    for (const [ax, ay, az, bx, by, bz] of CELL_EDGES) {
      pos[p] = c.x + ax * half; pos[p + 1] = c.y + ay * half; pos[p + 2] = c.z + az * half;
      pos[p + 3] = c.x + bx * half; pos[p + 4] = c.y + by * half; pos[p + 5] = c.z + bz * half;
      for (let k = 0; k < 6; k += 3) { cen[p + k] = c.x; cen[p + k + 1] = c.y; cen[p + k + 2] = c.z; }
      del[d] = delay; del[d + 1] = delay;
      p += 6; d += 2;
    }
  });
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(pos, 3));
  g.setAttribute('aCenter', new BufferAttribute(cen, 3));
  g.setAttribute('aDelay', new BufferAttribute(del, 1));
  const lines = new LineSegments(g, LatticeMaterial());
  lines.renderOrder = 2;
  return lines;
}

/**
 * Creates the concrete material for instanced boxes. The texture is mapped
 * triplanar in the parent's space (so a block that stretches never
 * stretches its texture), each block's arrises catch a little light, and
 * uBright dims the whole set per chapter. uFadeLeft darkens the left of
 * the screen, where the name sits.
 */
function ConcreteMaterial(texture, tint) {
  const mat = new MeshLambertMaterial({ color: new Color(tint) });
  const uniforms = {
    uConcrete: { value: texture },
    uTexScale: { value: T.concrete.texScale },
    uEdge: { value: T.concrete.edge },
    uBright: { value: 1 },
    uFadeLeft: { value: 0 },
    uRes: { value: new Vector2(1, 1) },
  };
  mat.userData.uniforms = uniforms;
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uniforms);
    const decl = `
      varying vec3 vTri;
      varying vec3 vBoxN;
      varying vec3 vBoxL;
      varying vec3 vBoxS;`;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>\n${decl}`)
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vTri = (instanceMatrix * vec4(position, 1.0)).xyz;
        vBoxN = normal;
        vBoxL = position;
        vBoxS = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));`
      );
    sh.fragmentShader = sh.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>\n${decl}
        uniform sampler2D uConcrete; uniform float uTexScale; uniform float uEdge;
        uniform float uBright; uniform float uFadeLeft; uniform vec2 uRes;`
      )
      .replace(
        '#include <map_fragment>',
        `vec3 an = abs(vBoxN);
        vec2 tuv = an.x > 0.5 ? vTri.zy : (an.y > 0.5 ? vTri.xz : vTri.xy);
        vec3 tex = texture2D(uConcrete, tuv * uTexScale).rgb;
        // distance, in parent units, from this point to the nearest edge of its face
        vec3 toEdge = (1.0 - abs(vBoxL)) * vBoxS;
        float e = an.x > 0.5 ? min(toEdge.y, toEdge.z) : (an.y > 0.5 ? min(toEdge.x, toEdge.z) : min(toEdge.x, toEdge.y));
        float arris = 1.0 - smoothstep(0.0, 0.02, e);
        diffuseColor.rgb *= tex * (1.0 + arris * uEdge);`
      )
      .replace(
        '#include <dithering_fragment>',
        `#include <dithering_fragment>
        float sx = gl_FragCoord.x / uRes.x;
        gl_FragColor.rgb *= uBright * mix(1.0, mix(0.28, 1.0, smoothstep(0.08, 0.62, sx)), uFadeLeft);`
      );
  };
  return mat;
}

/**
 * Partitions a cols × rows grid into brutalist blocks of 1×1 up to 3×2
 * cells and returns them as { x, y, w, h } in cell units. Seeded, so the
 * wall is identical on every load.
 */
function PartitionWall(cols, rows, seed) {
  let a = seed >>> 0;
  const rand = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const taken = new Uint8Array(cols * rows);
  const free = (x, y, w, h) => {
    if (x + w > cols || y + h > rows) return false;
    for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) if (taken[j * cols + i]) return false;
    return true;
  };
  const shapes = [[3, 2], [2, 3], [2, 2], [3, 1], [1, 3], [2, 1], [1, 2], [1, 1]];
  const out = [];
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      if (taken[y * cols + x]) continue;
      let pick = [1, 1];
      for (let k = 0; k < 4; k++) {
        const s = shapes[(rand() * shapes.length) | 0];
        if (free(x, y, s[0], s[1])) { pick = s; break; }
      }
      for (let j = y; j < y + pick[1]; j++) for (let i = x; i < x + pick[0]; i++) taken[j * cols + i] = 1;
      out.push({ x, y, w: pick[0], h: pick[1], r: rand() });
    }
  }
  return out;
}

/**
 * Starts the scene on the given canvas. Falls back to the static poster if
 * WebGL cannot start. Calls onReady once the first build animation ends.
 */
export function InitOctree({ canvas, posterEl, onReady, concreteUrl }) {
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const desktop = window.matchMedia('(min-width: 64rem)');
  const canHover = window.matchMedia('(hover: hover) and (pointer: fine)').matches;
  const isDesktop = desktop.matches;

  let renderer;
  try {
    renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
  } catch {
    if (posterEl) posterEl.hidden = false;
    canvas.hidden = true;
    onReady?.();
    return;
  }
  renderer.setClearColor(0x000000, 0);
  // phones get a lower pixel ratio: the wall is fill-heavy and soft anyway
  const dpr = Math.min(window.devicePixelRatio || 1, isDesktop ? 2 : 1.5);
  renderer.setPixelRatio(dpr);

  const scene = new Scene();
  scene.fog = new Fog(new Color(T.ground), T.fog.near, T.fog.far);
  const camera = new PerspectiveCamera(T.fov, 1, 0.1, 80);
  camera.position.set(0, 0, T.camZ);
  camera.layers.enable(BLOOM_LAYER);

  scene.add(new HemisphereLight(0x8a8178, 0x0b0a0a, 0.9));
  const key = new DirectionalLight(0xfff0e4, 1.25);
  key.position.set(-2.2, 3.4, 2.6);
  scene.add(key);
  const rim = new DirectionalLight(new Color(T.copper), 0.32);
  rim.position.set(3, -1.5, -2);
  scene.add(rim);

  /* ── concrete: procedural now, swappable for a generated texture ── */
  const concreteTex = new CanvasTexture(CreateConcreteCanvas(isDesktop ? 512 : 256));
  concreteTex.wrapS = concreteTex.wrapT = RepeatWrapping;
  concreteTex.colorSpace = SRGBColorSpace;
  concreteTex.anisotropy = Math.min(4, renderer.capabilities.getMaxAnisotropy());
  if (concreteUrl) {
    new TextureLoader().load(concreteUrl, (tex) => {
      tex.wrapS = tex.wrapT = RepeatWrapping;
      tex.colorSpace = SRGBColorSpace;
      tex.anisotropy = concreteTex.anisotropy;
      massMat.userData.uniforms.uConcrete.value = tex;
      wallMat.userData.uniforms.uConcrete.value = tex;
      if (reduced) RenderStatic();
    });
  }

  const group = new Group();
  scene.add(group);

  /* ── the layouts, and one real octree per layout ─────────── */
  const extensions = BuildLayouts(T.cycle.layouts);
  const layouts = extensions.map((ext) => {
    const blocks = LayoutBlocks(ext);
    const soup = BlocksToSoup(blocks);
    const oct = buildOctree(soup.positions, soup.triCount, MAX_LEVEL);
    const cum = [];
    oct.levels.reduce((acc, lv) => {
      cum.push(acc + lv.cells.length);
      return acc + lv.cells.length;
    }, 0);
    const leaf = oct.levels[oct.levels.length - 1];
    const lines = oct.levels.map((lv) => {
      const l = BuildLevelLines(lv);
      l.visible = false;
      group.add(l);
      return l;
    });
    lines[MAX_LEVEL].material.uniforms.uAgentGlow.value = 1;
    lines[MAX_LEVEL - 1].material.uniforms.uAgentGlow.value = 0.45;
    return {
      ext,
      blocks,
      levels: oct.levels,
      totalNodes: oct.totalNodes,
      leaf,
      neighbours: buildLeafGraph(leaf).neighbours,
      cum,
      lines,
      alpha: 0,
      drawT: 1,
      leaving: false,
    };
  });
  let LI = 0;
  let layout = layouts[0];
  layout.alpha = 1;
  layout.lines.forEach((l) => (l.visible = true));

  /* ── the cluster: one instanced draw for every block ─────── */
  const boxGeo = new BoxGeometry(2, 2, 2); // half-extents == instance scale
  const massMat = ConcreteMaterial(concreteTex, T.concrete.massTint);
  const mass = new InstancedMesh(boxGeo, massMat, BLOCK_COUNT);
  mass.instanceMatrix.setUsage(DynamicDrawUsage);
  group.add(mass);

  const coreCount = BLOCK_COUNT - ACTUATOR_COUNT;
  const retracted = LayoutBlocks(new Float32Array(ACTUATOR_COUNT));
  const blockFrom = retracted.map((b) => b.slice());
  const blockTo = layout.blocks.map((b) => b.slice());
  const blockNow = retracted.map((b) => b.slice());
  const blockDelay = new Float32Array(BLOCK_COUNT);
  let blockT = 1; // idle until the entrance starts the first rise

  const tmpM = new Matrix4();
  const tmpP = new Vector3();
  const tmpS = new Vector3();
  const IDQ = new Quaternion();

  /**
   * Writes the current block boxes into the instanced mesh.
   */
  function WriteBlocks() {
    for (let i = 0; i < BLOCK_COUNT; i++) {
      const b = blockNow[i];
      tmpP.set(b[0], b[1], b[2]);
      tmpS.set(b[3], b[4], b[5]);
      tmpM.compose(tmpP, IDQ, tmpS);
      mass.setMatrixAt(i, tmpM);
    }
    mass.instanceMatrix.needsUpdate = true;
  }

  /**
   * Starts a staggered tween of every actuator from the blocks as they are
   * now to the target blocks. Core blocks never move.
   */
  function TweenBlocks(target) {
    for (let i = 0; i < BLOCK_COUNT; i++) {
      for (let k = 0; k < 6; k++) {
        blockFrom[i][k] = blockNow[i][k];
        blockTo[i][k] = target[i][k];
      }
      blockDelay[i] = i < coreCount ? 0 : Math.random() * T.morph.blockStagger;
    }
    blockT = 0;
  }

  /**
   * Advances the block tween by dt and rewrites the instances while it runs.
   */
  function StepBlocks(dt) {
    if (blockT >= 1) return;
    const total = T.morph.blockDur + T.morph.blockStagger;
    blockT = Math.min(1, blockT + dt / total);
    const tSec = blockT * total;
    for (let i = coreCount; i < BLOCK_COUNT; i++) {
      const p = Math.max(0, Math.min(1, (tSec - blockDelay[i]) / T.morph.blockDur));
      // heavy: slow to start, a firm stop
      const e = p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2;
      for (let k = 0; k < 6; k++) blockNow[i][k] = blockFrom[i][k] + (blockTo[i][k] - blockFrom[i][k]) * e;
    }
    WriteBlocks();
  }
  WriteBlocks();

  /* ── amber light at the heart of the cluster ─────────────── */
  const glowLight = new PointLight(new Color(T.copper), T.glow.intensity, T.glow.distance, 1.6);
  glowLight.position.set(0.1, 0.1, 0.6);
  group.add(glowLight);

  const glowTex = (() => {
    const c = document.createElement('canvas');
    c.width = c.height = 128;
    const g = c.getContext('2d');
    const grd = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    grd.addColorStop(0, 'rgba(255,140,70,1)');
    grd.addColorStop(0.35, 'rgba(217,107,53,0.35)');
    grd.addColorStop(1, 'rgba(217,107,53,0)');
    g.fillStyle = grd;
    g.fillRect(0, 0, 128, 128);
    return new CanvasTexture(c);
  })();
  const glow = new Mesh(
    new PlaneGeometry(1, 1),
    new MeshBasicMaterial({ map: glowTex, transparent: true, opacity: 0, depthWrite: false, blending: AdditiveBlending, fog: false })
  );
  glow.renderOrder = 1;
  scene.add(glow);

  /* ── the relief wall ─────────────────────────────────────── */
  const W = isDesktop
    ? { cols: T.wall.cols, rows: T.wall.rows, cell: T.wall.cell }
    : { cols: T.wall.colsMobile, rows: T.wall.rowsMobile, cell: T.wall.cellMobile };
  const wallBlocks = PartitionWall(W.cols, W.rows, 5);
  const wallMat = ConcreteMaterial(concreteTex, T.concrete.wallTint);
  wallMat.userData.uniforms.uFadeLeft.value = isDesktop ? 1 : 0;
  const wall = new InstancedMesh(boxGeo, wallMat, wallBlocks.length);
  wall.instanceMatrix.setUsage(DynamicDrawUsage);
  const wallGroup = new Group();
  wallGroup.position.set(T.wall.offsetX, 0, T.wall.z);
  wallGroup.rotation.set(T.wall.tilt, T.wall.yaw, 0);
  wallGroup.add(wall);
  scene.add(wallGroup);

  /* one depth per wall block per layout; edges of the wall reach further
     than its middle, so the frame is heavy and the centre stays quiet */
  const wallDepths = layouts.map((_, li) =>
    wallBlocks.map((b) => {
      const cx = (b.x + b.w / 2) / W.cols - 0.5;
      const cy = (b.y + b.h / 2) / W.rows - 0.5;
      const edge = Math.min(1, Math.max(Math.abs(cx) * 1.6, Math.abs(cy) * 1.9));
      const n = Math.abs(Math.sin((b.r * 91.7 + li * 3.31) * 12.9898)) % 1;
      const out = n > 0.45 ? (n - 0.45) / 0.55 : 0;
      return T.wall.minDepth + out * (0.35 + edge * 0.65) * T.wall.maxDepth;
    })
  );
  const wallFrom = new Float32Array(wallBlocks.length).fill(T.wall.minDepth);
  const wallTo = new Float32Array(wallBlocks.length).fill(T.wall.minDepth);
  const wallNow = new Float32Array(wallBlocks.length).fill(T.wall.minDepth);
  const wallDelay = wallBlocks.map(() => Math.random() * T.morph.blockStagger);

  /**
   * Writes the current pillar depths into the wall's instances. Each block
   * grows out of the wall plane toward the camera.
   */
  function WriteWall() {
    const c = W.cell;
    const gap = 0.025;
    for (let i = 0; i < wallBlocks.length; i++) {
      const b = wallBlocks[i];
      const d = wallNow[i];
      tmpP.set((b.x + b.w / 2 - W.cols / 2) * c, (b.y + b.h / 2 - W.rows / 2) * c, d / 2);
      tmpS.set((b.w * c) / 2 - gap, (b.h * c) / 2 - gap, d / 2);
      tmpM.compose(tmpP, IDQ, tmpS);
      wall.setMatrixAt(i, tmpM);
    }
    wall.instanceMatrix.needsUpdate = true;
  }

  /**
   * Starts the wall tween toward the given layout's depths.
   */
  function TweenWall(li) {
    for (let i = 0; i < wallBlocks.length; i++) {
      wallFrom[i] = wallNow[i];
      wallTo[i] = wallDepths[li][i];
      wallDelay[i] = Math.random() * T.morph.blockStagger;
    }
  }

  /**
   * Advances the wall in lockstep with the block tween (it shares blockT).
   */
  function StepWall() {
    const total = T.morph.blockDur + T.morph.blockStagger;
    const tSec = blockT * total;
    for (let i = 0; i < wallBlocks.length; i++) {
      const p = Math.max(0, Math.min(1, (tSec - wallDelay[i]) / T.morph.blockDur));
      const e = p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2;
      wallNow[i] = wallFrom[i] + (wallTo[i] - wallFrom[i]) * e;
    }
    WriteWall();
  }
  WriteWall();

  /* ── the A* agent (on the BLOOM layer) ────────────────────── */
  let leaf = layout.leaf;
  let neighbours = layout.neighbours;
  const leafSize = leaf.half * 2 * 0.92;

  const boid = new Group();
  const cone = new Mesh(
    new ConeGeometry(leafSize * 0.32, leafSize * 1.05, 6),
    new MeshBasicMaterial({ color: C_EMBER, transparent: true, opacity: 0, fog: false })
  );
  cone.layers.enable(BLOOM_LAYER);
  boid.add(cone);
  group.add(boid);

  const goalGeo = new BoxGeometry(leafSize, leafSize, leafSize);
  const goal = new Group();
  const goalFill = new Mesh(goalGeo, new MeshBasicMaterial({
    color: C_COPPER, transparent: true, opacity: T.agent.goalFill, depthWrite: false, fog: false,
  }));
  const goalEdge = new LineSegments(new EdgesGeometry(goalGeo),
    new LineBasicMaterial({ color: C_EMBER, transparent: true, opacity: 0.8, fog: false }));
  goalEdge.layers.enable(BLOOM_LAYER);
  goal.add(goalFill, goalEdge);
  goal.visible = false;
  group.add(goal);

  const PATH_MAX = 1024;
  /**
   * Creates one path polyline (the dim full route, or the hot travelled part).
   */
  function MakePath(max, bloom) {
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(PATH_MAX * 3), 3));
    g.setDrawRange(0, 0);
    const l = new Line(g, new LineBasicMaterial({
      color: bloom ? C_EMBER : C_COPPER, transparent: true, opacity: 0, depthTest: false, fog: false,
    }));
    l.renderOrder = 3;
    l.userData.max = max;
    if (bloom) l.layers.enable(BLOOM_LAYER);
    group.add(l);
    return l;
  }
  const pathDim = MakePath(0.16, false);
  const pathHot = MakePath(0.75, true);

  const TRAIL_N = T.agent.trailCount;
  const trailGeo = new BufferGeometry();
  trailGeo.setAttribute('position', new BufferAttribute(new Float32Array(TRAIL_N * 3), 3));
  trailGeo.setAttribute('aAge', new BufferAttribute(new Float32Array(TRAIL_N).fill(1), 1));
  const trailMat = new ShaderMaterial({
    transparent: true, depthWrite: false, blending: AdditiveBlending,
    uniforms: { uColor: { value: C_EMBER.clone() }, uOpacity: { value: 0 } },
    vertexShader: `
      attribute float aAge; varying float vAge;
      void main() {
        vAge = aAge;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_PointSize = (7.0 * (1.0 - aAge) + 1.0) * (60.0 / -mv.z);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: `
      precision mediump float; uniform vec3 uColor; uniform float uOpacity; varying float vAge;
      void main() {
        float m = 1.0 - smoothstep(0.1, 0.5, length(gl_PointCoord - 0.5));
        float a = m * uOpacity * (1.0 - vAge) * 0.34;
        if (a < 0.004) discard;
        gl_FragColor = vec4(uColor, a);
      }`,
  });
  const trail = new Points(trailGeo, trailMat);
  trail.layers.enable(BLOOM_LAYER);
  group.add(trail);
  const trailAge = new Float32Array(TRAIL_N).fill(1);
  let trailHead = 0;
  let trailTimer = 0;

  let path = null;
  let smooth = null;
  let segLen = null;
  let travel = 0;
  let totalLen = 0;
  let cursorCell = Math.floor(leaf.cells.length * 0.31);
  const dirV = new Vector3(0, 1, 0);
  const UP = new Vector3(0, 1, 0);

  /**
   * Copies the first n points of a polyline into a Line's geometry.
   */
  function WriteLine(line, pts, n) {
    const a = line.geometry.getAttribute('position');
    const c = Math.min(n, PATH_MAX);
    for (let i = 0; i < c; i++) a.setXYZ(i, pts[i][0], pts[i][1], pts[i][2]);
    a.needsUpdate = true;
    line.geometry.setDrawRange(0, c);
  }

  /**
   * Picks a new goal leaf and runs A* to it across the current layout's
   * leaf graph, smoothing the route for the agent to follow.
   */
  function NextPath() {
    for (let k = 0; k < 8; k++) {
      const gi = Math.floor(Math.random() * leaf.cells.length);
      const found = aStar(leaf.cells, neighbours, cursorCell, gi);
      if (found && found.length > 6) {
        path = found;
        smooth = chaikin(chaikin(found.map((i) => [leaf.cells[i].x, leaf.cells[i].y, leaf.cells[i].z])));
        segLen = [0];
        for (let i = 1; i < smooth.length; i++) {
          const a = smooth[i - 1];
          const b = smooth[i];
          segLen.push(segLen[i - 1] + Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]));
        }
        totalLen = segLen[segLen.length - 1];
        travel = 0;
        WriteLine(pathDim, smooth, smooth.length);
        WriteLine(pathHot, smooth, 1);
        const g = leaf.cells[gi];
        goal.position.set(g.x, g.y, g.z);
        goal.visible = true;
        cursorCell = gi;
        return;
      }
    }
    path = null;
  }

  /**
   * Moves the agent along its smoothed route and drops trail points.
   */
  function MoveBoid(dt) {
    if (!smooth) return;
    travel = Math.min(travel + T.agent.speed * dt, totalLen);
    let i = 1;
    while (i < segLen.length - 1 && segLen[i] < travel) i++;
    const a = smooth[i - 1];
    const b = smooth[i];
    const span = Math.max(segLen[i] - segLen[i - 1], 1e-5);
    const t = (travel - segLen[i - 1]) / span;
    boid.position.set(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t);
    dirV.set(b[0] - a[0], b[1] - a[1], b[2] - a[2]).normalize();
    cone.quaternion.setFromUnitVectors(UP, dirV);
    uAgent.value.copy(boid.position);
    WriteLine(pathHot, smooth, i + 1);

    trailTimer += dt;
    if (trailTimer > T.agent.trailLife / TRAIL_N) {
      trailTimer = 0;
      const at = trailGeo.getAttribute('position');
      at.setXYZ(trailHead, boid.position.x, boid.position.y, boid.position.z);
      at.needsUpdate = true;
      trailAge[trailHead] = 0;
      trailHead = (trailHead + 1) % TRAIL_N;
    }
    if (travel >= totalLen) NextPath();
  }

  /* ══ the swarm ══════════════════════════════════════════════
     On a layout change, fragments of the old lattice's edges fly to
     fragments of the new lattice's edges, each with its own delay and a
     small detour, while the blocks move under them. */
  const FLOW_N = isDesktop ? T.morph.flowCount : T.morph.flowCountMobile;
  const FLOW_V = FLOW_N * 2; // a fragment is a segment: two vertices
  const flowGeo = new BufferGeometry();
  flowGeo.setAttribute('position', new BufferAttribute(new Float32Array(FLOW_V * 3), 3));
  flowGeo.setAttribute('aFrom', new BufferAttribute(new Float32Array(FLOW_V * 3), 3));
  flowGeo.setAttribute('aTo', new BufferAttribute(new Float32Array(FLOW_V * 3), 3));
  const flowDelay = new Float32Array(FLOW_V);
  const flowDir = new Float32Array(FLOW_V * 3);
  for (let i = 0; i < FLOW_N; i++) {
    const d = Math.random();
    // random point on a sphere: the detour this fragment takes
    const u = Math.random() * 2 - 1;
    const th = Math.random() * Math.PI * 2;
    const r = Math.sqrt(1 - u * u);
    const mag = 0.45 + Math.random() * 0.55;
    for (let v = 0; v < 2; v++) {
      const j = i * 2 + v;
      flowDelay[j] = d;
      flowDir[j * 3] = Math.cos(th) * r * mag;
      flowDir[j * 3 + 1] = u * mag;
      flowDir[j * 3 + 2] = Math.sin(th) * r * mag;
    }
  }
  flowGeo.setAttribute('aDelay', new BufferAttribute(flowDelay, 1));
  flowGeo.setAttribute('aDir', new BufferAttribute(flowDir, 3));
  const flowMat = new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    /* normal blending on purpose: additive sums thousands of fragments to
       white and turns the swarm into a fireball */
    uniforms: {
      uT: { value: 1 },
      uOpacity: { value: 0 },
      uSpread: { value: T.morph.spread },
      uColor: { value: new Color('#e8e2dc') },
      uHot: { value: C_EMBER.clone() },
    },
    vertexShader: `
      attribute vec3 aFrom; attribute vec3 aTo; attribute float aDelay;
      attribute vec3 aDir;
      uniform float uT; uniform float uSpread;
      varying float vA;
      varying float vT;
      void main() {
        // a long stagger: the swarm leaves in waves rather than at once
        float t = clamp((uT - aDelay * 0.62) / 0.38, 0.0, 1.0);
        float e = t * t * (3.0 - 2.0 * t);
        vec3 pos = mix(aFrom, aTo, e);
        pos += aDir * sin(e * 3.14159) * uSpread;
        vA = smoothstep(0.0, 0.12, t) * (1.0 - smoothstep(0.82, 1.0, t));
        vT = t;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(pos, 1.0);
      }`,
    fragmentShader: `
      precision mediump float;
      uniform float uOpacity; uniform vec3 uColor; uniform vec3 uHot;
      varying float vA;
      varying float vT;
      void main() {
        // hottest in flight, cooling as it lands on the new lattice
        vec3 col = mix(uHot, uColor, smoothstep(0.15, 0.75, vT));
        float a = vA * uOpacity * 0.85;
        if (a < 0.004) discard;
        gl_FragColor = vec4(col, a);
      }`,
  });
  const flow = new LineSegments(flowGeo, flowMat);
  /* positions live in the shader, so the bounding sphere is meaningless */
  flow.frustumCulled = false;
  flow.renderOrder = 4;
  flow.visible = false;
  group.add(flow);
  let flowT = 1;
  let prevLI = -1;

  /**
   * Moves the architecture to layout `next`: blocks and wall start their
   * tween, the swarm is seeded from the old lattice to the new one, and the
   * new lattice waits for the swarm before it draws in.
   */
  function GoLayout(next) {
    if (next === LI || !layouts[next]) return;
    const aF = flowGeo.getAttribute('aFrom');
    const aT = flowGeo.getAttribute('aTo');
    const a0 = [0, 0, 0];
    const a1 = [0, 0, 0];
    const b0 = [0, 0, 0];
    const b1 = [0, 0, 0];
    for (let i = 0; i < FLOW_N; i++) {
      SampleFragment(layouts[LI], a0, a1);
      SampleFragment(layouts[next], b0, b1);
      aF.setXYZ(i * 2, a0[0], a0[1], a0[2]);
      aF.setXYZ(i * 2 + 1, a1[0], a1[1], a1[2]);
      aT.setXYZ(i * 2, b0[0], b0[1], b0[2]);
      aT.setXYZ(i * 2 + 1, b1[0], b1[1], b1[2]);
    }
    aF.needsUpdate = true;
    aT.needsUpdate = true;
    flowT = 0;
    flow.visible = true;

    prevLI = LI;
    layouts[LI].leaving = true;
    LI = next;
    layout = layouts[LI];
    layout.leaving = false;
    layout.drawT = -0.5; // hold while the swarm arrives
    layout.lines.forEach((l) => (l.visible = true));

    TweenBlocks(layout.blocks);
    TweenWall(LI);

    leaf = layout.leaf;
    neighbours = layout.neighbours;
    // the agent's graph just changed under it
    path = null;
    smooth = null;
    cursorCell = (Math.random() * leaf.cells.length) | 0;
  }

  /* ══ selective bloom: half-res, two-pass blur, additive ═════ */
  const bloomLayers = new Layers();
  bloomLayers.set(BLOOM_LAYER);
  const rtA = new WebGLRenderTarget(1, 1);
  const rtB = new WebGLRenderTarget(1, 1);
  const quadCam = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const quadScene = new Scene();
  const blurMat = new ShaderMaterial({
    uniforms: { uTex: { value: null }, uDir: { value: new Vector2(1, 0) }, uRadius: { value: T.bloom.radius } },
    vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`,
    fragmentShader: `
      precision mediump float;
      uniform sampler2D uTex; uniform vec2 uDir; uniform float uRadius; varying vec2 vUv;
      void main() {
        vec4 s = texture2D(uTex, vUv) * 0.227027;
        s += texture2D(uTex, vUv + uDir * 1.3846 * uRadius) * 0.316216;
        s += texture2D(uTex, vUv - uDir * 1.3846 * uRadius) * 0.316216;
        s += texture2D(uTex, vUv + uDir * 3.2308 * uRadius) * 0.070270;
        s += texture2D(uTex, vUv - uDir * 3.2308 * uRadius) * 0.070270;
        gl_FragColor = s;
      }`,
  });
  const compMat = new ShaderMaterial({
    transparent: true,
    blending: AdditiveBlending,
    depthTest: false,
    depthWrite: false,
    uniforms: { uTex: { value: null }, uStrength: { value: T.bloom.strength } },
    vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`,
    fragmentShader: `
      precision mediump float;
      uniform sampler2D uTex; uniform float uStrength; varying vec2 vUv;
      void main() { gl_FragColor = texture2D(uTex, vUv) * uStrength; }`,
  });
  const quad = new Mesh(new PlaneGeometry(2, 2), blurMat);
  quad.frustumCulled = false;
  quadScene.add(quad);
  const bloomOn = isDesktop && !reduced;

  /* ══ DOM anchoring: CSS owns where the object lives ════════ */
  const anchorEls = new Map();
  document.querySelectorAll('[data-oct-anchor]').forEach((el) => {
    anchorEls.set(el.dataset.octAnchor, el);
  });
  let activeName = 'hero';
  let target = STATES.hero;

  const want = { x: 0, y: 0, s: 1 };

  /**
   * Converts the active anchor's screen rect into a world position and
   * scale for the cluster.
   */
  function ReadAnchor() {
    const el = anchorEls.get(activeName);
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    if (!el || w === 0 || h === 0) return;
    const r = el.getBoundingClientRect();
    const visH = 2 * Math.tan(((camera.fov / 2) * Math.PI) / 180) * camera.position.z;
    const visW = visH * camera.aspect;
    want.x = ((r.left + r.width / 2) / w - 0.5) * visW;
    want.y = -((r.top + r.height / 2) / h - 0.5) * visH;
    // the anchor's width sets the object's on-screen size
    want.s = ((r.width / w) * visW) / (ROOT_HALF * 2);
  }

  /* ── chapter observer: chapters change brightness, never the shape ── */
  const chapters = document.querySelectorAll('[data-oct-state]');
  const io = new IntersectionObserver(
    (es) => {
      for (const e of es) {
        if (!e.isIntersecting) continue;
        const n = e.target.dataset.octState;
        if (STATES[n]) {
          activeName = n;
          target = STATES[n];
          if (reduced) RenderStatic();
        }
      }
    },
    { rootMargin: '-45% 0px -45% 0px' }
  );
  chapters.forEach((c) => io.observe(c));

  /* ── pointer ──────────────────────────────────────────────── */
  const par = { x: 0, y: 0, tx: 0, ty: 0 };
  if (canHover && !reduced) {
    window.addEventListener('pointermove', (e) => {
      par.tx = ((e.clientX / window.innerWidth) * 2 - 1) * 0.1;
      par.ty = ((e.clientY / window.innerHeight) * 2 - 1) * 0.06;
      const r = canvas.getBoundingClientRect();
      uLens.value.set((e.clientX - r.left) * dpr, (r.height - (e.clientY - r.top)) * dpr, T.lens.radiusPx * dpr);
    }, { passive: true });
    window.addEventListener('pointerleave', () => { uLens.value.x = -99999; });
  }

  /* ── readouts ─────────────────────────────────────────────── */
  const readouts = [...document.querySelectorAll('[data-oct-readout]')];
  const nodeEls = [...document.querySelectorAll('[data-oct-nodes]')];
  const layoutEls = [...document.querySelectorAll('[data-oct-layout]')];
  let lastRead = '';

  /**
   * Updates every readout element, skipping the DOM when nothing changed.
   */
  function Say(txt) {
    if (txt === lastRead) return;
    lastRead = txt;
    for (const el of readouts) el.textContent = txt;
  }

  /**
   * Updates the node count and layout number in the hero's annotations.
   */
  function SayMeta(nodes) {
    const n = String(nodes);
    const l = `${String(LI + 1).padStart(2, '0')} / ${String(layouts.length).padStart(2, '0')}`;
    for (const el of nodeEls) if (el.textContent !== n) el.textContent = n;
    for (const el of layoutEls) if (el.textContent !== l) el.textContent = l;
  }

  const baseFov = T.fov;
  /* the dolly runs once, when the preloader hands over */
  let dolly = reduced ? null : { t: 0 };
  let introEase = reduced ? 1 : 0;
  let rollNow = 0;
  if (!reduced) {
    camera.position.z = T.dolly.fromZ;
    camera.fov = T.dolly.fromFov;
    camera.updateProjectionMatrix();
    const go = () => {
      if (!dolly || dolly.go) return;
      dolly.go = true;
      // the architecture rises as the camera pulls back
      TweenBlocks(layout.blocks);
      TweenWall(LI);
    };
    document.addEventListener('site:ready', go, { once: true });
    // never strand the entrance if the ready event is missed
    setTimeout(go, 7000);
  }

  /* ── size ─────────────────────────────────────────────────── */
  /**
   * Matches the renderer, camera and bloom targets to the canvas size.
   */
  function Resize() {
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    if (!dolly) camera.fov = baseFov;
    camera.updateProjectionMatrix();
    const bw = Math.max(1, Math.floor(w * dpr * T.bloom.scale));
    const bh = Math.max(1, Math.floor(h * dpr * T.bloom.scale));
    rtA.setSize(bw, bh);
    rtB.setSize(bw, bh);
    massMat.userData.uniforms.uRes.value.set(w * dpr, h * dpr);
    wallMat.userData.uniforms.uRes.value.set(w * dpr, h * dpr);
    ReadAnchor();
    if (reduced) RenderStatic();
  }
  Resize();
  window.addEventListener('resize', Resize);
  new ResizeObserver(Resize).observe(canvas);
  window.addEventListener('scroll', ReadAnchor, { passive: true });
  /* no loop runs under reduced motion, so redraw on scroll instead */
  if (reduced) {
    let queued = false;
    window.addEventListener('scroll', () => {
      if (queued) return;
      queued = true;
      requestAnimationFrame(() => { queued = false; RenderStatic(); });
    }, { passive: true });
  }

  /* ── loop ─────────────────────────────────────────────────── */
  const cur = { levels: [0, 0, 0, 0, 0], dim: 0, mass: 0, wall: 0 };
  let loadT = reduced ? Infinity : 0;
  let agentA = 0;
  let running = true;
  let announced = false;
  let holdT = 0;
  let last = performance.now();
  let clock = 0;

  /**
   * Places the cluster on its anchor and poses it: a fixed axonometric
   * angle with a slow sway, pointer parallax, and a roll per step.
   */
  function PoseGroup() {
    group.position.set(want.x, want.y, 0);
    const introScale = T.fit * (T.dolly.fromScale + (1 - T.dolly.fromScale) * introEase);
    group.scale.setScalar(want.s * introScale);
    const sway = reduced ? 0 : Math.sin(clock * T.pose.swayFreq * Math.PI * 2) * T.pose.sway;
    group.rotation.set(T.pose.tilt + par.y * 0.5, T.pose.yaw + sway + par.x + rollNow, -0.03);
    wallGroup.rotation.set(T.wall.tilt + par.y * 0.25, T.wall.yaw + par.x * 0.35, 0);

    // the glow sits just behind the cluster and scales with it
    const s = group.scale.x;
    glow.position.set(want.x, want.y, -1.2);
    glow.scale.setScalar(s * ROOT_HALF * 3.2);
  }

  /**
   * One frame: load animation, layout cycle, tweens, chapter state,
   * entrance dolly, anchoring, the agent, then render.
   */
  function Tick(nowMs) {
    if (!running) return;
    const dt = Math.min((nowMs - last) / 1000, 0.05);
    last = nowMs;
    clock += dt;

    /* the first build: levels draw in one after another */
    if (loadT !== Infinity) {
      loadT += dt;
      const lt = loadT - T.load.delay;
      let lvl = 0;
      let nodes = 1;
      layout.lines.forEach((l, i) => {
        const p = Math.max(0, Math.min(1, (lt - i * T.load.step) / T.load.dur));
        l.material.uniforms.uProgress.value = EASE_OUT(p);
        if (p > 0.05) { lvl = i; nodes = layout.cum[i]; }
      });
      Say(`LEVEL 0${lvl} / 0${MAX_LEVEL} · ${nodes} NODES`);
      SayMeta(nodes);
      if (lt > MAX_LEVEL * T.load.step + T.load.dur + 0.2) loadT = Infinity;
    }
    const done = loadT === Infinity;

    /* the cycle: hold a layout, then push and pull to the next one */
    if (done && !reduced && flowT >= 1 && blockT >= 1) {
      holdT += dt;
      if (holdT > T.cycle.hold) {
        holdT = 0;
        GoLayout((LI + 1) % layouts.length);
      }
    }

    StepBlocks(dt);
    if (blockT < 1 || dolly) StepWall();

    /* lattices: the incoming one waits for the swarm and draws in, the
       outgoing one un-draws cell by cell as the blocks move */
    for (let i = 0; i < layouts.length; i++) {
      const L = layouts[i];
      let wantA = i === LI ? 1 : 0;
      if (flowT < 1) {
        if (i === LI) wantA = smooth01(flowT, 0.12, 0.85);
        else if (i === prevLI) wantA = 1 - smooth01(flowT, 0.5, 1.0);
      }
      L.alpha += (wantA - L.alpha) * (1 - Math.exp(-dt * 3.2));
      if (L.drawT < 1) L.drawT = Math.min(1, L.drawT + dt / T.morph.drawDur);
      if (done) {
        let prog = EASE_OUT(Math.max(0, L.drawT));
        if (flowT < 1 && i === prevLI) prog = 1 - smooth01(flowT, 0.05, 0.8);
        for (const l of L.lines) l.material.uniforms.uProgress.value = prog;
      }
      const show = L.alpha > 0.003 || i === LI;
      for (const l of L.lines) l.visible = show;
    }
    if (flowT < 1) {
      flowT = Math.min(1, flowT + dt / T.morph.flowDur);
      flowMat.uniforms.uT.value = flowT;
      flowMat.uniforms.uOpacity.value = Math.min(1, Math.sin(flowT * Math.PI) * 1.8);
      if (flowT >= 1) {
        flow.visible = false;
        if (prevLI >= 0) layouts[prevLI].leaving = false;
      }
    }

    const k = 1 - Math.exp(-dt * 3.4);
    /* on a phone, a step dense with copy sinks the object behind it */
    cur.dim += ((document.documentElement.dataset.octDim === '1' ? 1 : 0) - cur.dim) * k;
    const vis = 1 - T.dim * cur.dim;
    for (let i = 0; i <= MAX_LEVEL; i++) {
      const g = done ? target.levels[i] : STATES.hero.levels[i];
      cur.levels[i] += (g - cur.levels[i]) * k;
      for (const L of layouts) L.lines[i].material.uniforms.uOpacity.value = cur.levels[i] * L.alpha * vis;
    }
    const arrive = dolly ? introEase : 1;
    cur.mass += (target.mass * arrive - cur.mass) * k;
    cur.wall += (target.wall * arrive - cur.wall) * k;
    massMat.userData.uniforms.uBright.value = cur.mass * vis;
    wallMat.userData.uniforms.uBright.value = cur.wall;
    glowLight.intensity = T.glow.intensity * cur.mass * vis;
    glow.material.opacity = T.glow.opacity * cur.mass * vis;
    uLensStrength.value += ((done && canHover && !reduced ? target.lens : 0) - uLensStrength.value) * k;

    /* the entrance */
    if (dolly && dolly.go) {
      dolly.t = Math.min(1, dolly.t + dt / T.dolly.dur);
      const e = 0.5 - 0.5 * Math.cos(Math.PI * dolly.t); // sine.inOut
      camera.position.z = T.dolly.fromZ + (T.camZ - T.dolly.fromZ) * e;
      camera.fov = T.dolly.fromFov + (baseFov - T.dolly.fromFov) * e;
      camera.updateProjectionMatrix();
      introEase = e;
      if (dolly.t >= 1) dolly = null;
    }

    ReadAnchor();
    const stepIdx = parseInt(document.documentElement.dataset.octStep || '0', 10) || 0;
    rollNow += (stepIdx * T.roll - rollNow) * k;
    par.x += (par.tx - par.x) * (1 - Math.exp(-dt * 2.4));
    par.y += (par.ty - par.y) * (1 - Math.exp(-dt * 2.4));
    PoseGroup();

    /* A* */
    const going = done && target.traverse && !reduced && flowT >= 1;
    if (going) {
      if (!path) NextPath();
      if (path) {
        MoveBoid(dt);
        const left = Math.max(0, Math.round(((totalLen - travel) / Math.max(totalLen, 1e-5)) * path.length));
        Say(`A* · ${path.length} NODES · ${left} TO GOAL`);
      }
      agentA += (1 - agentA) * k;
    } else {
      agentA += (0 - agentA) * k;
      if (done) {
        Say(`LEVEL 0${MAX_LEVEL} / 0${MAX_LEVEL} · ${layout.totalNodes} NODES`);
        SayMeta(layout.totalNodes);
      }
    }
    uAgentAmt.value = agentA;
    cone.material.opacity = agentA * vis;
    boid.visible = agentA > 0.02;
    pathDim.material.opacity = agentA * vis * pathDim.userData.max;
    pathHot.material.opacity = agentA * vis * pathHot.userData.max;
    pathDim.visible = pathHot.visible = agentA > 0.02;
    trailMat.uniforms.uOpacity.value = agentA * vis;
    trail.visible = agentA > 0.02;
    for (let i = 0; i < TRAIL_N; i++) if (trailAge[i] < 1) trailAge[i] = Math.min(1, trailAge[i] + dt / T.agent.trailLife);
    trailGeo.getAttribute('aAge').set(trailAge);
    trailGeo.getAttribute('aAge').needsUpdate = true;
    goal.visible = going && path !== null;
    if (goal.visible) {
      goal.scale.setScalar(1.18 + 0.1 * Math.sin(nowMs * 0.004));
      goalEdge.material.opacity = 0.62 + 0.18 * Math.sin(nowMs * 0.004);
    }

    Render();

    if (!announced && done) { announced = true; onReady?.(); }
    requestAnimationFrame(Tick);
  }

  /**
   * Draws the frame, with the selective bloom pass when the agent is out.
   */
  function Render() {
    if (bloomOn && agentA > 0.02) {
      // 1. emissive objects only, at half res
      const oldLayers = camera.layers.mask;
      camera.layers.mask = bloomLayers.mask;
      renderer.setRenderTarget(rtA);
      renderer.setClearColor(0x000000, 0);
      renderer.clear();
      renderer.render(scene, camera);
      camera.layers.mask = oldLayers;

      // 2. separable blur
      quad.material = blurMat;
      blurMat.uniforms.uTex.value = rtA.texture;
      blurMat.uniforms.uDir.value.set(1 / rtA.width, 0);
      renderer.setRenderTarget(rtB);
      renderer.render(quadScene, quadCam);
      blurMat.uniforms.uTex.value = rtB.texture;
      blurMat.uniforms.uDir.value.set(0, 1 / rtA.height);
      renderer.setRenderTarget(rtA);
      renderer.render(quadScene, quadCam);

      // 3. main scene, then composite the glow additively over it
      renderer.setRenderTarget(null);
      renderer.render(scene, camera);
      quad.material = compMat;
      compMat.uniforms.uTex.value = rtA.texture;
      renderer.autoClear = false;
      renderer.render(quadScene, quadCam);
      renderer.autoClear = true;
    } else {
      renderer.setRenderTarget(null);
      renderer.render(scene, camera);
    }
  }

  /**
   * Draws one still frame of the finished first layout. Used when the
   * visitor prefers reduced motion, so nothing animates.
   */
  function RenderStatic() {
    for (let i = 0; i < BLOCK_COUNT; i++) for (let k = 0; k < 6; k++) blockNow[i][k] = layout.blocks[i][k];
    WriteBlocks();
    for (let i = 0; i < wallBlocks.length; i++) wallNow[i] = wallDepths[LI][i];
    WriteWall();
    layout.lines.forEach((l, i) => {
      l.visible = true;
      l.material.uniforms.uProgress.value = 1;
      l.material.uniforms.uOpacity.value = target.levels[i];
    });
    massMat.userData.uniforms.uBright.value = target.mass;
    wallMat.userData.uniforms.uBright.value = target.wall;
    glowLight.intensity = T.glow.intensity * target.mass;
    glow.material.opacity = T.glow.opacity * target.mass;
    Say(`LEVEL 0${MAX_LEVEL} / 0${MAX_LEVEL} · ${layout.totalNodes} NODES`);
    SayMeta(layout.totalNodes);
    ReadAnchor();
    PoseGroup();
    Render();
  }

  if (import.meta.env.DEV) {
    window.__oct = {
      group, wallGroup, camera, layouts, cur, T,
      go: (n) => GoLayout(n),
      get LI() { return LI; },
      get flowT() { return flowT; },
    };
  }

  document.addEventListener('visibilitychange', () => {
    running = document.visibilityState === 'visible';
    if (running) { last = performance.now(); Tick(last); }
  });

  if (reduced) {
    RenderStatic();
    onReady?.();
    return;
  }
  requestAnimationFrame((n) => { last = n; Tick(n); });
}
